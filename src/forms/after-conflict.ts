import { refresh } from "next/cache";
import type { FormState } from "./form-state";

/** Shows what is stored now, so that saving again is a decision. */
export function afterConflict(state: FormState): FormState {
  if (state.error === "conflict") refresh();
  return state;
}
