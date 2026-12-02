import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { setSessionCookie, signSessionToken } from "@/lib/auth/session";
import {
  handleApiError,
  parseJsonBody,
  rateLimitedResponse,
  ServiceError,
} from "@/lib/http/api-response";
import { verifyPassword } from "@/lib/security/password";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import type { AuthUserDto, LoginResponse, UserRole } from "@/types/qms";

// Precomputed valid scrypt format (salt:hash) for constant-time dummy checks on unknown users/clinics
const DUMMY_PASSWORD_HASH =
  "00000000000000000000000000000000:" + "0".repeat(128);

const loginSchema = z.object({
  clinicSlug: z.string().trim().min(1, "Clinic slug is required").max(64),
  username: z.string().trim().min(1, "Username is required").max(64),
  password: z.string().min(1, "Password is required").max(128),
});

function redirectPathForRole(slug: string, role: UserRole): string {
  switch (role) {
    case "CLINIC_ADMIN":
      return `/c/${slug}/admin`;
    case "RECEPTION":
      return `/c/${slug}/reception`;
    case "DOCTOR":
      return `/c/${slug}/doctor`;
  }
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const ipRate = checkRateLimit(`login:ip:${ip}`, 30, 60_000);
    if (!ipRate.allowed) {
      return rateLimitedResponse(ipRate.retryAfterSec);
    }

    const body = await parseJsonBody<unknown>(request);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new ServiceError(
        parsed.error.issues[0]?.message || "Invalid login request",
        400,
        "VALIDATION_ERROR",
      );
    }

    const clinicSlug = parsed.data.clinicSlug.toLowerCase();
    const username = parsed.data.username.toLowerCase();

    const acctRate = checkRateLimit(
      `login:acct:${clinicSlug}:${username}`,
      12,
      60_000,
    );
    if (!acctRate.allowed) {
      return rateLimitedResponse(acctRate.retryAfterSec);
    }

    const clinic = await prisma.clinic.findUnique({
      where: { slug: clinicSlug },
    });

    const user = clinic
      ? await prisma.user.findUnique({
          where: {
            clinicId_username: { clinicId: clinic.id, username },
          },
          include: { doctorProfile: true },
        })
      : null;

    // Always run scrypt verification to prevent user/clinic timing enumeration
    const hashToCheck = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
    const validPassword = await verifyPassword(parsed.data.password, hashToCheck);

    if (!clinic || !user || !user.isActive || !validPassword) {
      throw new ServiceError(
        "Invalid clinic or credentials.",
        401,
        "INVALID_CREDENTIALS",
      );
    }

    if (clinic.status === "SUSPENDED") {
      throw new ServiceError(
        "This clinic account is suspended. Please contact support.",
        403,
        "CLINIC_SUSPENDED",
      );
    }

    if (
      user.role === "DOCTOR" &&
      (!user.doctorProfile || !user.doctorProfile.isActive)
    ) {
      throw new ServiceError(
        "Doctor chamber profile is inactive.",
        403,
        "DOCTOR_INACTIVE",
      );
    }

    const token = await signSessionToken({
      sub: user.id,
      clinicId: clinic.id,
      clinicSlug: clinic.slug,
      role: user.role,
      sv: user.sessionVersion,
      doctorId: user.doctorProfile?.id ?? null,
    });

    await setSessionCookie(token);

    const authUser: AuthUserDto = {
      userId: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      clinicId: clinic.id,
      clinicSlug: clinic.slug,
      clinicName: clinic.name,
      clinicStatus: clinic.status,
      timezone: clinic.timezone,
      doctor: user.doctorProfile
        ? {
            id: user.doctorProfile.id,
            displayName: user.doctorProfile.displayName,
            specialty: user.doctorProfile.specialty,
            roomNumber: user.doctorProfile.roomNumber,
            tokenPrefix: user.doctorProfile.tokenPrefix,
            availability: user.doctorProfile.availability,
            avgConsultMins: user.doctorProfile.avgConsultMins,
          }
        : null,
    };

    const response: LoginResponse = {
      user: authUser,
      redirectTo: redirectPathForRole(clinic.slug, user.role),
    };

    return NextResponse.json(response);
  } catch (err) {
    return handleApiError(err);
  }
}
