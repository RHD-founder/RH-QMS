import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { createDoctor, listDoctors } from "@/services/clinic.service";

const createDoctorSchema = z.object({
  username: z.string().trim().min(2, "Username is required").max(64),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().max(120).optional(),
  displayName: z.string().trim().min(2, "Display name is required").max(120),
  specialty: z.string().trim().min(1).max(80).default("General Medicine"),
  roomNumber: z.string().trim().min(1, "Room number is required").max(40),
  tokenPrefix: z.string().trim().min(1).max(4),
  avgConsultMins: z.number().int().min(1).max(120).optional(),
});

export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/doctors">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const doctors = await listDoctors(session.clinicId);
    return NextResponse.json({ doctors });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/doctors">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = createDoctorSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid doctor payload",
        400,
      );
    }
    const doctor = await createDoctor(session.clinicId, parsed.data);
    return NextResponse.json({ doctor }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
