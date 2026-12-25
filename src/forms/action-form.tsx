"use client";

import { type ReactNode, useActionState, useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import type { ErrorCode } from "@/messages";
import { Button } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import type { FormState } from "./form-state";

/** Errors that belong to one field, by the field's name. All others are about the whole form. */
const FIELD_OF: Partial<Record<ErrorCode, string>> = {
  invalidEmail: "email",
  emailTaken: "email",
  invalidPassword: "password",
  weakPassword: "password",
  invalidSetupToken: "setupToken",
  invalidCode: "code",
};

/** What a field needs from its form: spread the result of `field("email")` into it. */
export type FieldState = { name: string; defaultValue?: string; error?: string };
type Fields = (field: (name: string) => FieldState) => ReactNode;

type FormBodyProps = {
  state: FormState;
  /** What the fields hold before the first answer. */
  initial?: Record<string, string>;
  pending: boolean;
  submit: string;
  children: Fields;
};

export function FormBody({ state, initial, pending, submit, children }: FormBodyProps) {
  const { t } = useI18n();
  const { error, success, values } = state;
  const body = useRef<HTMLDivElement>(null);
  // Every answer is a new `state`, so the same mistake moves the focus again.
  useEffect(() => {
    if (!state.error && !state.success) return;
    body.current?.querySelector<HTMLElement>("[aria-invalid], [role=alert], [role=status]")?.focus();
  }, [state]);

  let isShownAtField = false;
  const fields = children((name) => {
    const isHere = error !== undefined && FIELD_OF[error] === name;
    isShownAtField ||= isHere;
    const value = values?.[name] ?? initial?.[name];
    // Without a value, the key must be missing, or it would replace the default of the field.
    return { name, ...(value !== undefined && { defaultValue: value }), ...(isHere && { error: t.errors[error] }) };
  });
  return (
    <div ref={body} className="grid gap-5">
      {error && !isShownAtField && <FormMessage tone="error">{t.errors[error]}</FormMessage>}
      {success && <FormMessage tone="success">{t.success[success]}</FormMessage>}
      {fields}
      <Button type="submit" variant="primary" disabled={pending}>
        {submit}
      </Button>
    </div>
  );
}

type ActionFormProps = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  initial?: Record<string, string>;
  submit: string;
  children: Fields;
};

/** A form for one server action. It shows the answer and refills the fields. */
export function ActionForm({ action, initial, submit, children }: ActionFormProps) {
  const [state, dispatch, pending] = useActionState(action, {});
  return (
    <form action={dispatch}>
      <FormBody state={state} initial={initial} pending={pending} submit={submit}>
        {children}
      </FormBody>
    </form>
  );
}
