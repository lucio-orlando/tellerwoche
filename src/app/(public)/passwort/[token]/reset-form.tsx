"use client";

import { useI18n } from "@/i18n/client";
import { resetPasswordAction } from "../../actions";
import { ActionForm, NewPasswordField } from "@/forms/fields";

export function ResetForm({ token }: { token: string }) {
  const { t } = useI18n();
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
