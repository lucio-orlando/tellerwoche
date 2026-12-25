"use client";

import { ActionForm } from "@/forms/action-form";
import { NameField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import { saveNameAction } from "./actions";

export function NameForm({ personId, name, hint }: { personId: string; name: string; hint?: string }) {
  const { t } = useI18n();
  return (
    <ActionForm action={saveNameAction} initial={{ name }} submit={t.actions.save}>
      {(field) => (
        <>
          <input type="hidden" name="personId" value={personId} />
          <NameField hint={hint} {...field("name")} />
        </>
      )}
    </ActionForm>
  );
}
