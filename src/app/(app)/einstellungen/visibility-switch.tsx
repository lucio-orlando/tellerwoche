"use client";

import { startTransition, useOptimistic } from "react";
import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { useI18n } from "@/i18n/client";
import { Switch } from "@/ui/switch";
import { setVisibilityAction } from "./actions";

type VisibilitySwitchProps = {
  personId: string;
  isVisible: boolean;
  /** The question, which depends on whose goals they are. */
  label: string;
};

/** Whether the household sees the goals. Saves at once. If that fails, it goes back and says so. */
export function VisibilitySwitch({ personId, isVisible, label }: VisibilitySwitchProps) {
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
