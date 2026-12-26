"use client";

import { type ComponentProps, useState } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { Button } from "@/ui/button";
import { ConfirmDialog } from "@/ui/confirm-dialog";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import { useFocusOnAnswer } from "./action-form";
import type { FormAction, FormState } from "./form-state";
import { LateNote } from "./late-note";
import { useAction } from "./use-action";

type Look = {
  label: string;
  variant?: ComponentProps<typeof Button>["variant"];
  /** Asks first, for what cannot simply be undone. `tone` is "danger" where something is lost. */
  ask?: Pick<ComponentProps<typeof ConfirmDialog>, "title" | "text" | "tone">;
  /** Leaves only the message after a success, where there is nothing left to do. */
  once?: boolean;
};

type ActionButtonProps = Look & {
  action: FormAction;
  /** What the action gets, by field name. */
  fields?: Record<string, string>;
};

/** A button for one server action. It shows the answer above itself. */
export function ActionButton({ action, fields, ...look }: ActionButtonProps) {
  const [state, run, pending, isLate] = useAction(action, {});
  return <AnswerButton {...look} state={state} pending={pending} isLate={isLate} onPress={() => run(fields)} />;
}

type AnswerButtonProps = Look & { state: FormState; pending: boolean; isLate?: boolean; onPress: () => void };

/** The same for a component that needs the answer itself, and calls `useAction`. */
export function AnswerButton({ state, pending, isLate = false, onPress, label, variant = "secondary", ask, once }: AnswerButtonProps) {
  const [isAsking, setIsAsking] = useState(false);
  const body = useFocusOnAnswer<HTMLDivElement>(state);
  return (
    <div ref={body} className="grid gap-3">
      <AnswerMessage state={state} />
      {!(once && state.success) && (
        <PendingButton variant={variant} pending={pending} onClick={ask ? () => setIsAsking(true) : onPress}>
          {label}
        </PendingButton>
      )}
      <LateNote isLate={isLate} about={pending ? "once" : "press"} />
      {ask && <ConfirmDialog open={isAsking} onOpenChange={setIsAsking} {...ask} confirm={label} onConfirm={onPress} />}
    </div>
  );
}

/** What went wrong or well, above whatever caused it. */
export function AnswerMessage({ state: { error, success, facts = {} } }: { state: FormState }) {
  const { t } = useI18n();
  if (error) return <FormMessage tone="error">{fill(t.errors[error], facts)}</FormMessage>;
  return success && <FormMessage tone="success">{t.success[success]}</FormMessage>;
}
