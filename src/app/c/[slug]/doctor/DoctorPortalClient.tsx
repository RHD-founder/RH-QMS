"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  PauseCircle,
  Phone,
  Power,
  RefreshCw,
  RotateCcw,
  SkipForward,
  Stethoscope,
  Undo2,
  UserCheck,
  UserX,
} from "lucide-react";
import { ClinicShell } from "@/components/ClinicShell";
import { formatClinicDateTime, formatClinicTime } from "@/lib/db/date";
import {
  DoctorAvailabilityBadge,
  TokenStatusBadge,
} from "@/components/TokenStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  DoctorAvailability,
  DoctorQueueResponse,
  DoctorTokenAction,
  QueueTokenDto,
  VisitType,
} from "@/types/qms";

interface InitialDoctorProps {
  id: string;
  displayName: string;
  specialty: string;
  roomNumber: string;
  tokenPrefix: string;
  availability: DoctorAvailability;
}

interface DoctorPortalClientProps {
  clinicSlug: string;
  clinicName: string;
  userName: string;
  initialDoctor: InitialDoctorProps;
}

const VISIT_TYPE_LABELS: Record<VisitType, string> = {
  WALK_IN: "Walk-in",
  APPOINTMENT: "Appointment",
  FOLLOW_UP: "Follow-up",
};

const AVAILABILITY_OPTIONS: Array<{
  value: DoctorAvailability;
  label: string;
  dotClass: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: "AVAILABLE",
    label: "Available",
    dotClass: "bg-emerald-500",
    icon: UserCheck,
  },
  {
    value: "ON_BREAK",
    label: "On break",
    dotClass: "bg-amber-500",
    icon: Coffee,
  },
  {
    value: "OFFLINE",
    label: "Offline",
    dotClass: "bg-slate-400",
    icon: Power,
  },
];

