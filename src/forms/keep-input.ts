import { unstable_rethrow } from "next/navigation";
import { WRONG_ADDRESS } from "@/wrong-address";
import type { FormAction, FormState } from "./form-state";

const SECRETS = new Set(["password", "code", "setupToken"]);

/**
 * Turns a call that failed on its way into an answer. Otherwise, the error page would replace the form
 * and all that was typed. Passwords and codes have to be typed again, like after any other error.
 */
export function keepInput<S extends FormState>(action: FormAction<S>): FormAction<S> {
  return async (previous, form) => {
    try {
      return await action(previous, form);
    } catch (error) {
      // This is how Next.js opens another page after an action.
      unstable_rethrow(error);
      const typed = [...form].filter((field): field is [string, string] => typeof field[1] === "string" && !SECRETS.has(field[0]));
      const { success: _success, fields: _fields, facts: _facts, ...rest } = previous;
      const isWrongAddress = error instanceof Error && error.message === WRONG_ADDRESS;
      return { ...rest, error: isWrongAddress ? "wrongAddress" : "noConnection", values: Object.fromEntries(typed) } as S;
    }
  };
}
