"use client";

import { ActionForm } from "@/forms/action-form";
import { NameField } from "@/forms/fields";
import { useI18n } from "@/i18n/client";
import type { Goals } from "@/server/person-rows";
import { Section } from "@/ui/section";
import { saveNameAction, savePersonAction } from "../actions";
import { GoalsFields, goalFields, goalValues } from "../goals-fields";

/** Somebody else, for an administrator: the name, and with it the goals if nobody else can set them. */
export function PersonForm({ personId, name, goals }: { personId: string; name: string; goals: Goals | null }) {
  const { t } = useI18n();
  return (
    <ActionForm
      action={goals ? savePersonAction : saveNameAction}
      initial={{ name, ...(goals && goalValues(goals)) }}
      submit={t.actions.save}
      isPage
    >
      {(field) => (
        <>
          <input type="hidden" name="personId" value={personId} />
          <NameField {...field("name")} />
          {goals && (
            <div className="mt-5">
              <Section title={t.goals.daily} text={t.goals.text}>
                <GoalsFields fields={goalFields(field)} />
              </Section>
            </div>
          )}
        </>
      )}
    </ActionForm>
  );
}
