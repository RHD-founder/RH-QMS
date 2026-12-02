import { NextResponse } from "next/server";
import { handleApiError, rateLimitedResponse } from "@/lib/http/api-response";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { getTrackTokenBySecret } from "@/services/queue.service";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/track/[secret]">,
) {
  try {
    const { secret } = await ctx.params;
    const ip = getClientIp(request);

    // Per-token bucket: each patient gets their own limit even on shared clinic Wi-Fi / NAT
    const perToken = checkRateLimit(`track:${ip}:${secret}`, 30, 60_000);
    if (!perToken.allowed) {
      return rateLimitedResponse(perToken.retryAfterSec);
    }
    // Global IP ceiling: prevent actual abuse from a single source
    const globalIp = checkRateLimit(`track:ip:${ip}`, 600, 60_000);
    if (!globalIp.allowed) {
      return rateLimitedResponse(globalIp.retryAfterSec);
    }
    const data = await getTrackTokenBySecret(secret);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
