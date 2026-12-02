import { NextResponse } from "next/server";
import { handleApiError, requireClinicSession } from "@/lib/http/api-response";
import { searchAdminPatients } from "@/services/clinic.service";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/patients">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const url = new URL(request.url);
    const query = (url.searchParams.get("q") || "").trim().slice(0, 100);
    const patients = await searchAdminPatients(session.clinicId, query);
    return NextResponse.json(
      { patients },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
