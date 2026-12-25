"use client";

import { createContext, useContext } from "react";
import type { FormAction, FormState } from "./form-state";

/** Asks for the password, and resolves once the person has confirmed it or closed the dialog. */
export type Ask = (withCode: boolean) => Promise<boolean>;

/** Filled by `ConfirmationProvider`. */
export const AskContext = createContext<Ask | null>(null);

/**
 * Lets an action ask for the password. If it answers that the identity must be confirmed first, a
 * dialog opens, and then the same form is sent again. The form keeps waiting meanwhile, so nothing
 * that was typed is lost. On public pages, where nobody is signed in, the action stays as it is.
 */
export function useConfirmed<S extends FormState>(action: FormAction<S>): FormAction<S> {
  const ask = useContext(AskContext);
  if (!ask) return action;
  return async (previous, form) => {
    const state = await action(previous, form);
    if (state.error !== "confirmPassword" && state.error !== "confirmWithCode") return state;
    return (await ask(state.error === "confirmWithCode")) ? action(previous, form) : state;
  };
}
