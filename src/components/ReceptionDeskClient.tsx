"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Phone,
  Plus,
  Power,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
  X,
  Zap,
} from "lucide-react";
import { ClinicShell } from "@/components/ClinicShell";
import { ThermalTokenModal } from "@/components/ThermalTokenModal";
import {
  formatClinicDateTime,
  formatClinicTime,
  getClinicQueueDate,
} from "@/lib/db/date";
import {
  DoctorAvailabilityBadge,
  TokenStatusBadge,
} from "@/components/TokenStatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  PatientDto,
  QueueTokenDto,
  ReceptionQueueResponse,
  ReceptionTokenAction,
  TokenPriority,
  UserRole,
  VisitType,
} from "@/types/qms";

interface ReceptionDeskClientProps {
  clinicSlug: string;
  sessionUser: {
    userId: string;
    name: string;
    role: UserRole;
  };
  initialQueue: ReceptionQueueResponse;
}

type StatusFilter = "ACTIVE" | "HOLD_SKIPPED" | "COMPLETED" | "ALL";

const GENDER_ITEMS: Record<string, string> = {
  UNSPECIFIED: "Not specified",
  Male: "Male",
  Female: "Female",
  Other: "Other",
};

const VISIT_TYPE_ITEMS: Record<VisitType, string> = {
  WALK_IN: "Walk-in",
  APPOINTMENT: "Appointment",
  FOLLOW_UP: "Follow-up",
};

function formatElapsedMins(iso: string | null): string {
  if (!iso) return "—";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.round(diffMs / 60_000));
  return `${mins}m`;
}

