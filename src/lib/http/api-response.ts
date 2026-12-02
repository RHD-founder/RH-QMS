import { NextResponse } from "next/server";
import type { UserRole } from "@/generated/prisma/client";
import { getVerifiedSession, type VerifiedClinicSession } from "@/lib/auth/session";

const MAX_JSON_BODY_BYTES = 64 * 1024;

export class ServiceError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
  }
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ServiceError) {
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status },
    );
  }

  console.error("API Error:", err);
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 },
  );
}

export async function requireClinicSession(
  slug: string,
  allowedRoles?: UserRole[],
): Promise<VerifiedClinicSession> {
  const session = await getVerifiedSession();
  if (!session) {
    throw new ServiceError("Unauthorized", 401, "UNAUTHORIZED");
  }
  if (session.clinicSlug !== slug.trim().toLowerCase()) {
    throw new ServiceError("Clinic access forbidden", 403, "FORBIDDEN");
  }
  if (allowedRoles && !allowedRoles.includes(session.role)) {
    throw new ServiceError("Insufficient role permissions", 403, "FORBIDDEN");
  }
  return session;
}

export async function parseJsonBody<T>(request: Request): Promise<T> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    throw new ServiceError(
      "Content-Type must be application/json",
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
    throw new ServiceError("Request payload too large", 413, "PAYLOAD_TOO_LARGE");
  }

  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > MAX_JSON_BODY_BYTES) {
      throw new ServiceError("Request payload too large", 413, "PAYLOAD_TOO_LARGE");
    }
    return JSON.parse(text) as T;
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    throw new ServiceError("Invalid JSON request body", 400, "INVALID_JSON");
  }
}

export function rateLimitedResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    {
      error: `Too many requests. Please try again in ${retryAfterSec}s.`,
      code: "RATE_LIMITED",
    },
    {
      status: 429,
      headers: { "Retry-After": String(retryAfterSec) },
    },
  );
}
