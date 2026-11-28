import { NextResponse, type NextRequest } from "next/server";

import { env } from "@/env";
import { demoTenantId, newDemoSessionId } from "@/server/lib/demo";
import { clientIp, rateLimit } from "@/server/lib/rate-limit";
import { issueUserCookie, setActiveAccountCookie } from "@/server/lib/session";
import { verifyTurnstile } from "@/server/lib/turnstile";

/** User-facing redirect base — canonical site, with a dev fallback. */
function appUrl(request: NextRequest, path: string): URL {
  return new URL(path, env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin);
}

export async function POST(request: NextRequest) {
  const { ok, retryAfterMs } = await rateLimit(
    `demo-login:${clientIp(request.headers)}`,
    20,
    60_000,
  );
  if (!ok) {
    const url = appUrl(request, "/");
    url.searchParams.set("error", "rate_limited");
    const response = NextResponse.redirect(url, { status: 303 });
    response.headers.set("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
    return response;
  }

  const form = await request.formData().catch(() => null);
  const value = form?.get("cf-turnstile-response");
  const token = typeof value === "string" ? value : null;
  const passed = await verifyTurnstile(token, clientIp(request.headers));
  if (!passed) {
    const url = appUrl(request, "/");
    url.searchParams.set("error", "verify");
    return NextResponse.redirect(url, { status: 303 });
  }

  const userId = newDemoSessionId();
  await issueUserCookie(userId);
  await setActiveAccountCookie(demoTenantId(userId, "primary"));

  const url = appUrl(request, "/");
  url.searchParams.set("connected", "1");
  return NextResponse.redirect(url, { status: 303 });
}
