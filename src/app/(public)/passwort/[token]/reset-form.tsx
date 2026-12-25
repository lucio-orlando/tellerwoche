"use client";

import { ActionForm } from "@/forms/action-form";
import { NewPasswordField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { resetPasswordAction } from "../../actions";

export function ResetForm({ token }: { token: string }) {
  const { t } = useI18n();
  return (
    <ActionForm action={resetPasswordAction} submit={t.reset.submit}>
      {(field) => (
        <>
          <input type="hidden" name="token" value={token} />
          <NewPasswordField label={t.fields.newPassword} {...field("password")} />
        </>
      )}
    </ActionForm>
  );
}
