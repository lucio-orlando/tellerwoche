"use client";

import { ActionForm } from "@/forms/action-form";
import { NewPasswordField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { changePasswordAction } from "./actions";

export function PasswordForm() {
  const { t } = useI18n();
  return (
    <ActionForm action={changePasswordAction} submit={t.password.submit} isPage>
      {(field) => <NewPasswordField label={t.fields.newPassword} {...field("password")} />}
    </ActionForm>
  );
}
