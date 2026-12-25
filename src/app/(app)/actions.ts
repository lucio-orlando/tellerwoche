"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieName, expiredCookie } from "@/server/cookies";
import { endPresentedSession } from "@/server/session";

export async function signOutAction(): Promise<void> {
  const jar = await cookies();
  const refreshToken = jar.get(cookieName("refresh_token"))?.value;
  if (refreshToken) await endPresentedSession(refreshToken);
  jar.set(expiredCookie("access_token"));
  jar.set(expiredCookie("refresh_token"));
  redirect("/login");
}
