import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const UNSAFE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export function proxy(request: NextRequest) {
  if (!UNSAFE_METHODS.has(request.method.toUpperCase())) {
    return NextResponse.next();
  }

  const host =
    request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (!host) {
    return NextResponse.json(
      { error: "Forbidden: missing Host header", code: "CSRF_FORBIDDEN" },
      { status: 403 },
    );
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return NextResponse.json(
          { error: "Cross-origin request rejected", code: "CSRF_FORBIDDEN" },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Invalid Origin header", code: "CSRF_FORBIDDEN" },
        { status: 403 },
      );
    }
  } else {
    const referer = request.headers.get("referer");
    if (referer) {
      try {
        const refererHost = new URL(referer).host;
        if (refererHost !== host) {
          return NextResponse.json(
            { error: "Cross-origin referer rejected", code: "CSRF_FORBIDDEN" },
            { status: 403 },
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Invalid Referer header", code: "CSRF_FORBIDDEN" },
          { status: 403 },
        );
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: "/api/:path*",
};
