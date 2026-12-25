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

type FormBodyProps = { state: FormState; pending: boolean; submit: string; children: Fields };

export function FormBody({ state, pending, submit, children }: FormBodyProps) {
  const { t } = useI18n();
  const { error, values } = state;
  const body = useRef<HTMLDivElement>(null);
  // Every answer is a new `state`, so the same mistake moves the focus again.
  useEffect(() => {
    if (state.error) body.current?.querySelector<HTMLElement>("[aria-invalid], [role=alert]")?.focus();
  }, [state]);

  let isShownAtField = false;
  const fields = children((name) => {
    const isHere = error !== undefined && FIELD_OF[error] === name;
    isShownAtField ||= isHere;
    return { name, defaultValue: values?.[name], error: isHere ? t.errors[error] : undefined };
  });
  return (
    <div ref={body} className="grid gap-5">
      {error && !isShownAtField && <FormMessage tone="error">{t.errors[error]}</FormMessage>}
      {fields}
      <Button type="submit" variant="primary" disabled={pending}>
        {submit}
      </Button>
    </div>
  );
}

type ActionFormProps = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submit: string;
  children: Fields;
};

/** A form for one server action. After an error, it refills the fields and shows what went wrong. */
export function ActionForm({ action, submit, children }: ActionFormProps) {
  const [state, dispatch, pending] = useActionState(action, {});
  return (
    <form action={dispatch}>
      <FormBody state={state} pending={pending} submit={submit}>
        {children}
      </FormBody>
    </form>
  );
}
