"use client";

import { ActionForm } from "@/forms/action-form";
import { EmailField, NameField, NewPasswordField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { acceptInvitationAction } from "../../actions";

export function InvitationForm({ token }: { token: string }) {
  const { t } = useI18n();
  return (
    <ActionForm action={acceptInvitationAction} submit={t.invitation.submit}>
      {(field) => (
        <>
          <input type="hidden" name="token" value={token} />
          <NameField {...field("name")} />
          <EmailField {...field("email")} />
          <NewPasswordField label={t.fields.password} {...field("password")} />
        </>
      )}
    </ActionForm>
  );
}
