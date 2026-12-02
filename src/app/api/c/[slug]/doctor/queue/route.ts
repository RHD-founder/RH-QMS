import { NextResponse } from "next/server";
import {
  handleApiError,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { getDoctorQueue } from "@/services/queue.service";

export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/doctor/queue">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["DOCTOR"]);
    if (!session.doctor) {
      throw new ServiceError("Doctor chamber profile not found.", 403);
    }
    const queue = await getDoctorQueue(session.clinicId, session.doctor.id);
    return NextResponse.json(queue);
  } catch (err) {
    return handleApiError(err);
  }
}
