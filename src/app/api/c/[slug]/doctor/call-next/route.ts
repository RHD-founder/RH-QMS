import { NextResponse } from "next/server";
import {
  handleApiError,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { callNextPatient } from "@/services/queue.service";

export async function POST(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/doctor/call-next">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["DOCTOR"]);
    if (!session.doctor) {
      throw new ServiceError("Doctor chamber profile not found.", 403);
    }
    const result = await callNextPatient(
      session.clinicId,
      session.doctor.id,
      session.userId,
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
