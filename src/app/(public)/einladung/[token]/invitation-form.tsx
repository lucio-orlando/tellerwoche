"use client";

import { useI18n } from "@/i18n/client";
import { acceptInvitationAction } from "../../actions";
import { ActionForm, EmailField, Field, NewPasswordField } from "@/forms/fields";

export function InvitationForm({ token }: { token: string }) {
  const { t } = useI18n();
  return (
    <ActionForm action={acceptInvitationAction} submit={t.invitation.submit}>
      {(values) => (
        <>
          <input type="hidden" name="token" value={token} />
          <Field label={t.fields.name} name="name" autoComplete="name" maxLength={100} defaultValue={values.name} />
          <EmailField value={values.email} />
          <NewPasswordField />
        </>
      )}
    </ActionForm>
  );
}
