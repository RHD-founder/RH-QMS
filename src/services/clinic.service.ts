import { randomBytes } from "node:crypto";
import type { Clinic } from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  formatClinicDateTime,
  getClinicQueueDate,
  normalizePhone,
  resolveDateWindowForPreset,
  type AnalyticsRangePreset,
} from "@/lib/db/date";
import { bumpAndPublishClinicQueue, publishClinicEvent } from "@/lib/events/queue-bus";
import { ServiceError } from "@/lib/http/api-response";
import { hashPassword } from "@/lib/security/password";
import type {
  AdminAnalyticsDto,
  AdminDisplayDto,
  AdminDoctorDto,
  AdminPatientHistoryDto,
  AdminStaffDto,
  ClinicSettingsDto,
  CreateDisplayRequest,
  CreateDoctorRequest,
  CreateStaffRequest,
  DoctorAnalyticsRowDto,
  UpdateClinicSettingsRequest,
  UpdateDisplayRequest,
  UpdateDoctorRequest,
  UpdateStaffRequest,
} from "@/types/qms";

function randomKey(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString("hex")}`;
}

export function toClinicSettingsDto(clinic: Clinic): ClinicSettingsDto {
  return {
    id: clinic.id,
    slug: clinic.slug,
    name: clinic.name,
    phone: clinic.phone,
    address: clinic.address,
    timezone: clinic.timezone,
    status: clinic.status,
    isQueueOpen: clinic.isQueueOpen,
    qrCheckInKey: clinic.qrCheckInKey,
    qrEnabled: clinic.qrEnabled,
    qrAutoIssueToken: clinic.qrAutoIssueToken,
    qrRequirePin: clinic.qrRequirePin,
    qrDailyPin: clinic.qrDailyPin,
    maxDoctors: clinic.maxDoctors,
    maxDisplays: clinic.maxDisplays,
    maskPatientName: clinic.maskPatientName,
    voiceAnnounce: clinic.voiceAnnounce,
    tickerMessage: clinic.tickerMessage,
    queueVersion: clinic.queueVersion,
  };
}

export async function getClinicBySlugOrThrow(slug: string): Promise<Clinic> {
  const clinic = await prisma.clinic.findUnique({
    where: { slug: slug.trim().toLowerCase() },
  });
  if (!clinic) {
    throw new ServiceError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }
  return clinic;
}

export async function getClinicSettings(clinicId: string): Promise<ClinicSettingsDto> {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) {
    throw new ServiceError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }
  return toClinicSettingsDto(clinic);
}

export async function updateClinicSettings(
  clinicId: string,
  input: UpdateClinicSettingsRequest,
): Promise<ClinicSettingsDto> {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) {
    throw new ServiceError("Clinic not found", 404, "CLINIC_NOT_FOUND");
  }

  const nextRequirePin = input.qrRequirePin ?? clinic.qrRequirePin;
  const nextDailyPin =
    input.qrDailyPin !== undefined
      ? input.qrDailyPin?.trim() || null
      : clinic.qrDailyPin;

  if (nextRequirePin && (!nextDailyPin || !/^\d{4}$/.test(nextDailyPin))) {
    throw new ServiceError(
      "A 4-digit Daily PIN is required when QR PIN protection is enabled.",
      400,
      "INVALID_DAILY_PIN",
    );
  }

  const updated = await prisma.clinic.update({
    where: { id: clinicId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
      ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
      ...(input.maskPatientName !== undefined ? { maskPatientName: input.maskPatientName } : {}),
      ...(input.voiceAnnounce !== undefined ? { voiceAnnounce: input.voiceAnnounce } : {}),
      ...(input.tickerMessage !== undefined
        ? { tickerMessage: input.tickerMessage.trim() }
        : {}),
      ...(input.qrEnabled !== undefined ? { qrEnabled: input.qrEnabled } : {}),
      ...(input.qrAutoIssueToken !== undefined
        ? { qrAutoIssueToken: input.qrAutoIssueToken }
        : {}),
      ...(input.qrRequirePin !== undefined ? { qrRequirePin: input.qrRequirePin } : {}),
      ...(input.qrDailyPin !== undefined ? { qrDailyPin: nextDailyPin } : {}),
      ...(input.isQueueOpen !== undefined ? { isQueueOpen: input.isQueueOpen } : {}),
      ...(input.rotateQrKey ? { qrCheckInKey: randomKey(`${clinic.slug}-qr`) } : {}),
      queueVersion: { increment: 1 },
    },
  });

  publishClinicEvent({
    clinicId: updated.id,
    queueVersion: updated.queueVersion,
    type: "QUEUE_UPDATED",
  });

  return toClinicSettingsDto(updated);
}

export async function listDoctors(clinicId: string): Promise<AdminDoctorDto[]> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { timezone: true },
  });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  const queueDate = getClinicQueueDate(clinic.timezone);

  const doctors = await prisma.doctorProfile.findMany({
    where: { clinicId },
    orderBy: [{ tokenPrefix: "asc" }, { createdAt: "asc" }],
    include: {
      user: {
        select: { id: true, name: true, username: true, isActive: true },
      },
    },
  });

  const waitingCounts = await prisma.queueToken.groupBy({
    by: ["doctorId"],
    where: { clinicId, queueDate, status: "WAITING" },
    _count: { _all: true },
  });
  const countMap = new Map(waitingCounts.map((w) => [w.doctorId, w._count._all]));

  return doctors.map((d) => ({
    id: d.id,
    userId: d.userId,
    name: d.user.name,
    username: d.user.username,
    displayName: d.displayName,
    specialty: d.specialty,
    roomNumber: d.roomNumber,
    tokenPrefix: d.tokenPrefix,
    availability: d.availability,
    avgConsultMins: d.avgConsultMins,
    isActive: d.isActive && d.user.isActive,
    createdAt: d.createdAt.toISOString(),
    waitingCount: countMap.get(d.id) ?? 0,
  }));
}

export async function createDoctor(
  clinicId: string,
  input: CreateDoctorRequest,
): Promise<AdminDoctorDto> {
  const username = input.username.trim().toLowerCase();
  const tokenPrefix = input.tokenPrefix.trim().toUpperCase();
  const displayName = input.displayName.trim();
  const specialty = input.specialty.trim() || "General Medicine";
  const roomNumber = input.roomNumber.trim();
  const avgConsultMins = Math.max(1, Math.min(120, input.avgConsultMins ?? 8));

  if (!username || !input.password || !displayName || !roomNumber || !tokenPrefix) {
    throw new ServiceError("All doctor fields are required.", 400);
  }
  if (!/^[A-Z0-9]{1,4}$/.test(tokenPrefix)) {
    throw new ServiceError("Token prefix must be 1–4 uppercase letters or digits.", 400);
  }

  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    include: { _count: { select: { doctors: true } } },
  });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  if (clinic._count.doctors >= clinic.maxDoctors) {
    throw new ServiceError(
      `Doctor quota reached (${clinic._count.doctors}/${clinic.maxDoctors}). Contact operator to increase maxDoctors.`,
      403,
      "QUOTA_EXCEEDED",
    );
  }

  const [existingUser, existingPrefix] = await Promise.all([
    prisma.user.findUnique({ where: { clinicId_username: { clinicId, username } } }),
    prisma.doctorProfile.findUnique({
      where: { clinicId_tokenPrefix: { clinicId, tokenPrefix } },
    }),
  ]);

  if (existingUser) {
    throw new ServiceError(`Username '${username}' is already taken.`, 409, "USERNAME_EXISTS");
  }
  if (existingPrefix) {
    throw new ServiceError(
      `Token prefix '${tokenPrefix}' is already assigned to another doctor.`,
      409,
      "PREFIX_EXISTS",
    );
  }

  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        clinicId,
        name: input.name?.trim() || displayName,
        username,
        passwordHash,
        role: "DOCTOR",
        isActive: true,
        doctorProfile: {
          create: {
            clinicId,
            displayName,
            specialty,
            roomNumber,
            tokenPrefix,
            availability: "AVAILABLE",
            avgConsultMins,
            isActive: true,
          },
        },
      },
      include: { doctorProfile: true },
    });
    return user;
  });

  if (!created.doctorProfile) {
    throw new ServiceError("Failed to create doctor profile", 500);
  }

  await bumpAndPublishClinicQueue(clinicId);

  return {
    id: created.doctorProfile.id,
    userId: created.id,
    name: created.name,
    username: created.username,
    displayName: created.doctorProfile.displayName,
    specialty: created.doctorProfile.specialty,
    roomNumber: created.doctorProfile.roomNumber,
    tokenPrefix: created.doctorProfile.tokenPrefix,
    availability: created.doctorProfile.availability,
    avgConsultMins: created.doctorProfile.avgConsultMins,
    isActive: created.doctorProfile.isActive,
    createdAt: created.doctorProfile.createdAt.toISOString(),
    waitingCount: 0,
  };
}

export async function updateDoctor(
  clinicId: string,
  doctorId: string,
  input: UpdateDoctorRequest,
): Promise<AdminDoctorDto> {
  const doctor = await prisma.doctorProfile.findFirst({
    where: { id: doctorId, clinicId },
    include: { user: true },
  });
  if (!doctor) {
    throw new ServiceError("Doctor not found", 404, "DOCTOR_NOT_FOUND");
  }

  let nextPrefix = doctor.tokenPrefix;
  if (input.tokenPrefix !== undefined) {
    nextPrefix = input.tokenPrefix.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,4}$/.test(nextPrefix)) {
      throw new ServiceError("Token prefix must be 1–4 uppercase letters or digits.", 400);
    }
    if (nextPrefix !== doctor.tokenPrefix) {
      const conflict = await prisma.doctorProfile.findUnique({
        where: { clinicId_tokenPrefix: { clinicId, tokenPrefix: nextPrefix } },
      });
      if (conflict) {
        throw new ServiceError(`Token prefix '${nextPrefix}' is already in use.`, 409);
      }
    }
  }

  const passwordHash = input.password ? await hashPassword(input.password) : undefined;

  const updated = await prisma.$transaction(async (tx) => {
    const profile = await tx.doctorProfile.update({
      where: { id: doctorId },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName.trim() } : {}),
        ...(input.specialty !== undefined ? { specialty: input.specialty.trim() } : {}),
        ...(input.roomNumber !== undefined ? { roomNumber: input.roomNumber.trim() } : {}),
        ...(input.tokenPrefix !== undefined ? { tokenPrefix: nextPrefix } : {}),
        ...(input.availability !== undefined ? { availability: input.availability } : {}),
        ...(input.avgConsultMins !== undefined
          ? { avgConsultMins: Math.max(1, Math.min(120, input.avgConsultMins)) }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    const shouldRevoke = Boolean(passwordHash) || input.isActive === false;
    const user = await tx.user.update({
      where: { id: doctor.userId },
      data: {
        ...(input.displayName !== undefined ? { name: input.displayName.trim() } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(passwordHash ? { passwordHash } : {}),
        ...(shouldRevoke ? { sessionVersion: { increment: 1 } } : {}),
      },
    });

    return { profile, user };
  });

  await bumpAndPublishClinicQueue(clinicId);

  return {
    id: updated.profile.id,
    userId: updated.user.id,
    name: updated.user.name,
    username: updated.user.username,
    displayName: updated.profile.displayName,
    specialty: updated.profile.specialty,
    roomNumber: updated.profile.roomNumber,
    tokenPrefix: updated.profile.tokenPrefix,
    availability: updated.profile.availability,
    avgConsultMins: updated.profile.avgConsultMins,
    isActive: updated.profile.isActive && updated.user.isActive,
    createdAt: updated.profile.createdAt.toISOString(),
  };
}

export async function listStaff(clinicId: string): Promise<AdminStaffDto[]> {
  const users = await prisma.user.findMany({
    where: { clinicId },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    include: { doctorProfile: { select: { id: true } } },
  });

  return users.map((u) => ({
    id: u.id,
    name: u.name,
    username: u.username,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt.toISOString(),
    doctorId: u.doctorProfile?.id ?? null,
  }));
}

export async function createStaff(
  clinicId: string,
  input: CreateStaffRequest,
): Promise<AdminStaffDto> {
  const username = input.username.trim().toLowerCase();
  const name = input.name.trim();
  if (!username || !name || !input.password) {
    throw new ServiceError("Name, username, and password are required.", 400);
  }
  if (input.role !== "CLINIC_ADMIN" && input.role !== "RECEPTION") {
    throw new ServiceError("Staff role must be CLINIC_ADMIN or RECEPTION.", 400);
  }

  const existing = await prisma.user.findUnique({
    where: { clinicId_username: { clinicId, username } },
  });
  if (existing) {
    throw new ServiceError(`Username '${username}' already exists.`, 409, "USERNAME_EXISTS");
  }

  const passwordHash = await hashPassword(input.password);
  const created = await prisma.user.create({
    data: {
      clinicId,
      name,
      username,
      passwordHash,
      role: input.role,
      isActive: true,
    },
  });

  return {
    id: created.id,
    name: created.name,
    username: created.username,
    role: created.role,
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
    doctorId: null,
  };
}

export async function updateStaff(
  clinicId: string,
  staffUserId: string,
  input: UpdateStaffRequest,
  actorUserId: string,
): Promise<AdminStaffDto> {
  const user = await prisma.user.findFirst({
    where: { id: staffUserId, clinicId },
    include: { doctorProfile: { select: { id: true } } },
  });
  if (!user) {
    throw new ServiceError("Staff account not found", 404, "STAFF_NOT_FOUND");
  }
  if (user.id === actorUserId && input.isActive === false) {
    throw new ServiceError("You cannot deactivate your own account.", 400);
  }
  if (user.id === actorUserId && input.role && input.role !== user.role) {
    throw new ServiceError("You cannot change your own role.", 400);
  }
  if (user.role === "DOCTOR" && input.role) {
    throw new ServiceError("Doctor account roles cannot be changed here.", 400);
  }

  const passwordHash = input.password ? await hashPassword(input.password) : undefined;
  const shouldRevoke =
    Boolean(passwordHash) ||
    (input.role !== undefined && input.role !== user.role) ||
    input.isActive === false;

  const updated = await prisma.$transaction(async (tx) => {
    const nextUser = await tx.user.update({
      where: { id: staffUserId },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.role !== undefined && user.role !== "DOCTOR" ? { role: input.role } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(passwordHash ? { passwordHash } : {}),
        ...(shouldRevoke ? { sessionVersion: { increment: 1 } } : {}),
      },
      include: { doctorProfile: { select: { id: true } } },
    });

    if (user.role === "DOCTOR" && user.doctorProfile && input.isActive !== undefined) {
      await tx.doctorProfile.update({
        where: { id: user.doctorProfile.id },
        data: { isActive: input.isActive },
      });
    }

    return nextUser;
  });

  return {
    id: updated.id,
    name: updated.name,
    username: updated.username,
    role: updated.role,
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
    doctorId: updated.doctorProfile?.id ?? null,
  };
}

export async function listDisplays(clinicId: string): Promise<AdminDisplayDto[]> {
  const displays = await prisma.displayScreen.findMany({
    where: { clinicId },
    orderBy: { createdAt: "asc" },
  });
  return displays.map((d) => ({
    id: d.id,
    name: d.name,
    displayKey: d.displayKey,
    doctorFilterIds: d.doctorFilterIds,
    isActive: d.isActive,
    createdAt: d.createdAt.toISOString(),
  }));
}

async function validateClinicDoctorFilterIds(
  clinicId: string,
  doctorFilterIds: string[],
): Promise<string[]> {
  const uniqueIds = Array.from(new Set(doctorFilterIds));
  if (uniqueIds.length === 0) return [];
  const count = await prisma.doctorProfile.count({
    where: { clinicId, id: { in: uniqueIds } },
  });
  if (count !== uniqueIds.length) {
    throw new ServiceError(
      "One or more selected doctors do not belong to this clinic.",
      400,
      "INVALID_DOCTOR_FILTER",
    );
  }
  return uniqueIds;
}

export async function createDisplay(
  clinicId: string,
  input: CreateDisplayRequest,
): Promise<AdminDisplayDto> {
  const name = input.name.trim();
  if (!name) {
    throw new ServiceError("Display screen name is required.", 400);
  }

  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    include: { _count: { select: { displayScreens: true } } },
  });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  if (clinic._count.displayScreens >= clinic.maxDisplays) {
    throw new ServiceError(
      `Display screen quota reached (${clinic._count.displayScreens}/${clinic.maxDisplays}). Contact operator to increase maxDisplays.`,
      403,
      "QUOTA_EXCEEDED",
    );
  }

  const verifiedFilterIds = await validateClinicDoctorFilterIds(
    clinicId,
    input.doctorFilterIds ?? [],
  );

  const created = await prisma.displayScreen.create({
    data: {
      clinicId,
      name,
      displayKey: randomKey(`${clinic.slug}-tv`),
      doctorFilterIds: verifiedFilterIds,
      isActive: true,
    },
  });

  return {
    id: created.id,
    name: created.name,
    displayKey: created.displayKey,
    doctorFilterIds: created.doctorFilterIds,
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function updateDisplay(
  clinicId: string,
  displayId: string,
  input: UpdateDisplayRequest,
): Promise<AdminDisplayDto> {
  const existing = await prisma.displayScreen.findFirst({
    where: { id: displayId, clinicId },
    include: { clinic: { select: { slug: true } } },
  });
  if (!existing) {
    throw new ServiceError("Display screen not found", 404, "DISPLAY_NOT_FOUND");
  }

  const verifiedFilterIds =
    input.doctorFilterIds !== undefined
      ? await validateClinicDoctorFilterIds(clinicId, input.doctorFilterIds)
      : undefined;

  const updated = await prisma.displayScreen.update({
    where: { id: displayId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(verifiedFilterIds !== undefined ? { doctorFilterIds: verifiedFilterIds } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.rotateKey ? { displayKey: randomKey(`${existing.clinic.slug}-tv`) } : {}),
    },
  });

  await bumpAndPublishClinicQueue(clinicId);

  return {
    id: updated.id,
    name: updated.name,
    displayKey: updated.displayKey,
    doctorFilterIds: updated.doctorFilterIds,
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function deleteDisplay(clinicId: string, displayId: string): Promise<void> {
  const existing = await prisma.displayScreen.findFirst({
    where: { id: displayId, clinicId },
  });
  if (!existing) {
    throw new ServiceError("Display screen not found", 404, "DISPLAY_NOT_FOUND");
  }
  await prisma.displayScreen.delete({ where: { id: displayId } });
}

export interface AnalyticsQueryOptions {
  date?: string | null;
  from?: string | null;
  to?: string | null;
  range?: string | null;
}

const VALID_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ANALYTICS_PRESETS: ReadonlySet<AnalyticsRangePreset> = new Set([
  "today",
  "yesterday",
  "day_before",
  "week",
  "month",
]);

function assertValidDateString(value: string): string {
  const trimmed = value.trim();
  if (!VALID_DATE_RE.test(trimmed)) {
    throw new ServiceError("Invalid date format (expected YYYY-MM-DD).", 400);
  }
  return trimmed;
}

function resolveAnalyticsWindow(
  input: string | AnalyticsQueryOptions | null | undefined,
  timezone: string,
): { fromDate: string; toDate: string; todayDate: string; isLive: boolean; label: string } {
  const todayDate = getClinicQueueDate(timezone);
  const opts: AnalyticsQueryOptions =
    typeof input === "string" ? { date: input } : (input ?? {});

  const range = opts.range?.trim() as AnalyticsRangePreset | undefined;
  if (range && ANALYTICS_PRESETS.has(range)) {
    const { fromDate, toDate } = resolveDateWindowForPreset(range, todayDate);
    return {
      fromDate,
      toDate,
      todayDate,
      isLive: toDate === todayDate,
      label: fromDate === toDate ? fromDate : `${fromDate} to ${toDate}`,
    };
  }

  if (opts.from?.trim() || opts.to?.trim()) {
    const fromDate = opts.from?.trim()
      ? assertValidDateString(opts.from)
      : assertValidDateString(opts.to!);
    const toDate = opts.to?.trim()
      ? assertValidDateString(opts.to)
      : fromDate;
    if (fromDate > toDate) {
      throw new ServiceError("Start date must be on or before end date.", 400);
    }
    return {
      fromDate,
      toDate,
      todayDate,
      isLive: fromDate <= todayDate && todayDate <= toDate,
      label: fromDate === toDate ? fromDate : `${fromDate} to ${toDate}`,
    };
  }

  const singleDate = opts.date?.trim()
    ? assertValidDateString(opts.date)
    : todayDate;
  return {
    fromDate: singleDate,
    toDate: singleDate,
    todayDate,
    isLive: singleDate === todayDate,
    label: singleDate,
  };
}

export async function getDailyAnalytics(
  clinicId: string,
  input?: string | AnalyticsQueryOptions | null,
): Promise<AdminAnalyticsDto> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { timezone: true },
  });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  const { fromDate, toDate, todayDate, isLive, label } = resolveAnalyticsWindow(
    input,
    clinic.timezone,
  );
  const dateFilter =
    fromDate === toDate ? fromDate : { gte: fromDate, lte: toDate };

  const [doctors, tokens] = await Promise.all([
    prisma.doctorProfile.findMany({
      where: { clinicId },
      orderBy: [{ tokenPrefix: "asc" }, { createdAt: "asc" }],
    }),
    prisma.queueToken.findMany({
      where: { clinicId, queueDate: dateFilter },
      select: {
        id: true,
        doctorId: true,
        status: true,
        source: true,
        calledAt: true,
        completedAt: true,
        createdAt: true,
      },
    }),
  ]);

  let completedCount = 0;
  let waitingCount = 0;
  let inConsultationCount = 0;
  let pendingApprovalCount = 0;
  let onHoldCount = 0;
  let skippedCount = 0;
  let noShowCount = 0;
  let cancelledCount = 0;
  let expiredEodCount = 0;
  let qrCheckInCount = 0;
  let receptionCount = 0;

  let waitSumMs = 0;
  let waitCount = 0;
  let consultSumMs = 0;
  let consultCount = 0;

  const docStats = new Map<
    string,
    {
      total: number;
      completed: number;
      waiting: number;
      inConsultation: number;
      noShow: number;
      waitSumMs: number;
      waitCount: number;
    }
  >();

  for (const doc of doctors) {
    docStats.set(doc.id, {
      total: 0,
      completed: 0,
      waiting: 0,
      inConsultation: 0,
      noShow: 0,
      waitSumMs: 0,
      waitCount: 0,
    });
  }

  for (const t of tokens) {
    if (t.source === "QR_SELF") qrCheckInCount += 1;
    else receptionCount += 1;

    switch (t.status) {
      case "COMPLETED":
        completedCount += 1;
        break;
      case "WAITING":
        waitingCount += 1;
        break;
      case "IN_CONSULTATION":
        inConsultationCount += 1;
        break;
      case "PENDING_APPROVAL":
        pendingApprovalCount += 1;
        break;
      case "ON_HOLD":
        onHoldCount += 1;
        break;
      case "SKIPPED":
        skippedCount += 1;
        break;
      case "NO_SHOW":
        noShowCount += 1;
        break;
      case "CANCELLED":
        cancelledCount += 1;
        break;
      case "EXPIRED_EOD":
        expiredEodCount += 1;
        break;
    }

    const row = docStats.get(t.doctorId);
    if (row) {
      row.total += 1;
      if (t.status === "COMPLETED") row.completed += 1;
      if (t.status === "WAITING") row.waiting += 1;
      if (t.status === "IN_CONSULTATION") row.inConsultation += 1;
      if (t.status === "NO_SHOW") row.noShow += 1;
    }

    if (t.calledAt) {
      const waitMs = Math.max(0, t.calledAt.getTime() - t.createdAt.getTime());
      waitSumMs += waitMs;
      waitCount += 1;
      if (row) {
        row.waitSumMs += waitMs;
        row.waitCount += 1;
      }
    }

    if (t.calledAt && t.completedAt) {
      const consultMs = Math.max(0, t.completedAt.getTime() - t.calledAt.getTime());
      consultSumMs += consultMs;
      consultCount += 1;
    }
  }

  const byDoctor: DoctorAnalyticsRowDto[] = doctors.map((doc) => {
    const st = docStats.get(doc.id)!;
    return {
      doctorId: doc.id,
      displayName: doc.displayName,
      tokenPrefix: doc.tokenPrefix,
      roomNumber: doc.roomNumber,
      total: st.total,
      completed: st.completed,
      waiting: st.waiting,
      inConsultation: st.inConsultation,
      noShow: st.noShow,
      avgWaitMins:
        st.waitCount > 0 ? Math.round(st.waitSumMs / st.waitCount / 60000) : null,
    };
  });

  return {
    queueDate: label,
    fromDate,
    toDate,
    todayDate,
    isLive,
    totalTokens: tokens.length,
    completedCount,
    waitingCount,
    inConsultationCount,
    pendingApprovalCount,
    onHoldCount,
    skippedCount,
    noShowCount,
    cancelledCount,
    expiredEodCount,
    qrCheckInCount,
    receptionCount,
    avgWaitMins: waitCount > 0 ? Math.round(waitSumMs / waitCount / 60000) : null,
    avgConsultMins:
      consultCount > 0 ? Math.round(consultSumMs / consultCount / 60000) : null,
    byDoctor,
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  // Neutralize formula prefixes including leading tabs, carriage returns, or spaces
  if (/^[\t\r ]*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportDailyCsv(
  clinicId: string,
  input?: string | AnalyticsQueryOptions | null,
): Promise<{ filename: string; csv: string }> {
  const clinic = await prisma.clinic.findUnique({
    where: { id: clinicId },
    select: { slug: true, timezone: true },
  });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  const { fromDate, toDate } = resolveAnalyticsWindow(input, clinic.timezone);
  const dateFilter =
    fromDate === toDate ? fromDate : { gte: fromDate, lte: toDate };

  const tokens = await prisma.queueToken.findMany({
    where: { clinicId, queueDate: dateFilter },
    orderBy: [{ queueDate: "asc" }, { doctorId: "asc" }, { tokenNumber: "asc" }],
    include: {
      patient: true,
      doctor: true,
    },
  });

  const headers = [
    "Date",
    "Token Code",
    "Doctor",
    "Room",
    "UHID",
    "Patient Name",
    "Phone",
    "Age",
    "Gender",
    "Source",
    "Visit Type",
    "Priority",
    "Status",
    "Recall Count",
    "Created At",
    "Called At",
    "Completed At",
  ];

  const rows = tokens.map((t) =>
    [
      t.queueDate,
      t.tokenCode,
      t.doctor.displayName,
      t.doctor.roomNumber,
      t.patient.uhid,
      t.patient.fullName,
      t.patient.phone,
      t.patient.age,
      t.patient.gender,
      t.source,
      t.visitType,
      t.priority,
      t.status,
      t.recallCount,
      formatClinicDateTime(t.createdAt, clinic.timezone, true),
      formatClinicDateTime(t.calledAt, clinic.timezone, true),
      formatClinicDateTime(t.completedAt, clinic.timezone, true),
    ]
      .map(escapeCsvCell)
      .join(","),
  );

  const safeSlug = clinic.slug.replace(/[^a-z0-9_-]/gi, "-");
  const suffix = fromDate === toDate ? fromDate : `${fromDate}_to_${toDate}`;
  return {
    filename: `${safeSlug}-opd-${suffix}.csv`,
    csv: [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n"),
  };
}

export async function searchAdminPatients(
  clinicId: string,
  query?: string | null,
  limit = 50,
): Promise<AdminPatientHistoryDto[]> {
  const q = query?.trim() ?? "";
  const digits = normalizePhone(q);

  const patients = await prisma.patient.findMany({
    where: {
      clinicId,
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { uhid: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
              {
                tokens: {
                  some: { tokenCode: { contains: q, mode: "insensitive" } },
                },
              },
            ],
          }
        : {}),
    },
    take: limit,
    orderBy: { updatedAt: "desc" },
    include: {
      _count: { select: { tokens: true } },
      tokens: {
        orderBy: [{ createdAt: "desc" }],
        take: 100,
        include: {
          doctor: {
            select: {
              displayName: true,
              roomNumber: true,
              specialty: true,
            },
          },
        },
      },
    },
  });

  return patients
    .map((p): AdminPatientHistoryDto => {
      const visits = p.tokens.map((t) => ({
        id: t.id,
        queueDate: t.queueDate,
        tokenCode: t.tokenCode,
        doctorName: t.doctor.displayName,
        doctorRoom: t.doctor.roomNumber,
        doctorSpecialty: t.doctor.specialty,
        visitType: t.visitType,
        priority: t.priority,
        status: t.status,
        source: t.source,
        notes: t.notes,
        createdAt: t.createdAt.toISOString(),
        calledAt: t.calledAt ? t.calledAt.toISOString() : null,
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      }));
      const completedVisits = visits.filter(
        (v) => v.status === "COMPLETED",
      ).length;

      return {
        id: p.id,
        uhid: p.uhid,
        fullName: p.fullName,
        phone: p.phone,
        age: p.age,
        gender: p.gender,
        createdAt: p.createdAt.toISOString(),
        totalVisits: p._count.tokens,
        completedVisits,
        lastVisitDate: visits[0]?.queueDate ?? null,
        lastVisitAt: visits[0]?.createdAt ?? null,
        visits,
      };
    })
    .sort((a, b) =>
      (b.lastVisitAt ?? b.createdAt).localeCompare(a.lastVisitAt ?? a.createdAt),
    );
}
