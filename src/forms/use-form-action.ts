"use client";

import { useActionState } from "react";
import type { FormAction, FormState } from "./form-state";
import { keepInput } from "./keep-input";
import { useConfirmed } from "./use-confirmed";

/**
 * `useActionState` for every form of the app: it asks for the password if the action needs that, and
 * keeps what was typed if the connection fails.
 */
export const useFormAction = <S extends FormState>(action: FormAction<S>, initial: Awaited<S>) =>
  useActionState(keepInput(useConfirmed(action)), initial);
