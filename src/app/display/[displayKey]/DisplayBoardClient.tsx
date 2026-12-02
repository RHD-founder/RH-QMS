"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Maximize2,
  Minimize2,
  Moon,
  Sun,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  DisplayAnnouncementDto,
  DisplayBoardResponse,
  DoctorAvailability,
  QueueStreamEvent,
} from "@/types/qms";

interface DisplayBoardClientProps {
  displayKey: string;
}

const TV_PAGE_SIZE = 6;
const TV_ROTATE_MS = 8000;

const AVAILABILITY_META: Record<
  DoctorAvailability,
  {
    label: string;
    dot: string;
    badgeDay: string;
    badgeNight: string;
  }
> = {
  AVAILABLE: {
    label: "Available",
    dot: "bg-emerald-500",
    badgeDay: "border-emerald-200 bg-emerald-50 text-emerald-800",
    badgeNight: "border-emerald-500/40 bg-emerald-950/60 text-emerald-300",
  },
  ON_BREAK: {
    label: "On break",
    dot: "bg-amber-500",
    badgeDay: "border-amber-200 bg-amber-50 text-amber-800",
    badgeNight: "border-amber-500/40 bg-amber-950/60 text-amber-300",
  },
  OFFLINE: {
    label: "Offline",
    dot: "bg-slate-400",
    badgeDay: "border-slate-200 bg-slate-100 text-slate-600",
    badgeNight: "border-slate-700 bg-slate-800/80 text-slate-400",
  },
};

function formatClock(now: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(now);
  } catch {
    return now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }
}

