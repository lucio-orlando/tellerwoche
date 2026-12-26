"use client";

import { ActionForm } from "@/forms/action-form";
import { useNewId } from "@/forms/use-new-id";
import { useI18n } from "@/i18n/client";
import { TextField } from "@/ui/text-field";
import { addPersonAction } from "./actions";

export function AddPersonForm() {
  const { t } = useI18n();
  const add = useNewId(addPersonAction, "name");
  return (
    <ActionForm action={add} submit={t.people.addSubmit}>
      {/* Not `NameField`, which would suggest one's own name. */}
      {(field) => <TextField label={t.fields.name} autoComplete="off" maxLength={100} {...field("name")} />}
    </ActionForm>
  );
}
