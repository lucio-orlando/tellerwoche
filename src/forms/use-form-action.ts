"use client";

import { useActionState } from "react";
import type { FormAction, FormState } from "./form-state";
import { keepInput } from "./keep-input";
import { useForPage } from "./page-of";
import { useConfirmed } from "./use-confirmed";
import { usePatience } from "./use-patience";

/**
 * `useActionState` for every form of the app: it says for whom its page was made, asks for the password if the
 * action needs that, and keeps what was typed if the connection fails. After its three values comes whether the
 * answer is late, for `LateNote`.
 *
 * The form can then be sent again, so whatever it does must do no harm twice. `isOnce` is for an answer with something
 * that is never shown again, such as new codes: of two requests, the first can arrive last, and what is on the screen
 * would be worth nothing.
 */
export function useFormAction<S extends FormState>(action: FormAction<S>, initial: Awaited<S>, { isOnce = false } = {}) {
  const { patient, isLate, giveUp } = usePatience(useForPage(action));
  const [state, dispatch, isPending] = useActionState(keepInput(useConfirmed(patient)), initial);
  const send = (form: FormData) => {
    if (!isOnce) giveUp();
    dispatch(form);
  };
  return [state, send, isPending && (isOnce || !isLate), isLate] as const;
}