function formatMinutesAgo(isoString: string | null | undefined, nowMs: number): string {
  if (!isoString) return "0m";
  const diffMs = Math.max(0, nowMs - new Date(isoString).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "<1m";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function formatAgeGender(age: number | null, gender: string | null): string {
  const parts: string[] = [];
  if (typeof age === "number" && age >= 0) parts.push(`${age} yrs`);
  if (gender) parts.push(gender);
  return parts.length > 0 ? parts.join(", ") : "Demographics N/A";
}

export function DoctorPortalClient({
  clinicSlug,
  clinicName,
  userName,
  initialDoctor,
}: DoctorPortalClientProps) {
  const router = useRouter();
  const [data, setData] = useState<DoctorQueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [justSynced, setJustSynced] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<
    "connecting" | "live" | "reconnecting"
  >("connecting");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasLoadedRef = React.useRef(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const fetchQueue = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) {
        setLoading(true);
        setJustSynced(false);
      }
      try {
        const reqPromise = fetch(`/api/c/${clinicSlug}/doctor/queue`, {
          cache: "no-store",
        });
        const [res] = showSpinner
          ? await Promise.all([
              reqPromise,
              new Promise((resolve) => setTimeout(resolve, 350)),
            ])
          : [await reqPromise];
        if (res.status === 401 || res.status === 403) {
          router.push(`/c/${clinicSlug}/login`);
          return;
        }
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "Failed to load chamber queue");
        }
        hasLoadedRef.current = true;
        setData(json as DoctorQueueResponse);
        setErrorMsg(null);
        if (showSpinner) {
          setJustSynced(true);
          showToast("Queue synchronized");
          setTimeout(() => setJustSynced(false), 2000);
        }
      } catch (err) {
        if (showSpinner || !hasLoadedRef.current) {
          setErrorMsg(
            err instanceof Error ? err.message : "Failed to load queue",
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [clinicSlug, router, showToast],
  );

  useEffect(() => {
    const disableSse = process.env.NEXT_PUBLIC_DISABLE_SSE === "true";
    void Promise.resolve().then(() => fetchQueue(false));
    const interval = setInterval(() => {
      void fetchQueue(false);
    }, disableSse ? 5_000 : streamStatus === "live" ? 30_000 : 5000);
    const onFocus = () => void fetchQueue(false);
    window.addEventListener("focus", onFocus);

    let es: EventSource | null = null;
    if (!disableSse) {
      try {
        es = new EventSource(`/api/c/${clinicSlug}/stream`);
        es.onopen = () => {
          setStreamStatus("live");
        };
        es.addEventListener("queue", (e) => {
          setStreamStatus("live");
          try {
            const ev = JSON.parse((e as MessageEvent).data) as {
              type?: string;
            };
            if (ev.type === "QUEUE_UPDATED" || ev.type === "ANNOUNCEMENT") {
              void fetchQueue(false);
            }
          } catch {
            // ignore
          }
        });
        es.onerror = () => {
          setStreamStatus("reconnecting");
        };
      } catch {
        // ignore if SSE unavailable
      }
    }

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      if (es) es.close();
    };
  }, [clinicSlug, fetchQueue]);

  const currentRoomNumber = data?.doctor.roomNumber ?? initialDoctor.roomNumber;
  const clinicTimezone = data?.clinic.timezone ?? "Asia/Kolkata";

  const handleCallNext = useCallback(async () => {
    if (busyAction) return;
    setBusyAction("CALL_NEXT");
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/c/${clinicSlug}/doctor/call-next`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (res.status === 401 || res.status === 403) {
        router.push(`/c/${clinicSlug}/login`);
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || "Could not call next patient");
      }
      const calledCode = json?.calledToken?.tokenCode;
      if (json?.doubleClickGuarded) {
        showToast(
          calledCode
            ? `${calledCode} was just called`
            : "Double-click prevented",
        );
      } else {
        showToast(
          calledCode
            ? `Called ${calledCode} to ${currentRoomNumber}`
            : "No waiting patients in queue",
        );
      }
      await fetchQueue(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to call next patient",
      );
    } finally {
      setBusyAction(null);
    }
  }, [
    busyAction,
    clinicSlug,
    currentRoomNumber,
    fetchQueue,
    router,
    showToast,
  ]);

  const handleTokenAction = useCallback(
    async (tokenId: string, action: DoctorTokenAction, label?: string) => {
      if (busyAction) return;
      setBusyAction(`${action}:${tokenId}`);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/c/${clinicSlug}/doctor/tokens/${tokenId}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
          },
        );
        if (res.status === 401 || res.status === 403) {
          router.push(`/c/${clinicSlug}/login`);
          return;
        }
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `Failed action: ${action}`);
        }
        if (label) showToast(label);
        await fetchQueue(false);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : `Failed action: ${action}`,
        );
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, clinicSlug, fetchQueue, router, showToast],
  );

  const handleAvailabilityChange = useCallback(
    async (availability: DoctorAvailability) => {
      if (busyAction) return;
      setBusyAction(`AVAIL:${availability}`);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/c/${clinicSlug}/doctor/availability`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ availability }),
        });
        if (res.status === 401 || res.status === 403) {
          router.push(`/c/${clinicSlug}/login`);
          return;
        }
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || "Failed to update availability");
        }
        showToast(
          availability === "AVAILABLE"
            ? "Status set to Available"
            : availability === "ON_BREAK"
              ? "Status set to On break"
              : "Status set to Offline",
        );
        await fetchQueue(false);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Failed to update status",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, clinicSlug, fetchQueue, router, showToast],
  );

  const waitingTokens = data?.waitingTokens ?? [];
  const canCallNext = waitingTokens.length > 0 && !busyAction;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(tag) ||
          target.isContentEditable ||
          target.getAttribute("role") === "button"
        ) {
          return;
        }
      }
      if (!canCallNext) return;
      e.preventDefault();
      void handleCallNext();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canCallNext, handleCallNext]);

  const doctor = data?.doctor ?? {
    ...initialDoctor,
    avgConsultMins: 8,
  };
  const currentToken = data?.currentToken ?? null;
  const holdTokens = data?.holdTokens ?? [];
  const skippedTokens = data?.skippedTokens ?? [];
  const recentCompleted = data?.recentCompletedTokens ?? [];
  const lastUndoable = data?.lastUndoableToken ?? null;
  const holdAndSkipped: QueueTokenDto[] = [...holdTokens, ...skippedTokens];

  return (
    <ClinicShell
      clinicSlug={clinicSlug}
      clinicName={data?.clinic.name ?? clinicName}
      userName={userName}
      userRole="DOCTOR"
      activeSection="doctor"
      isQueueOpen={data?.clinic.isQueueOpen}
      streamStatus={streamStatus}
      rightSlot={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void fetchQueue(true)}
          disabled={loading}
          className="cursor-pointer gap-1.5"
          title="Refresh queue"
          aria-label="Refresh queue"
        >
          {justSynced && !loading ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin text-accent-clinical" : ""}`}
            />
          )}
          <span className="hidden sm:inline">
            {loading ? "Syncing..." : justSynced ? "Synced" : "Refresh"}
          </span>
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Chamber Header Strip */}
        <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
          <CardContent className="px-5 py-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-lg font-semibold tracking-tight text-[#0f172a]">
                    {doctor.displayName}
                  </h1>
                  <DoctorAvailabilityBadge availability={doctor.availability} />
                  <Badge
                    variant="secondary"
                    className="rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
                  >
                    {doctor.roomNumber}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="rounded-md border-slate-200 px-2.5 py-0.5 text-xs font-medium text-slate-600"
                  >
                    Prefix{" "}
                    <span className="font-mono tabular-nums font-semibold text-[#0f172a]">
                      {doctor.tokenPrefix}
                    </span>
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="font-medium text-slate-700">
                    {doctor.specialty}
                  </span>
                  {data?.queueDate && (
                    <span className="tabular-nums text-slate-500">
                      {data.queueDate}
                    </span>
                  )}
                  <span className="tabular-nums">
                    Waiting{" "}
                    <strong className="font-semibold text-[#0f172a]">
                      {waitingTokens.length}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    On hold{" "}
                    <strong className="font-semibold text-[#0f172a]">
                      {holdTokens.length}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    Skipped{" "}
                    <strong className="font-semibold text-[#0f172a]">
                      {skippedTokens.length}
                    </strong>
                  </span>
                  <span className="tabular-nums">
                    Completed{" "}
                    <strong className="font-semibold text-[#0f172a]">
                      {recentCompleted.length}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                {/* Availability Segmented Toggle */}
                <div
                  className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
                  role="group"
                  aria-label="Doctor availability status"
                >
                  {AVAILABILITY_OPTIONS.map((opt) => {
                    const active = doctor.availability === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handleAvailabilityChange(opt.value)}
                        className={`inline-flex h-9 flex-1 sm:flex-initial items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-medium transition cursor-pointer disabled:opacity-60 ${
                          active
                            ? "bg-white text-[#0f172a] ring-1 ring-slate-200"
                            : "text-slate-600 hover:text-[#0f172a]"
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${opt.dotClass}`} />
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Primary CTA */}
                <Button
                  type="button"
                  disabled={!canCallNext}
                  onClick={() => void handleCallNext()}
                  className="h-10 cursor-pointer gap-2 rounded-lg bg-[#0e7490] px-5 text-sm font-semibold text-white hover:bg-[#0c637b] disabled:bg-slate-200 disabled:text-slate-500"
                >
                  <span className="tabular-nums">
                    {busyAction === "CALL_NEXT" ? (
                      "Calling next..."
                    ) : waitingTokens.length > 0 ? (
                      <>
                        Call next patient (
                        <span className="font-mono">
                          {waitingTokens[0].tokenCode}
                        </span>
                        )
                      </>
                    ) : (
                      "No waiting patients"
                    )}
                  </span>
                  {waitingTokens.length > 0 && (
                    <kbd className="hidden rounded bg-[#0f172a]/25 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white sm:inline-block">
                      Space
                    </kbd>
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Feedback Banners */}
        {errorMsg && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs sm:text-sm text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {toastMsg && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs sm:text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#047857]" />
            <span>{toastMsg}</span>
          </div>
        )}

        {lastUndoable && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <Undo2 className="h-4 w-4 shrink-0 text-slate-400" />
              <span>Last action:</span>
              <strong className="font-mono tabular-nums text-[#0f172a]">
                {lastUndoable.tokenCode}
              </strong>
              <span className="font-medium text-slate-800">
                {lastUndoable.patient.fullName}
              </span>
              <TokenStatusBadge status={lastUndoable.status} />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={Boolean(busyAction)}
              onClick={() =>
                void handleTokenAction(
                  lastUndoable.id,
                  "UNDO",
                  `Undid last action for ${lastUndoable.tokenCode}`,
                )
              }
              className="h-8 cursor-pointer gap-1.5 border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Undo last action
            </Button>
          </div>
        )}

        {/* Main Workstation Grid */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left 7 cols: Active Consultation + On Hold / Skipped */}
          <div className="space-y-4 lg:col-span-7">
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-200 px-5 py-3">
                <CardTitle className="text-sm font-semibold text-[#0f172a]">
                  Active consultation
                </CardTitle>
                {currentToken && <TokenStatusBadge status={currentToken.status} />}
              </CardHeader>

              <CardContent className="p-5">
                {loading && !data ? (
                  <div className="rounded-lg border border-dashed border-slate-200 py-12 text-center text-sm text-slate-500">
                    Loading chamber queue...
                  </div>
                ) : currentToken ? (
                  <div className="space-y-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-4">
                        <div className="flex h-20 w-24 shrink-0 flex-col items-center justify-center rounded-lg bg-[#0f172a] text-white">
                          <span className="text-[11px] font-medium text-slate-300">
                            Token
                          </span>
                          <span className="font-mono tabular-nums text-3xl font-bold tracking-tight">
                            {currentToken.tokenCode}
                          </span>
                        </div>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-lg font-semibold text-[#0f172a]">
                              {currentToken.patient.fullName}
                            </h3>
                            {currentToken.priority === "URGENT" && (
                              <Badge
                                variant="destructive"
                                className="rounded text-[11px] font-semibold"
                              >
                                Urgent
                              </Badge>
                            )}
                            {currentToken.recallCount > 0 && (
                              <Badge
                                variant="secondary"
                                className="rounded bg-slate-100 tabular-nums text-[11px] font-medium text-slate-700"
                              >
                                Recalled {currentToken.recallCount}x
                              </Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span>
                              {formatAgeGender(
                                currentToken.patient.age,
                                currentToken.patient.gender,
                              )}
                            </span>
                            <span className="font-medium text-slate-700">
                              {VISIT_TYPE_LABELS[currentToken.visitType] ??
                                currentToken.visitType}
                            </span>
                            <span className="tabular-nums text-slate-500">
                              {currentToken.patient.uhid}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-4 pt-0.5 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Phone className="h-3.5 w-3.5 text-slate-400" />
                              {currentToken.patient.phone}
                            </span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3.5 w-3.5 text-slate-400" />
                              Issued{" "}
                              <strong
                                suppressHydrationWarning
                                title={formatClinicDateTime(
                                  currentToken.createdAt,
                                  clinicTimezone,
                                  true,
                                )}
                                className="font-semibold text-[#0f172a]"
                              >
                                {formatClinicTime(
                                  currentToken.createdAt,
                                  clinicTimezone,
                                  true,
                                )}
                              </strong>
                            </span>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              Wait{" "}
                              <strong className="font-semibold text-[#0f172a]">
                                {formatMinutesAgo(currentToken.createdAt, nowMs)}
                              </strong>
                            </span>
                            {currentToken.calledAt && (
                              <span className="tabular-nums">
                                In room{" "}
                                <strong className="font-semibold text-[#0f172a]">
                                  {formatMinutesAgo(currentToken.calledAt, nowMs)}
                                </strong>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {currentToken.notes && (
                      <div className="rounded-lg border border-slate-200 bg-[#f8fafc] px-3.5 py-2 text-xs text-slate-700">
                        <span className="font-semibold text-[#0f172a]">Note: </span>
                        {currentToken.notes}
                      </div>
                    )}

                    <Separator />

                    {/* Consultation Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void handleTokenAction(
                            currentToken.id,
                            "COMPLETE",
                            `Completed ${currentToken.tokenCode}`,
                          )
                        }
                        className="h-10 cursor-pointer gap-2 rounded-lg bg-[#0f172a] px-4 text-sm font-semibold text-white hover:bg-slate-800"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Complete visit
                      </Button>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void handleTokenAction(
                              currentToken.id,
                              "RECALL",
                              `Recalled ${currentToken.tokenCode} on TV display`,
                            )
                          }
                          className="h-9 cursor-pointer gap-1.5 border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <BellRing className="h-3.5 w-3.5 text-[#0e7490]" />
                          Recall
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void handleTokenAction(
                              currentToken.id,
                              "HOLD",
                              `Placed ${currentToken.tokenCode} on hold for test`,
                            )
                          }
                          className="h-9 cursor-pointer gap-1.5 border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <PauseCircle className="h-3.5 w-3.5 text-slate-500" />
                          Hold for test
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void handleTokenAction(
                              currentToken.id,
                              "SKIP",
                              `Skipped ${currentToken.tokenCode}`,
                            )
                          }
                          className="h-9 cursor-pointer gap-1.5 border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <SkipForward className="h-3.5 w-3.5 text-slate-500" />
                          Skip
                        </Button>

                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          disabled={Boolean(busyAction)}
                          onClick={() =>
                            void handleTokenAction(
                              currentToken.id,
                              "NO_SHOW",
                              `Marked ${currentToken.tokenCode} as No-show`,
                            )
                          }
                          className="h-9 cursor-pointer gap-1.5 border border-rose-200 px-3 text-xs font-medium"
                        >
                          <UserX className="h-3.5 w-3.5" />
                          No-show
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[#f8fafc] px-6 py-12 text-center">
                    <Stethoscope className="mb-2 h-7 w-7 text-slate-400" />
                    <p className="text-sm font-medium text-slate-700">
                      Chamber ready for next patient
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {waitingTokens.length > 0
                        ? `Select Call next patient (or press Space) to call ${waitingTokens[0].tokenCode}.`
                        : "Waiting patients assigned to this chamber appear in the queue list."}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* On-Hold & Skipped Patients */}
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-200 px-5 py-3">
                <CardTitle className="text-sm font-semibold text-[#0f172a]">
                  On hold &amp; skipped
                </CardTitle>
                <span className="tabular-nums text-xs font-semibold text-slate-600">
                  {holdAndSkipped.length}
                </span>
              </CardHeader>

              {holdAndSkipped.length === 0 ? (
                <CardContent className="px-5 py-6 text-center text-xs text-slate-500">
                  No patients currently on hold or skipped.
                </CardContent>
              ) : (
                <div className="divide-y divide-slate-200">
                  {holdAndSkipped.map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="inline-flex min-w-[56px] justify-center rounded bg-slate-100 px-2 py-1 font-mono tabular-nums text-xs font-bold text-[#0f172a]">
                          {t.tokenCode}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium text-[#0f172a]">
                              {t.patient.fullName}
                            </span>
                            <TokenStatusBadge status={t.status} />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                            <span>
                              {formatAgeGender(t.patient.age, t.patient.gender)}
                            </span>
                            <span>{VISIT_TYPE_LABELS[t.visitType]}</span>
                            <span
                              suppressHydrationWarning
                              title={formatClinicDateTime(
                                t.createdAt,
                                clinicTimezone,
                                true,
                              )}
                              className="tabular-nums"
                            >
                              Issued {formatClinicTime(t.createdAt, clinicTimezone)} ·{" "}
                              {formatMinutesAgo(t.createdAt, nowMs)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(busyAction)}
                        onClick={() =>
                          void handleTokenAction(
                            t.id,
                            "REQUEUE",
                            `Requeued ${t.tokenCode} back to waiting queue`,
                          )
                        }
                        className="h-8 cursor-pointer gap-1.5 border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                        Requeue
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Right 5 cols: Waiting Queue Table + Recently Completed */}
          <div className="space-y-4 lg:col-span-5">
            <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-200 px-5 py-3">
                <CardTitle className="text-sm font-semibold text-[#0f172a]">
                  Waiting queue
                </CardTitle>
                <span className="tabular-nums text-xs font-semibold text-slate-600">
                  {waitingTokens.length} waiting
                </span>
              </CardHeader>

              {waitingTokens.length === 0 ? (
                <CardContent className="px-5 py-10 text-center text-xs text-slate-500">
                  No patients waiting in your queue right now.
                </CardContent>
              ) : (
                <Table className="text-xs">
                  <TableHeader className="bg-slate-50/80">
                    <TableRow className="border-slate-200 hover:bg-transparent">
                      <TableHead className="h-9 px-4 text-xs font-semibold text-slate-600">
                        Token
                      </TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold text-slate-600">
                        Patient
                      </TableHead>
                      <TableHead className="h-9 px-3 text-xs font-semibold text-slate-600">
                        Source
                      </TableHead>
                      <TableHead className="h-9 px-4 text-right text-xs font-semibold text-slate-600">
                        Wait
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {waitingTokens.map((t, idx) => (
                      <TableRow
                        key={t.id}
                        className={
                          idx === 0
                            ? "border-slate-200 bg-cyan-50/50 hover:bg-cyan-50/70"
                            : "border-slate-200 bg-white hover:bg-slate-50/70"
                        }
                      >
                        <TableCell className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded px-2 py-0.5 font-mono tabular-nums text-xs font-bold ${
                              idx === 0
                                ? "bg-[#0e7490] text-white"
                                : "bg-slate-100 text-[#0f172a]"
                            }`}
                          >
                            {t.tokenCode}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-normal px-3 py-3 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-[#0f172a]">
                              {t.patient.fullName}
                            </span>
                            {t.priority === "URGENT" && (
                              <Badge
                                variant="destructive"
                                className="h-4 rounded px-1.5 text-[10px] font-semibold"
                              >
                                Urgent
                              </Badge>
                            )}
                            {idx === 0 && (
                              <Badge
                                variant="outline"
                                className="h-4 rounded border-cyan-300 bg-cyan-50 px-1.5 text-[10px] font-semibold text-[#0e7490]"
                              >
                                Next
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500">
                            <span>
                              {formatAgeGender(t.patient.age, t.patient.gender)}
                            </span>
                            <span>{VISIT_TYPE_LABELS[t.visitType]}</span>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3 text-slate-600">
                          {t.source === "QR_SELF" ? "QR" : "Desk"}
                        </TableCell>
                        <TableCell className="px-4 py-3 text-right tabular-nums">
                          <div className="font-medium text-slate-700">
                            {formatMinutesAgo(t.createdAt, nowMs)}
                          </div>
                          <div
                            suppressHydrationWarning
                            title={formatClinicDateTime(
                              t.createdAt,
                              clinicTimezone,
                              true,
                            )}
                            className="text-[11px] text-slate-400"
                          >
                            {formatClinicTime(t.createdAt, clinicTimezone)}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>

            {recentCompleted.length > 0 && (
              <Card className="gap-0 rounded-lg border border-slate-200 bg-white py-0 ring-0">
                <CardHeader className="flex flex-row items-center justify-between border-b border-slate-200 px-5 py-3">
                  <CardTitle className="text-sm font-semibold text-[#0f172a]">
                    Recently completed
                  </CardTitle>
                  <span className="tabular-nums text-xs font-semibold text-slate-600">
                    {recentCompleted.length}
                  </span>
                </CardHeader>
                <div className="divide-y divide-slate-200">
                  {recentCompleted.slice(0, 6).map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 px-5 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="shrink-0 font-mono tabular-nums font-semibold text-[#0f172a]">
                          {t.tokenCode}
                        </span>
                        <span className="truncate font-medium text-slate-800">
                          {t.patient.fullName}
                        </span>
                      </div>
                      <TokenStatusBadge status={t.status} />
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </ClinicShell>
  );
}
