import { NextResponse } from "next/server";
import { handleApiError, rateLimitedResponse } from "@/lib/http/api-response";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { getDisplayBoardByKey } from "@/services/display.service";

export async function GET(
  request: Request,
  ctx: RouteContext<"/api/display/[displayKey]">,
) {
  try {
    const { displayKey } = await ctx.params;
    const ip = getClientIp(request);

    // Per-display bucket: each TV screen gets its own limit behind shared clinic NAT
    const perDisplay = checkRateLimit(`display:${ip}:${displayKey}`, 30, 60_000);
    if (!perDisplay.allowed) {
      return rateLimitedResponse(perDisplay.retryAfterSec);
    }
    // Global IP ceiling
    const globalIp = checkRateLimit(`display:ip:${ip}`, 600, 60_000);
    if (!globalIp.allowed) {
      return rateLimitedResponse(globalIp.retryAfterSec);
    }
    const board = await getDisplayBoardByKey(displayKey);
    return NextResponse.json(board, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
