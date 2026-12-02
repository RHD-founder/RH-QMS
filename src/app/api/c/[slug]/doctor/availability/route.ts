import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { updateDoctorAvailability } from "@/services/queue.service";

const availabilitySchema = z.object({
  availability: z.enum(["AVAILABLE", "ON_BREAK", "OFFLINE"]),
});

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/doctor/availability">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["DOCTOR"]);
    if (!session.doctor) {
      throw new ServiceError("Doctor chamber profile not found.", 403);
    }
    const body = await parseJsonBody<unknown>(request);
    const parsed = availabilitySchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid availability value",
        400,
      );
    }
    const doctor = await updateDoctorAvailability(
      session.clinicId,
      session.doctor.id,
      parsed.data.availability,
    );
    return NextResponse.json({ doctor });
  } catch (err) {
    return handleApiError(err);
  }
}
