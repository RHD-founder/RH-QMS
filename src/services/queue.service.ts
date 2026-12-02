import { randomBytes, timingSafeEqual } from "node:crypto";
import type {
  DoctorAvailability,
  Patient,
  Prisma,
  QueueToken,
  TokenAction,
  TokenPriority,
  TokenSource,
  TokenStatus,
  VisitType,
} from "@/generated/prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  getClinicQueueDate,
  maskPatientName,
  normalizePatientName,
  normalizePhone,
} from "@/lib/db/date";
import { publishClinicEvent } from "@/lib/events/queue-bus";
import { ServiceError } from "@/lib/http/api-response";
import { toClinicSettingsDto } from "@/services/clinic.service";
import type {
  CheckInInfoResponse,
  CheckInSubmitRequest,
  CheckInSubmitResponse,
  DisplayAnnouncementDto,
  DoctorQueueResponse,
  DoctorTokenActionRequest,
  IssueTokenRequest,
  PatientDto,
  QueueTokenDto,
  ReceptionDayRequest,
  ReceptionQueueResponse,
  ReceptionTokenActionRequest,
  TrackTokenResponse,
} from "@/types/qms";

const URGENT_ORDER_BASE = BigInt(0);
const NORMAL_ORDER_BASE = BigInt("10000000000000000");

function computeQueueOrder(priority: TokenPriority, tokenNumber: number, timeMs = Date.now()): bigint {
  const base = priority === "URGENT" ? URGENT_ORDER_BASE : NORMAL_ORDER_BASE;
  return base + BigInt(timeMs) * BigInt(1000) + BigInt(tokenNumber % 1000);
}

function generateTrackSecret(): string {
  return randomBytes(12).toString("hex");
}

type TokenWithRelations = QueueToken & {
  patient: Patient;
  doctor: {
    id: string;
    displayName: string;
    specialty: string;
    roomNumber: string;
    tokenPrefix: string;
    availability: DoctorAvailability;
    avgConsultMins: number;
  };
};

export function toPatientDto(p: Patient): PatientDto {
  return {
    id: p.id,
    uhid: p.uhid,
    fullName: p.fullName,
    phone: p.phone,
    age: p.age,
    gender: p.gender,
  };
}

export function toQueueTokenDto(t: TokenWithRelations): QueueTokenDto {
  return {
    id: t.id,
    clinicId: t.clinicId,
    doctorId: t.doctorId,
    patientId: t.patientId,
    queueDate: t.queueDate,
    tokenNumber: t.tokenNumber,
    tokenCode: t.tokenCode,
    queueOrder: t.queueOrder.toString(),
    source: t.source,
    visitType: t.visitType,
    trackSecret: t.trackSecret,
    priority: t.priority,
    status: t.status,
    notes: t.notes,
    transferredToId: t.transferredToId,
    recallCount: t.recallCount,
    calledAt: t.calledAt ? t.calledAt.toISOString() : null,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    patient: toPatientDto(t.patient),
    doctor: {
      id: t.doctor.id,
      displayName: t.doctor.displayName,
      specialty: t.doctor.specialty,
      roomNumber: t.doctor.roomNumber,
      tokenPrefix: t.doctor.tokenPrefix,
      availability: t.doctor.availability,
      avgConsultMins: t.doctor.avgConsultMins,
    },
  };
}

const tokenInclude = {
  patient: true,
  doctor: {
    select: {
      id: true,
      displayName: true,
      specialty: true,
      roomNumber: true,
      tokenPrefix: true,
      availability: true,
      avgConsultMins: true,
    },
  },
} as const;

async function resolveOrCreatePatient(
  tx: Prisma.TransactionClient,
  clinicId: string,
  clinicSlug: string,
  input: {
    patientId?: string;
    fullName?: string;
    phone?: string;
    age?: number | null;
    gender?: string | null;
    requirePhoneMatch?: boolean;
  },
): Promise<Patient> {
  if (input.patientId) {
    const normalizedInputPhone = input.phone ? normalizePhone(input.phone) : "";
    if (input.requirePhoneMatch && normalizedInputPhone.length < 7) {
      throw new ServiceError("Valid phone number is required.", 400);
    }
    const existingById = await tx.patient.findFirst({
      where: {
        id: input.patientId,
        clinicId,
        ...(input.requirePhoneMatch ? { phone: normalizedInputPhone } : {}),
      },
    });
    if (!existingById) {
      throw new ServiceError("Selected patient record not found.", 404, "PATIENT_NOT_FOUND");
    }
    return existingById;
  }

  const phone = normalizePhone(input.phone ?? "");
  const fullName = (input.fullName ?? "").trim().replace(/\s+/g, " ");
  const normalizedName = normalizePatientName(fullName);

  if (phone.length < 7) {
    throw new ServiceError("Valid phone number is required (at least 7 digits).", 400);
  }
  if (normalizedName.length < 2) {
    throw new ServiceError("Patient full name is required.", 400);
  }

  // Serialize per-clinic patient lookup/creation so concurrent requests never collide on UHID or (phone, normalizedName)
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${clinicId}:patient`}))`;

  const existing = await tx.patient.findUnique({
    where: {
      clinicId_phone_normalizedName: { clinicId, phone, normalizedName },
    },
  });

  if (existing) {
    const needAge = existing.age === null && input.age !== undefined && input.age !== null;
    const needGender = !existing.gender && input.gender;
    if (needAge || needGender) {
      return tx.patient.update({
        where: { id: existing.id },
        data: {
          ...(needAge ? { age: input.age } : {}),
          ...(needGender ? { gender: input.gender?.trim() || null } : {}),
        },
      });
    }
    return existing;
  }

  const prefix =
    clinicSlug
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, 2)
      .toUpperCase() || "PT";
  const count = await tx.patient.count({ where: { clinicId } });
  let seq = count + 1;
  let uhid = `${prefix}-${String(seq).padStart(4, "0")}`;

  while (
    await tx.patient.findUnique({ where: { clinicId_uhid: { clinicId, uhid } } })
  ) {
    seq += 1;
    uhid = `${prefix}-${String(seq).padStart(4, "0")}`;
  }

  return tx.patient.create({
    data: {
      clinicId,
      uhid,
      fullName,
      normalizedName,
      phone,
      age: input.age ?? null,
      gender: input.gender?.trim() || null,
    },
  });
}

