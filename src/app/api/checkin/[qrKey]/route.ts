import { NextResponse } from "next/server";
import { z } from "zod";
import {
  handleApiError,
  parseJsonBody,
  rateLimitedResponse,
  ServiceError,
} from "@/lib/http/api-response";
import {
  checkRateLimit,
  getClientIp,
  isRateLimitBlocked,
} from "@/lib/security/rate-limit";
import { getPublicCheckInInfo, submitPublicCheckIn } from "@/services/queue.service";

const checkInSchema = z.object({
  phone: z.string().trim().min(7, "Phone number is required").max(20),
  patientId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  age: z.number().int().min(0).max(130).nullable().optional(),
  gender: z.string().trim().max(30).nullable().optional(),
  doctorId: z.string().uuid("Invalid doctor selection"),
  visitType: z.enum(["WALK_IN", "APPOINTMENT", "FOLLOW_UP"]).optional(),
  pin: z.string().trim().max(12).optional(),
});

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/checkin/[qrKey]">,
) {
  try {
    const { qrKey } = await ctx.params;
    const ip = getClientIp(request);
    const url = new URL(request.url);
    const phone = url.searchParams.get("phone");
    const pin = url.searchParams.get("pin");

    const rate = checkRateLimit(`checkin:get:${ip}:${qrKey}`, 60, 60_000);
    if (!rate.allowed) {
      return rateLimitedResponse(rate.retryAfterSec);
    }

    const info = await getPublicCheckInInfo(qrKey, phone, pin);
    return NextResponse.json(info, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  request: Request,
  ctx: RouteContext<"/api/checkin/[qrKey]">,
) {
  const { qrKey } = await ctx.params;
  const ip = getClientIp(request);
  const pinLockKey = `checkin:pin-fail:${ip}:${qrKey}`;

  try {
    const rate = checkRateLimit(`checkin:post:${ip}:${qrKey}`, 15, 60_000);
    if (!rate.allowed) {
      return rateLimitedResponse(rate.retryAfterSec);
    }

    const pinBlock = isRateLimitBlocked(pinLockKey, 5);
    if (pinBlock.blocked) {
      return rateLimitedResponse(pinBlock.retryAfterSec);
    }

    const body = await parseJsonBody<unknown>(request);
    const parsed = checkInSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid check-in form submission",
        400,
      );
    }

    const result = await submitPublicCheckIn(qrKey, parsed.data);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof ServiceError && err.code === "INVALID_PIN") {
      checkRateLimit(pinLockKey, 5, 600_000);
    }
    return handleApiError(err);
  }
}
