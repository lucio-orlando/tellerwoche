"use client";

import { useI18n } from "@/i18n/client";
import { setupAction } from "../actions";
import { ActionForm, EmailField, Field, NewPasswordField } from "@/forms/fields";

export function SetupForm() {
  const { t } = useI18n();
  return (
    <ActionForm action={setupAction} submit={t.setup.submit}>
      {(values) => (
        <>
          <Field
            label={t.fields.setupToken}
            hint={t.fields.setupTokenHint}
            name="setupToken"
            type="password"
            autoComplete="off"
          />
          <Field
            label={t.fields.householdName}
            name="householdName"
            autoComplete="off"
            maxLength={100}
            defaultValue={values.householdName}
          />
          <Field label={t.fields.name} name="name" autoComplete="name" maxLength={100} defaultValue={values.name} />
          <EmailField value={values.email} />
          <NewPasswordField />
        </>
      )}
    </ActionForm>
  );
}
