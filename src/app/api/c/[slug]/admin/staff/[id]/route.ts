import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { updateStaff } from "@/services/clinic.service";

const updateStaffSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(["CLINIC_ADMIN", "RECEPTION"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8, "Password must be at least 8 characters").max(128).optional(),
});

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/staff/[id]">,
) {
  try {
    const { slug, id } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = updateStaffSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid staff update payload",
        400,
      );
    }
    const member = await updateStaff(
      session.clinicId,
      id,
      parsed.data,
      session.userId,
    );
    return NextResponse.json({ staff: member });
  } catch (err) {
    return handleApiError(err);
  }
}
