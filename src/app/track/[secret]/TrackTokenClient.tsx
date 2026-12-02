"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  BellRing,
  CheckCircle2,
  Clock,
  MapPin,
  PauseCircle,
  RefreshCw,
  Stethoscope,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from "lucide-react";
import {
  DoctorAvailabilityBadge,
  TokenStatusBadge,
} from "@/components/TokenStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatClinicDateTime } from "@/lib/db/date";
import type { TokenStatus, TrackTokenResponse } from "@/types/qms";

interface TrackTokenClientProps {
  secret: string;
}

function playTurnAlertSound() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.16, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.36);
    });
  } catch {
    // Ignore audio blocks on mobile devices
  }
}

export function TrackTokenClient({ secret }: TrackTokenClientProps) {
  const [data, setData] = useState<TrackTokenResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const prevStatusRef = useRef<TokenStatus | null>(null);
  const hasLoadedRef = useRef(false);

  const fetchTrack = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const res = await fetch(`/api/track/${encodeURIComponent(secret)}`, {
          cache: "no-store",
        });
        if (res.status === 404) {
          const json = await res.json().catch(() => ({}));
          setNotFoundError(json?.error || "Token not found or expired.");
          setLoading(false);
          return;
        }
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "Unable to fetch live status");
        }

        const typed = json as TrackTokenResponse;
        const prevStatus = prevStatusRef.current;
        if (
          prevStatus &&
          prevStatus !== "IN_CONSULTATION" &&
          typed.token.status === "IN_CONSULTATION"
        ) {
          if (soundEnabled) playTurnAlertSound();
          if (typeof navigator !== "undefined" && "vibrate" in navigator) {
            try {
              navigator.vibrate([250, 120, 250]);
            } catch {
              // ignore
            }
          }
        }
        prevStatusRef.current = typed.token.status;
        hasLoadedRef.current = true;
        setData(typed);
        setNotFoundError(null);
        setReconnecting(false);
        setLastUpdated(new Date());
      } catch {
        if (hasLoadedRef.current) {
          setReconnecting(true);
        } else {
          setNotFoundError("Could not connect to clinic tracker. Please retry.");
        }
      } finally {
        setLoading(false);
      }
    },
    [secret, soundEnabled],
  );

  useEffect(() => {
    void Promise.resolve().then(() => fetchTrack(false));

    // Poll at 15s fallback; pause entirely when tab is hidden
    let interval: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (!interval) {
        interval = setInterval(() => {
          void fetchTrack(false);
        }, 15_000);
      }
    };
    const stopPolling = () => {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    };

    startPolling();

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchTrack(false);
        startPolling();
      } else {
        stopPolling();
      }
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopPolling();
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [fetchTrack]);

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-[#f8fafc] px-4 py-6">
        <div className="mx-auto max-w-md space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-2.5">
              <Skeleton className="h-9 w-9 rounded-lg" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
            <Skeleton className="h-8 w-16 rounded-md" />
          </div>
          <Card className="rounded-lg border border-slate-200 bg-white py-0 ring-0">
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-6 w-20 rounded-md" />
              </div>
              <Skeleton className="h-28 w-full rounded-lg" />
              <div className="grid grid-cols-2 gap-3">
                <Skeleton className="h-20 w-full rounded-lg" />
                <Skeleton className="h-20 w-full rounded-lg" />
              </div>
              <Skeleton className="h-10 w-full rounded-lg" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (notFoundError && !data) {
    return (
      <div className="min-h-screen bg-[#f8fafc] px-4 py-12 flex items-center justify-center">
        <Card className="w-full max-w-md rounded-lg border border-slate-200 bg-white py-0 ring-0">
          <CardContent className="p-7 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-rose-50 text-rose-600 ring-1 ring-rose-200">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-semibold text-[#0f172a]">
              Token not found
            </h1>
            <p className="text-sm text-slate-600">{notFoundError}</p>
            <Button
              type="button"
              onClick={() => void fetchTrack(true)}
              className="min-h-[44px] cursor-pointer gap-1.5 rounded-lg bg-[#0e7490] px-4 text-xs font-semibold text-white hover:bg-[#0c637b]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!data) return null;

  const { token, doctor, patient } = data;
  const isTurn = token.status === "IN_CONSULTATION";
  const isPending = token.status === "PENDING_APPROVAL";
  const isWaiting = token.status === "WAITING";
  const isCompleted = token.status === "COMPLETED";
  const isHold = token.status === "ON_HOLD";

  return (
    <div
      className={`min-h-screen overflow-x-hidden pb-10 transition-colors ${
        isTurn ? "bg-emerald-50/70" : "bg-[#f8fafc]"
      }`}
    >
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0f172a] text-white">
              <Activity className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-[#0f172a]">
                {data.clinicName}
              </h1>
              <p className="text-xs text-slate-500">Live token tracker</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {reconnecting ? (
              <Badge
                variant="outline"
                className="h-7 gap-1 rounded-md border-amber-200 bg-amber-50 px-2 text-[11px] font-semibold text-amber-800"
              >
                <WifiOff className="h-3 w-3" />
                Reconnecting
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="h-7 gap-1.5 rounded-md border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-[#047857]"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live
              </Badge>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setSoundEnabled((s) => !s)}
              className="min-h-[38px] min-w-[38px] cursor-pointer rounded-lg border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              title={soundEnabled ? "Mute turn chime" : "Enable turn chime"}
              aria-label={soundEnabled ? "Mute turn chime" : "Enable turn chime"}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-[#0e7490]" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-400" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 pt-5 space-y-4">
        {/* Turn Alert Banner */}
        {isTurn && (
          <div className="rounded-lg border border-[#047857] bg-[#047857] p-4 text-center text-white">
            <div className="flex items-center justify-center gap-2 text-sm font-bold">
              <BellRing className="h-4 w-4" />
              It&apos;s your turn now
            </div>
            <p className="mt-1 text-sm text-emerald-50">
              Please proceed to{" "}
              <strong className="underline">{doctor.roomNumber}</strong> (
              {doctor.displayName}).
            </p>
          </div>
        )}

        {/* Pending Reception Approval Banner */}
        {isPending && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-center space-y-1">
            <p className="text-sm font-semibold text-amber-900">
              Pending reception approval
            </p>
            <p className="text-xs text-amber-800">
              Your check-in request is waiting at reception. This screen updates automatically once approved.
            </p>
          </div>
        )}

        {/* Main Token Card */}
        <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
          <CardContent className="p-5 text-center space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-[#0f172a]">
                {patient.fullName}
              </span>
              <TokenStatusBadge status={token.status} />
            </div>
            <div
              suppressHydrationWarning
              className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-slate-500"
            >
              <span>UHID {patient.uhid}</span>
              <span>Issued {formatClinicDateTime(token.createdAt, "Asia/Kolkata", true)}</span>
            </div>

            <div
              className={`mx-auto flex flex-col items-center justify-center rounded-lg py-6 px-4 ${
                isTurn
                  ? "bg-[#047857] text-white"
                  : isPending
                    ? "bg-amber-50 text-amber-950 ring-1 ring-inset ring-amber-200"
                    : "bg-[#0f172a] text-white"
              }`}
            >
              <span
                className={`text-xs font-medium ${
                  isPending ? "text-amber-800" : "text-slate-300"
                }`}
              >
                Token number
              </span>
              <span className="mt-1 font-mono tabular-nums text-6xl font-bold tracking-tight">
                {token.tokenCode}
              </span>
              {token.priority === "URGENT" && (
                <Badge
                  variant="destructive"
                  className="mt-2.5 rounded bg-rose-600 px-2.5 py-0.5 text-[11px] font-semibold text-white"
                >
                  Urgent priority
                </Badge>
              )}
            </div>

            {/* Queue Position & Estimated Wait */}
            {isWaiting && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600">
                    <Users className="h-3.5 w-3.5 text-[#0e7490]" />
                    Ahead of you
                  </div>
                  <div className="mt-1 tabular-nums text-lg font-bold text-[#0f172a]">
                    {data.aheadCount === 0
                      ? "You're next"
                      : `${data.aheadCount} ${data.aheadCount === 1 ? "patient" : "patients"}`}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-[#f8fafc] p-3.5">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600">
                    <Clock className="h-3.5 w-3.5 text-[#0e7490]" />
                    Estimated wait
                  </div>
                  <div className="mt-1 tabular-nums text-lg font-bold text-[#0f172a]">
                    {data.estimatedWaitMins <= 0
                      ? "Any moment"
                      : `~${data.estimatedWaitMins} min`}
                  </div>
                </div>
              </div>
            )}

            {/* Non-waiting status helper messages */}
            {isHold && (
              <div className="flex items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
                <PauseCircle className="h-4 w-4 shrink-0" />
                <span>
                  Your token is on hold for lab or tests. Check with reception or the doctor when ready.
                </span>
              </div>
            )}

            {isCompleted && (
              <div className="flex items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-[#047857]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Consultation completed. Thank you for visiting.</span>
              </div>
            )}

            {(token.status === "SKIPPED" ||
              token.status === "NO_SHOW" ||
              token.status === "CANCELLED" ||
              token.status === "EXPIRED_EOD" ||
              token.status === "TRANSFERRED") && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
                {token.status === "SKIPPED" &&
                  "You were not present when called. Please speak to reception to re-enter the queue."}
                {token.status === "NO_SHOW" &&
                  "Token was marked No-show. Please check with reception if you have arrived."}
                {token.status === "TRANSFERRED" &&
                  "Your token was transferred to another doctor. Please get your updated tracking link from reception."}
                {token.status === "CANCELLED" && "This token has been cancelled."}
                {token.status === "EXPIRED_EOD" &&
                  "Today's OPD session has closed."}
              </div>
            )}

            {data.nowServingTokenCode && !isTurn && (
              <div className="rounded-lg border border-slate-200 bg-[#f8fafc] px-4 py-2.5 text-xs text-slate-600">
                Currently serving:{" "}
                <strong className="font-mono tabular-nums text-sm font-bold text-[#0e7490]">
                  {data.nowServingTokenCode}
                </strong>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Doctor & Room Card */}
        <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[#0f172a]">
                  <Stethoscope className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-[#0f172a]">
                    {doctor.displayName}
                  </h2>
                  <p className="truncate text-xs text-slate-500">
                    {doctor.specialty}
                  </p>
                </div>
              </div>
              <DoctorAvailabilityBadge availability={doctor.availability} />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                <MapPin className="h-4 w-4 text-[#0e7490]" />
                Consultation room
              </span>
              <span className="font-semibold text-[#0f172a]">
                {doctor.roomNumber}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Footer Auto-refresh Info */}
        <div className="flex items-center justify-between px-1 text-xs text-slate-500">
          <div className="flex items-center gap-2 tabular-nums">
            <span>Auto-sync every 4s</span>
            {lastUpdated && (
              <span className="text-slate-400">
                {lastUpdated.toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchTrack(true)}
            className="min-h-[36px] cursor-pointer gap-1 px-2 text-xs font-medium text-[#0e7490] hover:bg-cyan-50 hover:text-[#0c637b]"
          >
            <RefreshCw className="h-3 w-3" />
            Refresh
          </Button>
        </div>
      </main>
    </div>
  );
}
