"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { answer, type FormState, text } from "@/forms/form-state";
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

export async function dismissTwoFactorNoticeAction(): Promise<void> {
  await dismissTwoFactorNotice(await requireMember());
  refresh();
}
