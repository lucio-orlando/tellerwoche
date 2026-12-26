"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { changePassword, dismissResetNotice } from "@/server/accounts";
import { requireMember } from "@/server/ctx";
import { dismissPasswordNotice } from "@/server/password-notice";

export async function changePasswordAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await changePassword(ctx, { password: text(form, "password") });
    // It also ends the notices about a reset and about somebody who knows the old one.
    refresh();
    return { success: "passwordChanged" };
  });
}

export async function dismissPasswordNoticeAction(): Promise<void> {
  await dismissPasswordNotice(await requireMember());
  refresh();
}

export async function dismissResetNoticeAction(): Promise<void> {
  await dismissResetNotice(await requireMember());
  refresh();
}
