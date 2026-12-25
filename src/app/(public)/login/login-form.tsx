"use client";

import { useActionState } from "react";
import { useI18n } from "@/i18n/client";
import { EmailField, Field, FormBody } from "@/forms/fields";
import { codeAction, loginAction, type LoginState } from "./actions";

/** One form for both steps, so that an error in the second can lead back to the first. */
export function LoginForm() {
  const { t } = useI18n();
  const [state, dispatch, pending] = useActionState(
    (previous: LoginState, form: FormData) => (form.has("code") ? codeAction : loginAction)(previous, form),
    {},
  );
  const isCode = state.step === "code";
  return (
    <>
      <h1>{isCode ? t.login.codeTitle : t.login.title}</h1>
      <form action={dispatch} key={state.step}>
        <FormBody state={state} pending={pending} submit={isCode ? t.login.codeSubmit : t.login.submit}>
          {isCode ? (
            <Field
              label={t.fields.code}
              hint={t.fields.codeHint}
              name="code"
              autoComplete="one-time-code"
              autoCapitalize="none"
              maxLength={20}
              autoFocus
            />
          ) : (
            <>
              <EmailField value={state.values?.email} />
              <Field
                label={t.fields.password}
                name="password"
                type="password"
                autoComplete="current-password"
                maxLength={128}
              />
            </>
          )}
        </FormBody>
      </form>
      {isCode && <a href="/login">{t.login.startOver}</a>}
    </>
  );
}
