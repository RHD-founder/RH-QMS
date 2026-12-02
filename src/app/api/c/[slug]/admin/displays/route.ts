import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { createDisplay, listDisplays } from "@/services/clinic.service";

const createDisplaySchema = z.object({
  name: z.string().trim().min(2, "Display name is required").max(120),
  doctorFilterIds: z.array(z.string().uuid()).max(50).optional(),
});

export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/displays">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const displays = await listDisplays(session.clinicId);
    return NextResponse.json({ displays });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/displays">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = createDisplaySchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid display payload",
        400,
      );
    }
    const display = await createDisplay(session.clinicId, parsed.data);
    return NextResponse.json({ display }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
