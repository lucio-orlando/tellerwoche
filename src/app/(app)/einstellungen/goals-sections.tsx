"use client";

import { startTransition, useOptimistic } from "react";
import { AnswerMessage } from "@/forms/action-button";
import { ActionForm, useFocusOnAnswer } from "@/forms/action-form";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import type { Goals } from "@/server/person-rows";
import { Section } from "@/ui/section";
import { Switch } from "@/ui/switch";
import { TextField } from "@/ui/text-field";
import { saveGoalsAction, setVisibilityAction } from "./actions";

type GoalsSectionsProps = {
  personId: string;
  goals: Goals;
  isVisible: boolean;
  /** The question of the switch, which depends on whose goals they are. */
  visibleLabel: string;
};

const FIELDS = ["kcal", "protein", "fat", "carbs"] as const;

export function GoalsSections({ personId, goals, isVisible, visibleLabel }: GoalsSectionsProps) {
  const { t } = useI18n();
  const initial = Object.fromEntries(FIELDS.map((name) => [name, goals[name]?.toString() ?? ""]));
  return (
    <>
      <Section title={t.goals.daily} text={t.goals.text}>
        <ActionForm action={saveGoalsAction} initial={initial} submit={t.actions.save}>
          {(field) => (
            <>
              <input type="hidden" name="personId" value={personId} />
              <div className="grid grid-cols-2 items-start gap-x-4 gap-y-5">
                {FIELDS.map((name) => (
                  <TextField
                    key={name}
                    label={t.goals.fields[name]}
                    required={false}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={10}
                    {...field(name)}
                  />
                ))}
              </div>
            </>
          )}
        </ActionForm>
      </Section>
      <Section title={t.goals.visibility}>
        <VisibilitySwitch personId={personId} isVisible={isVisible} label={visibleLabel} />
      </Section>
    </>
  );
}

/** Saves at once. If that fails, it goes back and says so. */
function VisibilitySwitch({ personId, isVisible, label }: { personId: string; isVisible: boolean; label: string }) {
  const { t } = useI18n();
  const [state, save, , isLate] = useAction(setVisibilityAction, {});
  const [isOn, setIsOn] = useOptimistic(isVisible);
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  const change = (next: boolean) =>
    startTransition(() => {
      setIsOn(next);
      save({ personId, visible: next ? "yes" : "no" });
    });
  return (
    <div ref={body} className="grid gap-3">
      <AnswerMessage state={state} />
      <Switch label={label} hint={t.goals.notSecret} checked={isOn} onCheckedChange={change} />
      <LateNote isLate={isLate} about="press" />
    </div>
  );
}
