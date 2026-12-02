"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { ClinicShell, type AdminNavTab } from "@/components/ClinicShell";
import {
  formatClinicDateTime,
  formatClinicTime,
  getClinicQueueDate,
  type AnalyticsRangePreset,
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
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import type {
  AdminAnalyticsDto,
  AdminDisplayDto,
  AdminDoctorDto,
  AdminPatientHistoryDto,
  AdminStaffDto,
  ClinicSettingsDto,
  DoctorAvailability,
  UserRole,
} from "@/types/qms";

interface AdminDashboardClientProps {
  clinicSlug: string;
  sessionUser: {
    userId: string;
    name: string;
    role: UserRole;
  };
  initialTab?: AdminNavTab;
  initialSettings: ClinicSettingsDto;
  initialDoctors: AdminDoctorDto[];
  initialStaff: AdminStaffDto[];
  initialDisplays: AdminDisplayDto[];
  initialAnalytics: AdminAnalyticsDto;
}

const AVAILABILITY_ITEMS: Record<DoctorAvailability, string> = {
  AVAILABLE: "Available",
  ON_BREAK: "On break",
  OFFLINE: "Offline",
};

const STAFF_ROLE_ITEMS: Record<"RECEPTION" | "CLINIC_ADMIN", string> = {
  RECEPTION: "Reception",
  CLINIC_ADMIN: "Clinic Admin",
};

const ALL_ROLE_LABELS: Record<UserRole, string> = {
  CLINIC_ADMIN: "Clinic Admin",
  RECEPTION: "Reception",
  DOCTOR: "Doctor",
};

const ANALYTICS_PRESETS: ReadonlyArray<{
  id: AnalyticsRangePreset;
  label: string;
}> = [
  { id: "today", label: "Today (Live)" },
  { id: "yesterday", label: "Yesterday" },
  { id: "day_before", label: "Day before" },
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "Last 30 days" },
];

function buildAnalyticsQuery(
  range: AnalyticsRangePreset | "custom",
  customDate: string,
): string {
  return range === "custom"
    ? `date=${encodeURIComponent(customDate)}`
    : `range=${encodeURIComponent(range)}`;
}

