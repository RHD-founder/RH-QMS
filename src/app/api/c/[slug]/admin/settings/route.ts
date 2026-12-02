import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  requireClinicSession,
  ServiceError,
} from "@/lib/http/api-response";
import { getClinicSettings, updateClinicSettings } from "@/services/clinic.service";

const updateSettingsSchema = z.object({
  name: z.string().trim().min(2).max(140).optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  address: z.string().trim().max(240).nullable().optional(),
  maskPatientName: z.boolean().optional(),
  voiceAnnounce: z.boolean().optional(),
  tickerMessage: z.string().trim().max(500).optional(),
  qrEnabled: z.boolean().optional(),
  qrAutoIssueToken: z.boolean().optional(),
  qrRequirePin: z.boolean().optional(),
  qrDailyPin: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Daily PIN must be 4 digits")
    .nullable()
    .optional(),
  isQueueOpen: z.boolean().optional(),
  rotateQrKey: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/settings">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const settings = await getClinicSettings(session.clinicId);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(
  request: Request,
  ctx: RouteContext<"/api/c/[slug]/admin/settings">,
) {
  try {
    const { slug } = await ctx.params;
    const session = await requireClinicSession(slug, ["CLINIC_ADMIN"]);
    const body = await parseJsonBody<unknown>(request);
    const parsed = updateSettingsSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid settings payload",
        400,
      );
    }
    const settings = await updateClinicSettings(session.clinicId, parsed.data);
    return NextResponse.json({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}
