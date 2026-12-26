"use client";

import { startTransition } from "react";
import type { FormAction, FormState } from "./form-state";
import { useFormAction } from "./use-form-action";

/**
 * For a server action that starts with a press instead of a form: its last answer, a function that
 * runs it with the given fields, whether it is running, and whether its answer is late, see `useFormAction`.
 */
export function useAction<S extends FormState>(action: FormAction<S>, initial: Awaited<S>, options?: { isOnce: boolean }) {
  const [state, dispatch, pending, isLate] = useFormAction(action, initial, options);
  const run = (fields: Record<string, string> = {}) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    startTransition(() => dispatch(form));
  };
  return [state, run, pending, isLate] as const;
}
