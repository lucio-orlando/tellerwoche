"use client";

import { t } from "@/messages/de-CH";
import { setupAction } from "../actions";
import { ActionForm, EmailField, Field, NewPasswordField } from "../fields";

export function SetupForm() {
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
