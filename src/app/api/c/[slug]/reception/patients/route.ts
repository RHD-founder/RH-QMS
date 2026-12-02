import { NextResponse } from "next/server";
import { handleApiError, requireClinicSession } from "@/lib/http/api-response";
import { searchPatientsByPhone } from "@/services/queue.service";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/reception/patients">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN", "RECEPTION"]);
    const url = new URL(request.url);
    const phone = url.searchParams.get("phone") || "";
    const patients = await searchPatientsByPhone(session.clinicId, phone);
    return NextResponse.json({ patients });
  } catch (err) {
    return handleApiError(err);
  }
}
