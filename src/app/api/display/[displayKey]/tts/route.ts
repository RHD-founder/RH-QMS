import {
  handleApiError,
  rateLimitedResponse,
  ServiceError,
} from "@/lib/http/api-response";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { synthesizeAnnouncementAudio } from "@/lib/tts/gemini-tts";
import { getDisplayScreenContext } from "@/services/display.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_CODE_REGEX = /^[A-Za-z]{1,4}-\d{1,4}$/;
const ROOM_REGEX = /^[A-Za-z0-9 :#._-]{1,40}$/;

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/display/[displayKey]/tts">,
) {
  try {
    const { displayKey } = await ctx.params;
    await getDisplayScreenContext(displayKey);

    const ip = getClientIp(request);
    const perDisplay = checkRateLimit(`tts:${ip}:${displayKey}`, 60, 60_000);
    if (!perDisplay.allowed) {
      return rateLimitedResponse(perDisplay.retryAfterSec);
    }
    const globalIp = checkRateLimit(`tts:ip:${ip}`, 300, 60_000);
    if (!globalIp.allowed) {
      return rateLimitedResponse(globalIp.retryAfterSec);
    }

    const { searchParams } = new URL(request.url);
    const tokenCode = (searchParams.get("tokenCode") || "").trim();
    const room = (searchParams.get("room") || "").trim();

    if (!TOKEN_CODE_REGEX.test(tokenCode) || !ROOM_REGEX.test(room)) {
      throw new ServiceError(
        "Invalid TTS announcement parameters.",
        400,
        "VALIDATION_ERROR",
      );
    }

    const { buffer, mimeType, cached, provider, voice } =
      await synthesizeAnnouncementAudio(tokenCode, room);

    console.info(
      `[TTS:${provider}] ${tokenCode} | ${room} | ${voice} | ${cached ? "HIT" : "MISS"} (${buffer.length} bytes)`,
    );

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Cache-Control":
          "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
        "X-TTS-Provider": provider,
        "X-TTS-Voice": voice,
        "X-TTS-Cache": cached ? "HIT" : "MISS",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
