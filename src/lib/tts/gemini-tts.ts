import { GoogleGenAI } from "@google/genai";
import { ServiceError } from "@/lib/http/api-response";

export const DEFAULT_GOOGLE_TTS_VOICE = "en-IN-Neural2-A";
export const DEFAULT_GOOGLE_TTS_LANGUAGE = "en-IN";
export const DEFAULT_GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
export const DEFAULT_GEMINI_TTS_VOICE = "Kore";

const MAX_MEM_CACHE = 250;

interface CachedAudio {
  buffer: Buffer;
  mimeType: string;
}

const globalForTts = globalThis as unknown as {
  cloudTtsCache: Map<string, CachedAudio> | undefined;
  cloudTtsInFlight: Map<string, Promise<CachedAudio>> | undefined;
};

const memCache =
  globalForTts.cloudTtsCache ?? new Map<string, CachedAudio>();
const inFlight =
  globalForTts.cloudTtsInFlight ?? new Map<string, Promise<CachedAudio>>();

if (process.env.NODE_ENV !== "production") {
  globalForTts.cloudTtsCache = memCache;
  globalForTts.cloudTtsInFlight = inFlight;
}

export function formatAnnouncementPhrase(
  tokenCode: string,
  roomNumber: string,
): string {
  const trimmedRoom = roomNumber
    .replace(/\bNo\s*:?\s*/gi, "")
    .replace(/\b0+(\d+)\b/g, "$1")
    .trim();
  const spokenRoom = trimmedRoom || "the consultation room";

  const [prefix, numPart] = tokenCode.trim().split("-");
  let spokenToken = tokenCode.replace(/-/g, " ").trim();
  if (prefix && numPart) {
    const leadingZeros = numPart.match(/^0+(?=\d)/)?.[0].length ?? 0;
    const remainder = numPart.slice(leadingZeros);
    const spokenNum =
      leadingZeros > 0
        ? `${"zero ".repeat(leadingZeros)}${remainder}`
        : remainder;
    spokenToken = `${prefix}, ${spokenNum}`;
  }

  return `Token ${spokenToken}. Please proceed to ${spokenRoom}.`;
}

export function pcmToWavBuffer(
  pcm: Buffer,
  sampleRate = 24000,
  channels = 1,
  bitDepth = 16,
): Buffer {
  const byteRate = sampleRate * channels * (bitDepth / 8);
  const blockAlign = channels * (bitDepth / 8);
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
}

function setCached(key: string, value: CachedAudio) {
  if (memCache.has(key)) {
    memCache.delete(key);
  }
  memCache.set(key, value);
  while (memCache.size > MAX_MEM_CACHE) {
    const oldest = memCache.keys().next().value;
    if (!oldest) break;
    memCache.delete(oldest);
  }
}

