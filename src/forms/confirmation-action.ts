"use server";

import { ConfirmationFailedError, confirmIdentity } from "@/server/confirmation";
import { requireLogin } from "@/server/ctx";
import { errorCodeOf, type FormState, text } from "./form-state";

/** Answers the dialog in confirmation.tsx, also while the second step is set up. Without an error, the identity is confirmed. */
export async function confirmIdentityAction(form: FormData): Promise<FormState> {
  const { ctx } = await requireLogin();
  const code = form.has("code") ? text(form, "code") : undefined;
  try {
    await confirmIdentity(ctx, { password: text(form, "password"), code });
    return {};
  } catch (error) {
    if (error instanceof ConfirmationFailedError) return { error: code === undefined ? "wrongPassword" : "wrongPasswordOrCode" };
    return { error: errorCodeOf(error) };
  }
}
