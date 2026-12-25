"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { changePassword, dismissResetNotice } from "@/server/accounts";
import { requireMember } from "@/server/ctx";

export async function changePasswordAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await changePassword(ctx, { password: text(form, "password") });
    // It also ends the notice about a reset.
    refresh();
    return { success: "passwordChanged" };
  });
}

export async function dismissResetNoticeAction(): Promise<void> {
  await dismissResetNotice(await requireMember());
  refresh();
}
