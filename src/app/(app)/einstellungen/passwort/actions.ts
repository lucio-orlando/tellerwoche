"use server";

import { answer, type FormState, text } from "@/forms/form-state";
import { changePassword } from "@/server/accounts";
import { requireMember } from "@/server/ctx";

export async function changePasswordAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    await changePassword(ctx, { password: text(form, "password") });
    return { success: "passwordChanged" };
  });
}
