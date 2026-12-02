import { prisma } from "@/lib/db/prisma";
import { getClinicQueueDate, maskPatientName } from "@/lib/db/date";
import { getLastClinicAnnouncement } from "@/lib/events/queue-bus";
import { ServiceError } from "@/lib/http/api-response";
import type { DisplayBoardResponse, DisplayDoctorCardDto } from "@/types/qms";

export async function getDisplayScreenContext(displayKey: string) {
  const screen = await prisma.displayScreen.findUnique({
    where: { displayKey },
    include: { clinic: true },
  });

  if (!screen || !screen.isActive || screen.clinic.status === "SUSPENDED") {
    throw new ServiceError("TV Display screen not found or disabled.", 404, "DISPLAY_NOT_FOUND");
  }

  return screen;
}

export async function getDisplayBoardByKey(
  displayKey: string,
): Promise<DisplayBoardResponse> {
  const screen = await getDisplayScreenContext(displayKey);
  const clinic = screen.clinic;
  const queueDate = getClinicQueueDate(clinic.timezone);

  const doctors = await prisma.doctorProfile.findMany({
    where: {
      clinicId: clinic.id,
      isActive: true,
      ...(screen.doctorFilterIds.length > 0
        ? { id: { in: screen.doctorFilterIds } }
        : {}),
    },
    orderBy: [{ tokenPrefix: "asc" }, { createdAt: "asc" }],
  });

  const doctorIds = doctors.map((d) => d.id);

  const tokens =
    doctorIds.length > 0
      ? await prisma.queueToken.findMany({
          where: {
            clinicId: clinic.id,
            queueDate,
            doctorId: { in: doctorIds },
            status: { in: ["IN_CONSULTATION", "WAITING"] },
          },
          orderBy: [{ queueOrder: "asc" }, { tokenNumber: "asc" }],
          include: {
            patient: { select: { fullName: true } },
          },
        })
      : [];

  const formatPatient = (fullName: string) =>
    clinic.maskPatientName ? maskPatientName(fullName) : fullName;

  const doctorCards: DisplayDoctorCardDto[] = doctors.map((doc) => {
    const docTokens = tokens.filter((t) => t.doctorId === doc.id);
    const active = docTokens.find((t) => t.status === "IN_CONSULTATION") ?? null;
    const waiting = docTokens.filter((t) => t.status === "WAITING");

    return {
      doctorId: doc.id,
      displayName: doc.displayName,
      specialty: doc.specialty,
      roomNumber: doc.roomNumber,
      tokenPrefix: doc.tokenPrefix,
      availability: doc.availability,
      nowServing: active
        ? {
            tokenId: active.id,
            tokenCode: active.tokenCode,
            patientDisplay: formatPatient(active.patient.fullName),
            recallCount: active.recallCount,
            calledAt: active.calledAt ? active.calledAt.toISOString() : null,
          }
        : null,
      upNext: waiting.slice(0, 5).map((t) => ({
        tokenId: t.id,
        tokenCode: t.tokenCode,
        patientDisplay: formatPatient(t.patient.fullName),
        priority: t.priority,
      })),
      waitingCount: waiting.length,
    };
  });

  return {
    clinicId: clinic.id,
    clinicSlug: clinic.slug,
    clinicName: clinic.name,
    timezone: clinic.timezone,
    isQueueOpen: clinic.isQueueOpen,
    maskPatientName: clinic.maskPatientName,
    voiceAnnounce: clinic.voiceAnnounce,
    tickerMessage: clinic.tickerMessage,
    queueVersion: clinic.queueVersion,
    serverTime: new Date().toISOString(),
    displayName: screen.name,
    doctors: doctorCards,
    lastAnnouncement: getLastClinicAnnouncement(clinic.id),
  };
}
