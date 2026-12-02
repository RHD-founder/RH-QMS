/**
 * Compute YYYY-MM-DD in the clinic's configured IANA timezone (default Asia/Kolkata),
 * avoiding UTC midnight rollover bugs.
 */
export function getClinicQueueDate(timezone = "Asia/Kolkata", now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
}

export type AnalyticsRangePreset =
  | "today"
  | "yesterday"
  | "day_before"
  | "week"
  | "month";

export function shiftQueueDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function resolveDateWindowForPreset(
  preset: AnalyticsRangePreset,
  todayDate: string,
): { fromDate: string; toDate: string } {
  switch (preset) {
    case "today":
      return { fromDate: todayDate, toDate: todayDate };
    case "yesterday": {
      const d = shiftQueueDate(todayDate, -1);
      return { fromDate: d, toDate: d };
    }
    case "day_before": {
      const d = shiftQueueDate(todayDate, -2);
      return { fromDate: d, toDate: d };
    }
    case "week":
      return { fromDate: shiftQueueDate(todayDate, -6), toDate: todayDate };
    case "month":
      return { fromDate: shiftQueueDate(todayDate, -29), toDate: todayDate };
  }
}

export function formatClinicTime(
  iso: string | Date | null | undefined,
  timezone = "Asia/Kolkata",
  includeSeconds = false,
): string {
  if (!iso) return "";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    ...(includeSeconds ? { second: "2-digit" } : {}),
    hour12: true,
  };
  try {
    return new Intl.DateTimeFormat("en-IN", opts).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-IN", {
      ...opts,
      timeZone: "Asia/Kolkata",
    }).format(date);
  }
}

export function formatClinicDateTime(
  iso: string | Date | null | undefined,
  timezone = "Asia/Kolkata",
  includeSeconds = false,
): string {
  if (!iso) return "";
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const opts: Intl.DateTimeFormatOptions = {
    timeZone: timezone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(includeSeconds ? { second: "2-digit" } : {}),
    hour12: true,
  };
  try {
    return new Intl.DateTimeFormat("en-IN", opts).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-IN", {
      ...opts,
      timeZone: "Asia/Kolkata",
    }).format(date);
  }
}

export function normalizePatientName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function maskPatientName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Patient";
  return parts
    .map((part) => (part.length <= 1 ? part : `${part[0]}***`))
    .join(" ");
}
