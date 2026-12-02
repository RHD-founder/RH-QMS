import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { getReceptionQueue, issueReceptionToken } from "@/services/queue.service";

const issueSchema = z.object({
  doctorId: z.string().uuid("Invalid doctor selection"),
  patientId: z.string().uuid().optional(),
  fullName: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(20).optional(),
  age: z.number().int().min(0).max(130).nullable().optional(),
  gender: z.string().trim().max(30).nullable().optional(),
  visitType: z.enum(["WALK_IN", "APPOINTMENT", "FOLLOW_UP"]).optional(),
  priority: z.enum(["NORMAL", "URGENT"]).optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/reception/queue">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN", "RECEPTION"]);
    const queue = await getReceptionQueue(session.clinicId);
    return NextResponse.json(queue);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/reception/queue">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN", "RECEPTION"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = issueSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid token issue payload",
        400,
      );
    }
    const token = await issueReceptionToken(
      session.clinicId,
      session.userId,
      parsed.data,
    );
    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
