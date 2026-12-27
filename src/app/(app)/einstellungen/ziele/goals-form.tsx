"use client";

import { Weight } from "lucide-react";
import { ActionForm } from "@/forms/action-form";
import { useI18n } from "@/i18n/client";
import type { Goals } from "@/server/person-rows";
import { List, ListRow } from "@/ui/list";
import { saveGoalsAction } from "../actions";
import { GoalsFields, goalFields, goalValues } from "../goals-fields";
import { VisibilitySwitch } from "../visibility-switch";

/** One's own goals. The switch and the way to the weight stand above the button, which is the last thing on the page. */
export function GoalsForm({ personId, goals, isVisible }: { personId: string; goals: Goals; isVisible: boolean }) {
  const { t } = useI18n();
  return (
    <ActionForm action={saveGoalsAction} initial={goalValues(goals)} submit={t.actions.save} isPage>
      {(field) => (
        <>
          <input type="hidden" name="personId" value={personId} />
          <GoalsFields fields={goalFields(field)} />
          <div className="mt-2 grid gap-5">
            <VisibilitySwitch personId={personId} isVisible={isVisible} label={t.goals.visible} />
            <List>
              <ListRow href="/einstellungen/gewicht" icon={Weight} title={t.weight.title} text={t.weight.onlyYou} />
            </List>
          </div>
        </>
      )}
    </ActionForm>
  );
}
