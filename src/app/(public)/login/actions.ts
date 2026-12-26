"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { errorCodeOf, type FormState, text } from "@/forms/form-state";
import { ChallengeEndedError, completeLogin, login } from "@/server/auth";
import { clientOf } from "@/server/client";
import { challengeCookie, cookieName, expiredCookie, sessionCookies } from "@/server/cookies";
import { endPresentedSession, type Tokens } from "@/server/session";

export type LoginState = FormState & { step?: "code" };

export async function loginAction(_previous: LoginState, form: FormData): Promise<LoginState> {
  const email = text(form, "email");
  const devices = (await cookies()).get(cookieName("known_device"))?.value;
  let result: Awaited<ReturnType<typeof login>>;
  try {
    result = await login({ email, password: text(form, "password") }, clientOf(await headers()), devices);
  } catch (error) {
    return { error: errorCodeOf(error), values: { email } };
  }
  if ("tokens" in result) return enter(result.tokens);
  (await cookies()).set(challengeCookie(result.challenge));
  return { step: "code" };
}

export async function codeAction(_previous: LoginState, form: FormData): Promise<LoginState> {
  const jar = await cookies();
  const challenge = jar.get(cookieName("login_challenge"))?.value ?? "";
  const devices = jar.get(cookieName("known_device"))?.value;
  let tokens: Tokens;
  try {
    tokens = await completeLogin({ challenge, code: text(form, "code") }, clientOf(await headers()), devices);
  } catch (error) {
    const code = errorCodeOf(error);
    return {
      step: error instanceof ChallengeEndedError ? undefined : "code",
      // Whoever is not signed in has other ways out.
      error: code === "tooManyToday" ? "tooManyCodes" : code,
    };
  }
  return enter(tokens);
}

async function enter(tokens: Tokens): Promise<never> {
  const jar = await cookies();
  // Whoever was signed in here before is replaced.
  const previous = jar.get(cookieName("refresh_token"))?.value;
  if (previous) await endPresentedSession(previous);
  for (const cookie of [...sessionCookies(tokens), expiredCookie("login_challenge")]) jar.set(cookie);
  redirect("/");
}