export function AdminDashboardClient({
  clinicSlug,
  sessionUser,
  initialTab = "analytics",
  initialSettings,
  initialDoctors,
  initialStaff,
  initialDisplays,
  initialAnalytics,
}: AdminDashboardClientProps) {
  const [activeTab, setActiveTab] = useState<AdminNavTab>(initialTab);
  const [settings, setSettings] = useState<ClinicSettingsDto>(initialSettings);
  const [doctors, setDoctors] = useState<AdminDoctorDto[]>(initialDoctors);
  const [staff, setStaff] = useState<AdminStaffDto[]>(initialStaff);
  const [displays, setDisplays] = useState<AdminDisplayDto[]>(initialDisplays);
  const [analytics, setAnalytics] =
    useState<AdminAnalyticsDto>(initialAnalytics);
  const [analyticsRange, setAnalyticsRange] = useState<
    AnalyticsRangePreset | "custom"
  >("today");
  const [analyticsDate, setAnalyticsDate] = useState<string>(
    initialAnalytics.toDate,
  );
  const analyticsFilterRef = useRef({
    range: "today" as AnalyticsRangePreset | "custom",
    date: initialAnalytics.toDate,
  });

  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [justSynced, setJustSynced] = useState(false);

  const [newDoc, setNewDoc] = useState({
    displayName: "",
    specialty: "General Medicine",
    roomNumber: "",
    tokenPrefix: "",
    avgConsultMins: 8,
    username: "",
    password: "",
  });

  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editDocForm, setEditDocForm] = useState({
    displayName: "",
    specialty: "",
    roomNumber: "",
    tokenPrefix: "",
    avgConsultMins: 8,
    password: "",
  });

  const [newStaff, setNewStaff] = useState({
    name: "",
    username: "",
    password: "",
    role: "RECEPTION" as "RECEPTION" | "CLINIC_ADMIN",
  });
  const [resetPwdStaffId, setResetPwdStaffId] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState("");

  const [newDisplayName, setNewDisplayName] = useState("");
  const [newDisplayFilterIds, setNewDisplayFilterIds] = useState<string[]>([]);
  const [editingDisplayId, setEditingDisplayId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editDisplayFilterIds, setEditDisplayFilterIds] = useState<string[]>(
    [],
  );

  const [settingsForm, setSettingsForm] = useState({
    name: initialSettings.name,
    phone: initialSettings.phone || "",
    address: initialSettings.address || "",
    tickerMessage: initialSettings.tickerMessage,
  });

  const [patientQuery, setPatientQuery] = useState("");
  const [patients, setPatients] = useState<AdminPatientHistoryDto[]>([]);
  const [patientsLoading, setPatientsLoading] = useState(false);
  const [repeatOnly, setRepeatOnly] = useState(false);
  const [expandedPatientId, setExpandedPatientId] = useState<string | null>(
    null,
  );
  const patientsLoadedOnceRef = useRef(false);

  function notify(type: "success" | "error", text: string) {
    setToast({ type, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      notify("error", "Could not copy to clipboard.");
    }
  }

  const loadAnalytics = useCallback(
    async (opts?: {
      range?: AnalyticsRangePreset | "custom";
      date?: string;
      silent?: boolean;
    }) => {
      const range = opts?.range ?? analyticsFilterRef.current.range;
      const dateStr = opts?.date ?? analyticsFilterRef.current.date;
      analyticsFilterRef.current = { range, date: dateStr };

      if (!opts?.silent) setBusyKey("analytics");
      try {
        const res = await fetch(
          `/api/c/${clinicSlug}/admin/analytics?${buildAnalyticsQuery(range, dateStr)}`,
          { cache: "no-store" },
        );
        const data = await res.json();
        if (!res.ok) {
          if (!opts?.silent) notify("error", data?.error || "Failed to load analytics.");
          return;
        }
        const nextAnalytics = data.analytics as AdminAnalyticsDto;
        setAnalytics(nextAnalytics);
        setAnalyticsDate(nextAnalytics.toDate);
        analyticsFilterRef.current.date = nextAnalytics.toDate;
      } catch {
        if (!opts?.silent) notify("error", "Network error loading analytics.");
      } finally {
        if (!opts?.silent) setBusyKey(null);
      }
    },
    [clinicSlug],
  );

  useEffect(() => {
    if (activeTab !== "analytics") return;

    const disableSse = process.env.NEXT_PUBLIC_DISABLE_SSE === "true";
    let es: EventSource | null = null;

    if (!disableSse && analytics.isLive) {
      es = new EventSource(`/api/c/${clinicSlug}/stream`);
      es.addEventListener("queue", () => {
        void loadAnalytics({ silent: true });
      });
    }

    const handleWakeup = () => {
      if (document.visibilityState === "visible") {
        void loadAnalytics({ silent: true });
      }
    };
    window.addEventListener("focus", handleWakeup);
    document.addEventListener("visibilitychange", handleWakeup);

    const interval = setInterval(() => {
      const currentClinicDate = getClinicQueueDate(settings.timezone);
      if (analytics.isLive || currentClinicDate !== analytics.todayDate) {
        void loadAnalytics({ silent: true });
      }
    }, disableSse ? 6_000 : 15_000);

    return () => {
      es?.close();
      window.removeEventListener("focus", handleWakeup);
      document.removeEventListener("visibilitychange", handleWakeup);
      clearInterval(interval);
    };
  }, [
    activeTab,
    analytics.isLive,
    analytics.todayDate,
    clinicSlug,
    loadAnalytics,
    settings.timezone,
  ]);

  const loadPatients = useCallback(
    async (queryStr: string, opts?: { silent?: boolean }) => {
      if (!opts?.silent) setPatientsLoading(true);
      try {
        const res = await fetch(
          `/api/c/${clinicSlug}/admin/patients?q=${encodeURIComponent(queryStr.trim())}`,
          { cache: "no-store" },
        );
        const data = await res.json();
        if (!res.ok) {
          if (!opts?.silent) {
            setToast({
              type: "error",
              text: data?.error || "Failed to load patient directory.",
            });
          }
          return;
        }
        const list = (data.patients || []) as AdminPatientHistoryDto[];
        patientsLoadedOnceRef.current = true;
        setPatients(list);
        if (queryStr.trim() && list.length === 1) {
          setExpandedPatientId(list[0].id);
        }
      } catch {
        if (!opts?.silent) {
          setToast({
            type: "error",
            text: "Network error loading patient directory.",
          });
        }
      } finally {
        if (!opts?.silent) setPatientsLoading(false);
      }
    },
    [clinicSlug],
  );

  useEffect(() => {
    if (activeTab !== "patients") return;
    const delay = patientsLoadedOnceRef.current ? 200 : 0;
    const timer = setTimeout(() => {
      void loadPatients(patientQuery);
    }, delay);
    return () => clearTimeout(timer);
  }, [activeTab, patientQuery, loadPatients]);

  async function refreshAll() {
    setBusyKey("refresh");
    setJustSynced(false);
    try {
      const { range, date } = analyticsFilterRef.current;
      const [[docRes, staffRes, dispRes, setRes, anaRes]] = await Promise.all([
        Promise.all([
          fetch(`/api/c/${clinicSlug}/admin/doctors`, { cache: "no-store" }),
          fetch(`/api/c/${clinicSlug}/admin/staff`, { cache: "no-store" }),
          fetch(`/api/c/${clinicSlug}/admin/displays`, { cache: "no-store" }),
          fetch(`/api/c/${clinicSlug}/admin/settings`, { cache: "no-store" }),
          fetch(
            `/api/c/${clinicSlug}/admin/analytics?${buildAnalyticsQuery(range, date)}`,
            { cache: "no-store" },
          ),
        ]),
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);
      if (docRes.ok) setDoctors((await docRes.json()).doctors);
      if (staffRes.ok) setStaff((await staffRes.json()).staff);
      if (dispRes.ok) setDisplays((await dispRes.json()).displays);
      if (setRes.ok) setSettings((await setRes.json()).settings);
      if (anaRes.ok) {
        const nextAnalytics = (await anaRes.json()).analytics as AdminAnalyticsDto;
        setAnalytics(nextAnalytics);
        setAnalyticsDate(nextAnalytics.toDate);
      }
      if (activeTab === "patients" || patientsLoadedOnceRef.current) {
        await loadPatients(patientQuery, { silent: true });
      }
      setJustSynced(true);
      setTimeout(() => setJustSynced(false), 2000);
      notify("success", "Dashboard data refreshed.");
    } catch {
      notify("error", "Failed to refresh dashboard.");
    } finally {
      setBusyKey(null);
    }
  }

  async function patchSettings(
    payload: Record<string, unknown>,
    successMsg = "Settings updated.",
  ) {
    setBusyKey("settings");
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to update settings.");
        return false;
      }
      setSettings(data.settings);
      setSettingsForm({
        name: data.settings.name,
        phone: data.settings.phone || "",
        address: data.settings.address || "",
        tickerMessage: data.settings.tickerMessage,
      });
      notify("success", successMsg);
      return true;
    } catch {
      notify("error", "Network error updating settings.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateDoctor(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey("create-doctor");
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/doctors`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newDoc,
          avgConsultMins: Number(newDoc.avgConsultMins) || 8,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to create doctor.");
        return;
      }
      setDoctors((prev) => [...prev, data.doctor]);
      setNewDoc({
        displayName: "",
        specialty: "General Medicine",
        roomNumber: "",
        tokenPrefix: "",
        avgConsultMins: 8,
        username: "",
        password: "",
      });
      const staffRes = await fetch(`/api/c/${clinicSlug}/admin/staff`);
      if (staffRes.ok) {
        setStaff((await staffRes.json()).staff);
      }
      notify("success", `Added ${data.doctor.displayName}.`);
    } catch {
      notify("error", "Network error creating doctor.");
    } finally {
      setBusyKey(null);
    }
  }

  async function patchDoctor(
    id: string,
    payload: Record<string, unknown>,
    successMsg = "Doctor updated.",
  ) {
    setBusyKey(`doc-${id}`);
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/doctors/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to update doctor.");
        return false;
      }
      setDoctors((prev) =>
        prev.map((d) => (d.id === id ? { ...d, ...data.doctor } : d)),
      );
      notify("success", successMsg);
      return true;
    } catch {
      notify("error", "Network error updating doctor.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveEditDoctor(e: React.FormEvent) {
    e.preventDefault();
    if (!editingDocId) return;
    const payload: Record<string, unknown> = {
      displayName: editDocForm.displayName,
      specialty: editDocForm.specialty,
      roomNumber: editDocForm.roomNumber,
      tokenPrefix: editDocForm.tokenPrefix,
      avgConsultMins: Number(editDocForm.avgConsultMins) || 8,
    };
    if (editDocForm.password.trim()) {
      payload.password = editDocForm.password;
    }
    const ok = await patchDoctor(
      editingDocId,
      payload,
      "Doctor profile saved.",
    );
    if (ok) {
      setEditingDocId(null);
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey("create-staff");
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/staff`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newStaff),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to create staff account.");
        return;
      }
      setStaff((prev) => [...prev, data.staff]);
      setNewStaff({ name: "", username: "", password: "", role: "RECEPTION" });
      notify("success", `Staff account '${data.staff.username}' created.`);
    } catch {
      notify("error", "Network error creating staff account.");
    } finally {
      setBusyKey(null);
    }
  }

  async function patchStaff(
    id: string,
    payload: Record<string, unknown>,
    successMsg = "Staff account updated.",
  ) {
    setBusyKey(`staff-${id}`);
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/staff/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to update staff account.");
        return false;
      }
      setStaff((prev) => prev.map((s) => (s.id === id ? data.staff : s)));
      notify("success", successMsg);
      return true;
    } catch {
      notify("error", "Network error updating staff account.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateDisplay(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey("create-display");
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/displays`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newDisplayName,
          doctorFilterIds: newDisplayFilterIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to create TV screen.");
        return;
      }
      setDisplays((prev) => [...prev, data.display]);
      setNewDisplayName("");
      setNewDisplayFilterIds([]);
      notify("success", `TV screen '${data.display.name}' created.`);
    } catch {
      notify("error", "Network error creating display.");
    } finally {
      setBusyKey(null);
    }
  }

  async function patchDisplay(
    id: string,
    payload: Record<string, unknown>,
    successMsg = "Display updated.",
  ) {
    setBusyKey(`disp-${id}`);
    try {
      const res = await fetch(`/api/c/${clinicSlug}/admin/displays/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to update display.");
        return false;
      }
      setDisplays((prev) =>
        prev.map((d) => (d.id === id ? data.display : d)),
      );
      notify("success", successMsg);
      return true;
    } catch {
      notify("error", "Network error updating display.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteDisplay(disp: AdminDisplayDto) {
    if (!window.confirm(`Delete TV display "${disp.name}"?`)) return;
    setBusyKey(`disp-${disp.id}`);
    try {
      const res = await fetch(
        `/api/c/${clinicSlug}/admin/displays/${disp.id}`,
        { method: "DELETE" },
      );
      const data = await res.json();
      if (!res.ok) {
        notify("error", data?.error || "Failed to delete display.");
        return;
      }
      setDisplays((prev) => prev.filter((d) => d.id !== disp.id));
      notify("success", `Deleted '${disp.name}'.`);
    } catch {
      notify("error", "Network error deleting display.");
    } finally {
      setBusyKey(null);
    }
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const primaryDisplayKey =
    displays.find((d) => d.isActive)?.displayKey ??
    displays[0]?.displayKey ??
    null;
  const displayedPatients = repeatOnly
    ? patients.filter((p) => p.totalVisits >= 2)
    : patients;

  return (
    <ClinicShell
      clinicSlug={clinicSlug}
      clinicName={settings.name}
      userName={sessionUser.name}
      userRole={sessionUser.role}
      activeSection="admin"
      adminTab={activeTab}
      onAdminTabChange={setActiveTab}
      defaultDisplayKey={primaryDisplayKey}
      isQueueOpen={settings.isQueueOpen}
      rightSlot={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={refreshAll}
          disabled={busyKey === "refresh"}
          title="Refresh dashboard data"
          aria-label="Refresh dashboard data"
        >
          {justSynced && busyKey !== "refresh" ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <RefreshCw
              className={`h-3.5 w-3.5 ${busyKey === "refresh" ? "animate-spin text-accent-clinical" : ""}`}
            />
          )}
          <span className="hidden sm:inline">
            {busyKey === "refresh"
              ? "Syncing..."
              : justSynced
                ? "Synced"
                : "Refresh"}
          </span>
        </Button>
      }
    >
      <div className="no-print space-y-5">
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

        {/* Section Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-5 py-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              {activeTab === "analytics"
                ? "Daily operations and analytics"
                : activeTab === "patients"
                  ? "Patient directory and visit history"
                  : activeTab === "doctors"
                    ? "Doctors and consultation chambers"
                    : activeTab === "staff"
                      ? "Staff accounts and permissions"
                      : activeTab === "displays"
                        ? "Waiting room TV displays"
                        : "Clinic settings"}
            </h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {activeTab === "analytics"
                ? "Live daily operations counter, historical date presets, and CSV export."
                : activeTab === "patients"
                  ? "Search by patient name, phone, UHID, or token code to inspect multiple visits and exact generation timestamps."
                  : activeTab === "doctors"
                    ? `Active doctors: ${doctors.filter((d) => d.isActive).length} of ${settings.maxDoctors} allowed`
                    : activeTab === "staff"
                      ? "Manage clinic administrators, reception staff, and password resets."
                      : activeTab === "displays"
                        ? `Configured screens: ${displays.length} of ${settings.maxDisplays} allowed`
                        : "Configure clinic profile, queue policy, privacy masking, and TV ticker."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busyKey === "settings"}
              onClick={() =>
                patchSettings(
                  { isQueueOpen: !settings.isQueueOpen },
                  settings.isQueueOpen
                    ? "Clinic queue paused."
                    : "Clinic queue opened.",
                )
              }
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  settings.isQueueOpen ? "bg-emerald-600" : "bg-rose-600"
                }`}
              />
              {settings.isQueueOpen ? "Close queue" : "Open queue"}
            </Button>
          </div>
        </div>

        {/* SECTION 1: OVERVIEW & ANALYTICS */}
        {activeTab === "analytics" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-secondary/40 p-1">
                  {ANALYTICS_PRESETS.map((preset) => {
                    const isActive = analyticsRange === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setAnalyticsRange(preset.id);
                          void loadAnalytics({ range: preset.id });
                        }}
                        className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                          isActive
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {preset.id === "today" && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive && analytics.isLive
                                ? "bg-emerald-600 animate-pulse"
                                : "bg-emerald-600/70"
                            }`}
                          />
                        )}
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <Label
                    htmlFor="analytics-date"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Date
                  </Label>
                  <Input
                    id="analytics-date"
                    type="date"
                    max={analytics.todayDate}
                    value={analyticsDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAnalyticsDate(val);
                      if (val) {
                        setAnalyticsRange("custom");
                        void loadAnalytics({ range: "custom", date: val });
                      }
                    }}
                    className="h-8 w-auto bg-card text-xs tabular-nums"
                  />
                </div>
              </div>

              <a
                href={`/api/c/${clinicSlug}/admin/export?${buildAnalyticsQuery(analyticsRange, analyticsDate)}`}
                download
                className={buttonVariants({ size: "sm" })}
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
            </div>

            {/* Flat 4-column metric strip with 1px hairline dividers */}
            <Card className="border border-border bg-card py-0 ring-0 shadow-none">
              <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
                <div className="p-5">
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                    <span>
                      {analyticsRange === "today"
                        ? "Total tokens today"
                        : "Total tokens"}
                    </span>
                    {analytics.isLive && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                        Live
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-3xl font-semibold tabular-nums text-foreground">
                    {analytics.totalTokens}
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-xs tabular-nums text-muted-foreground">
                    <span>Desk {analytics.receptionCount}</span>
                    <span>
                      Active rooms {doctors.filter((d) => d.isActive).length}
                    </span>
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-muted-foreground">
                    Completed visits
                  </div>
                  <div className="mt-2 text-3xl font-semibold tabular-nums text-foreground">
                    {analytics.completedCount}
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-xs tabular-nums text-muted-foreground">
                    <span>In room {analytics.inConsultationCount}</span>
                    <span>Waiting {analytics.waitingCount}</span>
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-muted-foreground">
                    Average wait time
                  </div>
                  <div className="mt-2 text-3xl font-semibold tabular-nums text-foreground">
                    {analytics.avgWaitMins !== null
                      ? `${analytics.avgWaitMins} min`
                      : "—"}
                  </div>
                  <div className="mt-2 text-xs tabular-nums text-muted-foreground">
                    Avg consult{" "}
                    {analytics.avgConsultMins !== null
                      ? `${analytics.avgConsultMins} min`
                      : "—"}
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-muted-foreground">
                    Hold, skipped &amp; no-show
                  </div>
                  <div className="mt-2 text-3xl font-semibold tabular-nums text-foreground">
                    {analytics.onHoldCount +
                      analytics.skippedCount +
                      analytics.noShowCount}
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-xs tabular-nums text-muted-foreground">
                    <span>Pending {analytics.pendingApprovalCount}</span>
                    <span>Cancelled {analytics.cancelledCount}</span>
                  </div>
                </div>
              </div>
            </Card>

            {/* Per-Doctor Breakdown Table */}
            <Card className="border border-border bg-card py-0 ring-0 shadow-none">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border px-5 py-3.5">
                <CardTitle className="text-sm font-semibold text-foreground">
                  Per-doctor breakdown
                </CardTitle>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {analytics.queueDate}
                </span>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader className="bg-secondary/50">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Prefix
                      </TableHead>
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Doctor
                      </TableHead>
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Room
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        Total
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        Completed
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        In room
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        Waiting
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        No-show
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        Avg wait
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {busyKey === "refresh" || busyKey === "analytics" ? (
                      Array.from({ length: 3 }).map((_, idx) => (
                        <TableRow key={`ana-sk-${idx}`}>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-6 w-8 rounded-md" />
                          </TableCell>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-3.5 w-32" />
                          </TableCell>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-3.5 w-16" />
                          </TableCell>
                          <TableCell className="px-5 py-3" colSpan={6}>
                            <Skeleton className="h-3.5 w-full" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : analytics.byDoctor.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={9}
                          className="px-5 py-8 text-center text-xs text-muted-foreground"
                        >
                          No doctors configured yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      analytics.byDoctor.map((row) => (
                        <TableRow key={row.doctorId}>
                          <TableCell className="px-5 py-3">
                            <Badge
                              variant="outline"
                              className="rounded-md bg-secondary font-mono font-semibold text-foreground"
                            >
                              {row.tokenPrefix}
                            </Badge>
                          </TableCell>
                          <TableCell className="px-5 py-3 text-xs font-medium text-foreground">
                            {row.displayName}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-xs text-muted-foreground">
                            {row.roomNumber}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-xs font-semibold tabular-nums text-foreground">
                            {row.total}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-xs tabular-nums text-foreground">
                            {row.completed}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-xs tabular-nums text-foreground">
                            {row.inConsultation}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-xs tabular-nums text-foreground">
                            {row.waiting}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-xs tabular-nums text-foreground">
                            {row.noShow}
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right text-xs tabular-nums text-muted-foreground">
                            {row.avgWaitMins !== null
                              ? `${row.avgWaitMins} min`
                              : "—"}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* SECTION 1B: PATIENTS & VISIT HISTORY */}
        {activeTab === "patients" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-5 py-3">
              <div className="relative w-full max-w-md flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  id="admin-patient-search"
                  type="text"
                  value={patientQuery}
                  onChange={(e) => setPatientQuery(e.target.value)}
                  placeholder="Search patient name, phone, UHID, or token code..."
                  className="h-8 bg-secondary/40 pl-8 text-xs focus-visible:bg-card"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 rounded-md border border-border bg-secondary/40 p-1">
                  <button
                    type="button"
                    onClick={() => setRepeatOnly(false)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      !repeatOnly
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    All patients
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatOnly(true)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      repeatOnly
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Repeat visitors (2+)
                  </button>
                </div>

                <Badge
                  variant="outline"
                  className="h-7 gap-1.5 rounded-md bg-secondary/50 px-2.5 text-xs font-medium tabular-nums text-foreground"
                >
                  <Users className="h-3.5 w-3.5 text-muted-foreground" />
                  {displayedPatients.length}{" "}
                  {displayedPatients.length === 1 ? "patient" : "patients"}
                </Badge>
              </div>
            </div>

            <Card className="border border-border bg-card py-0 ring-0 shadow-none">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border px-5 py-3.5">
                <div>
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Registered patients &amp; visit timeline
                  </CardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    Click any patient row to view every token issued across all dates with exact generation timestamps.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader className="bg-secondary/50">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Patient
                      </TableHead>
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Phone &amp; UHID
                      </TableHead>
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Visits
                      </TableHead>
                      <TableHead className="px-5 text-xs font-medium text-muted-foreground">
                        Last token generated
                      </TableHead>
                      <TableHead className="px-5 text-right text-xs font-medium text-muted-foreground">
                        History
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {patientsLoading ? (
                      Array.from({ length: 4 }).map((_, idx) => (
                        <TableRow key={`p-sk-${idx}`}>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-3.5 w-32" />
                          </TableCell>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-3.5 w-28" />
                          </TableCell>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-5 w-20 rounded-md" />
                          </TableCell>
                          <TableCell className="px-5 py-3">
                            <Skeleton className="h-3.5 w-40" />
                          </TableCell>
                          <TableCell className="px-5 py-3 text-right">
                            <Skeleton className="ml-auto h-7 w-24 rounded-md" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : displayedPatients.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="px-5 py-10 text-center text-xs text-muted-foreground"
                        >
                          {repeatOnly
                            ? "No repeat visitors match this search."
                            : "No matching patients found."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      displayedPatients.map((p) => {
                        const isExpanded = expandedPatientId === p.id;
                        const latestVisit = p.visits[0] ?? null;

                        return (
                          <React.Fragment key={p.id}>
                            <TableRow
                              onClick={() =>
                                setExpandedPatientId(isExpanded ? null : p.id)
                              }
                              className="cursor-pointer"
                            >
                              <TableCell className="px-5 py-3 whitespace-normal">
                                <div className="text-xs font-semibold text-foreground">
                                  {p.fullName}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  {p.age !== null ? `${p.age} yrs` : "Age N/A"}
                                  {p.gender ? ` · ${p.gender}` : ""}
                                </div>
                              </TableCell>
                              <TableCell className="px-5 py-3">
                                <div className="font-mono text-xs tabular-nums text-foreground">
                                  {p.phone}
                                </div>
                                <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                                  {p.uhid}
                                </div>
                              </TableCell>
                              <TableCell className="px-5 py-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge
                                    variant="outline"
                                    className={`rounded-md text-[11px] font-semibold tabular-nums ${
                                      p.totalVisits >= 2
                                        ? "border-cyan-200 bg-cyan-50 text-cyan-900"
                                        : "bg-secondary text-muted-foreground"
                                    }`}
                                  >
                                    {p.totalVisits >= 2
                                      ? `Repeat · ${p.totalVisits} visits`
                                      : `${p.totalVisits} ${p.totalVisits === 1 ? "visit" : "visits"}`}
                                  </Badge>
                                  {p.completedVisits > 0 && (
                                    <span className="text-[11px] tabular-nums text-muted-foreground">
                                      {p.completedVisits} completed
                                    </span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="px-5 py-3 whitespace-normal">
                                {latestVisit ? (
                                  <div>
                                    <div
                                      suppressHydrationWarning
                                      className="font-mono text-xs tabular-nums text-foreground"
                                    >
                                      {formatClinicDateTime(
                                        latestVisit.createdAt,
                                        settings.timezone,
                                        true,
                                      )}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground">
                                      <span className="font-mono font-semibold text-foreground">
                                        {latestVisit.tokenCode}
                                      </span>{" "}
                                      · {latestVisit.doctorName}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    No tokens issued
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="px-5 py-3 text-right">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedPatientId(
                                      isExpanded ? null : p.id,
                                    );
                                  }}
                                >
                                  {isExpanded ? (
                                    <>
                                      Hide visits
                                      <ChevronUp className="h-3.5 w-3.5" />
                                    </>
                                  ) : (
                                    <>
                                      View visits ({p.totalVisits})
                                      <ChevronDown className="h-3.5 w-3.5" />
                                    </>
                                  )}
                                </Button>
                              </TableCell>
                            </TableRow>

                            {isExpanded && (
                              <TableRow className="bg-secondary/30 hover:bg-secondary/30">
                                <TableCell
                                  colSpan={5}
                                  className="px-5 py-4 whitespace-normal"
                                >
                                  {p.visits.length === 0 ? (
                                    <p className="text-xs text-muted-foreground">
                                      No visit records found for {p.fullName}.
                                    </p>
                                  ) : (
                                    <div className="overflow-x-auto rounded-md border border-border bg-card">
                                      <Table>
                                        <TableHeader className="bg-secondary/50">
                                          <TableRow className="hover:bg-transparent">
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Visit
                                            </TableHead>
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Date
                                            </TableHead>
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Token
                                            </TableHead>
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Doctor &amp; room
                                            </TableHead>
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Type
                                            </TableHead>
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Generated at
                                            </TableHead>
                                            <TableHead className="px-4 text-[11px] font-medium text-muted-foreground">
                                              Called / Completed
                                            </TableHead>
                                            <TableHead className="px-4 text-right text-[11px] font-medium text-muted-foreground">
                                              Status
                                            </TableHead>
                                          </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                          {p.visits.map((v, idx) => {
                                            const visitNum = p.totalVisits - idx;
                                            return (
                                              <TableRow key={v.id}>
                                                <TableCell className="px-4 py-2 font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                                                  #{visitNum}
                                                </TableCell>
                                                <TableCell className="px-4 py-2 font-mono text-xs tabular-nums text-foreground">
                                                  {v.queueDate}
                                                </TableCell>
                                                <TableCell className="px-4 py-2">
                                                  <div className="flex items-center gap-1.5">
                                                    <Badge
                                                      variant="outline"
                                                      className="rounded-md bg-secondary font-mono text-xs font-bold tabular-nums text-foreground"
                                                    >
                                                      {v.tokenCode}
                                                    </Badge>
                                                    {v.priority === "URGENT" && (
                                                      <Badge
                                                        variant="destructive"
                                                        className="rounded-md text-[10px]"
                                                      >
                                                        Urgent
                                                      </Badge>
                                                    )}
                                                  </div>
                                                </TableCell>
                                                <TableCell className="px-4 py-2 whitespace-normal">
                                                  <div className="text-xs font-medium text-foreground">
                                                    {v.doctorName}
                                                  </div>
                                                  <div className="text-[11px] text-muted-foreground">
                                                    {v.doctorRoom} ·{" "}
                                                    {v.doctorSpecialty}
                                                  </div>
                                                </TableCell>
                                                <TableCell className="px-4 py-2 text-xs capitalize text-muted-foreground">
                                                  {v.visitType
                                                    .toLowerCase()
                                                    .replace("_", " ")}
                                                </TableCell>
                                                <TableCell
                                                  suppressHydrationWarning
                                                  className="px-4 py-2 font-mono text-xs tabular-nums text-foreground"
                                                >
                                                  {formatClinicDateTime(
                                                    v.createdAt,
                                                    settings.timezone,
                                                    true,
                                                  )}
                                                </TableCell>
                                                <TableCell
                                                  suppressHydrationWarning
                                                  className="px-4 py-2 font-mono text-[11px] tabular-nums text-muted-foreground"
                                                >
                                                  <div>
                                                    Called:{" "}
                                                    {v.calledAt
                                                      ? formatClinicTime(
                                                          v.calledAt,
                                                          settings.timezone,
                                                          true,
                                                        )
                                                      : "—"}
                                                  </div>
                                                  {v.completedAt && (
                                                    <div>
                                                      Done:{" "}
                                                      {formatClinicTime(
                                                        v.completedAt,
                                                        settings.timezone,
                                                        true,
                                                      )}
                                                    </div>
                                                  )}
                                                </TableCell>
                                                <TableCell className="px-4 py-2 text-right">
                                                  <TokenStatusBadge
                                                    status={v.status}
                                                  />
                                                </TableCell>
                                              </TableRow>
                                            );
                                          })}
                                        </TableBody>
                                      </Table>
                                    </div>
                                  )}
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
        )}

        {/* SECTION 2: DOCTORS & CHAMBERS */}
        {activeTab === "doctors" && (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="flex flex-row items-center justify-between border-b border-border px-5 py-3.5">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Doctors &amp; chambers
                  </CardTitle>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {doctors.filter((d) => d.isActive).length}/
                    {settings.maxDoctors} active
                  </span>
                </CardHeader>

                <CardContent className="p-0">
                  <Table>
                    <TableHeader className="bg-secondary/50">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                          Prefix
                        </TableHead>
                        <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                          Doctor &amp; specialty
                        </TableHead>
                        <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                          Room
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
                      {doctors.map((doc) => (
                        <React.Fragment key={doc.id}>
                          <TableRow>
                            <TableCell className="px-4 py-3">
                              <Badge
                                variant="outline"
                                className="rounded-md bg-secondary font-mono font-bold text-foreground"
                              >
                                {doc.tokenPrefix}
                              </Badge>
                            </TableCell>
                            <TableCell className="px-4 py-3 whitespace-normal">
                              <div className="text-xs font-semibold text-foreground">
                                {doc.displayName}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
                                <span>{doc.specialty}</span>
                                <span className="tabular-nums">
                                  {doc.avgConsultMins} min avg
                                </span>
                                <span>@{doc.username}</span>
                              </div>
                            </TableCell>
                            <TableCell className="px-4 py-3 text-xs text-foreground">
                              {doc.roomNumber}
                            </TableCell>
                            <TableCell className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <DoctorAvailabilityBadge
                                  availability={doc.availability}
                                />
                                {!doc.isActive && (
                                  <Badge
                                    variant="destructive"
                                    className="rounded-md text-[11px]"
                                  >
                                    Inactive
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <Select
                                  value={doc.availability}
                                  items={AVAILABILITY_ITEMS}
                                  disabled={busyKey === `doc-${doc.id}`}
                                  onValueChange={(val) => {
                                    if (!val) return;
                                    void patchDoctor(
                                      doc.id,
                                      {
                                        availability: val as DoctorAvailability,
                                      },
                                      `${doc.displayName} availability updated.`,
                                    );
                                  }}
                                >
                                  <SelectTrigger
                                    size="sm"
                                    aria-label={`Availability for ${doc.displayName}`}
                                    className="h-7 min-w-28 bg-card text-xs"
                                  >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="AVAILABLE">
                                      Available
                                    </SelectItem>
                                    <SelectItem value="ON_BREAK">
                                      On break
                                    </SelectItem>
                                    <SelectItem value="OFFLINE">
                                      Offline
                                    </SelectItem>
                                  </SelectContent>
                                </Select>

                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    setEditingDocId(
                                      editingDocId === doc.id ? null : doc.id,
                                    );
                                    setEditDocForm({
                                      displayName: doc.displayName,
                                      specialty: doc.specialty,
                                      roomNumber: doc.roomNumber,
                                      tokenPrefix: doc.tokenPrefix,
                                      avgConsultMins: doc.avgConsultMins,
                                      password: "",
                                    });
                                  }}
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit
                                </Button>

                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={busyKey === `doc-${doc.id}`}
                                  onClick={() =>
                                    patchDoctor(
                                      doc.id,
                                      { isActive: !doc.isActive },
                                      `${doc.displayName} ${doc.isActive ? "deactivated" : "activated"}.`,
                                    )
                                  }
                                >
                                  {doc.isActive ? "Deactivate" : "Activate"}
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>

                          {editingDocId === doc.id && (
                            <TableRow className="hover:bg-transparent">
                              <TableCell
                                colSpan={5}
                                className="bg-secondary/40 p-4 whitespace-normal"
                              >
                                <form
                                  onSubmit={handleSaveEditDoctor}
                                  className="grid gap-3 sm:grid-cols-3"
                                >
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-foreground">
                                      Display name
                                    </Label>
                                    <Input
                                      type="text"
                                      required
                                      value={editDocForm.displayName}
                                      onChange={(e) =>
                                        setEditDocForm((f) => ({
                                          ...f,
                                          displayName: e.target.value,
                                        }))
                                      }
                                      className="h-8 bg-card text-xs"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-foreground">
                                      Specialty
                                    </Label>
                                    <Input
                                      type="text"
                                      required
                                      value={editDocForm.specialty}
                                      onChange={(e) =>
                                        setEditDocForm((f) => ({
                                          ...f,
                                          specialty: e.target.value,
                                        }))
                                      }
                                      className="h-8 bg-card text-xs"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-foreground">
                                      Room
                                    </Label>
                                    <Input
                                      type="text"
                                      required
                                      value={editDocForm.roomNumber}
                                      onChange={(e) =>
                                        setEditDocForm((f) => ({
                                          ...f,
                                          roomNumber: e.target.value,
                                        }))
                                      }
                                      className="h-8 bg-card text-xs"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-foreground">
                                      Token prefix
                                    </Label>
                                    <Input
                                      type="text"
                                      required
                                      maxLength={4}
                                      value={editDocForm.tokenPrefix}
                                      onChange={(e) =>
                                        setEditDocForm((f) => ({
                                          ...f,
                                          tokenPrefix:
                                            e.target.value.toUpperCase(),
                                        }))
                                      }
                                      className="h-8 bg-card font-mono text-xs uppercase"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-foreground">
                                      Avg consult (min)
                                    </Label>
                                    <Input
                                      type="number"
                                      min={1}
                                      max={120}
                                      value={editDocForm.avgConsultMins}
                                      onChange={(e) =>
                                        setEditDocForm((f) => ({
                                          ...f,
                                          avgConsultMins: Number(
                                            e.target.value,
                                          ),
                                        }))
                                      }
                                      className="h-8 bg-card text-xs tabular-nums"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label className="text-[11px] font-semibold text-foreground">
                                      New password (optional)
                                    </Label>
                                    <Input
                                      type="password"
                                      value={editDocForm.password}
                                      onChange={(e) =>
                                        setEditDocForm((f) => ({
                                          ...f,
                                          password: e.target.value,
                                        }))
                                      }
                                      placeholder="Leave blank to keep"
                                      className="h-8 bg-card text-xs"
                                    />
                                  </div>
                                  <div className="flex items-center gap-2 sm:col-span-3">
                                    <Button type="submit" size="sm">
                                      Save changes
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setEditingDocId(null)}
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                </form>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-4">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="border-b border-border px-5 py-3.5">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Add doctor &amp; chamber
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  <form onSubmit={handleCreateDoctor} className="space-y-3.5">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Doctor display name
                      </Label>
                      <Input
                        type="text"
                        required
                        value={newDoc.displayName}
                        onChange={(e) =>
                          setNewDoc((d) => ({
                            ...d,
                            displayName: e.target.value,
                          }))
                        }
                        placeholder="Dr. Meera Sen"
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground">
                          Specialty
                        </Label>
                        <Input
                          type="text"
                          required
                          value={newDoc.specialty}
                          onChange={(e) =>
                            setNewDoc((d) => ({
                              ...d,
                              specialty: e.target.value,
                            }))
                          }
                          className="h-9 bg-card text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground">
                          Room
                        </Label>
                        <Input
                          type="text"
                          required
                          value={newDoc.roomNumber}
                          onChange={(e) =>
                            setNewDoc((d) => ({
                              ...d,
                              roomNumber: e.target.value,
                            }))
                          }
                          placeholder="Room 3"
                          className="h-9 bg-card text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground">
                          Token prefix
                        </Label>
                        <Input
                          type="text"
                          required
                          maxLength={4}
                          value={newDoc.tokenPrefix}
                          onChange={(e) =>
                            setNewDoc((d) => ({
                              ...d,
                              tokenPrefix: e.target.value.toUpperCase(),
                            }))
                          }
                          placeholder="C"
                          className="h-9 bg-card font-mono text-xs uppercase"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground">
                          Avg consult (min)
                        </Label>
                        <Input
                          type="number"
                          min={1}
                          max={120}
                          value={newDoc.avgConsultMins}
                          onChange={(e) =>
                            setNewDoc((d) => ({
                              ...d,
                              avgConsultMins: Number(e.target.value),
                            }))
                          }
                          className="h-9 bg-card text-xs tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground">
                          Login username
                        </Label>
                        <Input
                          type="text"
                          required
                          value={newDoc.username}
                          onChange={(e) =>
                            setNewDoc((d) => ({
                              ...d,
                              username: e.target.value,
                            }))
                          }
                          placeholder="dr.sen"
                          className="h-9 bg-card text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-foreground">
                          Initial password
                        </Label>
                        <Input
                          type="password"
                          required
                          minLength={8}
                          value={newDoc.password}
                          onChange={(e) =>
                            setNewDoc((d) => ({
                              ...d,
                              password: e.target.value,
                            }))
                          }
                          placeholder="Min 8 chars"
                          className="h-9 bg-card text-xs"
                        />
                      </div>
                    </div>

                    <Button
                      type="submit"
                      disabled={busyKey === "create-doctor"}
                      className="h-9 w-full"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Create doctor &amp; chamber
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* SECTION 3: STAFF RBAC */}
        {activeTab === "staff" && (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-8">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="border-b border-border px-5 py-3.5">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Staff accounts ({staff.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader className="bg-secondary/50">
                      <TableRow className="hover:bg-transparent">
                        <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                          Name
                        </TableHead>
                        <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                          Username
                        </TableHead>
                        <TableHead className="px-4 text-xs font-medium text-muted-foreground">
                          Role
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
                      {staff.map((member) => {
                        const isSelf = member.id === sessionUser.userId;
                        const isDoctorAccount = member.role === "DOCTOR";
                        return (
                          <React.Fragment key={member.id}>
                            <TableRow>
                              <TableCell className="px-4 py-3 text-xs font-semibold text-foreground">
                                {member.name}
                                {isSelf && (
                                  <span className="ml-1.5 text-[11px] font-medium text-accent-clinical">
                                    (You)
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                                {member.username}
                              </TableCell>
                              <TableCell className="px-4 py-3">
                                <Badge
                                  variant="outline"
                                  className="rounded-md bg-secondary text-[11px] font-medium text-foreground"
                                >
                                  {ALL_ROLE_LABELS[member.role]}
                                </Badge>
                              </TableCell>
                              <TableCell className="px-4 py-3">
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      member.isActive
                                        ? "bg-emerald-600"
                                        : "bg-rose-600"
                                    }`}
                                  />
                                  {member.isActive ? "Active" : "Disabled"}
                                </span>
                              </TableCell>
                              <TableCell className="px-4 py-3">
                                <div className="flex flex-wrap items-center justify-end gap-1.5">
                                  {!isDoctorAccount ? (
                                    <>
                                      <Select
                                        value={member.role}
                                        items={STAFF_ROLE_ITEMS}
                                        disabled={
                                          isSelf ||
                                          busyKey === `staff-${member.id}`
                                        }
                                        onValueChange={(val) => {
                                          if (!val) return;
                                          void patchStaff(
                                            member.id,
                                            {
                                              role: val as
                                                | "CLINIC_ADMIN"
                                                | "RECEPTION",
                                            },
                                            `Updated role for ${member.username}.`,
                                          );
                                        }}
                                      >
                                        <SelectTrigger
                                          size="sm"
                                          aria-label={`Role for ${member.username}`}
                                          className="h-7 min-w-30 bg-card text-xs"
                                        >
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                          <SelectItem value="RECEPTION">
                                            Reception
                                          </SelectItem>
                                          <SelectItem value="CLINIC_ADMIN">
                                            Clinic Admin
                                          </SelectItem>
                                        </SelectContent>
                                      </Select>

                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setResetPwdStaffId(
                                            resetPwdStaffId === member.id
                                              ? null
                                              : member.id,
                                          );
                                          setResetPwdValue("");
                                        }}
                                      >
                                        <KeyRound className="h-3 w-3" />
                                        Password
                                      </Button>

                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={
                                          isSelf ||
                                          busyKey === `staff-${member.id}`
                                        }
                                        onClick={() =>
                                          patchStaff(
                                            member.id,
                                            { isActive: !member.isActive },
                                            `${member.username} ${member.isActive ? "disabled" : "enabled"}.`,
                                          )
                                        }
                                      >
                                        {member.isActive ? "Disable" : "Enable"}
                                      </Button>
                                    </>
                                  ) : (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setActiveTab("doctors")}
                                    >
                                      Manage in Doctors
                                    </Button>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>

                            {resetPwdStaffId === member.id && (
                              <TableRow className="hover:bg-transparent">
                                <TableCell
                                  colSpan={5}
                                  className="bg-secondary/40 p-3 whitespace-normal"
                                >
                                  <form
                                    onSubmit={async (e) => {
                                      e.preventDefault();
                                      if (resetPwdValue.length < 8) {
                                        notify(
                                          "error",
                                          "Password must be at least 8 characters.",
                                        );
                                        return;
                                      }
                                      const ok = await patchStaff(
                                        member.id,
                                        { password: resetPwdValue },
                                        `Password reset for ${member.username}.`,
                                      );
                                      if (ok) {
                                        setResetPwdStaffId(null);
                                        setResetPwdValue("");
                                      }
                                    }}
                                    className="flex flex-wrap items-center gap-2"
                                  >
                                    <Input
                                      type="password"
                                      required
                                      minLength={8}
                                      value={resetPwdValue}
                                      onChange={(e) =>
                                        setResetPwdValue(e.target.value)
                                      }
                                      placeholder="New password (min 8 chars)"
                                      className="h-8 max-w-xs bg-card text-xs"
                                    />
                                    <Button type="submit" size="sm">
                                      Save password
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setResetPwdStaffId(null)}
                                    >
                                      Cancel
                                    </Button>
                                  </form>
                                </TableCell>
                              </TableRow>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-4">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="border-b border-border px-5 py-3.5">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Add staff account
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  <form onSubmit={handleCreateStaff} className="space-y-3.5">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Full name
                      </Label>
                      <Input
                        type="text"
                        required
                        value={newStaff.name}
                        onChange={(e) =>
                          setNewStaff((s) => ({ ...s, name: e.target.value }))
                        }
                        placeholder="Front Desk 2"
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Username
                      </Label>
                      <Input
                        type="text"
                        required
                        value={newStaff.username}
                        onChange={(e) =>
                          setNewStaff((s) => ({
                            ...s,
                            username: e.target.value,
                          }))
                        }
                        placeholder="desk2"
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Password
                      </Label>
                      <Input
                        type="password"
                        required
                        minLength={8}
                        value={newStaff.password}
                        onChange={(e) =>
                          setNewStaff((s) => ({
                            ...s,
                            password: e.target.value,
                          }))
                        }
                        placeholder="Min 8 chars"
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Role
                      </Label>
                      <Select
                        value={newStaff.role}
                        items={STAFF_ROLE_ITEMS}
                        onValueChange={(val) => {
                          if (!val) return;
                          setNewStaff((s) => ({
                            ...s,
                            role: val as "RECEPTION" | "CLINIC_ADMIN",
                          }));
                        }}
                      >
                        <SelectTrigger className="h-9 w-full bg-card text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="RECEPTION">Reception</SelectItem>
                          <SelectItem value="CLINIC_ADMIN">
                            Clinic Admin
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <Button
                      type="submit"
                      disabled={busyKey === "create-staff"}
                      className="h-9 w-full"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Create staff account
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* SECTION 4: WAITING ROOM TV DISPLAYS */}
        {activeTab === "displays" && (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="min-w-0 space-y-4 lg:col-span-8">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="flex flex-row items-center justify-between border-b border-border px-5 py-3.5">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Configured TV displays
                  </CardTitle>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {displays.length}/{settings.maxDisplays}
                  </span>
                </CardHeader>
                <CardContent className="divide-y divide-border p-0">
                  {displays.map((disp) => {
                    const displayUrl = `${origin}/display/${disp.displayKey}`;
                    return (
                      <div key={disp.id} className="p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <Monitor className="h-4 w-4 text-accent-clinical" />
                              <h3 className="text-sm font-semibold text-foreground">
                                {disp.name}
                              </h3>
                              <Badge
                                variant="outline"
                                className="h-5.5 gap-1.5 rounded-md bg-secondary text-[11px] font-medium text-foreground"
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    disp.isActive
                                      ? "bg-emerald-600"
                                      : "bg-slate-400"
                                  }`}
                                />
                                {disp.isActive ? "Active" : "Disabled"}
                              </Badge>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">
                              /display/{disp.displayKey}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              Doctors:{" "}
                              {disp.doctorFilterIds.length === 0
                                ? "All active doctors"
                                : doctors
                                    .filter((d) =>
                                      disp.doctorFilterIds.includes(d.id),
                                    )
                                    .map(
                                      (d) =>
                                        `${d.tokenPrefix} (${d.displayName})`,
                                    )
                                    .join(", ") || "Filtered"}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => copyText(disp.id, displayUrl)}
                            >
                              {copiedKey === disp.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              {copiedKey === disp.id ? "Copied" : "Copy URL"}
                            </Button>

                            <Link
                              href={`/display/${disp.displayKey}`}
                              target="_blank"
                              className={buttonVariants({
                                variant: "outline",
                                size: "sm",
                              })}
                            >
                              Open TV
                              <ExternalLink className="h-3 w-3 text-muted-foreground" />
                            </Link>

                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Rotate display key for "${disp.name}"? Old TV URLs will stop working.`,
                                  )
                                ) {
                                  patchDisplay(
                                    disp.id,
                                    { rotateKey: true },
                                    "Display key rotated.",
                                  );
                                }
                              }}
                            >
                              <RefreshCw className="h-3 w-3" />
                              Rotate
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEditingDisplayId(
                                  editingDisplayId === disp.id ? null : disp.id,
                                );
                                setEditDisplayName(disp.name);
                                setEditDisplayFilterIds(disp.doctorFilterIds);
                              }}
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              onClick={() => handleDeleteDisplay(disp)}
                              className="text-muted-foreground hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                              title="Delete display"
                              aria-label={`Delete ${disp.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        {editingDisplayId === disp.id && (
                          <form
                            onSubmit={async (e) => {
                              e.preventDefault();
                              const ok = await patchDisplay(
                                disp.id,
                                {
                                  name: editDisplayName,
                                  doctorFilterIds: editDisplayFilterIds,
                                },
                                "Display updated.",
                              );
                              if (ok) setEditingDisplayId(null);
                            }}
                            className="mt-4 space-y-3 rounded-lg border border-border bg-secondary/40 p-4"
                          >
                            <div className="space-y-1">
                              <Label className="text-[11px] font-semibold text-foreground">
                                Screen name
                              </Label>
                              <Input
                                type="text"
                                required
                                value={editDisplayName}
                                onChange={(e) =>
                                  setEditDisplayName(e.target.value)
                                }
                                className="h-8 bg-card text-xs"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[11px] font-semibold text-foreground">
                                Filter doctors (leave all unchecked to show all)
                              </Label>
                              <div className="flex flex-wrap gap-2">
                                {doctors.map((doc) => {
                                  const checked = editDisplayFilterIds.includes(
                                    doc.id,
                                  );
                                  return (
                                    <label
                                      key={doc.id}
                                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs cursor-pointer"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setEditDisplayFilterIds((prev) =>
                                            checked
                                              ? prev.filter((x) => x !== doc.id)
                                              : [...prev, doc.id],
                                          )
                                        }
                                      />
                                      <span className="font-mono font-semibold">
                                        {doc.tokenPrefix}
                                      </span>
                                      <span>{doc.displayName}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button type="submit" size="sm">
                                Save
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                  patchDisplay(
                                    disp.id,
                                    { isActive: !disp.isActive },
                                    `Display ${disp.isActive ? "disabled" : "enabled"}.`,
                                  )
                                }
                              >
                                {disp.isActive
                                  ? "Disable screen"
                                  : "Enable screen"}
                              </Button>
                            </div>
                          </form>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-4">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="border-b border-border px-5 py-3.5">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Add waiting room TV
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  <form onSubmit={handleCreateDisplay} className="space-y-3.5">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Screen name
                      </Label>
                      <Input
                        type="text"
                        required
                        value={newDisplayName}
                        onChange={(e) => setNewDisplayName(e.target.value)}
                        placeholder="First Floor Waiting TV"
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold text-foreground">
                        Doctor filter (optional)
                      </Label>
                      <div className="space-y-1.5">
                        {doctors.map((doc) => {
                          const checked = newDisplayFilterIds.includes(doc.id);
                          return (
                            <label
                              key={doc.id}
                              className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setNewDisplayFilterIds((prev) =>
                                    checked
                                      ? prev.filter((x) => x !== doc.id)
                                      : [...prev, doc.id],
                                  )
                                }
                              />
                              <span className="font-mono font-semibold">
                                {doc.tokenPrefix}
                              </span>
                              <span>
                                {doc.displayName} ({doc.roomNumber})
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <Button
                      type="submit"
                      disabled={busyKey === "create-display"}
                      className="h-9 w-full"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Create TV screen
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* SECTION 5: CLINIC SETTINGS */}
        {activeTab === "settings" && (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <div>
                    <CardTitle className="text-sm font-semibold text-foreground">
                      Queue &amp; display policy
                    </CardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      Manage queue availability, lobby privacy masking, and
                      voice alerts.
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent className="p-5 space-y-4">
                  <div className="divide-y divide-border">
                    {[
                      {
                        key: "isQueueOpen" as const,
                        title: "Queue open",
                        desc: "Allow new token issuance at reception.",
                      },
                      {
                        key: "maskPatientName" as const,
                        title: "Mask patient names on lobby TV",
                        desc: "Shows masked initials (e.g. R*** V***) on waiting displays.",
                      },
                      {
                        key: "voiceAnnounce" as const,
                        title: "TV voice announcements",
                        desc: "Speaks token number and room on waiting room TV monitors.",
                      },
                    ].map((item) => {
                      const enabled = settings[item.key];
                      return (
                        <div
                          key={item.key}
                          className="flex items-center justify-between gap-4 py-3"
                        >
                          <div>
                            <div className="text-xs font-semibold text-foreground">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {item.desc}
                            </div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            aria-label={item.title}
                            disabled={busyKey === "settings"}
                            onClick={() =>
                              patchSettings(
                                { [item.key]: !enabled },
                                `${item.title} ${!enabled ? "enabled" : "disabled"}.`,
                              )
                            }
                            className={`relative inline-flex h-5 w-10 shrink-0 rounded-full transition-colors ${
                              enabled ? "bg-accent-clinical" : "bg-slate-300"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 translate-y-0.5 rounded-full bg-white shadow-xs transition-transform ${
                                enabled ? "translate-x-5" : "translate-x-0.5"
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="lg:col-span-6">
              <Card className="border border-border bg-card py-0 ring-0 shadow-none">
                <CardHeader className="border-b border-border px-5 py-4">
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Clinic profile &amp; TV ticker
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      patchSettings(
                        {
                          name: settingsForm.name,
                          phone: settingsForm.phone || null,
                          address: settingsForm.address || null,
                          tickerMessage: settingsForm.tickerMessage,
                        },
                        "Clinic profile and ticker saved.",
                      );
                    }}
                    className="space-y-4"
                  >
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Clinic name
                      </Label>
                      <Input
                        type="text"
                        required
                        value={settingsForm.name}
                        onChange={(e) =>
                          setSettingsForm((f) => ({
                            ...f,
                            name: e.target.value,
                          }))
                        }
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Phone
                      </Label>
                      <Input
                        type="text"
                        value={settingsForm.phone}
                        onChange={(e) =>
                          setSettingsForm((f) => ({
                            ...f,
                            phone: e.target.value,
                          }))
                        }
                        className="h-9 bg-card text-xs tabular-nums"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        Address
                      </Label>
                      <Input
                        type="text"
                        value={settingsForm.address}
                        onChange={(e) =>
                          setSettingsForm((f) => ({
                            ...f,
                            address: e.target.value,
                          }))
                        }
                        className="h-9 bg-card text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-foreground">
                        TV bottom ticker message
                      </Label>
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={settingsForm.tickerMessage}
                        onChange={(e) =>
                          setSettingsForm((f) => ({
                            ...f,
                            tickerMessage: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                      />
                    </div>

                    <Button type="submit" disabled={busyKey === "settings"}>
                      Save clinic settings
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </ClinicShell>
  );
}