export function ReceptionDeskClient({
  clinicSlug,
  sessionUser,
  initialQueue,
}: ReceptionDeskClientProps) {
  const [queue, setQueue] = useState<ReceptionQueueResponse>(initialQueue);
  const [streamStatus, setStreamStatus] = useState<
    "connecting" | "live" | "reconnecting"
  >("connecting");

  const phoneInputRef = useRef<HTMLInputElement>(null);
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState("");
  const [matchingPatients, setMatchingPatients] = useState<PatientDto[]>([]);
  const [searchingPhone, setSearchingPhone] = useState(false);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(
    null,
  );
  const [isNewPatientMode, setIsNewPatientMode] = useState(false);
  const [fullName, setFullName] = useState("");
  const [age, setAge] = useState("");
  const [gender, setGender] = useState("");
  const [doctorId, setDoctorId] = useState<string>(() => {
    const firstAvail = initialQueue.doctors.find(
      (d) => d.isActive && d.availability === "AVAILABLE",
    );
    return firstAvail?.id || initialQueue.doctors[0]?.id || "";
  });
  const [visitType, setVisitType] = useState<VisitType>("WALK_IN");
  const [priority, setPriority] = useState<TokenPriority>("NORMAL");
  const [notes, setNotes] = useState("");
  const [issuing, setIssuing] = useState(false);

  const [issuedBanner, setIssuedBanner] = useState<{
    token: QueueTokenDto;
    headline: string;
  } | null>(null);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [selectedDoctorFilter, setSelectedDoctorFilter] =
    useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ACTIVE");
  const [searchQuery, setSearchQuery] = useState("");
  const [transferTokenId, setTransferTokenId] = useState<string | null>(null);
  const [transferTargetDocId, setTransferTargetDocId] = useState<string>("");
  const [busyTokenId, setBusyTokenId] = useState<string | null>(null);
  const [dayBusy, setDayBusy] = useState(false);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [justSynced, setJustSynced] = useState(false);
  const [printSlipState, setPrintSlipState] = useState<{
    token: QueueTokenDto;
    autoPrint: boolean;
  } | null>(null);
  const printOnIssueRef = useRef(false);
  const queueDateRef = useRef(initialQueue.queueDate);
  const timezoneRef = useRef(initialQueue.clinic.timezone);

  function notify(type: "success" | "error", text: string) {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }

  async function copyLink(key: string, path: string) {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "";
    try {
      await navigator.clipboard.writeText(`${origin}${path}`);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      notify("error", "Could not copy link.");
    }
  }

  const refreshQueue = useCallback(
    async (manual = false) => {
      if (manual) {
        setRefreshing(true);
        setJustSynced(false);
      }
      try {
        const fetchPromise = fetch(`/api/c/${clinicSlug}/reception/queue`, {
          cache: "no-store",
        });
        const [res] = manual
          ? await Promise.all([
              fetchPromise,
              new Promise((resolve) => setTimeout(resolve, 350)),
            ])
          : [await fetchPromise];
        if (!res.ok) {
          if (manual) notify("error", "Could not refresh queue.");
          return;
        }
        const data = (await res.json()) as ReceptionQueueResponse;
        if (data.queueDate !== queueDateRef.current) {
          queueDateRef.current = data.queueDate;
          setIssuedBanner(null);
        }
        timezoneRef.current = data.clinic.timezone;
        setQueue(data);
        if (manual) {
          setJustSynced(true);
          notify("success", "Queue synchronized.");
          setTimeout(() => setJustSynced(false), 2000);
        }
      } catch {
        if (manual) notify("error", "Network error refreshing queue.");
      } finally {
        if (manual) setRefreshing(false);
      }
    },
    [clinicSlug],
  );

  useEffect(() => {
    const disableSse = process.env.NEXT_PUBLIC_DISABLE_SSE === "true";
    let es: EventSource | null = null;
    if (!disableSse) {
      es = new EventSource(`/api/c/${clinicSlug}/stream`);
      es.onopen = () => setStreamStatus("live");
      es.addEventListener("queue", (evt) => {
        setStreamStatus("live");
        try {
          const parsed = JSON.parse((evt as MessageEvent).data);
          if (
            parsed?.type === "QUEUE_UPDATED" ||
            parsed?.type === "ANNOUNCEMENT"
          ) {
            void refreshQueue();
          }
        } catch {
          void refreshQueue();
        }
      });
      es.onerror = () => {
        setStreamStatus("reconnecting");
      };
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void refreshQueue();
      }
    };
    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    const interval = setInterval(() => {
      const currentClinicDate = getClinicQueueDate(timezoneRef.current);
      if (currentClinicDate !== queueDateRef.current) {
        void refreshQueue();
        return;
      }
      void refreshQueue();
    }, disableSse ? 6_000 : 15_000);

    return () => {
      es?.close();
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      clearInterval(interval);
    };
  }, [clinicSlug, refreshQueue]);

  useEffect(() => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 3) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchingPhone(true);
      try {
        const res = await fetch(
          `/api/c/${clinicSlug}/reception/patients?phone=${encodeURIComponent(phone.trim())}`,
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled) {
          setMatchingPatients(data.patients || []);
        }
      } finally {
        if (!cancelled) setSearchingPhone(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clinicSlug, phone]);

  function selectExistingPatient(p: PatientDto) {
    setSelectedPatientId(p.id);
    setIsNewPatientMode(false);
    setFullName(p.fullName);
    setPhone(p.phone);
    setAge(p.age !== null ? String(p.age) : "");
    setGender(p.gender || "");
  }

  function startNewPatientWithPhone() {
    setSelectedPatientId(null);
    setIsNewPatientMode(true);
    setFullName("");
    setAge("");
    setGender("");
    setTimeout(() => fullNameInputRef.current?.focus(), 20);
  }

  function resetCheckInForm(focusPhone = true) {
    setPhone("");
    setMatchingPatients([]);
    setSelectedPatientId(null);
    setIsNewPatientMode(false);
    setFullName("");
    setAge("");
    setGender("");
    setVisitType("WALK_IN");
    setPriority("NORMAL");
    setNotes("");
    if (focusPhone) {
      setTimeout(() => phoneInputRef.current?.focus(), 20);
    }
  }

  async function handleIssueToken(e: React.FormEvent) {
    e.preventDefault();
    if (!doctorId) {
      notify("error", "Please select a doctor.");
      return;
    }
    if (!selectedPatientId && (!phone.trim() || !fullName.trim())) {
      notify("error", "Enter phone number and patient name.");
      return;
    }

    setIssuing(true);
    try {
      const res = await fetch(`/api/c/${clinicSlug}/reception/tokens`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doctorId,
          patientId: selectedPatientId || undefined,
          fullName: fullName.trim() || undefined,
          phone: phone.trim() || undefined,
          age: age.trim() ? Number(age) : null,
          gender: gender.trim() || null,
          visitType,
          priority,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to issue token.");
        return;
      }
      const issued = data.token as QueueTokenDto;
      setIssuedBanner({
        token: issued,
        headline: "Token issued",
      });
      if (printOnIssueRef.current) {
        printOnIssueRef.current = false;
        setPrintSlipState({ token: issued, autoPrint: true });
      }
      resetCheckInForm(false);
      setIntakeOpen(false);
      await refreshQueue();
    } catch {
      notify("error", "Network error issuing token.");
    } finally {
      setIssuing(false);
    }
  }

  async function handleTokenAction(
    tokenId: string,
    action: ReceptionTokenAction,
    extra?: { targetDoctorId?: string; note?: string },
  ) {
    setBusyTokenId(tokenId);
    try {
      const res = await fetch(
        `/api/c/${clinicSlug}/reception/tokens/${tokenId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...extra }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || `Action ${action} failed.`);
        return;
      }

      if (action === "TRANSFER" && data.transferredTo) {
        setIssuedBanner({
          token: data.transferredTo as QueueTokenDto,
          headline: `Transferred ${data.token.tokenCode} to ${data.transferredTo.tokenCode}`,
        });
        setTransferTokenId(null);
      } else {
        notify(
          "success",
          `${data.token.tokenCode}: ${action.replace("_", " ").toLowerCase()} applied.`,
        );
      }
      await refreshQueue();
    } catch {
      notify("error", "Network error updating token.");
    } finally {
      setBusyTokenId(null);
    }
  }

  async function handleDayAction(action: "OPEN" | "CLOSE_QUEUE" | "CLOSE_DAY") {
    if (
      action === "CLOSE_DAY" &&
      !window.confirm(
        "Close Day (EOD)? This closes the queue and marks all remaining waiting, on-hold, skipped, and pending tokens as Expired EOD.",
      )
    ) {
      return;
    }
    setDayBusy(true);
    try {
      const res = await fetch(`/api/c/${clinicSlug}/reception/day`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to update clinic day state.");
        return;
      }
      if (action === "CLOSE_DAY") {
        notify(
          "success",
          `Day closed. ${data.expiredCount ?? 0} remaining token(s) expired.`,
        );
      } else {
        notify(
          "success",
          data.isQueueOpen ? "Queue is now open." : "Queue is now closed.",
        );
      }
      await refreshQueue();
    } catch {
      notify("error", "Network error updating queue status.");
    } finally {
      setDayBusy(false);
    }
  }

  const filteredTokens = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queue.tokens.filter((t) => {
      if (t.status === "PENDING_APPROVAL") return false;
      if (
        selectedDoctorFilter !== "ALL" &&
        t.doctorId !== selectedDoctorFilter
      ) {
        return false;
      }
      if (statusFilter === "ACTIVE") {
        if (
          !["WAITING", "IN_CONSULTATION", "ON_HOLD", "SKIPPED"].includes(
            t.status,
          )
        ) {
          return false;
        }
      } else if (statusFilter === "HOLD_SKIPPED") {
        if (!["ON_HOLD", "SKIPPED", "NO_SHOW"].includes(t.status)) return false;
      } else if (statusFilter === "COMPLETED") {
        if (
          !["COMPLETED", "TRANSFERRED", "CANCELLED", "EXPIRED_EOD"].includes(
            t.status,
          )
        ) {
          return false;
        }
      }
      if (q) {
        const hay =
          `${t.tokenCode} ${t.patient.fullName} ${t.patient.phone} ${t.patient.uhid}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [queue.tokens, selectedDoctorFilter, statusFilter, searchQuery]);

  const activeDoctors = queue.doctors.filter((d) => d.isActive);

  const metrics = useMemo(() => {
    const valid = queue.tokens.filter(
      (t) =>
        !["CANCELLED", "EXPIRED_EOD", "TRANSFERRED"].includes(t.status),
    );
    const deskCount = valid.filter((t) => t.source === "RECEPTION").length;
    const waiting = valid.filter((t) => t.status === "WAITING");
    const urgentWaiting = waiting.filter((t) => t.priority === "URGENT").length;
    const inRoom = valid.filter((t) => t.status === "IN_CONSULTATION").length;
    const completed = valid.filter((t) => t.status === "COMPLETED").length;

    const waitMins = valid
      .filter((t) => t.calledAt)
      .map((t) =>
        Math.max(
          0,
          Math.round(
            (new Date(t.calledAt!).getTime() - new Date(t.createdAt).getTime()) /
              60_000,
          ),
        ),
      );
    const avgWait =
      waitMins.length > 0
        ? Math.round(waitMins.reduce((a, b) => a + b, 0) / waitMins.length)
        : null;

    return {
      total: valid.length,
      deskCount,
      waitingCount: waiting.length,
      urgentWaiting,
      inRoom,
      completed,
      avgWait,
    };
  }, [queue.tokens]);

  const transferDoctorItems = useMemo(() => {
    const map: Record<string, string> = {};
    for (const d of activeDoctors) {
      map[d.id] = `${d.tokenPrefix} — ${d.displayName} (${d.roomNumber}, ${d.waitingCount} waiting)`;
    }
    return map;
  }, [activeDoctors]);

  return (
    <ClinicShell
      clinicSlug={clinicSlug}
      clinicName={queue.clinic.name}
      userName={sessionUser.name}
      userRole={sessionUser.role}
      activeSection="reception"
      defaultDisplayKey={queue.defaultDisplayKey}
      isQueueOpen={queue.clinic.isQueueOpen}
      streamStatus={streamStatus}
      rightSlot={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={refreshing}
          onClick={() => void refreshQueue(true)}
          title="Refresh queue"
          aria-label="Refresh queue"
        >
          {justSynced && !refreshing ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin text-accent-clinical" : ""}`}
            />
          )}
          <span className="hidden sm:inline">
            {refreshing ? "Syncing..." : justSynced ? "Synced" : "Refresh"}
          </span>
        </Button>
      }
    >
      <div className="no-print space-y-4">
        {toast && (
          <div
            role="status"
            className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
              toast.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Day Control Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-base font-semibold tracking-tight text-foreground">
                  Reception queue overview
                </h1>
                <Badge
                  variant="outline"
                  className={`rounded-md text-[11px] font-medium ${
                    queue.clinic.isQueueOpen
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {queue.clinic.isQueueOpen ? "Queue open" : "Queue paused"}
                </Badge>
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                <span>
                  Date{" "}
                  <span className="font-medium tabular-nums text-foreground">
                    {queue.queueDate}
                  </span>
                </span>
                <span>Walk-in intake and multi-chamber routing</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!queue.clinic.isQueueOpen}
              onClick={() => {
                setIntakeOpen(true);
                setTimeout(() => phoneInputRef.current?.focus(), 60);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              New walk-in
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={dayBusy}
              onClick={() =>
                handleDayAction(
                  queue.clinic.isQueueOpen ? "CLOSE_QUEUE" : "OPEN",
                )
              }
            >
              <Power className="h-3.5 w-3.5 text-muted-foreground" />
              {queue.clinic.isQueueOpen ? "Pause queue" : "Open queue"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={dayBusy}
              onClick={() => handleDayAction("CLOSE_DAY")}
              className="text-destructive hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800"
            >
              Close day (EOD)
            </Button>
          </div>
        </div>

        {/* 4-Column Operational KPI Strip */}
        <Card className="border border-border bg-card py-0 ring-0 shadow-none">
          <CardContent className="p-0">
            <div className="grid grid-cols-2 divide-y divide-border lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="px-5 py-3.5">
                <div className="text-xs font-medium text-muted-foreground">
                  Total tokens today
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                  {metrics.total}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  {metrics.deskCount} issued today ({queue.queueDate})
                </div>
              </div>

              <div className="px-5 py-3.5">
                <div className="text-xs font-medium text-muted-foreground">
                  Waiting now
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                  {metrics.waitingCount}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  {metrics.urgentWaiting > 0
                    ? `${metrics.urgentWaiting} urgent priority`
                    : `${activeDoctors.length} active chambers`}
                </div>
              </div>

              <div className="px-5 py-3.5">
                <div className="text-xs font-medium text-muted-foreground">
                  In consultation
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-accent-clinical">
                  {metrics.inRoom}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  {metrics.inRoom} of {activeDoctors.length} rooms occupied
                </div>
              </div>

              <div className="px-5 py-3.5">
                <div className="text-xs font-medium text-muted-foreground">
                  Completed visits
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                  {metrics.completed}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                  {metrics.avgWait !== null
                    ? `Avg wait ${metrics.avgWait} min`
                    : "Avg wait —"}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Instant Paperless Token Confirmation Banner */}
        {issuedBanner && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-cyan-200 bg-cyan-50/70 px-5 py-3.5">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 min-w-14 items-center justify-center rounded-md bg-primary px-3 font-mono text-xl font-bold tabular-nums text-primary-foreground">
                {issuedBanner.token.tokenCode}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent-clinical">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {issuedBanner.headline}
                  </span>
                  <span
                    suppressHydrationWarning
                    title={formatClinicDateTime(
                      issuedBanner.token.createdAt,
                      queue.clinic.timezone,
                      true,
                    )}
                    className="font-mono text-[11px] tabular-nums text-muted-foreground"
                  >
                    Issued{" "}
                    {formatClinicTime(
                      issuedBanner.token.createdAt,
                      queue.clinic.timezone,
                      true,
                    )}
                  </span>
                  {issuedBanner.token.priority === "URGENT" && (
                    <Badge
                      variant="destructive"
                      className="rounded-md text-[11px]"
                    >
                      Urgent
                    </Badge>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-sm font-semibold text-foreground">
                  <span>{issuedBanner.token.patient.fullName}</span>
                  <span className="text-xs font-normal tabular-nums text-muted-foreground">
                    {issuedBanner.token.patient.uhid}
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {issuedBanner.token.doctor.displayName} (
                  {issuedBanner.token.doctor.roomNumber})
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  setPrintSlipState({
                    token: issuedBanner.token,
                    autoPrint: false,
                  })
                }
              >
                <Printer className="h-3.5 w-3.5" />
                Print slip
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  copyLink(
                    "banner-track",
                    `/track/${issuedBanner.token.trackSecret}`,
                  )
                }
                className="bg-card"
              >
                {copiedId === "banner-track" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === "banner-track" ? "Link copied" : "Copy link"}
              </Button>
              <Link
                href={`/track/${issuedBanner.token.trackSecret}`}
                target="_blank"
                className={buttonVariants({
                  variant: "outline",
                  size: "sm",
                  className: "bg-card",
                })}
              >
                Open tracker
                <ExternalLink className="h-3 w-3 text-muted-foreground" />
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setIssuedBanner(null)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {/* Pending QR Approvals */}
        {queue.pendingApprovals.length > 0 && (
          <Card className="border border-border bg-card py-0 ring-0 shadow-none">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border px-5 py-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600" />
                <CardTitle className="text-xs font-semibold text-foreground">
                  Pending QR approvals
                </CardTitle>
              </div>
              <Badge
                variant="outline"
                className="rounded-md bg-secondary text-xs font-semibold tabular-nums"
              >
                {queue.pendingApprovals.length}
              </Badge>
            </CardHeader>

            <CardContent className="p-4">
              {queue.pendingApprovals.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No pending QR check-in requests.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {queue.pendingApprovals.map((tok) => (
                    <div
                      key={tok.id}
                      className="rounded-md border border-border bg-secondary/40 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                            {tok.tokenCode}
                          </span>
                          <span className="truncate text-xs font-semibold text-foreground">
                            {tok.patient.fullName}
                          </span>
                        </div>
                        <TokenStatusBadge status={tok.status} />
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        <span className="tabular-nums">
                          {tok.patient.phone}
                        </span>
                        {" — "}
                        <span>
                          {tok.doctor.displayName} ({tok.doctor.roomNumber})
                        </span>
                      </p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyTokenId === tok.id}
                          onClick={() => handleTokenAction(tok.id, "APPROVE")}
                          className="flex-1"
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyTokenId === tok.id}
                          onClick={() => handleTokenAction(tok.id, "REJECT")}
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Full-Width Live Multi-Doctor Queue Workspace */}
        <div className="space-y-4">
            {/* Doctor Chamber Strip */}
            <div
              className={`grid gap-3 ${
                activeDoctors.length <= 1
                  ? "grid-cols-1"
                  : activeDoctors.length === 2
                    ? "grid-cols-1 sm:grid-cols-2"
                    : activeDoctors.length === 3
                      ? "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3"
                      : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
              }`}
            >
              {activeDoctors.map((doc) => {
                const isFiltered = selectedDoctorFilter === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() =>
                      setSelectedDoctorFilter((prev) =>
                        prev === doc.id ? "ALL" : doc.id,
                      )
                    }
                    className={`rounded-lg border p-3.5 text-left transition-colors ${
                      isFiltered
                        ? "border-accent-clinical bg-cyan-50/50"
                        : "border-border bg-card hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className="rounded-md bg-secondary font-mono text-xs font-bold text-foreground"
                        >
                          {doc.tokenPrefix}
                        </Badge>
                        <span className="text-xs font-medium text-muted-foreground">
                          {doc.roomNumber}
                        </span>
                      </div>
                      <DoctorAvailabilityBadge
                        availability={doc.availability}
                      />
                    </div>
                    <div className="mt-2 truncate text-sm font-semibold text-foreground">
                      {doc.displayName}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        Now serving{" "}
                        <strong className="font-mono tabular-nums text-foreground">
                          {doc.currentToken?.tokenCode || "—"}
                        </strong>
                      </span>
                      <span className="font-medium tabular-nums text-foreground">
                        {doc.waitingCount} waiting
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Filter & Search Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
              <Tabs
                value={statusFilter}
                onValueChange={(val) => {
                  if (val) setStatusFilter(val as StatusFilter);
                }}
              >
                <TabsList className="bg-secondary">
                  <TabsTrigger value="ACTIVE" className="px-3 text-xs">
                    Active
                  </TabsTrigger>
                  <TabsTrigger value="HOLD_SKIPPED" className="px-3 text-xs">
                    Hold / skipped
                  </TabsTrigger>
                  <TabsTrigger value="COMPLETED" className="px-3 text-xs">
                    Completed
                  </TabsTrigger>
                  <TabsTrigger value="ALL" className="px-3 text-xs">
                    All today
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                {selectedDoctorFilter !== "ALL" && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedDoctorFilter("ALL")}
                    className="border-cyan-200 bg-cyan-50 text-accent-clinical"
                  >
                    All doctors
                  </Button>
                )}
                <div className="relative min-w-48 flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search token, patient, phone..."
                    className="h-8 bg-secondary/50 pl-8 text-xs focus-visible:bg-card"
                  />
                </div>
              </div>
            </div>

            {/* Queue Table */}
            <Card className="border border-border bg-card py-0 ring-0 shadow-none">
              <CardContent className="p-0">
                <Table>
                  <TableHeader className="bg-secondary/50">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                        Token
                      </TableHead>
                      <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                        Patient
                      </TableHead>
                      <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                        Doctor &amp; room
                      </TableHead>
                      <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                        Source
                      </TableHead>
                      <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                        Issued
                      </TableHead>
                      <TableHead className="px-4 text-right text-xs font-medium text-muted-foreground">
                        Wait
                      </TableHead>
                      <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                        Status
                      </TableHead>
                      <TableHead className="px-4 text-right text-xs font-medium text-muted-foreground">
                        Actions
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {refreshing ? (
                      Array.from({ length: 4 }).map((_, idx) => (
                        <TableRow key={`sk-${idx}`}>
                          <TableCell className="px-4 py-3">
                            <Skeleton className="h-6 w-14 rounded-md" />
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <div className="space-y-1.5">
                              <Skeleton className="h-3.5 w-28" />
                              <Skeleton className="h-3 w-36" />
                            </div>
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <div className="space-y-1.5">
                              <Skeleton className="h-3.5 w-28" />
                              <Skeleton className="h-3 w-16" />
                            </div>
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <Skeleton className="h-3.5 w-14" />
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <Skeleton className="h-3.5 w-20" />
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <Skeleton className="ml-auto h-3.5 w-10" />
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <Skeleton className="h-6 w-20 rounded-md" />
                          </TableCell>
                          <TableCell className="px-4 py-3">
                            <Skeleton className="ml-auto h-6 w-28 rounded-md" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : filteredTokens.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={8}
                          className="px-6 py-12 text-center text-xs text-muted-foreground"
                        >
                          No tokens match the current filter.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredTokens.map((tok) => {
                        const isTransferring = transferTokenId === tok.id;
                        const canTransfer = [
                          "WAITING",
                          "IN_CONSULTATION",
                          "ON_HOLD",
                          "SKIPPED",
                        ].includes(tok.status);
                        const canBump = [
                          "WAITING",
                          "ON_HOLD",
                          "SKIPPED",
                        ].includes(tok.status);
                        const canRequeue = [
                          "ON_HOLD",
                          "SKIPPED",
                          "NO_SHOW",
                        ].includes(tok.status);
                        const canCancel = [
                          "WAITING",
                          "IN_CONSULTATION",
                          "ON_HOLD",
                          "SKIPPED",
                        ].includes(tok.status);
                        const canUndo = [
                          "COMPLETED",
                          "NO_SHOW",
                          "SKIPPED",
                          "CANCELLED",
                          "ON_HOLD",
                          "IN_CONSULTATION",
                        ].includes(tok.status);

                        return (
                          <React.Fragment key={tok.id}>
                            <TableRow>
                              <TableCell className="px-4 py-3">
                                <div className="flex items-center gap-1.5">
                                  <Badge
                                    variant="outline"
                                    className="rounded-md bg-secondary font-mono text-xs font-bold tabular-nums text-foreground"
                                  >
                                    {tok.tokenCode}
                                  </Badge>
                                  {tok.priority === "URGENT" && (
                                    <Badge
                                      variant="destructive"
                                      className="rounded-md text-[10px]"
                                    >
                                      Urgent
                                    </Badge>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="px-4 py-3 whitespace-normal">
                                <div className="text-xs font-semibold text-foreground">
                                  {tok.patient.fullName}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums text-muted-foreground">
                                  <span>{tok.patient.phone}</span>
                                  <span>{tok.patient.uhid}</span>
                                </div>
                              </TableCell>
                              <TableCell className="px-4 py-3 whitespace-normal">
                                <div className="text-xs font-medium text-foreground">
                                  {tok.doctor.displayName}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  {tok.doctor.roomNumber}
                                </div>
                              </TableCell>
                              <TableCell className="px-4 py-3 whitespace-normal">
                                <div className="text-xs font-medium text-foreground">
                                  {tok.source === "QR_SELF" ? "QR" : "Desk"}
                                </div>
                                <div className="text-[11px] capitalize text-muted-foreground">
                                  {tok.visitType.toLowerCase().replace("_", " ")}
                                </div>
                              </TableCell>
                              <TableCell
                                suppressHydrationWarning
                                title={formatClinicDateTime(
                                  tok.createdAt,
                                  queue.clinic.timezone,
                                  true,
                                )}
                                className="px-4 py-3 font-mono text-xs tabular-nums text-foreground"
                              >
                                {formatClinicTime(
                                  tok.createdAt,
                                  queue.clinic.timezone,
                                  true,
                                )}
                              </TableCell>
                              <TableCell
                                suppressHydrationWarning
                                className="px-4 py-3 text-right font-mono text-xs tabular-nums text-foreground"
                              >
                                {formatElapsedMins(tok.createdAt)}
                              </TableCell>
                              <TableCell className="px-4 py-3">
                                <TokenStatusBadge status={tok.status} />
                              </TableCell>
                              <TableCell className="px-4 py-2.5">
                                <div className="flex flex-nowrap items-center justify-end gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() =>
                                      setPrintSlipState({
                                        token: tok,
                                        autoPrint: false,
                                      })
                                    }
                                    title="Print thermal token slip"
                                    aria-label="Print thermal token slip"
                                  >
                                    <Printer className="h-3.5 w-3.5 text-muted-foreground" />
                                  </Button>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    onClick={() =>
                                      copyLink(
                                        tok.id,
                                        `/track/${tok.trackSecret}`,
                                      )
                                    }
                                    title={
                                      copiedId === tok.id
                                        ? "Tracker link copied"
                                        : "Copy live tracker URL"
                                    }
                                    aria-label="Copy live tracker URL"
                                  >
                                    {copiedId === tok.id ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5 text-muted-foreground" />
                                    )}
                                  </Button>

                                  {canBump && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      disabled={busyTokenId === tok.id}
                                      onClick={() =>
                                        handleTokenAction(
                                          tok.id,
                                          tok.priority === "URGENT"
                                            ? "NORMAL_PRIORITY"
                                            : "BUMP_PRIORITY",
                                        )
                                      }
                                      title={
                                        tok.priority === "URGENT"
                                          ? "Set normal priority"
                                          : "Mark urgent priority"
                                      }
                                      className="h-6 px-2 text-[11px]"
                                    >
                                      <Zap
                                        className={`h-3 w-3 ${
                                          tok.priority === "URGENT"
                                            ? "text-muted-foreground"
                                            : "text-amber-600"
                                        }`}
                                      />
                                      {tok.priority === "URGENT"
                                        ? "Normal"
                                        : "Urgent"}
                                    </Button>
                                  )}

                                  {canRequeue && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      disabled={busyTokenId === tok.id}
                                      onClick={() =>
                                        handleTokenAction(tok.id, "REQUEUE")
                                      }
                                      className="h-6 px-2 text-[11px]"
                                    >
                                      Re-queue
                                    </Button>
                                  )}

                                  {canTransfer && activeDoctors.length > 1 && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      onClick={() => {
                                        const other = activeDoctors.find(
                                          (d) => d.id !== tok.doctorId,
                                        );
                                        setTransferTokenId(
                                          isTransferring ? null : tok.id,
                                        );
                                        setTransferTargetDocId(other?.id || "");
                                      }}
                                      title="Transfer to another doctor"
                                      aria-label="Transfer to another doctor"
                                      className={
                                        isTransferring
                                          ? "bg-cyan-50 text-accent-clinical"
                                          : "text-muted-foreground"
                                      }
                                    >
                                      <ArrowRightLeft className="h-3.5 w-3.5" />
                                    </Button>
                                  )}

                                  {canUndo && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      disabled={busyTokenId === tok.id}
                                      onClick={() =>
                                        handleTokenAction(tok.id, "UNDO")
                                      }
                                      title="Undo last status change"
                                      aria-label="Undo last status change"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5 text-muted-foreground" />
                                    </Button>
                                  )}

                                  {canCancel && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      disabled={busyTokenId === tok.id}
                                      onClick={() => {
                                        if (
                                          window.confirm(
                                            `Cancel token ${tok.tokenCode} (${tok.patient.fullName})?`,
                                          )
                                        ) {
                                          void handleTokenAction(
                                            tok.id,
                                            "CANCEL",
                                          );
                                        }
                                      }}
                                      title="Cancel token"
                                      aria-label="Cancel token"
                                      className="text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>

                            {isTransferring && (
                              <TableRow className="hover:bg-transparent">
                                <TableCell
                                  colSpan={8}
                                  className="bg-secondary/50 px-4 py-3 whitespace-normal"
                                >
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-semibold text-foreground">
                                      Transfer{" "}
                                      <span className="font-mono">
                                        {tok.tokenCode}
                                      </span>{" "}
                                      to
                                    </span>
                                    <Select
                                      value={transferTargetDocId}
                                      items={transferDoctorItems}
                                      onValueChange={(val) => {
                                        if (val) setTransferTargetDocId(val);
                                      }}
                                    >
                                      <SelectTrigger
                                        size="sm"
                                        className="h-7 min-w-56 bg-card text-xs"
                                      >
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {activeDoctors
                                          .filter((d) => d.id !== tok.doctorId)
                                          .map((d) => (
                                            <SelectItem key={d.id} value={d.id}>
                                              {d.tokenPrefix} — {d.displayName}{" "}
                                              ({d.roomNumber}, {d.waitingCount}{" "}
                                              waiting)
                                            </SelectItem>
                                          ))}
                                      </SelectContent>
                                    </Select>
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={
                                        !transferTargetDocId ||
                                        busyTokenId === tok.id
                                      }
                                      onClick={() =>
                                        handleTokenAction(tok.id, "TRANSFER", {
                                          targetDoctorId: transferTargetDocId,
                                        })
                                      }
                                    >
                                      Confirm transfer
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setTransferTokenId(null)}
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
        </div>
      </div>

      {/* Walk-in Intake Modal */}
      <Dialog open={intakeOpen} onOpenChange={setIntakeOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto p-6 sm:max-w-[500px]">
          <DialogHeader className="border-b border-border pb-3">
            <div className="flex items-center justify-between pr-6">
              <div>
                <DialogTitle className="text-base font-semibold text-foreground">
                  Walk-in intake
                </DialogTitle>
                <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                  Search phone, select patient profile, and issue queue token.
                </DialogDescription>
              </div>
              {(phone || fullName || selectedPatientId) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => resetCheckInForm(true)}
                >
                  Reset
                </Button>
              )}
            </div>
          </DialogHeader>

          <form onSubmit={handleIssueToken} className="space-y-4">
            <div className="space-y-1.5">
              <Label
                htmlFor="checkin-phone"
                className="text-xs font-semibold text-foreground"
              >
                Mobile phone
              </Label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={phoneInputRef}
                  id="checkin-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPhone(val);
                    if (val.replace(/\D/g, "").length < 3) {
                      setMatchingPatients([]);
                      setSearchingPhone(false);
                    }
                    if (selectedPatientId) {
                      setSelectedPatientId(null);
                    }
                  }}
                  placeholder="Enter mobile number..."
                  className="h-9 bg-card pl-9 text-sm tabular-nums"
                />
              </div>

              {phone.replace(/\D/g, "").length >= 3 && (
                <div className="mt-2 space-y-1.5 rounded-md border border-border bg-secondary/50 p-2.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {searchingPhone
                        ? "Searching..."
                        : `${matchingPatients.length} profile(s) found`}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={startNewPatientWithPhone}
                      className="bg-card text-accent-clinical"
                    >
                      <Plus className="h-3 w-3" />
                      New patient
                    </Button>
                  </div>

                  {searchingPhone ? (
                    <div className="space-y-1.5 pt-1">
                      <Skeleton className="h-11 w-full rounded-md" />
                      <Skeleton className="h-11 w-full rounded-md" />
                    </div>
                  ) : (
                    matchingPatients.map((p) => {
                    const selected = selectedPatientId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectExistingPatient(p)}
                        className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                          selected
                            ? "border-accent-clinical bg-cyan-50/75 text-foreground"
                            : "border-border bg-card text-foreground hover:border-slate-300"
                        }`}
                      >
                        <div>
                          <div className="font-semibold">{p.fullName}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums text-muted-foreground">
                            <span>{p.uhid}</span>
                            {p.age !== null && <span>{p.age}y</span>}
                            {p.gender && <span>{p.gender}</span>}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-accent-clinical">
                          {selected ? "Selected" : "Select"}
                        </span>
                      </button>
                    );
                  })
                  )}
                </div>
              )}
            </div>

            {(isNewPatientMode ||
              !selectedPatientId ||
              matchingPatients.length === 0) && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label
                    htmlFor="checkin-fullname"
                    className="text-xs font-semibold text-foreground"
                  >
                    Patient full name
                  </Label>
                  <Input
                    ref={fullNameInputRef}
                    id="checkin-fullname"
                    type="text"
                    required={!selectedPatientId}
                    disabled={Boolean(selectedPatientId)}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full name"
                    className="h-9 bg-card text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-muted-foreground">
                      Age (optional)
                    </Label>
                    <Input
                      type="number"
                      min={0}
                      max={130}
                      disabled={Boolean(selectedPatientId)}
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder="Years"
                      className="h-8 bg-card text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] font-semibold text-muted-foreground">
                      Gender (optional)
                    </Label>
                    <Select
                      value={gender || "UNSPECIFIED"}
                      items={GENDER_ITEMS}
                      disabled={Boolean(selectedPatientId)}
                      onValueChange={(val) => {
                        setGender(!val || val === "UNSPECIFIED" ? "" : val);
                      }}
                    >
                      <SelectTrigger className="h-8 w-full bg-card text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="UNSPECIFIED">
                          Not specified
                        </SelectItem>
                        <SelectItem value="Male">Male</SelectItem>
                        <SelectItem value="Female">Female</SelectItem>
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-foreground">
                Assign doctor &amp; chamber
              </Label>
              <div className="space-y-1.5">
                {activeDoctors.map((doc) => {
                  const selected = doctorId === doc.id;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setDoctorId(doc.id)}
                      className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left transition-colors ${
                        selected
                          ? "border-accent-clinical bg-cyan-50/60"
                          : "border-border bg-card hover:border-slate-300"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-secondary font-mono text-xs font-bold text-foreground">
                          {doc.tokenPrefix}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-foreground">
                            {doc.displayName}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground">
                            {doc.roomNumber} ({doc.specialty})
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-xs font-semibold tabular-nums text-foreground">
                          {doc.waitingCount} waiting
                        </div>
                        <DoctorAvailabilityBadge
                          availability={doc.availability}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground">
                  Visit type
                </Label>
                <Select
                  value={visitType}
                  items={VISIT_TYPE_ITEMS}
                  onValueChange={(val) => {
                    if (val) setVisitType(val as VisitType);
                  }}
                >
                  <SelectTrigger className="h-8 w-full bg-card text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="WALK_IN">Walk-in</SelectItem>
                    <SelectItem value="APPOINTMENT">Appointment</SelectItem>
                    <SelectItem value="FOLLOW_UP">Follow-up</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-muted-foreground">
                  Priority
                </Label>
                <div className="grid h-8 grid-cols-2 gap-1 rounded-lg border border-border bg-secondary p-0.5">
                  <button
                    type="button"
                    onClick={() => setPriority("NORMAL")}
                    className={`rounded-md text-xs font-medium transition-colors ${
                      priority === "NORMAL"
                        ? "bg-card text-foreground shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Normal
                  </button>
                  <button
                    type="button"
                    onClick={() => setPriority("URGENT")}
                    className={`rounded-md text-xs font-medium transition-colors ${
                      priority === "URGENT"
                        ? "bg-rose-600 text-white shadow-2xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Urgent
                  </button>
                </div>
              </div>
            </div>

            <div>
              <Input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional clinical note"
                className="h-8 bg-card text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIntakeOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="outline"
                disabled={issuing || !queue.clinic.isQueueOpen}
                onClick={() => {
                  printOnIssueRef.current = false;
                }}
              >
                {!queue.clinic.isQueueOpen
                  ? "Queue closed"
                  : issuing
                    ? "Issuing..."
                    : "Issue token"}
              </Button>
              <Button
                type="submit"
                disabled={issuing || !queue.clinic.isQueueOpen}
                onClick={() => {
                  printOnIssueRef.current = true;
                }}
                className="min-w-32"
              >
                <Printer className="h-3.5 w-3.5" />
                {!queue.clinic.isQueueOpen
                  ? "Queue closed"
                  : issuing
                    ? "Issuing..."
                    : "Issue & print"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ThermalTokenModal
        token={printSlipState?.token ?? null}
        clinicName={queue.clinic.name}
        clinicPhone={queue.clinic.phone}
        clinicAddress={queue.clinic.address}
        timezone={queue.clinic.timezone}
        autoPrint={printSlipState?.autoPrint ?? false}
        onClose={() => setPrintSlipState(null)}
      />
    </ClinicShell>
  );
}
