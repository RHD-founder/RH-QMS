import { prisma } from "@/lib/db/prisma";
import {
  canAcceptClinicSse,
  getLastClinicAnnouncement,
  subscribeClinicEvents,
} from "@/lib/events/queue-bus";
import { handleApiError, rateLimitedResponse } from "@/lib/http/api-response";
import { getDisplayScreenContext } from "@/services/display.service";
import type { QueueStreamEvent } from "@/types/qms";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/display/[displayKey]/stream">,
) {
  try {
    const { displayKey } = await ctx.params;
    const screen = await getDisplayScreenContext(displayKey);
    const clinicId = screen.clinicId;

    if (!canAcceptClinicSse(clinicId)) {
      return rateLimitedResponse(10);
    }

    const filterIds = screen.doctorFilterIds;
    const isAnnouncementAllowed = (evt: QueueStreamEvent) => {
      if (!evt.announcement?.doctorId || filterIds.length === 0) return true;
      return filterIds.includes(evt.announcement.doctorId);
    };

    const encoder = new TextEncoder();
    let cleanup: (() => void) | null = null;

    const stream = new ReadableStream({
      start(controller) {
        const send = (event: QueueStreamEvent) => {
          const payload = isAnnouncementAllowed(event)
            ? event
            : { ...event, type: "QUEUE_UPDATED" as const, announcement: null };
          try {
            controller.enqueue(
              encoder.encode(`event: queue\ndata: ${JSON.stringify(payload)}\n\n`),
            );
          } catch {
            // Stream closed
          }
        };

        const lastAnn = getLastClinicAnnouncement(clinicId);
        send({
          clinicId,
          queueVersion: screen.clinic.queueVersion,
          type: "HEARTBEAT",
          announcement:
            lastAnn && (!lastAnn.doctorId || filterIds.length === 0 || filterIds.includes(lastAnn.doctorId))
              ? lastAnn
              : null,
        });

        const unsubscribe = subscribeClinicEvents(clinicId, send);

        const heartbeat = setInterval(async () => {
          try {
            const activeScreen = await prisma.displayScreen.findFirst({
              where: {
                id: screen.id,
                displayKey,
                isActive: true,
                clinic: { status: { not: "SUSPENDED" } },
              },
              select: { id: true },
            });
            if (!activeScreen) {
              cleanup?.();
              return;
            }
            controller.enqueue(encoder.encode(`: keep-alive\n\n`));
          } catch {
            cleanup?.();
          }
        }, 20_000);

        cleanup = () => {
          clearInterval(heartbeat);
          unsubscribe();
          try {
            controller.close();
          } catch {
            // Already closed
          }
        };

        request.signal.addEventListener("abort", () => cleanup?.());
      },
      cancel() {
        cleanup?.();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
