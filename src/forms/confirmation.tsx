"use client";

import { type FormEvent, type ReactNode, useCallback, useRef, useState } from "react";
import { useI18n } from "@/i18n/client";
import { Dialog } from "@/ui/dialog";
import { PasswordField } from "@/ui/password-field";
import { TextField } from "@/ui/text-field";
import { FormBody } from "./action-form";
import { confirmIdentityAction } from "./confirmation-action";
import type { FormState } from "./form-state";
import { type Ask, AskContext } from "./use-confirmed";

type Question = { withCode: boolean };

/** Shows the dialog that `useConfirmed` asks for. */
export function ConfirmationProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [question, setQuestion] = useState<Question | null>(null);
  const answerOpen = useRef<(confirmed: boolean) => void>(null);
  const ask = useCallback<Ask>(
    (withCode) =>
      new Promise((answer) => {
        // Two forms can ask at once. The dialog has room for one, and the other must not wait forever.
        answerOpen.current?.(false);
        answerOpen.current = answer;
        setQuestion({ withCode });
      }),
    [],
  );
  const close = (confirmed: boolean) => {
    answerOpen.current?.(confirmed);
    answerOpen.current = null;
    setQuestion(null);
  };
  return (
    <AskContext value={ask}>
      {children}
      <Dialog
        open={question !== null}
        onOpenChange={() => close(false)}
        title={t.confirmation.title}
        text={question?.withCode ? t.confirmation.textWithCode : t.confirmation.text}
      >
        <ConfirmationForm withCode={question?.withCode ?? false} onDone={close} />
      </Dialog>
    </AskContext>
  );
}

function ConfirmationForm({ withCode, onDone }: { withCode: boolean; onDone: (confirmed: boolean) => void }) {
  const { t } = useI18n();
  // Not `useActionState`: React holds back its results while another action runs, and the one that
  // waits for this answer still does.
  const [state, setState] = useState<FormState>({});
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    try {
      const result = await confirmIdentityAction(new FormData(form));
      if (!result.error) return onDone(true);
      form.reset();
      setState(result);
      setPending(false);
    } catch {
      // The connection failed or the session has ended. The waiting form says that nothing changed.
      onDone(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <FormBody state={state} pending={pending} submit={t.confirmation.submit}>
        {(field) => (
          <>
            <PasswordField
              label={t.fields.password}
              autoComplete="current-password"
              maxLength={128}
              {...field("password")}
            />
            {withCode && (
              <TextField
                label={t.fields.code}
                hint={t.fields.codeHint}
                autoComplete="one-time-code"
                autoCapitalize="none"
                maxLength={20}
                {...field("code")}
              />
            )}
          </>
        )}
      </FormBody>
    </form>
  );
}
