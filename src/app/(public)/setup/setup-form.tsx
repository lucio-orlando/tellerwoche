"use client";

import { ActionForm } from "@/forms/action-form";
import { EmailField, NameField, NewPasswordField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { PasswordField } from "@/ui/password-field";
import { TextField } from "@/ui/text-field";
import { setupAction } from "../actions";

export function SetupForm() {
  const { t } = useI18n();
  return (
    <ActionForm action={setupAction} submit={t.setup.submit}>
      {(field) => (
        <>
          <PasswordField
            label={t.fields.setupToken}
            hint={t.fields.setupTokenHint}
            autoComplete="off"
            {...field("setupToken")}
          />
          <TextField label={t.fields.householdName} autoComplete="off" maxLength={100} {...field("householdName")} />
          <NameField {...field("name")} />
          <EmailField {...field("email")} />
          <NewPasswordField label={t.fields.password} {...field("password")} />
        </>
      )}
    </ActionForm>
  );
}
