"use client";

import { AnswerButton } from "@/forms/action-button";
import type { FormAction } from "@/forms/form-state";
import { useAction } from "@/forms/use-action";

export function DismissButton({ action, label }: { action: FormAction; label: string }) {
  const [state, dismiss, pending, isLate] = useAction(async (previous, form) => {
    const answer = await action(previous, form);
    // The button goes away together with the focus it has.
    if (!answer.error) document.getElementById("content")?.focus();
    return answer;
  }, {});
  return <AnswerButton state={state} pending={pending} isLate={isLate} onPress={() => dismiss()} label={label} />;
}