export function DisplayBoardClient({ displayKey }: DisplayBoardClientProps) {
  const [board, setBoard] = useState<DisplayBoardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<
    "live" | "polling" | "reconnecting"
  >("polling");

  const [isDaylight, setIsDaylight] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [pulsingDoctors, setPulsingDoctors] = useState<Record<string, boolean>>(
    {},
  );
  const [bannerAnnouncement, setBannerAnnouncement] =
    useState<DisplayAnnouncementDto | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeAudioUrlRef = useRef<string | null>(null);
  const announceSeqRef = useRef(0);
  const handledEventsRef = useRef<Set<string>>(new Set());
  const prevServingRef = useRef<Record<string, string>>({});
  const hasInitializedRef = useRef(false);
  const boardRef = useRef<DisplayBoardResponse | null>(null);

  useEffect(() => {
    boardRef.current = board;
  }, [board]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const ensureAudioContext = useCallback(async (): Promise<AudioContext | null> => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === "suspended") {
        await Promise.race([
          audioCtxRef.current.resume(),
          new Promise<void>((resolve) => setTimeout(resolve, 200)),
        ]);
      }
      const running = audioCtxRef.current.state === "running";
      setAudioUnlocked(running);
      return running ? audioCtxRef.current : null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (AudioCtx && !audioCtxRef.current) {
      try {
        audioCtxRef.current = new AudioCtx();
        setAudioUnlocked(audioCtxRef.current.state === "running");
      } catch {
        // ignore
      }
    }

    const onGesture = () => {
      void ensureAudioContext();
    };
    window.addEventListener("pointerdown", onGesture, { passive: true });
    window.addEventListener("keydown", onGesture, { passive: true });

    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      if (activeSourceRef.current) {
        try {
          activeSourceRef.current.stop();
        } catch {
          // ignore
        }
        activeSourceRef.current = null;
      }
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      if (activeAudioUrlRef.current) {
        URL.revokeObjectURL(activeAudioUrlRef.current);
        activeAudioUrlRef.current = null;
      }
    };
  }, [ensureAudioContext]);

  const playChimeAndVoice = useCallback(
    async (
      ann: DisplayAnnouncementDto,
      voiceEnabled: boolean,
      forceUnmuted = false,
    ) => {
      if (soundMuted && !forceUnmuted) return;

      const seq = ++announceSeqRef.current;

      if (activeSourceRef.current) {
        try {
          activeSourceRef.current.stop();
        } catch {
          // ignore
        }
        activeSourceRef.current = null;
      }
      if (activeAudioRef.current) {
        try {
          activeAudioRef.current.pause();
        } catch {
          // ignore
        }
        activeAudioRef.current = null;
      }
      if (activeAudioUrlRef.current) {
        URL.revokeObjectURL(activeAudioUrlRef.current);
        activeAudioUrlRef.current = null;
      }

      const chimeStartedAt = performance.now();
      const ctx = await ensureAudioContext();
      if (ctx) {
        const start = ctx.currentTime;
        const tones = [
          { freq: 523.25, delay: 0, dur: 0.35 },
          { freq: 659.25, delay: 0.16, dur: 0.45 },
        ];
        tones.forEach(({ freq, delay, dur }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, start + delay);
          gain.gain.setValueAtTime(0.001, start + delay);
          gain.gain.exponentialRampToValueAtTime(0.2, start + delay + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, start + delay + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start + delay);
          osc.stop(start + delay + dur + 0.02);
        });
      }

      if (!voiceEnabled || typeof window === "undefined") {
        return;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30_000);
      try {
        const ttsUrl = `/api/display/${encodeURIComponent(displayKey)}/tts?tokenCode=${encodeURIComponent(ann.tokenCode)}&room=${encodeURIComponent(ann.roomNumber)}`;
        const res = await fetch(ttsUrl, { signal: controller.signal });
        clearTimeout(timeoutId);

        const remainingChimeMs = Math.max(
          0,
          520 - (performance.now() - chimeStartedAt),
        );
        if (remainingChimeMs > 0) {
          await new Promise((r) => setTimeout(r, remainingChimeMs));
        }

        if (announceSeqRef.current !== seq) {
          return;
        }
        if (!res.ok) {
          throw new Error(`TTS HTTP ${res.status}`);
        }

        const wavArrayBuffer = await res.arrayBuffer();
        if (announceSeqRef.current !== seq) {
          return;
        }

        // Prefer playing via already-unlocked Web Audio AudioContext so SSE-triggered playback never hits HTMLAudioElement autoplay blocks
        const playCtx = ctx ?? (await ensureAudioContext());
        if (playCtx && playCtx.state === "running") {
          const audioBuffer = await playCtx.decodeAudioData(
            wavArrayBuffer.slice(0),
          );
          if (announceSeqRef.current !== seq) return;
          const source = playCtx.createBufferSource();
          source.buffer = audioBuffer;
          const gain = playCtx.createGain();
          gain.gain.value = 1.0;
          source.connect(gain);
          gain.connect(playCtx.destination);
          activeSourceRef.current = source;
          source.onended = () => {
            if (activeSourceRef.current === source) {
              activeSourceRef.current = null;
            }
          };
          source.start(0);
          return;
        }

        const contentType = res.headers.get("content-type") || "audio/mpeg";
        const objectUrl = URL.createObjectURL(
          new Blob([wavArrayBuffer], { type: contentType }),
        );
        const audio = new Audio(objectUrl);
        audio.volume = 0.95;
        activeAudioRef.current = audio;
        activeAudioUrlRef.current = objectUrl;

        const cleanupAudio = () => {
          if (activeAudioRef.current === audio) {
            activeAudioRef.current = null;
          }
          if (activeAudioUrlRef.current === objectUrl) {
            URL.revokeObjectURL(objectUrl);
            activeAudioUrlRef.current = null;
          }
        };
        audio.addEventListener("ended", cleanupAudio);
        audio.addEventListener("error", () => {
          cleanupAudio();
          console.warn("[TV TTS] Audio playback skipped on HTMLAudioElement error");
        });

        await audio.play();
      } catch (err) {
        clearTimeout(timeoutId);
        console.warn("[TV TTS] Audio playback skipped:", err);
      }
    },
    [displayKey, ensureAudioContext, soundMuted],
  );

  const triggerDoctorPulse = useCallback((doctorId: string) => {
    setPulsingDoctors((prev) => ({ ...prev, [doctorId]: true }));
    setTimeout(() => {
      setPulsingDoctors((prev) => ({ ...prev, [doctorId]: false }));
    }, 6000);
  }, []);

  const handleAnnouncement = useCallback(
    (ann: DisplayAnnouncementDto, currentBoard: DisplayBoardResponse | null) => {
      if (!ann?.eventId || handledEventsRef.current.has(ann.eventId)) return;
      handledEventsRef.current.add(ann.eventId);

      if (handledEventsRef.current.size > 100) {
        const first = handledEventsRef.current.values().next().value;
        if (first) handledEventsRef.current.delete(first);
      }

      setBannerAnnouncement(ann);
      setTimeout(() => {
        setBannerAnnouncement((curr) =>
          curr?.eventId === ann.eventId ? null : curr,
        );
      }, 6500);

      if (currentBoard) {
        const matchedDoc = currentBoard.doctors.find(
          (d) =>
            d.nowServing?.tokenCode === ann.tokenCode ||
            d.roomNumber === ann.roomNumber,
        );
        if (matchedDoc) {
          triggerDoctorPulse(matchedDoc.doctorId);
        }
      }

      void playChimeAndVoice(ann, currentBoard?.voiceAnnounce ?? true);
    },
    [playChimeAndVoice, triggerDoctorPulse],
  );

  const fetchBoard = useCallback(async () => {
    try {
      const res = await fetch(`/api/display/${encodeURIComponent(displayKey)}`, {
        cache: "no-store",
      });
      if (res.status === 404 || res.status === 403) {
        const json = await res.json().catch(() => ({}));
        if (!boardRef.current) {
          setFatalError(json?.error || "Display screen not found or disabled.");
        }
        setLoading(false);
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Failed to load display board");
      }
      const nextBoard = json as DisplayBoardResponse;

      if (!hasInitializedRef.current) {
        hasInitializedRef.current = true;
        if (nextBoard.lastAnnouncement?.eventId) {
          handledEventsRef.current.add(nextBoard.lastAnnouncement.eventId);
        }
        const initialMap: Record<string, string> = {};
        nextBoard.doctors.forEach((d) => {
          if (d.nowServing) {
            initialMap[d.doctorId] = `${d.nowServing.tokenId}:${d.nowServing.recallCount}`;
          }
        });
        prevServingRef.current = initialMap;
      } else {
        const nextMap: Record<string, string> = {};
        nextBoard.doctors.forEach((d) => {
          if (d.nowServing) {
            const sig = `${d.nowServing.tokenId}:${d.nowServing.recallCount}`;
            nextMap[d.doctorId] = sig;
            if (prevServingRef.current[d.doctorId] !== sig) {
              triggerDoctorPulse(d.doctorId);
            }
          }
        });
        prevServingRef.current = nextMap;

        if (nextBoard.lastAnnouncement) {
          handleAnnouncement(nextBoard.lastAnnouncement, nextBoard);
        }
      }

      setBoard(nextBoard);
      setFatalError(null);
      setConnectionState((prev) => (prev === "reconnecting" ? "polling" : prev));
    } catch {
      if (!boardRef.current) {
        setFatalError("Unable to reach OPD QMS server. Retrying...");
      } else {
        setConnectionState("reconnecting");
      }
    } finally {
      setLoading(false);
    }
  }, [displayKey, handleAnnouncement, triggerDoctorPulse]);

  useEffect(() => {
    const disableSse = process.env.NEXT_PUBLIC_DISABLE_SSE === "true";
    void Promise.resolve().then(() => fetchBoard());
    const interval = setInterval(() => {
      void fetchBoard();
    }, disableSse ? 4_000 : connectionState === "live" ? 60_000 : 10_000);
    return () => clearInterval(interval);
  }, [fetchBoard]);

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_DISABLE_SSE === "true") {
      return;
    }
    let es: EventSource | null = null;
    try {
      es = new EventSource(
        `/api/display/${encodeURIComponent(displayKey)}/stream`,
      );

      es.onopen = () => {
        setConnectionState("live");
      };

      const processPayload = (rawData: string) => {
        try {
          const event = JSON.parse(rawData) as QueueStreamEvent;
          setConnectionState("live");
          if (event.type === "ANNOUNCEMENT" && event.announcement) {
            handleAnnouncement(event.announcement, boardRef.current);
            void fetchBoard();
          } else if (event.type === "QUEUE_UPDATED") {
            void fetchBoard();
          }
        } catch {
          // ignore malformed heartbeat
        }
      };

      es.onmessage = (e) => processPayload(e.data);
      es.addEventListener("queue", (e) =>
        processPayload((e as MessageEvent).data),
      );
      es.addEventListener("QUEUE_UPDATED", (e) =>
        processPayload((e as MessageEvent).data),
      );
      es.addEventListener("ANNOUNCEMENT", (e) =>
        processPayload((e as MessageEvent).data),
      );
      es.addEventListener("HEARTBEAT", () => {
        setConnectionState("live");
      });

      es.onerror = () => {
        setConnectionState("reconnecting");
      };
    } catch {
      // fallback polling remains active
    }

    return () => {
      if (es) es.close();
    };
  }, [displayKey, fetchBoard, handleAnnouncement]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if browser disallows
    }
  };

  const totalDoctors = board?.doctors.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalDoctors / TV_PAGE_SIZE));

  useEffect(() => {
    if (totalPages <= 1) return;
    const timer = setInterval(() => {
      setPageIndex((prev) => (prev + 1) % totalPages);
    }, TV_ROTATE_MS);
    return () => clearInterval(timer);
  }, [totalPages]);

  if (loading && !board) {
    return (
      <div
        className={`min-h-screen flex flex-col justify-between gap-6 p-6 lg:p-10 ${
          isDaylight
            ? "bg-[#f8fafc] text-[#0f172a]"
            : "bg-[#0a0f1c] text-slate-100"
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-11 w-11 rounded-lg" />
            <div className="space-y-2">
              <Skeleton className="h-6 w-52" />
              <Skeleton className="h-4 w-36" />
            </div>
          </div>
          <Skeleton className="h-10 w-44 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-lg border border-slate-200 bg-white"
            >
              <div className="bg-[#0f172a] p-5">
                <Skeleton className="h-6 w-44 bg-slate-700" />
              </div>
              <div className="flex flex-col items-center justify-center p-10 space-y-4">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-20 w-44" />
                <Skeleton className="h-5 w-32" />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    );
  }

  if (fatalError && !board) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-8 ${
          isDaylight
            ? "bg-[#f8fafc] text-[#0f172a]"
            : "bg-[#0a0f1c] text-slate-100"
        }`}
      >
        <div
          className={`max-w-lg rounded-lg border p-8 text-center space-y-4 ${
            isDaylight
              ? "border-[#cbd5e1] bg-white"
              : "border-[#1e293b] bg-[#0f172a]"
          }`}
        >
          <AlertCircle className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="text-xl font-bold">Display unavailable</h1>
          <p
            className={`text-sm ${
              isDaylight ? "text-slate-600" : "text-slate-300"
            }`}
          >
            {fatalError}
          </p>
        </div>
      </div>
    );
  }

  if (!board) return null;

  const safePageIndex = pageIndex % totalPages;
  const visibleDoctors = board.doctors.slice(
    safePageIndex * TV_PAGE_SIZE,
    safePageIndex * TV_PAGE_SIZE + TV_PAGE_SIZE,
  );
  const compactRows = visibleDoctors.length >= 5;

  return (
    <div
      className={`h-screen w-full flex flex-col justify-between gap-4 p-5 lg:px-8 lg:py-6 select-none overflow-hidden transition-colors duration-200 ${
        isDaylight
          ? "bg-[#f8fafc] text-[#0f172a]"
          : "bg-[#0a0f1c] text-slate-50"
      }`}
    >
      <style>{`
        @keyframes qmsTickerScroll {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        @keyframes qmsPageSlideIn {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes qmsPageProgress {
          0% { width: 0%; }
          100% { width: 100%; }
        }
        .qms-ticker-track {
          display: inline-flex;
          white-space: nowrap;
          animation: qmsTickerScroll 28s linear infinite;
        }
        .qms-page-enter {
          animation: qmsPageSlideIn 360ms cubic-bezier(0.22, 1, 0.36, 1);
        }
        .qms-page-progress {
          animation: qmsPageProgress ${TV_ROTATE_MS}ms linear infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .qms-ticker-track,
          .qms-page-enter,
          .qms-page-progress {
            animation: none;
          }
        }
      `}</style>

      {/* Top Structural Status Header */}
      <header
        className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-b pb-3.5 ${
          isDaylight ? "border-[#cbd5e1]" : "border-[#1e293b]"
        }`}
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-bold tracking-tight ${
              isDaylight
                ? "bg-[#0f172a] text-white"
                : "bg-[#0e7490] text-white"
            }`}
          >
            RH
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1
                className={`truncate text-xl font-bold tracking-tight sm:text-2xl ${
                  isDaylight ? "text-[#0f172a]" : "text-white"
                }`}
              >
                {board.clinicName}
              </h1>
              <Badge
                variant="outline"
                className={`h-6 rounded-md px-2.5 text-xs font-semibold ${
                  isDaylight
                    ? board.isQueueOpen
                      ? "border-emerald-300 bg-emerald-50 text-[#047857]"
                      : "border-rose-300 bg-rose-50 text-rose-700"
                    : board.isQueueOpen
                      ? "border-emerald-500/40 bg-emerald-950/60 text-emerald-300"
                      : "border-rose-500/40 bg-rose-950/60 text-rose-300"
                }`}
              >
                {board.isQueueOpen ? "OPD Open" : "OPD Closed"}
              </Badge>
            </div>
            <p
              className={`text-xs font-medium sm:text-sm ${
                isDaylight ? "text-slate-600" : "text-slate-400"
              }`}
            >
              {board.displayName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {connectionState === "reconnecting" && (
            <div
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold ${
                isDaylight
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-amber-500/40 bg-amber-950/50 text-amber-300"
              }`}
            >
              <WifiOff className="h-3.5 w-3.5" />
              Reconnecting
            </div>
          )}

          {totalPages > 1 && (
            <div
              className={`flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold tabular-nums ${
                isDaylight
                  ? "border-[#cbd5e1] bg-white text-[#0f172a]"
                  : "border-[#1e293b] bg-[#0f172a] text-slate-200"
              }`}
            >
              <span>
                Page {safePageIndex + 1} / {totalPages}
              </span>
              <span className="text-slate-400">
                ({safePageIndex * TV_PAGE_SIZE + 1}-
                {Math.min(
                  (safePageIndex + 1) * TV_PAGE_SIZE,
                  totalDoctors,
                )}{" "}
                of {totalDoctors})
              </span>
            </div>
          )}

          {/* Subtle Utility Icons (fade back unless hovered by technician) */}
          <div className="flex items-center gap-1 opacity-30 transition-opacity hover:opacity-100">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setIsDaylight((d) => !d)}
              title={
                isDaylight
                  ? "Switch to Night theme"
                  : "Switch to Daylight theme"
              }
              aria-label="Toggle display theme"
            >
              {isDaylight ? (
                <Sun className="h-4 w-4 text-amber-600" />
              ) : (
                <Moon className="h-4 w-4 text-cyan-400" />
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={async () => {
                if (!audioUnlocked || soundMuted) {
                  setSoundMuted(false);
                  await ensureAudioContext();
                  const activeDoc = board?.doctors.find((d) => d.nowServing);
                  if (activeDoc?.nowServing && board?.voiceAnnounce) {
                    void playChimeAndVoice(
                      {
                        doctorId: activeDoc.doctorId,
                        tokenCode: activeDoc.nowServing.tokenCode,
                        roomNumber: activeDoc.roomNumber,
                        doctorName: activeDoc.displayName,
                        type: "RECALL",
                        timestamp: new Date().toISOString(),
                        eventId: `unlock-${Date.now()}`,
                      },
                      true,
                      true,
                    );
                  }
                } else {
                  setSoundMuted(true);
                }
              }}
              title={
                !audioUnlocked
                  ? "Enable announcement chime & voice"
                  : soundMuted
                    ? "Unmute chime & voice"
                    : "Mute chime & voice"
              }
              aria-label="Toggle announcement audio"
            >
              {soundMuted || !audioUnlocked ? (
                <VolumeX className="h-4 w-4 text-slate-500" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#047857]" />
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => void toggleFullscreen()}
              title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              aria-label="Toggle fullscreen"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </Button>
          </div>

          {/* Digital Clock */}
          <div
            className={`flex h-9 items-center rounded-lg border px-3.5 font-mono tabular-nums text-lg font-bold tracking-wider ${
              isDaylight
                ? "border-[#cbd5e1] bg-[#0f172a] text-white"
                : "border-[#1e293b] bg-[#0f172a] text-slate-100"
            }`}
          >
            {formatClock(now, board.timezone)}
          </div>
        </div>
      </header>

      {/* Active Call Announcement Strip */}
      {bannerAnnouncement && (
        <div
          className={`shrink-0 rounded-lg border px-6 py-2.5 text-center ${
            isDaylight
              ? "border-[#0e7490] bg-[#0e7490] text-white"
              : "border-cyan-500/60 bg-cyan-950/80 text-white"
          }`}
        >
          <p className="flex flex-wrap items-center justify-center gap-3 text-base font-bold sm:text-xl">
            <span>Now calling</span>
            <span className="rounded bg-white px-3 py-0.5 font-mono tabular-nums tracking-tight text-[#0f172a]">
              {bannerAnnouncement.tokenCode}
            </span>
            <span>Please proceed to</span>
            <span className="rounded bg-[#0f172a] px-3 py-0.5 font-semibold text-white">
              {bannerAnnouncement.roomNumber}
            </span>
          </p>
        </div>
      )}

      {/* Structured Hospital Master Queue Table (Viewport-Locked, Auto-Rotating) */}
      <main className="flex-1 min-h-0 flex flex-col">
        {board.doctors.length === 0 ? (
          <div
            className={`flex flex-1 items-center justify-center rounded-lg border p-10 text-center ${
              isDaylight
                ? "border-[#cbd5e1] bg-white"
                : "border-[#1e293b] bg-[#0f172a]"
            }`}
          >
            <p
              className={`text-xl font-semibold ${
                isDaylight ? "text-slate-600" : "text-slate-400"
              }`}
            >
              No active consultation chambers configured for this screen.
            </p>
          </div>
        ) : (
          <div
            className={`flex flex-1 min-h-0 flex-col overflow-hidden rounded-lg border ${
              isDaylight
                ? "border-[#cbd5e1] bg-white"
                : "border-[#1e293b] bg-[#0f172a]"
            }`}
          >
            {/* Table Column Header */}
            <div
              className={`grid shrink-0 grid-cols-12 items-center gap-4 border-b px-6 py-3.5 text-xs font-semibold tracking-wide sm:text-sm ${
                isDaylight
                  ? "border-[#0f172a] bg-[#0f172a] text-slate-200"
                  : "border-[#1e293b] bg-[#131c31] text-slate-300"
              }`}
            >
              <div className="col-span-3">Room</div>
              <div className="col-span-2">Status</div>
              <div className="col-span-3">Now Serving</div>
              <div className="col-span-3">Next Tokens</div>
              <div className="col-span-1 text-right">Waiting</div>
            </div>

            {/* Auto-Rotation Progress Track when > 6 rooms */}
            {totalPages > 1 && (
              <div
                className={`h-1 w-full shrink-0 overflow-hidden ${
                  isDaylight ? "bg-slate-200" : "bg-slate-800"
                }`}
              >
                <div
                  key={`prog-${safePageIndex}`}
                  className="qms-page-progress h-full bg-[#0e7490]"
                />
              </div>
            )}

            {/* Animated Rows Filling Remaining Viewport Height */}
            <div
              key={`page-${safePageIndex}`}
              className={`qms-page-enter flex-1 min-h-0 grid divide-y ${
                isDaylight ? "divide-[#e2e8f0]" : "divide-[#1e293b]"
              }`}
              style={{
                gridTemplateRows: `repeat(${
                  totalPages > 1 ? TV_PAGE_SIZE : visibleDoctors.length
                }, minmax(0, 1fr))`,
              }}
            >
              {visibleDoctors.map((doc) => {
                const avail = AVAILABILITY_META[doc.availability];
                const isPulsing = Boolean(pulsingDoctors[doc.doctorId]);
                const upNextList = doc.upNext.slice(0, 4);

                return (
                  <div
                    key={doc.doctorId}
                    className={`grid grid-cols-12 items-center gap-4 px-6 transition-colors duration-200 ${
                      compactRows ? "py-2.5" : "py-4"
                    } ${
                      isDaylight
                        ? isPulsing
                          ? "bg-emerald-50/90"
                          : "bg-white hover:bg-slate-50/60"
                        : isPulsing
                          ? "bg-emerald-950/50"
                          : "bg-[#0f172a]"
                    }`}
                  >
                    {/* Room Number & Prefix */}
                    <div className="col-span-3 flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md border font-mono text-lg font-bold ${
                          isDaylight
                            ? "border-[#cbd5e1] bg-[#f8fafc] text-[#0f172a]"
                            : "border-[#1e293b] bg-[#131c31] text-white"
                        }`}
                      >
                        {doc.tokenPrefix}
                      </span>
                      <span
                        className={`truncate font-bold tracking-tight ${
                          compactRows
                            ? "text-xl xl:text-2xl"
                            : "text-2xl xl:text-3xl"
                        } ${isDaylight ? "text-[#0f172a]" : "text-white"}`}
                      >
                        {doc.roomNumber}
                      </span>
                    </div>

                    {/* Chamber / Queue Status */}
                    <div className="col-span-2 min-w-0">
                      <span
                        className={`inline-flex items-center gap-2 rounded-md border px-3 py-1 text-xs font-semibold sm:text-sm ${
                          doc.nowServing
                            ? isDaylight
                              ? "border-emerald-200 bg-emerald-50 text-[#047857]"
                              : "border-emerald-500/40 bg-emerald-950/60 text-emerald-300"
                            : isDaylight
                              ? avail.badgeDay
                              : avail.badgeNight
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            doc.nowServing ? "bg-emerald-500" : avail.dot
                          }`}
                        />
                        {doc.nowServing
                          ? "In Consultation"
                          : doc.availability === "AVAILABLE"
                            ? "Ready"
                            : avail.label}
                      </span>
                    </div>

                    {/* NOW SERVING Token Number */}
                    <div className="col-span-3 min-w-0">
                      {doc.nowServing ? (
                        <span
                          className={`inline-flex items-center rounded-md px-4 py-1.5 font-mono tabular-nums font-bold tracking-tight ${
                            compactRows
                              ? "text-4xl xl:text-5xl"
                              : "text-5xl xl:text-6xl"
                          } ${
                            isDaylight
                              ? isPulsing
                                ? "bg-emerald-100 text-[#047857]"
                                : "bg-cyan-50 text-[#0e7490]"
                              : isPulsing
                                ? "bg-emerald-900/60 text-emerald-300"
                                : "bg-[#131c31] text-cyan-300"
                          }`}
                        >
                          {doc.nowServing.tokenCode}
                        </span>
                      ) : (
                        <span
                          className={`font-mono text-2xl font-semibold sm:text-3xl ${
                            isDaylight ? "text-slate-300" : "text-slate-600"
                          }`}
                        >
                          —
                        </span>
                      )}
                    </div>

                    {/* Next Upcoming Token Numbers */}
                    <div className="col-span-3 min-w-0">
                      {upNextList.length === 0 ? (
                        <span
                          className={`text-sm font-medium ${
                            isDaylight ? "text-slate-400" : "text-slate-500"
                          }`}
                        >
                          —
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          {upNextList.map((next, idx) => (
                            <div
                              key={next.tokenId}
                              className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 ${
                                isDaylight
                                  ? idx === 0
                                    ? "border-[#0e7490] bg-cyan-50/80"
                                    : "border-[#cbd5e1] bg-[#f8fafc]"
                                  : idx === 0
                                    ? "border-cyan-500/50 bg-[#101c33]"
                                    : "border-[#1e293b] bg-[#0a0f1c]"
                              }`}
                            >
                              <span
                                className={`font-mono tabular-nums text-xl font-bold xl:text-2xl ${
                                  isDaylight
                                    ? idx === 0
                                      ? "text-[#0e7490]"
                                      : "text-[#0f172a]"
                                    : "text-cyan-300"
                                }`}
                              >
                                {next.tokenCode}
                              </span>
                              {next.priority === "URGENT" && (
                                <Badge
                                  variant="destructive"
                                  className="rounded px-1.5 py-0 text-[10px] font-semibold"
                                >
                                  Urgent
                                </Badge>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Waiting Count */}
                    <div className="col-span-1 text-right">
                      <span
                        className={`inline-flex min-w-11 items-center justify-center rounded-md border px-3 py-1.5 font-mono tabular-nums text-xl font-bold xl:text-2xl ${
                          doc.waitingCount > 0
                            ? isDaylight
                              ? "border-[#cbd5e1] bg-[#f8fafc] text-[#0f172a]"
                              : "border-[#1e293b] bg-[#131c31] text-white"
                            : isDaylight
                              ? "border-slate-200 bg-slate-50 text-slate-400"
                              : "border-slate-800 bg-slate-900 text-slate-500"
                        }`}
                      >
                        {doc.waitingCount}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Grounded Structural Bottom Announcement Bar */}
      <footer
        className={`shrink-0 border-t pt-3 ${
          isDaylight ? "border-[#cbd5e1]" : "border-[#1e293b]"
        }`}
      >
        <div className="flex items-center gap-4">
          <span
            className={`shrink-0 rounded px-3 py-1 text-xs font-semibold ${
              isDaylight
                ? "bg-[#0f172a] text-white"
                : "border border-slate-700 bg-slate-800 text-slate-200"
            }`}
          >
            Notice
          </span>
          <div className="relative flex-1 overflow-hidden">
            <div
              className={`qms-ticker-track text-base font-medium sm:text-lg ${
                isDaylight ? "text-[#0f172a]" : "text-slate-200"
              }`}
            >
              <span className="pr-16">{board.tickerMessage}</span>
              <span className="pr-16" aria-hidden="true">
                {board.tickerMessage}
              </span>
            </div>
          </div>
          <span
            className={`hidden shrink-0 text-xs font-semibold sm:inline ${
              isDaylight ? "text-slate-500" : "text-slate-400"
            }`}
          >
            OPD QMS RH
          </span>
        </div>
      </footer>
    </div>
  );
}
