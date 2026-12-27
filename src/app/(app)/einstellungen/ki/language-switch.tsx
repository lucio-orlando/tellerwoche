"use client";

import { startTransition, useOptimistic } from "react";
import { AnswerMessage } from "@/forms/action-button";
import { useFocusOnAnswer } from "@/forms/action-form";
import { LateNote } from "@/forms/late-note";
import { useAction } from "@/forms/use-action";
import { type Locale, LOCALE_NAMES } from "@/i18n/locale";
import { Switch } from "@/ui/switch";
import { setLanguageAction } from "./actions";

/** Whether recipes are translated into a language. Saves at once. If that fails, it goes back and says so. */
export function LanguageSwitch({ language, isChosen }: { language: Locale; isChosen: boolean }) {
  const [state, save, , isLate] = useAction(setLanguageAction, {});
  const [isOn, setIsOn] = useOptimistic(isChosen);
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  const change = (next: boolean) =>
    startTransition(() => {
      setIsOn(next);
      save({ language, isOn: next ? "yes" : "no" });
    });
  return (
    <div ref={body} className="grid gap-3">
      <AnswerMessage state={state} />
      <Switch label={LOCALE_NAMES[language]} checked={isOn} onCheckedChange={change} />
      <LateNote isLate={isLate} about="press" />
    </div>
  );
}