async function synthesizeWithGoogleCloudTts(
  apiKey: string,
  phrase: string,
  voiceName: string,
  languageCode: string,
): Promise<CachedAudio> {
  const res = await fetch(
    "https://texttospeech.googleapis.com/v1/text:synthesize",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Goog-Api-Key": apiKey,
      },
      body: JSON.stringify({
        input: { text: phrase },
        voice: {
          languageCode,
          name: voiceName,
        },
        audioConfig: {
          audioEncoding: "MP3",
          speakingRate: 0.94,
        },
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new ServiceError(
      `Google Cloud TTS failed (${res.status}): ${errText.slice(0, 180)}`,
      502,
      "TTS_GENERATION_FAILED",
    );
  }

  const json = (await res.json()) as { audioContent?: string };
  if (!json.audioContent) {
    throw new ServiceError(
      "Google Cloud TTS did not return audioContent.",
      502,
      "TTS_GENERATION_FAILED",
    );
  }

  return {
    buffer: Buffer.from(json.audioContent, "base64"),
    mimeType: "audio/mpeg",
  };
}

async function synthesizeWithGeminiTts(
  apiKey: string,
  phrase: string,
  model: string,
  voice: string,
): Promise<CachedAudio> {
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Say calmly, warmly, and clearly like a professional hospital receptionist: ${phrase}`,
          },
        ],
      },
    ],
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voice,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const inlineData = audioPart?.inlineData;
  if (!inlineData?.data) {
    throw new ServiceError(
      "Gemini TTS did not return audio data.",
      502,
      "TTS_GENERATION_FAILED",
    );
  }

  const rawBytes = Buffer.from(inlineData.data, "base64");
  const rawMime = (
    inlineData.mimeType || "audio/L16;codec=pcm;rate=24000"
  ).toLowerCase();

  let finalBuffer: Buffer<ArrayBufferLike> = rawBytes;
  let finalMime = rawMime.split(";")[0] || "audio/wav";

  const isContainerAudio =
    rawMime.includes("wav") ||
    rawMime.includes("mpeg") ||
    rawMime.includes("mp3") ||
    rawMime.includes("ogg");

  if (!isContainerAudio || rawMime.includes("pcm") || rawMime.includes("l16")) {
    const rateMatch = rawMime.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    finalBuffer = pcmToWavBuffer(rawBytes, sampleRate, 1, 16);
    finalMime = "audio/wav";
  }

  return {
    buffer: finalBuffer,
    mimeType: finalMime,
  };
}

export async function synthesizeAnnouncementAudio(
  tokenCode: string,
  roomNumber: string,
): Promise<{
  buffer: Buffer;
  mimeType: string;
  cached: boolean;
  provider: "google-cloud" | "gemini";
  voice: string;
  phrase: string;
}> {
  const googleTtsKey = process.env.GOOGLE_TTS_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const genericKey = process.env.G_API_KEY?.trim();

  if (!googleTtsKey && !geminiKey && !genericKey) {
    throw new ServiceError(
      "TTS API key is not configured. Set GOOGLE_TTS_API_KEY, GEMINI_API_KEY, or G_API_KEY.",
      503,
      "TTS_NOT_CONFIGURED",
    );
  }

  const provider: "google-cloud" | "gemini" =
    googleTtsKey || (!geminiKey && genericKey) ? "google-cloud" : "gemini";
  const phrase = formatAnnouncementPhrase(tokenCode, roomNumber);

  const googleVoice =
    process.env.GOOGLE_TTS_VOICE?.trim() || DEFAULT_GOOGLE_TTS_VOICE;
  const googleLang =
    process.env.GOOGLE_TTS_LANGUAGE?.trim() ||
    googleVoice.split("-").slice(0, 2).join("-") ||
    DEFAULT_GOOGLE_TTS_LANGUAGE;
  const geminiModel =
    process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL;
  const geminiVoice =
    process.env.GEMINI_TTS_VOICE?.trim() || DEFAULT_GEMINI_TTS_VOICE;

  const voice = provider === "google-cloud" ? googleVoice : geminiVoice;
  const cacheKey = `${provider}:${provider === "gemini" ? geminiModel : googleLang}:${voice}:${phrase}`;
  const altCacheKey = `gemini:${geminiModel}:${geminiVoice}:${phrase}`;

  const hit = memCache.get(cacheKey) ?? memCache.get(altCacheKey);
  if (hit) {
    const hitKey = memCache.has(cacheKey) ? cacheKey : altCacheKey;
    setCached(hitKey, hit);
    return {
      buffer: hit.buffer,
      mimeType: hit.mimeType,
      cached: true,
      provider: hitKey.startsWith("gemini:") ? "gemini" : provider,
      voice: hitKey.startsWith("gemini:") ? geminiVoice : voice,
      phrase,
    };
  }

  const existing = inFlight.get(cacheKey);
  if (existing) {
    const result = await existing;
    return {
      buffer: result.buffer,
      mimeType: result.mimeType,
      cached: false,
      provider,
      voice,
      phrase,
    };
  }

  let resolvedProvider = provider;
  let resolvedVoice = voice;

  const work = (async (): Promise<CachedAudio> => {
    let generated: CachedAudio;
    if (googleTtsKey) {
      generated = await synthesizeWithGoogleCloudTts(
        googleTtsKey,
        phrase,
        googleVoice,
        googleLang,
      );
      setCached(cacheKey, generated);
    } else if (geminiKey) {
      generated = await synthesizeWithGeminiTts(
        geminiKey,
        phrase,
        geminiModel,
        geminiVoice,
      );
      setCached(cacheKey, generated);
    } else {
      try {
        generated = await synthesizeWithGoogleCloudTts(
          genericKey!,
          phrase,
          googleVoice,
          googleLang,
        );
        setCached(cacheKey, generated);
      } catch {
        // Fallback to Gemini TTS if G_API_KEY is a Gemini AI Studio key
        resolvedProvider = "gemini";
        resolvedVoice = geminiVoice;
        generated = await synthesizeWithGeminiTts(
          genericKey!,
          phrase,
          geminiModel,
          geminiVoice,
        );
        setCached(altCacheKey, generated);
      }
    }
    return generated;
  })().finally(() => {
    inFlight.delete(cacheKey);
  });

  inFlight.set(cacheKey, work);
  const result = await work;
  return {
    buffer: result.buffer,
    mimeType: result.mimeType,
    cached: false,
    provider: resolvedProvider,
    voice: resolvedVoice,
    phrase,
  };
}
