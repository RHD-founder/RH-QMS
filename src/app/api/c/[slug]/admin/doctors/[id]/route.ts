import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { updateDoctor } from "@/services/clinic.service";

const updateDoctorSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  specialty: z.string().trim().min(1).max(80).optional(),
  roomNumber: z.string().trim().min(1).max(40).optional(),
  tokenPrefix: z.string().trim().min(1).max(4).optional(),
  availability: z.enum(["AVAILABLE", "ON_BREAK", "OFFLINE"]).optional(),
  avgConsultMins: z.number().int().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128).optional(),
});

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/doctors/[id]">,
) {
  try {
    const { slug, id } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = updateDoctorSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid doctor update payload",
        400,
      );
    }
    const doctor = await updateDoctor(session.clinicId, id, parsed.data);
    return NextResponse.json({ doctor });
  } catch (err) {
    return handleApiError(err);
  }
}