async function lockDoctorProfile(
  tx: Prisma.TransactionClient,
  clinicId: string,
  doctorId: string,
) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM "DoctorProfile"
    WHERE id = ${doctorId} AND "clinicId" = ${clinicId}
    FOR UPDATE
  `;
  if (rows.length === 0) {
    throw new ServiceError("Doctor chamber not found.", 404, "DOCTOR_NOT_FOUND");
  }
  const doctor = await tx.doctorProfile.findUnique({ where: { id: doctorId } });
  if (!doctor) {
    throw new ServiceError("Doctor chamber not found.", 404, "DOCTOR_NOT_FOUND");
  }
  return doctor;
}

async function allocateDoctorToken(
  tx: Prisma.TransactionClient,
  params: {
    clinicId: string;
    doctorId: string;
    patientId: string;
    queueDate: string;
    source: TokenSource;
    visitType: VisitType;
    priority: TokenPriority;
    status: TokenStatus;
    notes?: string | null;
    actorUserId?: string | null;
    initialAction: TokenAction;
    eventNote?: string | null;
    reuseExisting?: boolean;
  },
): Promise<{ token: TokenWithRelations; queueVersion: number; created: boolean }> {
  const doctor = await lockDoctorProfile(tx, params.clinicId, params.doctorId);
  if (!doctor.isActive) {
    throw new ServiceError("Selected doctor is currently inactive.", 400, "DOCTOR_INACTIVE");
  }

  const existingActive = await tx.queueToken.findFirst({
    where: {
      clinicId: params.clinicId,
      doctorId: params.doctorId,
      patientId: params.patientId,
      queueDate: params.queueDate,
      status: {
        in: ["PENDING_APPROVAL", "WAITING", "IN_CONSULTATION", "ON_HOLD"],
      },
    },
    include: tokenInclude,
  });

  if (existingActive) {
    if (params.reuseExisting === false) {
      throw new ServiceError(
        `Patient already has an active token (${existingActive.tokenCode}) with ${doctor.displayName}.`,
        409,
        "DUPLICATE_ACTIVE_TOKEN",
      );
    }
    const clinic = await tx.clinic.findUniqueOrThrow({
      where: { id: params.clinicId },
      select: { queueVersion: true },
    });
    return { token: existingActive, queueVersion: clinic.queueVersion, created: false };
  }

  const agg = await tx.queueToken.aggregate({
    where: {
      clinicId: params.clinicId,
      doctorId: params.doctorId,
      queueDate: params.queueDate,
    },
    _max: { tokenNumber: true },
  });

  const nextNumber = (agg._max.tokenNumber ?? 0) + 1;
  const tokenCode = `${doctor.tokenPrefix}-${String(nextNumber).padStart(2, "0")}`;
  const queueOrder = computeQueueOrder(params.priority, nextNumber);

  const token = await tx.queueToken.create({
    data: {
      clinicId: params.clinicId,
      doctorId: params.doctorId,
      patientId: params.patientId,
      queueDate: params.queueDate,
      tokenNumber: nextNumber,
      tokenCode,
      queueOrder,
      source: params.source,
      visitType: params.visitType,
      trackSecret: generateTrackSecret(),
      priority: params.priority,
      status: params.status,
      notes: params.notes?.trim() || null,
      events: {
        create: {
          actorUserId: params.actorUserId ?? null,
          action: params.initialAction,
          note: params.eventNote ?? null,
        },
      },
    },
    include: tokenInclude,
  });

  const clinic = await tx.clinic.update({
    where: { id: params.clinicId },
    data: { queueVersion: { increment: 1 } },
    select: { queueVersion: true },
  });

  return { token, queueVersion: clinic.queueVersion, created: true };
}

export async function searchPatientsByPhone(
  clinicId: string,
  phoneRaw: string,
): Promise<PatientDto[]> {
  const digits = normalizePhone(phoneRaw);
  if (digits.length < 3) {
    return [];
  }

  const patients = await prisma.patient.findMany({
    where: {
      clinicId,
      phone: digits.length >= 10 ? digits : { contains: digits },
    },
    orderBy: { createdAt: "asc" },
    take: 20,
  });

  return patients.map(toPatientDto);
}

export async function getReceptionQueue(clinicId: string): Promise<ReceptionQueueResponse> {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  const queueDate = getClinicQueueDate(clinic.timezone);

  const [doctors, tokens, defaultDisplay] = await Promise.all([
    prisma.doctorProfile.findMany({
      where: { clinicId, isActive: true },
      orderBy: [{ tokenPrefix: "asc" }, { createdAt: "asc" }],
    }),
    prisma.queueToken.findMany({
      where: { clinicId, queueDate },
      orderBy: [{ queueOrder: "asc" }, { tokenNumber: "asc" }],
      include: tokenInclude,
    }),
    prisma.displayScreen.findFirst({
      where: { clinicId, isActive: true },
      orderBy: { createdAt: "asc" },
      select: { displayKey: true },
    }),
  ]);

  const tokenDtos = tokens.map(toQueueTokenDto);
  const pendingApprovals = tokenDtos.filter((t) => t.status === "PENDING_APPROVAL");

  const doctorSummaries = doctors.map((doc) => {
    const docTokens = tokenDtos.filter((t) => t.doctorId === doc.id);
    const currentToken = docTokens.find((t) => t.status === "IN_CONSULTATION") ?? null;
    const waitingCount = docTokens.filter((t) => t.status === "WAITING").length;

    return {
      id: doc.id,
      displayName: doc.displayName,
      specialty: doc.specialty,
      roomNumber: doc.roomNumber,
      tokenPrefix: doc.tokenPrefix,
      availability: doc.availability,
      avgConsultMins: doc.avgConsultMins,
      isActive: doc.isActive,
      waitingCount,
      currentToken,
    };
  });

  return {
    clinic: toClinicSettingsDto(clinic),
    queueDate,
    doctors: doctorSummaries,
    pendingApprovals,
    tokens: tokenDtos,
    defaultDisplayKey: defaultDisplay?.displayKey ?? null,
  };
}

export async function issueReceptionToken(
  clinicId: string,
  actorUserId: string,
  input: IssueTokenRequest,
): Promise<QueueTokenDto> {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) throw new ServiceError("Clinic not found", 404);
  if (!clinic.isQueueOpen) {
    throw new ServiceError(
      "Queue is currently closed. Open the queue before issuing tokens.",
      400,
      "QUEUE_CLOSED",
    );
  }

  const queueDate = getClinicQueueDate(clinic.timezone);

  const result = await prisma.$transaction(async (tx) => {
    const patient = await resolveOrCreatePatient(tx, clinicId, clinic.slug, input);
    return allocateDoctorToken(tx, {
      clinicId,
      doctorId: input.doctorId,
      patientId: patient.id,
      queueDate,
      source: "RECEPTION",
      visitType: input.visitType ?? "WALK_IN",
      priority: input.priority ?? "NORMAL",
      status: "WAITING",
      notes: input.notes,
      actorUserId,
      initialAction: "ISSUED",
      eventNote: "Issued at reception desk",
    });
  });

  if (result.created) {
    publishClinicEvent({
      clinicId,
      queueVersion: result.queueVersion,
      type: "QUEUE_UPDATED",
    });
  }

  return toQueueTokenDto(result.token);
}

async function undoTokenInTx(
  tx: Prisma.TransactionClient,
  clinicId: string,
  token: TokenWithRelations,
  actorUserId: string,
  note?: string,
): Promise<TokenWithRelations> {
  if (token.status === "TRANSFERRED" && token.transferredToId) {
    const target = await tx.queueToken.findUnique({
      where: { id: token.transferredToId },
    });
    if (!target || target.status !== "WAITING") {
      throw new ServiceError(
        "Cannot undo transfer after the target token has already progressed.",
        409,
        "TRANSFER_ALREADY_PROGRESSED",
      );
    }

    await tx.queueToken.update({
      where: { id: target.id },
      data: {
        status: "CANCELLED",
        events: {
          create: {
            actorUserId,
            action: "CANCELLED",
            note: "Transfer undone",
          },
        },
      },
    });

    const otherInConsult = await tx.queueToken.findFirst({
      where: {
        clinicId,
        doctorId: token.doctorId,
        queueDate: token.queueDate,
        status: "IN_CONSULTATION",
        id: { not: token.id },
      },
    });

    const restoredStatus: TokenStatus =
      token.calledAt && !otherInConsult ? "IN_CONSULTATION" : "WAITING";

    return tx.queueToken.update({
      where: { id: token.id },
      data: {
        status: restoredStatus,
        transferredToId: null,
        events: {
          create: {
            actorUserId,
            action: "UNDONE",
            note: note?.trim() || "Reverted transfer",
          },
        },
      },
      include: tokenInclude,
    });
  }

  if (token.status === "IN_CONSULTATION") {
    return tx.queueToken.update({
      where: { id: token.id },
      data: {
        status: "WAITING",
        calledAt: null,
        events: {
          create: {
            actorUserId,
            action: "UNDONE",
            note: note?.trim() || "Returned from consultation to waiting",
          },
        },
      },
      include: tokenInclude,
    });
  }

  if (
    token.status === "COMPLETED" ||
    token.status === "ON_HOLD" ||
    token.status === "SKIPPED" ||
    token.status === "NO_SHOW" ||
    token.status === "CANCELLED"
  ) {
    const otherInConsult = await tx.queueToken.findFirst({
      where: {
        clinicId,
        doctorId: token.doctorId,
        queueDate: token.queueDate,
        status: "IN_CONSULTATION",
        id: { not: token.id },
      },
    });

    const events = await tx.tokenEvent.findMany({
      where: { tokenId: token.id },
      orderBy: { createdAt: "desc" },
      take: 6,
    });
    const wasOnlyRequested =
      token.status === "CANCELLED" &&
      events.some((e) => e.action === "REQUESTED") &&
      !events.some((e) => e.action === "APPROVED" || e.action === "ISSUED");

    let restoredStatus: TokenStatus = "WAITING";
    if (wasOnlyRequested) {
      restoredStatus = "PENDING_APPROVAL";
    } else if (token.calledAt && !otherInConsult) {
      restoredStatus = "IN_CONSULTATION";
    }

    return tx.queueToken.update({
      where: { id: token.id },
      data: {
        status: restoredStatus,
        completedAt: null,
        events: {
          create: {
            actorUserId,
            action: "UNDONE",
            note: note?.trim() || `Reverted ${token.status} -> ${restoredStatus}`,
          },
        },
      },
      include: tokenInclude,
    });
  }

  throw new ServiceError(`Cannot undo token in status ${token.status}.`, 400);
}

export async function performReceptionTokenAction(
  clinicId: string,
  tokenId: string,
  actorUserId: string,
  input: ReceptionTokenActionRequest,
): Promise<{ token: QueueTokenDto; transferredTo?: QueueTokenDto }> {
  const existing = await prisma.queueToken.findFirst({
    where: { id: tokenId, clinicId },
    include: tokenInclude,
  });
  if (!existing) {
    throw new ServiceError("Token not found.", 404, "TOKEN_NOT_FOUND");
  }

  if (input.action === "TRANSFER") {
    const targetDoctorId = input.targetDoctorId;
    if (!targetDoctorId || targetDoctorId === existing.doctorId) {
      throw new ServiceError("Please choose a different target doctor for transfer.", 400);
    }

    const txResult = await prisma.$transaction(async (tx) => {
      const lockOrder = [existing.doctorId, targetDoctorId].sort();
      for (const docId of lockOrder) {
        await lockDoctorProfile(tx, clinicId, docId);
      }

      const fresh = await tx.queueToken.findFirst({
        where: { id: tokenId, clinicId },
        include: tokenInclude,
      });
      if (!fresh) throw new ServiceError("Token not found.", 404);
      if (
        !["PENDING_APPROVAL", "WAITING", "IN_CONSULTATION", "ON_HOLD", "SKIPPED"].includes(
          fresh.status,
        )
      ) {
        throw new ServiceError(
          `Cannot transfer a token in status ${fresh.status}.`,
          400,
        );
      }

      const allocated = await allocateDoctorToken(tx, {
        clinicId,
        doctorId: targetDoctorId,
        patientId: fresh.patientId,
        queueDate: fresh.queueDate,
        source: fresh.source,
        visitType: fresh.visitType,
        priority: fresh.priority,
        status: "WAITING",
        notes: fresh.notes,
        actorUserId,
        initialAction: "ISSUED",
        eventNote: `Transferred from ${fresh.tokenCode}`,
        reuseExisting: false,
      });

      const updatedSource = await tx.queueToken.update({
        where: { id: fresh.id },
        data: {
          status: "TRANSFERRED",
          transferredToId: allocated.token.id,
          events: {
            create: {
              actorUserId,
              action: "TRANSFERRED",
              note:
                input.note?.trim() ||
                `Transferred to ${allocated.token.doctor.displayName} (${allocated.token.tokenCode})`,
            },
          },
        },
        include: tokenInclude,
      });

      return {
        source: updatedSource,
        target: allocated.token,
        queueVersion: allocated.queueVersion,
      };
    });

    publishClinicEvent({
      clinicId,
      queueVersion: txResult.queueVersion,
      type: "QUEUE_UPDATED",
    });

    return {
      token: toQueueTokenDto(txResult.source),
      transferredTo: toQueueTokenDto(txResult.target),
    };
  }

  const txResult = await prisma.$transaction(async (tx) => {
    await lockDoctorProfile(tx, clinicId, existing.doctorId);

    const fresh = await tx.queueToken.findFirst({
      where: { id: tokenId, clinicId },
      include: tokenInclude,
    });
    if (!fresh) throw new ServiceError("Token not found.", 404);

    let updated: TokenWithRelations;

    switch (input.action) {
      case "APPROVE": {
        if (fresh.status !== "PENDING_APPROVAL") {
          throw new ServiceError("Only pending QR tokens can be approved.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: fresh.id },
          data: {
            status: "WAITING",
            queueOrder: computeQueueOrder(fresh.priority, fresh.tokenNumber),
            events: {
              create: {
                actorUserId,
                action: "APPROVED",
                note: input.note?.trim() || "Approved at reception",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "REJECT":
      case "CANCEL": {
        if (
          ["COMPLETED", "TRANSFERRED", "CANCELLED", "EXPIRED_EOD"].includes(fresh.status)
        ) {
          throw new ServiceError(`Token is already ${fresh.status}.`, 400);
        }
        updated = await tx.queueToken.update({
          where: { id: fresh.id },
          data: {
            status: "CANCELLED",
            events: {
              create: {
                actorUserId,
                action: "CANCELLED",
                note:
                  input.note?.trim() ||
                  (input.action === "REJECT"
                    ? "QR request rejected at reception"
                    : "Cancelled at reception"),
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "BUMP_PRIORITY": {
        if (!["PENDING_APPROVAL", "WAITING", "ON_HOLD", "SKIPPED"].includes(fresh.status)) {
          throw new ServiceError("Only waiting or held tokens can be bumped to URGENT.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: fresh.id },
          data: {
            priority: "URGENT",
            queueOrder: computeQueueOrder("URGENT", fresh.tokenNumber),
            events: {
              create: {
                actorUserId,
                action: "REQUEUED",
                note: input.note?.trim() || "Priority bumped to URGENT",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "NORMAL_PRIORITY": {
        if (!["PENDING_APPROVAL", "WAITING", "ON_HOLD", "SKIPPED"].includes(fresh.status)) {
          throw new ServiceError("Cannot change priority in current status.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: fresh.id },
          data: {
            priority: "NORMAL",
            queueOrder: computeQueueOrder(
              "NORMAL",
              fresh.tokenNumber,
              fresh.createdAt.getTime(),
            ),
            events: {
              create: {
                actorUserId,
                action: "REQUEUED",
                note: input.note?.trim() || "Priority set to NORMAL",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "REQUEUE": {
        if (!["ON_HOLD", "SKIPPED", "NO_SHOW"].includes(fresh.status)) {
          throw new ServiceError(
            "Only ON_HOLD, SKIPPED, or NO_SHOW tokens can be re-queued.",
            400,
          );
        }
        updated = await tx.queueToken.update({
          where: { id: fresh.id },
          data: {
            status: "WAITING",
            queueOrder: computeQueueOrder(fresh.priority, fresh.tokenNumber),
            events: {
              create: {
                actorUserId,
                action: "REQUEUED",
                note: input.note?.trim() || "Re-queued by reception",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "UNDO": {
        updated = await undoTokenInTx(tx, clinicId, fresh, actorUserId, input.note);
        break;
      }

      default:
        throw new ServiceError("Unsupported reception token action.", 400);
    }

    const clinic = await tx.clinic.update({
      where: { id: clinicId },
      data: { queueVersion: { increment: 1 } },
      select: { queueVersion: true },
    });

    return { updated, queueVersion: clinic.queueVersion };
  });

  publishClinicEvent({
    clinicId,
    queueVersion: txResult.queueVersion,
    type: "QUEUE_UPDATED",
  });

  return { token: toQueueTokenDto(txResult.updated) };
}

export async function performReceptionDayAction(
  clinicId: string,
  actorUserId: string,
  input: ReceptionDayRequest,
): Promise<{ isQueueOpen: boolean; expiredCount: number }> {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  if (input.action === "OPEN" || input.action === "CLOSE_QUEUE") {
    const isQueueOpen = input.action === "OPEN";
    const updated = await prisma.clinic.update({
      where: { id: clinicId },
      data: { isQueueOpen, queueVersion: { increment: 1 } },
      select: { isQueueOpen: true, queueVersion: true },
    });
    publishClinicEvent({
      clinicId,
      queueVersion: updated.queueVersion,
      type: "QUEUE_UPDATED",
    });
    return { isQueueOpen: updated.isQueueOpen, expiredCount: 0 };
  }

  if (input.action === "CLOSE_DAY") {
    const queueDate = getClinicQueueDate(clinic.timezone);
    const txResult = await prisma.$transaction(async (tx) => {
      const activeTokens = await tx.queueToken.findMany({
        where: {
          clinicId,
          queueDate,
          status: {
            in: [
              "PENDING_APPROVAL",
              "WAITING",
              "IN_CONSULTATION",
              "ON_HOLD",
              "SKIPPED",
            ],
          },
        },
        select: { id: true },
      });

      if (activeTokens.length > 0) {
        const ids = activeTokens.map((t) => t.id);
        await tx.queueToken.updateMany({
          where: { id: { in: ids } },
          data: { status: "EXPIRED_EOD" },
        });
        await tx.tokenEvent.createMany({
          data: ids.map((tokenId) => ({
            tokenId,
            actorUserId,
            action: "EXPIRED_EOD" as const,
            note: "End-of-day queue reset",
          })),
        });
      }

      const updatedClinic = await tx.clinic.update({
        where: { id: clinicId },
        data: { isQueueOpen: false, queueVersion: { increment: 1 } },
        select: { isQueueOpen: true, queueVersion: true },
      });

      return {
        isQueueOpen: updatedClinic.isQueueOpen,
        queueVersion: updatedClinic.queueVersion,
        expiredCount: activeTokens.length,
      };
    });

    publishClinicEvent({
      clinicId,
      queueVersion: txResult.queueVersion,
      type: "QUEUE_UPDATED",
    });

    return {
      isQueueOpen: txResult.isQueueOpen,
      expiredCount: txResult.expiredCount,
    };
  }

  throw new ServiceError("Unsupported day action.", 400);
}

export async function getDoctorQueue(
  clinicId: string,
  doctorId: string,
): Promise<DoctorQueueResponse> {
  const [clinic, doctor] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: clinicId } }),
    prisma.doctorProfile.findFirst({ where: { id: doctorId, clinicId } }),
  ]);

  if (!clinic) throw new ServiceError("Clinic not found", 404);
  if (!doctor) throw new ServiceError("Doctor profile not found", 404);

  const queueDate = getClinicQueueDate(clinic.timezone);

  const tokens = await prisma.queueToken.findMany({
    where: { clinicId, doctorId, queueDate },
    orderBy: [{ queueOrder: "asc" }, { tokenNumber: "asc" }],
    include: tokenInclude,
  });

  const dtos = tokens.map(toQueueTokenDto);
  const currentToken = dtos.find((t) => t.status === "IN_CONSULTATION") ?? null;
  const waitingTokens = dtos.filter((t) => t.status === "WAITING");
  const holdTokens = dtos.filter((t) => t.status === "ON_HOLD");
  const skippedTokens = dtos.filter((t) => t.status === "SKIPPED");
  const recentCompletedTokens = dtos
    .filter((t) => t.status === "COMPLETED")
    .sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt))
    .slice(0, 8);

  const undoCandidates = dtos
    .filter((t) =>
      ["IN_CONSULTATION", "COMPLETED", "ON_HOLD", "SKIPPED", "NO_SHOW"].includes(t.status),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    clinic: {
      id: clinic.id,
      slug: clinic.slug,
      name: clinic.name,
      timezone: clinic.timezone,
      isQueueOpen: clinic.isQueueOpen,
      queueVersion: clinic.queueVersion,
    },
    queueDate,
    doctor: {
      id: doctor.id,
      displayName: doctor.displayName,
      specialty: doctor.specialty,
      roomNumber: doctor.roomNumber,
      tokenPrefix: doctor.tokenPrefix,
      availability: doctor.availability,
      avgConsultMins: doctor.avgConsultMins,
    },
    currentToken,
    waitingTokens,
    holdTokens,
    skippedTokens,
    recentCompletedTokens,
    lastUndoableToken: undoCandidates[0] ?? null,
  };
}

export async function callNextPatient(
  clinicId: string,
  doctorId: string,
  actorUserId: string,
): Promise<{
  calledToken: QueueTokenDto | null;
  completedPreviousToken: QueueTokenDto | null;
  doubleClickGuarded: boolean;
}> {
  const clinic = await prisma.clinic.findUnique({ where: { id: clinicId } });
  if (!clinic) throw new ServiceError("Clinic not found", 404);

  const queueDate = getClinicQueueDate(clinic.timezone);

  const txResult = await prisma.$transaction(async (tx) => {
    const doctor = await lockDoctorProfile(tx, clinicId, doctorId);

    const existingCurrent = await tx.queueToken.findFirst({
      where: { clinicId, doctorId, queueDate, status: "IN_CONSULTATION" },
      include: tokenInclude,
    });

    if (
      existingCurrent?.calledAt &&
      Date.now() - existingCurrent.calledAt.getTime() < 3000
    ) {
      return {
        calledToken: existingCurrent,
        completedPreviousToken: null,
        doubleClickGuarded: true,
        announcement: null as DisplayAnnouncementDto | null,
        queueVersion: clinic.queueVersion,
      };
    }

    const now = new Date();
    let completedPrevious: TokenWithRelations | null = null;

    if (existingCurrent) {
      completedPrevious = await tx.queueToken.update({
        where: { id: existingCurrent.id },
        data: {
          status: "COMPLETED",
          completedAt: now,
          events: {
            create: {
              actorUserId,
              action: "COMPLETED",
              note: "Auto-completed on Call Next",
            },
          },
        },
        include: tokenInclude,
      });
    }

    const nextWaiting = await tx.queueToken.findFirst({
      where: { clinicId, doctorId, queueDate, status: "WAITING" },
      orderBy: [{ queueOrder: "asc" }, { tokenNumber: "asc" }],
    });

    let calledToken: TokenWithRelations | null = null;
    let announcement: DisplayAnnouncementDto | null = null;

    if (nextWaiting) {
      calledToken = await tx.queueToken.update({
        where: { id: nextWaiting.id },
        data: {
          status: "IN_CONSULTATION",
          calledAt: now,
          events: {
            create: {
              actorUserId,
              action: "CALLED",
              note: `Called to ${doctor.roomNumber}`,
            },
          },
        },
        include: tokenInclude,
      });

      announcement = {
        doctorId: doctor.id,
        tokenCode: calledToken.tokenCode,
        roomNumber: doctor.roomNumber,
        doctorName: doctor.displayName,
        type: "CALL",
        timestamp: now.toISOString(),
        eventId: `call-${calledToken.id}-${now.getTime()}`,
      };
    }

    if (!completedPrevious && !calledToken) {
      return {
        calledToken: null,
        completedPreviousToken: null,
        doubleClickGuarded: false,
        announcement: null,
        queueVersion: clinic.queueVersion,
      };
    }

    const updatedClinic = await tx.clinic.update({
      where: { id: clinicId },
      data: { queueVersion: { increment: 1 } },
      select: { queueVersion: true },
    });

    return {
      calledToken,
      completedPreviousToken: completedPrevious,
      doubleClickGuarded: false,
      announcement,
      queueVersion: updatedClinic.queueVersion,
    };
  });

  if (!txResult.doubleClickGuarded && (txResult.calledToken || txResult.completedPreviousToken)) {
    publishClinicEvent({
      clinicId,
      queueVersion: txResult.queueVersion,
      type: txResult.announcement ? "ANNOUNCEMENT" : "QUEUE_UPDATED",
      announcement: txResult.announcement,
    });
  }

  return {
    calledToken: txResult.calledToken ? toQueueTokenDto(txResult.calledToken) : null,
    completedPreviousToken: txResult.completedPreviousToken
      ? toQueueTokenDto(txResult.completedPreviousToken)
      : null,
    doubleClickGuarded: txResult.doubleClickGuarded,
  };
}

export async function performDoctorTokenAction(
  clinicId: string,
  doctorId: string,
  tokenId: string,
  actorUserId: string,
  input: DoctorTokenActionRequest,
): Promise<QueueTokenDto> {
  const txResult = await prisma.$transaction(async (tx) => {
    const doctor = await lockDoctorProfile(tx, clinicId, doctorId);

    const token = await tx.queueToken.findFirst({
      where: { id: tokenId, clinicId, doctorId },
      include: tokenInclude,
    });
    if (!token) {
      throw new ServiceError("Token not found in your queue.", 404, "TOKEN_NOT_FOUND");
    }

    const now = new Date();
    let updated: TokenWithRelations;
    let announcement: DisplayAnnouncementDto | null = null;

    switch (input.action) {
      case "RECALL": {
        if (token.status !== "IN_CONSULTATION") {
          throw new ServiceError("Only the active IN_CONSULTATION token can be recalled.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: token.id },
          data: {
            recallCount: { increment: 1 },
            events: {
              create: {
                actorUserId,
                action: "RECALLED",
                note: input.note?.trim() || `Recalled to ${doctor.roomNumber}`,
              },
            },
          },
          include: tokenInclude,
        });
        announcement = {
          doctorId: doctor.id,
          tokenCode: updated.tokenCode,
          roomNumber: doctor.roomNumber,
          doctorName: doctor.displayName,
          type: "RECALL",
          timestamp: now.toISOString(),
          eventId: `recall-${updated.id}-${updated.recallCount}-${now.getTime()}`,
        };
        break;
      }

      case "HOLD": {
        if (token.status !== "IN_CONSULTATION" && token.status !== "WAITING") {
          throw new ServiceError("Only active or waiting tokens can be placed on hold.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: token.id },
          data: {
            status: "ON_HOLD",
            events: {
              create: {
                actorUserId,
                action: "HELD",
                note: input.note?.trim() || "Placed on hold (lab/test)",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "SKIP": {
        if (token.status !== "IN_CONSULTATION" && token.status !== "WAITING") {
          throw new ServiceError("Only active or waiting tokens can be skipped.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: token.id },
          data: {
            status: "SKIPPED",
            events: {
              create: {
                actorUserId,
                action: "SKIPPED",
                note: input.note?.trim() || "Skipped by doctor",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "NO_SHOW": {
        if (
          !["IN_CONSULTATION", "WAITING", "ON_HOLD", "SKIPPED"].includes(token.status)
        ) {
          throw new ServiceError("Cannot mark no-show in current status.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: token.id },
          data: {
            status: "NO_SHOW",
            events: {
              create: {
                actorUserId,
                action: "NO_SHOW",
                note: input.note?.trim() || "Patient did not show up",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "COMPLETE": {
        if (token.status !== "IN_CONSULTATION") {
          throw new ServiceError("Only the IN_CONSULTATION token can be completed.", 400);
        }
        updated = await tx.queueToken.update({
          where: { id: token.id },
          data: {
            status: "COMPLETED",
            completedAt: now,
            events: {
              create: {
                actorUserId,
                action: "COMPLETED",
                note: input.note?.trim() || "Consultation completed",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "REQUEUE": {
        if (!["ON_HOLD", "SKIPPED", "NO_SHOW"].includes(token.status)) {
          throw new ServiceError(
            "Only ON_HOLD, SKIPPED, or NO_SHOW tokens can be re-queued.",
            400,
          );
        }
        updated = await tx.queueToken.update({
          where: { id: token.id },
          data: {
            status: "WAITING",
            queueOrder: computeQueueOrder(token.priority, token.tokenNumber),
            events: {
              create: {
                actorUserId,
                action: "REQUEUED",
                note: input.note?.trim() || "Re-queued by doctor",
              },
            },
          },
          include: tokenInclude,
        });
        break;
      }

      case "UNDO": {
        updated = await undoTokenInTx(tx, clinicId, token, actorUserId, input.note);
        break;
      }

      default:
        throw new ServiceError("Unsupported doctor token action.", 400);
    }

    const clinic = await tx.clinic.update({
      where: { id: clinicId },
      data: { queueVersion: { increment: 1 } },
      select: { queueVersion: true },
    });

    return { updated, announcement, queueVersion: clinic.queueVersion };
  });

  publishClinicEvent({
    clinicId,
    queueVersion: txResult.queueVersion,
    type: txResult.announcement ? "ANNOUNCEMENT" : "QUEUE_UPDATED",
    announcement: txResult.announcement,
  });

  return toQueueTokenDto(txResult.updated);
}

export async function updateDoctorAvailability(
  clinicId: string,
  doctorId: string,
  availability: DoctorAvailability,
): Promise<{ id: string; availability: DoctorAvailability }> {
  const doctor = await prisma.doctorProfile.findFirst({
    where: { id: doctorId, clinicId },
  });
  if (!doctor) {
    throw new ServiceError("Doctor profile not found.", 404);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const doc = await tx.doctorProfile.update({
      where: { id: doctorId },
      data: { availability },
      select: { id: true, availability: true },
    });
    const clinic = await tx.clinic.update({
      where: { id: clinicId },
      data: { queueVersion: { increment: 1 } },
      select: { queueVersion: true },
    });
    return { doc, queueVersion: clinic.queueVersion };
  });

  publishClinicEvent({
    clinicId,
    queueVersion: updated.queueVersion,
    type: "QUEUE_UPDATED",
  });

  return updated.doc;
}

function safePinMatch(provided: string, expected: string | null): boolean {
  if (!expected) return false;
  const a = Buffer.from(provided.trim(), "utf8");
  const b = Buffer.from(expected.trim(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function getPublicCheckInInfo(
  qrKey: string,
  phoneLookup?: string | null,
  pin?: string | null,
): Promise<CheckInInfoResponse> {
  const clinic = await prisma.clinic.findUnique({
    where: { qrCheckInKey: qrKey },
  });
  if (!clinic || clinic.status === "SUSPENDED") {
    throw new ServiceError("QR Check-In link is invalid or unavailable.", 404, "QR_NOT_FOUND");
  }

  const queueDate = getClinicQueueDate(clinic.timezone);

  const [doctors, waitingCounts] = await Promise.all([
    prisma.doctorProfile.findMany({
      where: { clinicId: clinic.id, isActive: true },
      orderBy: [{ tokenPrefix: "asc" }, { createdAt: "asc" }],
    }),
    prisma.queueToken.groupBy({
      by: ["doctorId"],
      where: { clinicId: clinic.id, queueDate, status: "WAITING" },
      _count: { _all: true },
    }),
  ]);

  const countMap = new Map(waitingCounts.map((w) => [w.doctorId, w._count._all]));

  let matchingPatients: PatientDto[] | undefined;
  const canLookupPatients =
    clinic.qrEnabled &&
    (!clinic.qrRequirePin || safePinMatch(pin ?? "", clinic.qrDailyPin));
  if (canLookupPatients && phoneLookup && normalizePhone(phoneLookup).length >= 7) {
    const normalized = normalizePhone(phoneLookup);
    const patients = await prisma.patient.findMany({
      where: { clinicId: clinic.id, phone: normalized },
      orderBy: { createdAt: "asc" },
      take: 15,
    });
    // Return masked display names only on unauthenticated lookup to prevent PHI enumeration
    matchingPatients = patients.map((p) => ({
      id: p.id,
      uhid: "",
      fullName: maskPatientName(p.fullName),
      phone: "",
      age: null,
      gender: null,
    }));
  }

  return {
    clinicName: clinic.name,
    clinicSlug: clinic.slug,
    status: clinic.status,
    isQueueOpen: clinic.isQueueOpen,
    qrEnabled: clinic.qrEnabled,
    qrAutoIssueToken: clinic.qrAutoIssueToken,
    qrRequirePin: clinic.qrRequirePin,
    doctors: doctors.map((d) => ({
      id: d.id,
      displayName: d.displayName,
      specialty: d.specialty,
      roomNumber: d.roomNumber,
      tokenPrefix: d.tokenPrefix,
      availability: d.availability,
      avgConsultMins: d.avgConsultMins,
      waitingCount: countMap.get(d.id) ?? 0,
    })),
    ...(matchingPatients !== undefined ? { matchingPatients } : {}),
  };
}

export async function submitPublicCheckIn(
  qrKey: string,
  input: CheckInSubmitRequest,
): Promise<CheckInSubmitResponse> {
  const clinic = await prisma.clinic.findUnique({
    where: { qrCheckInKey: qrKey },
  });
  if (!clinic || clinic.status === "SUSPENDED") {
    throw new ServiceError("QR Check-In link is invalid or unavailable.", 404);
  }
  if (!clinic.qrEnabled) {
    throw new ServiceError("Self QR Check-In is currently disabled.", 403, "QR_DISABLED");
  }
  if (!clinic.isQueueOpen) {
    throw new ServiceError("The OPD queue is currently closed.", 403, "QUEUE_CLOSED");
  }
  if (clinic.qrRequirePin) {
    if (!safePinMatch(input.pin ?? "", clinic.qrDailyPin)) {
      throw new ServiceError("Invalid clinic daily PIN.", 403, "INVALID_PIN");
    }
  }

  const queueDate = getClinicQueueDate(clinic.timezone);
  const requiresApproval = !clinic.qrAutoIssueToken;
  const targetStatus: TokenStatus = requiresApproval ? "PENDING_APPROVAL" : "WAITING";

  const result = await prisma.$transaction(async (tx) => {
    const patient = await resolveOrCreatePatient(tx, clinic.id, clinic.slug, {
      ...input,
      requirePhoneMatch: true,
    });
    return allocateDoctorToken(tx, {
      clinicId: clinic.id,
      doctorId: input.doctorId,
      patientId: patient.id,
      queueDate,
      source: "QR_SELF",
      visitType: input.visitType ?? "WALK_IN",
      priority: "NORMAL",
      status: targetStatus,
      initialAction: requiresApproval ? "REQUESTED" : "ISSUED",
      eventNote: requiresApproval
        ? "Submitted via QR Check-In (pending reception approval)"
        : "Auto-issued via QR Check-In",
      reuseExisting: false,
    });
  });

  if (result.created) {
    publishClinicEvent({
      clinicId: clinic.id,
      queueVersion: result.queueVersion,
      type: "QUEUE_UPDATED",
    });
  }

  return {
    token: toQueueTokenDto(result.token),
    trackUrl: `/track/${result.token.trackSecret}`,
    requiresApproval: result.token.status === "PENDING_APPROVAL",
  };
}

export async function getTrackTokenBySecret(
  secret: string,
): Promise<TrackTokenResponse> {
  if (!/^[a-z0-9_-]{8,64}$/i.test(secret)) {
    throw new ServiceError("Token tracking link not found.", 404, "TRACK_NOT_FOUND");
  }

  let token = await prisma.queueToken.findUnique({
    where: { trackSecret: secret },
    include: {
      ...tokenInclude,
      clinic: true,
      transferredTo: {
        include: {
          ...tokenInclude,
          clinic: true,
        },
      },
    },
  });

  if (!token || token.clinic.status === "SUSPENDED") {
    throw new ServiceError("Token tracking link not found.", 404, "TRACK_NOT_FOUND");
  }

  // Follow transfer chain if reception transferred this token to another doctor
  if (token.status === "TRANSFERRED" && token.transferredTo) {
    const target = await prisma.queueToken.findUnique({
      where: { id: token.transferredTo.id },
      include: {
        ...tokenInclude,
        clinic: true,
        transferredTo: {
          include: {
            ...tokenInclude,
            clinic: true,
          },
        },
      },
    });
    if (target) {
      token = target;
    }
  }

  const [aheadCount, nowServing] = await Promise.all([
    token.status === "WAITING"
      ? prisma.queueToken.count({
          where: {
            clinicId: token.clinicId,
            doctorId: token.doctorId,
            queueDate: token.queueDate,
            status: "WAITING",
            OR: [
              { queueOrder: { lt: token.queueOrder } },
              {
                queueOrder: token.queueOrder,
                tokenNumber: { lt: token.tokenNumber },
              },
            ],
          },
        })
      : Promise.resolve(0),
    prisma.queueToken.findFirst({
      where: {
        clinicId: token.clinicId,
        doctorId: token.doctorId,
        queueDate: token.queueDate,
        status: "IN_CONSULTATION",
      },
      select: { tokenCode: true },
    }),
  ]);

  const estimatedWaitMins =
    token.status === "WAITING"
      ? (aheadCount + (nowServing ? 1 : 0)) * token.doctor.avgConsultMins
      : 0;

  const clinicToday = getClinicQueueDate(token.clinic.timezone);
  const isStaleOrTerminated =
    token.queueDate < clinicToday ||
    token.status === "EXPIRED_EOD" ||
    token.status === "CANCELLED";

  return {
    clinicName: token.clinic.name,
    clinicSlug: token.clinic.slug,
    isQueueOpen: token.clinic.isQueueOpen,
    queueVersion: token.clinic.queueVersion,
    queueDate: token.queueDate,
    token: {
      id: token.id,
      tokenCode: token.tokenCode,
      tokenNumber: token.tokenNumber,
      status: token.status,
      priority: token.priority,
      source: token.source,
      visitType: token.visitType,
      recallCount: token.recallCount,
      calledAt: token.calledAt ? token.calledAt.toISOString() : null,
      completedAt: token.completedAt ? token.completedAt.toISOString() : null,
      createdAt: token.createdAt.toISOString(),
    },
    patient: isStaleOrTerminated
      ? {
          fullName: maskPatientName(token.patient.fullName),
          uhid: "***",
        }
      : {
          fullName: token.patient.fullName,
          uhid: token.patient.uhid,
        },
    doctor: {
      id: token.doctor.id,
      displayName: token.doctor.displayName,
      specialty: token.doctor.specialty,
      roomNumber: token.doctor.roomNumber,
      tokenPrefix: token.doctor.tokenPrefix,
      availability: token.doctor.availability,
      avgConsultMins: token.doctor.avgConsultMins,
    },
    aheadCount,
    estimatedWaitMins,
    nowServingTokenCode: nowServing?.tokenCode ?? null,
  };
}
