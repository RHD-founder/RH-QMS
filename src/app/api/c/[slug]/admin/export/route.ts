import { handleApiError, requireClinicSession } from "@/lib/http/api-response";
import { exportDailyCsv } from "@/services/clinic.service";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/export">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const url = new URL(request.url);
    const { filename, csv } = await exportDailyCsv(session.clinicId, {
      date: url.searchParams.get("date"),
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      range: url.searchParams.get("range"),
    });

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
