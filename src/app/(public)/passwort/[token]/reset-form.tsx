"use client";

import { t } from "@/messages/de-CH";
import { resetPasswordAction } from "../../actions";
import { ActionForm, NewPasswordField } from "../../fields";

export function ResetForm({ token }: { token: string }) {
  return (
    <ActionForm action={resetPasswordAction} submit={t.reset.submit}>
      {() => (
        <>
          <input type="hidden" name="token" value={token} />
          <NewPasswordField label={t.fields.newPassword} />
        </>
      )}
    </ActionForm>
  );
}
