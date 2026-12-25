import type { FormAction } from "@/forms/form-state";
import type { CodesState } from "./actions";

/** Hands new recovery codes over as soon as they arrive, whatever becomes of the calling component. */
export const handingOver =
  (action: FormAction<CodesState>, onCodes: (codes: string[]) => void): FormAction<CodesState> =>
  async (previous, form) => {
    const state = await action(previous, form);
    if (state.recoveryCodes) onCodes(state.recoveryCodes);
    return state;
  };
