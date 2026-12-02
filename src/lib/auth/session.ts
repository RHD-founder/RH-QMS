import { cookies } from "next/headers";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "@/lib/db/prisma";
import type { ClinicStatus, DoctorAvailability, UserRole } from "@/generated/prisma/client";

export const SESSION_COOKIE_NAME = "opd_qms_rh_session";
const JWT_ISSUER = "opd-qms-rh";
const JWT_AUDIENCE = "opd-qms-rh-clinic";
const DEV_FALLBACK_SECRET = "opd_qms_rh_dev_jwt_secret_local_only_not_for_prod";

function getJwtSecret(): Uint8Array {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return new TextEncoder().encode(configured);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "JWT_SECRET environment variable must be set to at least 32 characters in production.",
    );
  }
  return new TextEncoder().encode(configured || DEV_FALLBACK_SECRET);
}

export interface SessionTokenPayload {
  sub: string;
  clinicId: string;
  clinicSlug: string;
  role: UserRole;
  sv: number;
  doctorId?: string | null;
}

export interface VerifiedClinicSession {
  userId: string;
  name: string;
  username: string;
  role: UserRole;
  clinicId: string;
  clinicSlug: string;
  clinicName: string;
  clinicStatus: ClinicStatus;
  timezone: string;
  doctor: {
    id: string;
    displayName: string;
    specialty: string;
    roomNumber: string;
    tokenPrefix: string;
    availability: DoctorAvailability;
    avgConsultMins: number;
  } | null;
}

export async function signSessionToken(
  payload: SessionTokenPayload,
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setExpirationTime("12h")
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string,
): Promise<SessionTokenPayload | null> {
  try {
    const { payload } = await jwtVerify<SessionTokenPayload>(
      token,
      getJwtSecret(),
      {
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
    );
    if (
      !payload.sub ||
      !payload.clinicId ||
      !payload.clinicSlug ||
      !payload.role ||
      typeof payload.sv !== "number"
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure:
      process.env.NODE_ENV === "production" &&
      process.env.COOKIE_SECURE !== "false",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * Verifies cookie JWT AND enforces live DB checks so CLI clinic suspension,
 * user deactivation, doctor deactivation, or password/role resets invalidate
 * active sessions immediately.
 */
export async function getVerifiedSession(
  expectedSlug?: string,
  allowedRoles?: UserRole[],
): Promise<VerifiedClinicSession | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const claims = await verifySessionToken(raw);
  if (!claims) return null;
  if (expectedSlug && claims.clinicSlug !== expectedSlug) return null;
  if (allowedRoles && !allowedRoles.includes(claims.role)) return null;

  const user = await prisma.user.findUnique({
    where: { id: claims.sub },
    include: {
      clinic: true,
      doctorProfile: true,
    },
  });

  if (!user || !user.isActive) return null;
  if (user.sessionVersion !== claims.sv) return null;
  if (user.clinicId !== claims.clinicId) return null;
  if (expectedSlug && user.clinic.slug !== expectedSlug) return null;
  if (user.clinic.status === "SUSPENDED") return null;
  if (allowedRoles && !allowedRoles.includes(user.role)) return null;
  if (user.role === "DOCTOR" && (!user.doctorProfile || !user.doctorProfile.isActive)) {
    return null;
  }

  return {
    userId: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    clinicId: user.clinicId,
    clinicSlug: user.clinic.slug,
    clinicName: user.clinic.name,
    clinicStatus: user.clinic.status,
    timezone: user.clinic.timezone,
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
}
