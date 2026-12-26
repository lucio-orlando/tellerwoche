"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { answer, type FormState, text } from "@/forms/form-state";
import { laterCookie } from "@/server/cookies";
import { requireMember } from "@/server/ctx";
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

export async function startTwoFactorAction(_previous: SetupState, _form: FormData): Promise<SetupState> {
  const ctx = await requireMember();
  return answer<SetupState>(() => startTwoFactor(ctx));
}

// Neither this nor the next one refreshes the page, which would take the codes away unread.
export async function confirmTwoFactorAction(_previous: CodesState, form: FormData): Promise<CodesState> {
  const ctx = await requireMember();
  return answer<CodesState>(() => confirmTwoFactor(ctx, { code: text(form, "code") }));
}

export async function renewCodesAction(_previous: CodesState, _form: FormData): Promise<CodesState> {
  const ctx = await requireMember();
  return answer<CodesState>(() => renewRecoveryCodes(ctx));
}

export async function disableTwoFactorAction(_previous: FormState, _form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  const result = await answer<FormState>(async () => {
    await disableTwoFactor(ctx);
    return {};
  });
  if (result.error) return result;
  redirect("/einstellungen?done=twoFactorOff");
}

/** Asks an administrator again later. It lets nobody in and changes nothing, so the browser may remember it. */
export async function postponeTwoFactorAction(): Promise<void> {
  const { userId } = await requireMember();
  (await cookies()).set(laterCookie(userId));
  refresh();
}

export async function dismissTwoFactorNoticeAction(): Promise<void> {
  await dismissTwoFactorNotice(await requireMember());
  refresh();
}
