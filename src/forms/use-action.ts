"use client";

import { startTransition, useActionState } from "react";
import type { FormAction, FormState } from "./form-state";
import { useConfirmed } from "./use-confirmed";

/**
 * For a server action that starts with a press instead of a form: its last answer, a function that
 * runs it with the given fields, and whether it is running.
 */
export function useAction<S extends FormState>(action: FormAction<S>, initial: Awaited<S>) {
  const [state, dispatch, pending] = useActionState(useConfirmed(action), initial);
  const run = (fields: Record<string, string> = {}) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    startTransition(() => dispatch(form));
  };
  return [state, run, pending] as const;
}
