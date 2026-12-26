import { type NextRequest, NextResponse } from "next/server";
import { chooseLocale } from "@/i18n/locale";
import { messages } from "@/messages";
import { clientOf } from "@/server/client";
import { cookieName, expiredCookie, sessionCookies } from "@/server/cookies";
import { describeError } from "@/server/errors";
import { isForeignChange } from "@/server/request-origin";
import { refreshSession, verifyAccessToken } from "@/server/session";

// Also runs for server actions, which are POST requests to their page.
export const config = { matcher: ["/((?!_next/|api/health$).*)"] };

// These set or need no session. Renewing one here could overwrite the cookies of a new login.
const PUBLIC = /^\/(login|setup|einladung|passwort)(\/|$)/;

// These say themselves how long the browser may keep them. What the proxy sets would win.
const PICTURES = /^\/bilder\//;

/**
 * Refuses changes from foreign pages, and renews an expired access token for pages, route handlers
 * and server actions alike. It only saves people from signing in again: whether someone may do
 * something is decided by `requireMember`.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  if (isForeignChange(request.method, request.headers)) return new NextResponse(null, { status: 403 });
  if (PUBLIC.test(request.nextUrl.pathname)) return NextResponse.next();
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
    return PICTURES.test(request.nextUrl.pathname) ? NextResponse.next() : noStore(NextResponse.next());
  }
  const refreshToken = request.cookies.get(cookieName("refresh_token"))?.value;
  if (!accessToken && !refreshToken) return noStore(NextResponse.next());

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
