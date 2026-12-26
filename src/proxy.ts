import { randomBytes } from "node:crypto";
import { type NextRequest, NextResponse } from "next/server";
import { contentPolicy } from "@/content-policy";
import { chooseLocale } from "@/i18n/locale";
import { messages } from "@/messages";
import { clientOf } from "@/server/client";
import { cookieName, expiredCookie, sessionCookies } from "@/server/cookies";
import { describeError } from "@/server/errors";
import { isForeignChange, logForeignChange } from "@/server/request-origin";
import { refreshSession, verifyAccessToken } from "@/server/session";
import { WRONG_ADDRESS } from "@/wrong-address";

// Also runs for server actions, which are POST requests to their page. Everybody may see the icons. Everything
// that can be a page has to be in here, or its scripts would lack the nonce.
export const config = {
  matcher: ["/((?!_next/static/|icons/[\\w-]+\\.png$|favicon\\.ico$|icon\\.svg$|apple-icon\\.png$|api/health$).*)"],
};

// These set or need no session. Renewing one here could overwrite the cookies of a new login.
const PUBLIC = /^\/(login|setup|einladung|passwort)(\/|$)/;

// These say themselves how long the browser may keep them, and are no pages. What the proxy sets would win.
const PICTURES = /^\/bilder\/[^/]+(\/klein)?$/;

/**
 * Refuses changes from foreign pages, gives every page its content policy, and renews an expired access
 * token for pages, route handlers and server actions alike. It only saves people from signing in again:
 * whether someone may do something is decided by `requireMember`.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  if (isForeignChange(request.method, request.headers)) {
    logForeignChange(request.headers);
    return new NextResponse(WRONG_ADDRESS, { status: 403, headers: { "Content-Type": "text/plain" } });
  }
  const policy = contentPolicy(randomBytes(16).toString("base64"));
  // Next.js reads the nonce from here and puts it on its scripts.
  request.headers.set("Content-Security-Policy", policy);
  const response = await answer(request);
  if (!PICTURES.test(request.nextUrl.pathname)) response.headers.set("Content-Security-Policy", policy);
  return response;
}

async function answer(request: NextRequest): Promise<NextResponse> {
  if (PUBLIC.test(request.nextUrl.pathname)) return NextResponse.next({ request });
  try {
    return await withFreshSession(request);
  } catch (error) {
    console.error("Session renewal failed:", describeError(error));
    return noStore(new NextResponse(messages[localeOf(request)].errors.unavailable, { status: 503 }));
  }
}

async function withFreshSession(request: NextRequest): Promise<NextResponse> {
  const accessToken = request.cookies.get(cookieName("access_token"))?.value;
  // The token has to last until the page has checked it.
  if (accessToken && (await verifyAccessToken(accessToken, { validForSec: 10 }))) {
    return PICTURES.test(request.nextUrl.pathname) ? NextResponse.next({ request }) : noStore(NextResponse.next({ request }));
  }
  const refreshToken = request.cookies.get(cookieName("refresh_token"))?.value;
  if (!accessToken && !refreshToken) return noStore(NextResponse.next({ request }));

  const tokens = refreshToken ? await refreshSession(refreshToken, clientOf(request.headers)) : null;
  const cookies = tokens ? sessionCookies(tokens) : [expiredCookie("access_token"), expiredCookie("refresh_token")];
  // For the page behind this request, and for the browser's next ones.
  for (const { name, value } of cookies) request.cookies.set(name, value);
  const response = NextResponse.next({ request });
  // Changed cookies make Next.js draw the page again after a server action. For somebody who is signed out,
  // that is the login, and what they typed is gone. The next page clears the cookies just as well.
  if (!tokens && request.method === "POST" && request.headers.has("next-action")) return noStore(response);
  for (const cookie of cookies) response.cookies.set(cookie);
  return noStore(response);
}

function localeOf({ cookies, headers }: NextRequest) {
  return chooseLocale({
    cookie: cookies.get(cookieName("locale"))?.value,
    acceptLanguage: headers.get("accept-language"),
  });
}

function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  return response;
}
