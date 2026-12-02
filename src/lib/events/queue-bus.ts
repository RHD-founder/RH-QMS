import { EventEmitter } from "node:events";
import { prisma } from "@/lib/db/prisma";
import type { DisplayAnnouncementDto, QueueStreamEvent } from "@/types/qms";

const globalForQueueBus = globalThis as unknown as {
  queueEventEmitter: EventEmitter | undefined;
  lastAnnouncements: Map<string, DisplayAnnouncementDto> | undefined;
};

const MAX_SSE_PER_CLINIC = 100;

const emitter = globalForQueueBus.queueEventEmitter ?? new EventEmitter();
emitter.setMaxListeners(MAX_SSE_PER_CLINIC + 20);

const lastAnnouncements =
  globalForQueueBus.lastAnnouncements ?? new Map<string, DisplayAnnouncementDto>();

if (process.env.NODE_ENV !== "production") {
  globalForQueueBus.queueEventEmitter = emitter;
  globalForQueueBus.lastAnnouncements = lastAnnouncements;
}

function channelForClinic(clinicId: string): string {
  return `clinic:${clinicId}`;
}

export function getLastClinicAnnouncement(
  clinicId: string,
): DisplayAnnouncementDto | null {
  return lastAnnouncements.get(clinicId) ?? null;
}

export function publishClinicEvent(event: QueueStreamEvent): void {
  if (event.announcement) {
    lastAnnouncements.set(event.clinicId, event.announcement);
  }
  emitter.emit(channelForClinic(event.clinicId), event);
}

export async function bumpAndPublishClinicQueue(
  clinicId: string,
  announcement?: DisplayAnnouncementDto | null,
): Promise<number> {
  const updated = await prisma.clinic.update({
    where: { id: clinicId },
    data: { queueVersion: { increment: 1 } },
    select: { queueVersion: true },
  });

  publishClinicEvent({
    clinicId,
    queueVersion: updated.queueVersion,
    type: announcement ? "ANNOUNCEMENT" : "QUEUE_UPDATED",
    announcement: announcement ?? null,
  });

  return updated.queueVersion;
}

export function canAcceptClinicSse(clinicId: string): boolean {
  return emitter.listenerCount(channelForClinic(clinicId)) < MAX_SSE_PER_CLINIC;
}

export function subscribeClinicEvents(
  clinicId: string,
  listener: (event: QueueStreamEvent) => void,
): () => void {
  const channel = channelForClinic(clinicId);
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}
