import { getVerifiedSession } from "@/lib/auth/session";
import { canAcceptClinicSse, subscribeClinicEvents } from "@/lib/events/queue-bus";
import {
  handleApiError,
  rateLimitedResponse,
  requireClinicSession,
} from "@/lib/http/api-response";
import type { QueueStreamEvent } from "@/types/qms";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/stream">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, [
      "CLINIC_ADMIN",
      "RECEPTION",
      "DOCTOR",
    ]);

    if (!canAcceptClinicSse(session.clinicId)) {
      return rateLimitedResponse(10);
    }

    const encoder = new TextEncoder();
    let cleanup: (() => void) | null = null;

    const stream = new ReadableStream({
      start(controller) {
        const send = (event: QueueStreamEvent) => {
          try {
            controller.enqueue(
              encoder.encode(`event: queue\ndata: ${JSON.stringify(event)}\n\n`),
            );
          } catch {
            // Stream closed
          }
        };

        send({
          clinicId: session.clinicId,
          queueVersion: 0,
          type: "HEARTBEAT",
        });

        const unsubscribe = subscribeClinicEvents(session.clinicId, send);
        const heartbeat = setInterval(async () => {
          try {
            const liveSession = await getVerifiedSession(slug, [
              "CLINIC_ADMIN",
              "RECEPTION",
              "DOCTOR",
            ]);
            if (!liveSession || liveSession.userId !== session.userId) {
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
