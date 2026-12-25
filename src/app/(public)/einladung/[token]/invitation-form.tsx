"use client";

import { ActionForm } from "@/forms/action-form";
import { EmailField, NameField, NewPasswordField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { acceptInvitationAction } from "../../actions";

/** `name` is the one of an existing person, who keeps it unless they change it here. */
export function InvitationForm({ token, name }: { token: string; name: string }) {
  const { t } = useI18n();
  return (
    <ActionForm action={acceptInvitationAction} initial={{ name }} submit={t.invitation.submit}>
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
