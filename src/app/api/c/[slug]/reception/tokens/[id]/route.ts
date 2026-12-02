import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { performReceptionTokenAction } from "@/services/queue.service";

const actionSchema = z.object({
  action: z.enum([
    "APPROVE",
    "REJECT",
    "TRANSFER",
    "BUMP_PRIORITY",
    "NORMAL_PRIORITY",
    "REQUEUE",
    "CANCEL",
    "UNDO",
  ]),
  targetDoctorId: z.string().uuid().optional(),
  note: z.string().trim().max(300).optional(),
});

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/reception/tokens/[id]">,
) {
  try {
    const { slug, id } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN", "RECEPTION"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid token action payload",
        400,
      );
    }
    const result = await performReceptionTokenAction(
      session.clinicId,
      id,
      session.userId,
      parsed.data,
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
