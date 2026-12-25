"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { cookieName, localeCookie, sessionCookies } from "@/server/cookies";
import { currentMember } from "@/server/ctx";
import { saveLocale } from "@/server/profile";
import { refreshSession } from "@/server/session";
import { LOCALES } from "./locale";

const input = z.object({ locale: z.enum(LOCALES) });

/** Changes the language in this browser, and for signed-in people also on their login. */
export async function setLocaleAction(form: FormData): Promise<void> {
  const parsed = input.safeParse(Object.fromEntries(form));
  if (!parsed.success) return;
  const { locale } = parsed.data;
  (await cookies()).set(localeCookie(locale));
  await renewExpiredSession();
  const member = await currentMember();
  if (member) await saveLocale(member, locale);
}

/**
 * On public pages the proxy does not renew sessions. Without this, someone still signed in would
 * change only the cookie there, and find the old language again in the app.
 */
async function renewExpiredSession(): Promise<void> {
  const jar = await cookies();
  const refreshToken = jar.get(cookieName("refresh_token"))?.value;
  if (jar.get(cookieName("access_token")) || !refreshToken) return;
  const tokens = await refreshSession(refreshToken);
  for (const cookie of tokens ? sessionCookies(tokens) : []) jar.set(cookie);
}
