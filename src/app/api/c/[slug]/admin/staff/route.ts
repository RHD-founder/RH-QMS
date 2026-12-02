import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { createStaff, listStaff } from "@/services/clinic.service";

const createStaffSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(120),
  username: z.string().trim().min(2, "Username is required").max(64),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  role: z.enum(["CLINIC_ADMIN", "RECEPTION"]),
});

export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/staff">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const staff = await listStaff(session.clinicId);
    return NextResponse.json({ staff });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/staff">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = createStaffSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid staff payload",
        400,
      );
    }
    const member = await createStaff(session.clinicId, parsed.data);
    return NextResponse.json({ staff: member }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
