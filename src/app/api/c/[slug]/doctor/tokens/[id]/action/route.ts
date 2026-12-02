import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { performDoctorTokenAction } from "@/services/queue.service";

const doctorActionSchema = z.object({
  action: z.enum([
    "RECALL",
    "HOLD",
    "SKIP",
    "NO_SHOW",
    "COMPLETE",
    "UNDO",
    "REQUEUE",
  ]),
  note: z.string().trim().max(300).optional(),
});

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/doctor/tokens/[id]/action">,
) {
  try {
    const { slug, id } = await ctx.params;
    const session = await requireClinicSession(slug, ["DOCTOR"]);
    if (!session.doctor) {
      throw new ServiceError("Doctor chamber profile not found.", 403);
    }
    const body = await parseJsonBody<unknown>(request);
    const parsed = doctorActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid doctor token action",
        400,
      );
    }
    const token = await performDoctorTokenAction(
      session.clinicId,
      session.doctor.id,
      id,
      session.userId,
      parsed.data,
    );
    return NextResponse.json({ token });
  } catch (err) {
    return handleApiError(err);
  }
}
