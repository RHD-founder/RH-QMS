import { NextResponse } from "next/server";
import { handleApiError, requireClinicSession } from "@/lib/http/api-response";
import { getDailyAnalytics } from "@/services/clinic.service";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/analytics">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const url = new URL(request.url);
    const analytics = await getDailyAnalytics(session.clinicId, {
      date: url.searchParams.get("date"),
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      range: url.searchParams.get("range"),
    });
    return NextResponse.json({ analytics });
  } catch (err) {
    return handleApiError(err);
  }
}
