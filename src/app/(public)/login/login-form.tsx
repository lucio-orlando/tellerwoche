"use client";

import { FormBody } from "@/forms/action-form";
import { EmailField } from "@/forms/fields";
import { useFormAction } from "@/forms/use-form-action";
import { useI18n } from "@/i18n/client";
import type { Messages } from "@/messages";
import { buttonClass } from "@/ui/button";
import { FormMessage } from "@/ui/form-message";
import { PageHeader } from "@/ui/page-header";
import { PasswordField } from "@/ui/password-field";
import { TextField } from "@/ui/text-field";
import { codeAction, loginAction, type LoginState } from "./actions";

/** One form for both steps, so that an error in the second can lead back to the first. */
export function LoginForm({ done }: { done?: keyof Messages["login"]["done"] }) {
  const { t } = useI18n();
  const [state, dispatch, pending, isLate] = useFormAction(
    (previous: LoginState, form: FormData) => (form.has("code") ? codeAction : loginAction)(previous, form),
    {},
  );
  if (state.step === "code") {
    return (
      <>
        <PageHeader title={t.login.codeTitle} />
        <form action={dispatch} key="code" className="grid gap-3">
          <FormBody state={state} pending={pending} isLate={isLate} submit={t.login.codeSubmit}>
            {(field) => (
              <TextField
                label={t.fields.code}
                hint={t.fields.codeHint}
                autoComplete="one-time-code"
                autoCapitalize="none"
                maxLength={20}
                autoFocus
                {...field("code")}
              />
            )}
          </FormBody>
          {/* A full page load, which forgets the first step. */}
          <a href="/login" className={buttonClass("secondary")}>
            {t.login.startOver}
          </a>
        </form>
      </>
    );
  }
  return (
    <>
      {/* The button says the same, so only screen readers need it. */}
      <h1 className="sr-only">{t.login.title}</h1>
      {done && !state.error && (
        <div className="mb-5">
          <FormMessage tone="success">{t.login.done[done]}</FormMessage>
        </div>
      )}
      <form action={dispatch} key="password">
        <FormBody state={state} pending={pending} isLate={isLate} submit={t.login.submit}>
          {(field) => (
            <>
              <EmailField {...field("email")} />
              <PasswordField
                label={t.fields.password}
                autoComplete="current-password"
                maxLength={128}
                {...field("password")}
              />
            </>
          )}
        </FormBody>
      </form>
    </>
  );
}
