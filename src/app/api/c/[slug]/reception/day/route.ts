import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { performReceptionDayAction } from "@/services/queue.service";

const daySchema = z.object({
  action: z.enum(["OPEN", "CLOSE_QUEUE", "CLOSE_DAY"]),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/reception/day">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN", "RECEPTION"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = daySchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid day action",
        400,
      );
    }
    const result = await performReceptionDayAction(
      session.clinicId,
      session.userId,
      parsed.data,
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
