"use client";

import { type ComponentProps, type ReactNode, useActionState, useId } from "react";
import { useI18n } from "@/i18n/client";
import type { FormState } from "./form-state";

type FieldProps = ComponentProps<"input"> & { label: string; hint?: string };

export function Field({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} required aria-describedby={hint && `${id}-hint`} {...input} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function EmailField({ value }: { value?: string }) {
  const { t } = useI18n();
  // "username" lets password managers save the login completely.
  return (
    <Field label={t.fields.email} name="email" type="email" autoComplete="username" maxLength={254} defaultValue={value} />
  );
}

export function NewPasswordField({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <Field
      label={label ?? t.fields.password}
      hint={t.fields.passwordHint}
      name="password"
      type="password"
      autoComplete="new-password"
      minLength={12}
      maxLength={128}
    />
  );
}

export function FormBody({ state, pending, submit, children }: {
  state: FormState;
  pending: boolean;
  submit: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <>
      {state.error && (
        <p role="alert" className="error">
          {t.errors[state.error]}
        </p>
      )}
      {children}
      <button type="submit" disabled={pending}>
        {submit}
      </button>
    </>
  );
}

/** A form for one server action. `children` gets the values to refill after an error. */
export function ActionForm({ action, submit, children }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  submit: string;
  children: (values: Record<string, string>) => ReactNode;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  return (
    <form action={dispatch}>
      <FormBody state={state} pending={pending} submit={submit}>
        {children(state.values ?? {})}
      </FormBody>
    </form>
  );
}
