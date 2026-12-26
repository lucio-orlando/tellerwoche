"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ErrorCode } from "@/messages";
import { buttonClass } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import type { FormAction, FormState } from "./form-state";
import { LateNote } from "./late-note";
import { useFormAction } from "./use-form-action";

/** Errors that belong to one field, by the field's name. All others are about the whole form. */
const FIELD_OF: Partial<Record<ErrorCode, string>> = {
  invalidEmail: "email",
  emailTaken: "email",
  invalidPassword: "password",
  weakPassword: "password",
  invalidSetupToken: "setupToken",
  invalidCode: "code",
  wrongPassword: "password",
  wrongPasswordOrCode: "password",
  choiceNeeded: "visible",
  foodMissing: "food",
  textNoRecipe: "text",
  textTooLong: "text",
};

/** What a field needs from its form: spread the result of `field("email")` into it. */
export type FieldState = { name: string; defaultValue?: string; error?: string };
type Fields = (field: (name: string) => FieldState) => ReactNode;

type FormBodyProps = {
  state: FormState;
  /** What the fields hold before the first answer. */
  initial?: Record<string, string>;
  pending: boolean;
  isLate?: boolean;
  submit: string;
  children: Fields;
};

/** Moves the focus to the message of every new answer, or to the field it is about. */
export function useFocusOnAnswer<E extends HTMLElement>(state: FormState) {
  const parent = useRef<E>(null);
  // Every answer is a new `state`, so the same mistake moves the focus again.
  useEffect(() => {
    if (!state.error && !state.success) return;
    parent.current?.querySelector<HTMLElement>("[aria-invalid], [role=alert], [role=status]")?.focus();
  }, [state]);
  return parent;
}

export function FormBody({ state, initial, pending, isLate = false, submit, children }: FormBodyProps) {
  const { t } = useI18n();
  const { error, success, values } = state;
  const message = error && fill(t.errors[error], state.facts ?? {});
  const wrongFields = state.fields ?? (error ? [FIELD_OF[error]] : []);
  const body = useFocusOnAnswer<HTMLDivElement>(state);

  let isShownAtField = false;
  const fields = children((name) => {
    const isHere = error !== undefined && wrongFields.includes(name);
    isShownAtField ||= isHere;
    const value = values?.[name] ?? initial?.[name];
    // Without a value, the key must be missing, or it would replace the default of the field.
    return { name, ...(value !== undefined && { defaultValue: value }), ...(isHere && { error: message }) };
  });
  return (
    <div ref={body} className="grid gap-5">
      {error && !isShownAtField && <FormMessage tone="error">{message}</FormMessage>}
      {error === "signedOut" && (
        <a href="/login" target="_blank" rel="noopener" className={buttonClass("secondary")}>
          {t.login.newTab}
        </a>
      )}
      {success && <FormMessage tone="success">{t.success[success]}</FormMessage>}
      {fields}
      <PendingButton type="submit" pending={pending}>
        {submit}
      </PendingButton>
      <LateNote isLate={isLate} about="form" />
    </div>
  );
}

type ActionFormProps = {
  action: FormAction;
  initial?: Record<string, string>;
  submit: string;
  children: Fields;
};

/**
 * A form for one server action. It shows the answer and refills the fields. In the app, it also asks
 * for the password if the action needs that, and then goes on.
 */
export function ActionForm({ action, initial, submit, children }: ActionFormProps) {
  const [state, dispatch, pending, isLate] = useFormAction(action, {});
  return (
    <form action={dispatch}>
      <FormBody state={state} initial={initial} pending={pending} isLate={isLate} submit={submit}>
        {children}
      </FormBody>
    </form>
  );
}
