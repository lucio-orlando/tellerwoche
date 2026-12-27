"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { answerForLogin, answerForPage } from "@/forms/answer-for-page";
import { type FormState, text } from "@/forms/form-state";
import { cookieName, deviceCookie, laterCookie } from "@/server/cookies";
import {
  confirmTwoFactor,
  disableTwoFactor,
  dismissTwoFactorNotice,
  renewRecoveryCodes,
  startTwoFactor,
} from "@/server/two-factor";

/** The secret and the codes are only ever in these answers. */
export type SetupState = FormState & { uri?: string; secret?: string };
export type CodesState = FormState & { recoveryCodes?: string[] };

export async function startTwoFactorAction(_previous: SetupState, form: FormData): Promise<SetupState> {
  return answerForLogin<SetupState>(form, (ctx) => startTwoFactor(ctx, { isNewPhone: form.has("isNewPhone") }));
}

/** The cookie also makes Next.js send the page again. two-factor.tsx and second-step.tsx keep the codes on it. */
export async function confirmTwoFactorAction(_previous: CodesState, form: FormData): Promise<CodesState> {
  return answerForLogin<CodesState>(form, async (ctx) => {
    const jar = await cookies();
    const devices = jar.get(cookieName("known_device"))?.value;
    const { recoveryCodes, device } = await confirmTwoFactor(ctx, { code: text(form, "code") }, devices);
    jar.set(deviceCookie(device));
    return { recoveryCodes };
  });
}

export async function renewCodesAction(_previous: CodesState, form: FormData): Promise<CodesState> {
  return answerForPage<CodesState>(form, renewRecoveryCodes);
}

export async function disableTwoFactorAction(_previous: FormState, form: FormData): Promise<FormState> {
  const result = await answerForPage<FormState>(form, async (ctx) => {
    const jar = await cookies();
    jar.set(deviceCookie(await disableTwoFactor(ctx, jar.get(cookieName("known_device"))?.value)));
    return {};
  });
  if (result.error) return result;
  redirect("/einstellungen?done=twoFactorOff");
}

/** Asks an administrator again later. It lets nobody in and changes nothing, so the browser may remember it. */
export async function postponeTwoFactorAction(_previous: FormState, form: FormData): Promise<FormState> {
  return answerForPage(form, async ({ userId }) => {
    (await cookies()).set(laterCookie(userId));
    refresh();
    return {};
  });
}

export async function dismissTwoFactorNoticeAction(_previous: FormState, form: FormData): Promise<FormState> {
  return answerForPage(form, async (ctx) => {
    await dismissTwoFactorNotice(ctx);
    refresh();
    return {};
  });
}
