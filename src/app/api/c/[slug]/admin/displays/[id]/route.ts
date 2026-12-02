import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { deleteDisplay, updateDisplay } from "@/services/clinic.service";

const updateDisplaySchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  doctorFilterIds: z.array(z.string().uuid()).max(50).optional(),
  isActive: z.boolean().optional(),
  rotateKey: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/displays/[id]">,
) {
  try {
    const { slug, id } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = updateDisplaySchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid display update payload",
        400,
      );
    }
    const display = await updateDisplay(session.clinicId, id, parsed.data);
    return NextResponse.json({ display });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/displays/[id]">,
) {
  try {
    const { slug, id } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    await deleteDisplay(session.clinicId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
