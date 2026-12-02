import React from "react";
import { Badge } from "@/components/ui/badge";

const STATUS_STYLES: Record<string, string> = {
  PENDING_APPROVAL: "border-amber-200 bg-amber-50 text-amber-800",
  WAITING: "border-border bg-secondary text-foreground",
  IN_CONSULTATION: "border-emerald-200 bg-emerald-50 text-emerald-800",
  ON_HOLD: "border-amber-200 bg-amber-50 text-amber-800",
  SKIPPED: "border-border bg-muted text-muted-foreground",
  NO_SHOW: "border-rose-200 bg-rose-50 text-rose-800",
  COMPLETED: "border-cyan-200 bg-cyan-50 text-cyan-900",
  TRANSFERRED: "border-border bg-muted text-foreground",
  CANCELLED: "border-border bg-muted text-muted-foreground",
  EXPIRED_EOD: "border-border bg-muted text-muted-foreground",
};

const STATUS_DOTS: Record<string, string> = {
  PENDING_APPROVAL: "bg-amber-600",
  WAITING: "bg-accent-clinical",
  IN_CONSULTATION: "bg-emerald-600",
  ON_HOLD: "bg-amber-600",
  SKIPPED: "bg-slate-400",
  NO_SHOW: "bg-rose-600",
  COMPLETED: "bg-accent-clinical",
  TRANSFERRED: "bg-slate-500",
  CANCELLED: "bg-slate-400",
  EXPIRED_EOD: "bg-slate-400",
};

const STATUS_LABELS: Record<string, string> = {
  PENDING_APPROVAL: "Pending",
  WAITING: "Waiting",
  IN_CONSULTATION: "In room",
  ON_HOLD: "On hold",
  SKIPPED: "Skipped",
  NO_SHOW: "No show",
  COMPLETED: "Completed",
  TRANSFERRED: "Transferred",
  CANCELLED: "Cancelled",
  EXPIRED_EOD: "Closed EOD",
};

export function TokenStatusBadge({ status }: { status: string }) {
  const style =
    STATUS_STYLES[status] || "border-border bg-secondary text-foreground";
  const dot = STATUS_DOTS[status] || "bg-slate-400";
  const label = STATUS_LABELS[status] || status;

  return (
    <Badge
      variant="outline"
      className={`h-5.5 gap-1.5 rounded-md px-2 text-[11px] font-medium ${style}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </Badge>
  );
}

const AVAILABILITY_STYLES: Record<string, string> = {
  AVAILABLE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  ON_BREAK: "border-amber-200 bg-amber-50 text-amber-800",
  OFFLINE: "border-border bg-muted text-muted-foreground",
};

const AVAILABILITY_LABELS: Record<string, string> = {
  AVAILABLE: "Available",
  ON_BREAK: "On break",
  OFFLINE: "Offline",
};

export function DoctorAvailabilityBadge({
  availability,
}: {
  availability: string;
}) {
  const style =
    AVAILABILITY_STYLES[availability] ||
    "border-border bg-muted text-muted-foreground";
  const label = AVAILABILITY_LABELS[availability] || availability;

  return (
    <Badge
      variant="outline"
      className={`h-5.5 gap-1.5 rounded-md px-2 text-[11px] font-medium ${style}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          availability === "AVAILABLE"
            ? "bg-emerald-600"
            : availability === "ON_BREAK"
              ? "bg-amber-600"
              : "bg-slate-400"
        }`}
      />
      {label}
    </Badge>
  );
}
