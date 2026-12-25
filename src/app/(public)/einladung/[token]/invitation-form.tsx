"use client";

import { t } from "@/messages/de-CH";
import { acceptInvitationAction } from "../../actions";
import { ActionForm, EmailField, Field, NewPasswordField } from "../../fields";

export function InvitationForm({ token }: { token: string }) {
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
