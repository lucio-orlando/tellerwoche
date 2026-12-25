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
  let result: Awaited<ReturnType<typeof login>>;
  try {
    result = await login({ email, password: text(form, "password") }, clientOf(await headers()));
  } catch (error) {
    return { error: errorCodeOf(error), values: { email } };
  }
  if ("tokens" in result) return enter(result.tokens);
  (await cookies()).set(challengeCookie(result.challenge));
  return { step: "code" };
}

export async function codeAction(_previous: LoginState, form: FormData): Promise<LoginState> {
  const challenge = (await cookies()).get(cookieName("login_challenge"))?.value ?? "";
  let tokens: Tokens;
  try {
    tokens = await completeLogin({ challenge, code: text(form, "code") }, clientOf(await headers()));
  } catch (error) {
    return { step: error instanceof ChallengeEndedError ? undefined : "code", error: errorCodeOf(error) };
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
