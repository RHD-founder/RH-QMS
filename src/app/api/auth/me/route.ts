import { NextResponse } from "next/server";
import { getVerifiedSession } from "@/lib/auth/session";
import { handleApiError } from "@/lib/http/api-response";
import type { AuthUserDto } from "@/types/qms";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const slug = url.searchParams.get("slug")?.trim().toLowerCase() || undefined;
    const session = await getVerifiedSession(slug);
    if (!session) {
      return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
    }

    const user: AuthUserDto = {
      userId: session.userId,
      name: session.name,
      username: session.username,
      role: session.role,
      clinicId: session.clinicId,
      clinicSlug: session.clinicSlug,
      clinicName: session.clinicName,
      clinicStatus: session.clinicStatus,
      timezone: session.timezone,
      doctor: session.doctor,
    };

    return NextResponse.json({ user });
  } catch (err) {
    return handleApiError(err);
  }
}
