"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import type { ErrorCode } from "@/messages";
import { ActionBar } from "@/ui/action-bar";
import { FormMessage } from "@/ui/form-message";
import { PendingButton } from "@/ui/pending-button";
import type { FormAction, FormState } from "./form-state";
import { LateNote } from "./late-note";
import { LoginBeside } from "./login-beside";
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
  /**
   * For a form that a page is there for. On a phone, its button stands in the bar above the navigation. If nothing comes
   * after the form, it fills the screen, so that the button stands there with a few fields as well.
   */
  isPage?: boolean;
  /** For a form that stands beside the main one of a page. */
  isQuiet?: boolean;
  children: Fields;
};

/**
 * For the form around a `FormBody` with `isPage`. If it is the last child of its parent, the layout of the app stretches the
 * whole page for it. It cannot see further, so that parent has to be the last thing on the page as well.
 */
export const PAGE_FORM = { "data-page-form": "", className: "flex grow flex-col" };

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

export function FormBody({ state, initial, pending, isLate = false, submit, isPage, isQuiet, children }: FormBodyProps) {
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
  const content = (
    <>
      {error && !isShownAtField && <FormMessage tone="error">{message}</FormMessage>}
      {error === "signedOut" && <LoginBeside />}
      {success && <FormMessage tone="success">{t.success[success]}</FormMessage>}
      {fields}
    </>
  );
  const end = (
    <>
      <PendingButton type="submit" variant={isQuiet ? "secondary" : "primary"} pending={pending}>
        {submit}
      </PendingButton>
      <LateNote isLate={isLate} about="form" />
    </>
  );
  if (!isPage) {
    return (
      <div ref={body} className="grid gap-5">
        {content}
        {end}
      </div>
    );
  }
  return (
    <div ref={body} className="@container flex grow flex-col">
      {/* On a phone, what gets the focus comes out from behind the bar. */}
      <div className="grid grow content-start gap-5 max-wide:**:scroll-mb-[calc(9.5rem+env(safe-area-inset-bottom)+var(--notes,0px))]">
        {content}
      </div>
      <ActionBar>{end}</ActionBar>
    </div>
  );
}

type ActionFormProps = {
  action: FormAction;
  initial?: Record<string, string>;
  submit: string;
  /** See `FormBody`. */
  isPage?: boolean;
  isQuiet?: boolean;
  children: Fields;
};

/**
 * A form for one server action. It shows the answer and refills the fields. In the app, it also asks
 * for the password if the action needs that, and then goes on.
 */
export function ActionForm({ action, initial, submit, isPage, isQuiet, children }: ActionFormProps) {
  const [state, dispatch, pending, isLate] = useFormAction(action, {});
  return (
    <form action={dispatch} {...(isPage && PAGE_FORM)}>
      <FormBody state={state} initial={initial} pending={pending} isLate={isLate} submit={submit} isPage={isPage} isQuiet={isQuiet}>
        {children}
      </FormBody>
    </form>
  );
}
