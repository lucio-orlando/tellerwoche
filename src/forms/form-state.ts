import { ZodError } from "zod";
import type { ErrorCode, SuccessCode } from "@/messages";
import { InvalidTokenError } from "@/server/access-tokens";
import { EmailTakenError, SetupClosedError } from "@/server/accounts";
import { ChallengeEndedError, LoginFailedError } from "@/server/auth";
import { ConfirmationRequiredError } from "@/server/confirmation";
import { describeError, ForbiddenError, InvalidCodeError, NotFoundError } from "@/server/errors";
import { BusyError, WeakPasswordError } from "@/server/password";
import { RateLimitedError } from "@/server/rate-limit";
import { TwoFactorStateError } from "@/server/two-factor";

/**
 * The answer to a form. `values` refills the fields, never with passwords or codes: after an error
 * with what was typed, after a success with what was saved.
 */
export type FormState = { error?: ErrorCode; success?: SuccessCode; values?: Record<string, string> };

export type FormAction<S extends FormState = FormState> = (previous: S, form: FormData) => Promise<S>;

const GOALS = new Set<unknown>(["kcal", "protein", "fat", "carbs"]);

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** Null for an empty field, and NaN for anything that is not a whole number. Swiss thousands such as 2’600 are fine. */
export function wholeNumber(typed: string): number | null {
  const digits = typed.replace(/[\s'’]/g, "");
  if (digits === "") return null;
  return /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
}

/**
 * Does the work behind a form of the app, and turns a failure into an answer. `values` is what was
 * typed. Look up the member before, and redirect after: both need to throw past this.
 */
export async function answer<S extends FormState>(
  work: () => Promise<S>,
  values?: FormState["values"],
): Promise<S | FormState> {
  try {
    return await work();
  } catch (error) {
    return { error: errorCodeOf(error), values };
  }
}

/** What went wrong, for people. Unexpected errors are logged without their parameters, which can be secret. */
export function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof ZodError) {
    const field = error.issues[0]?.path[0];
    if (field === "email") return "invalidEmail";
    if (field === "password") return "invalidPassword";
    if (GOALS.has(field)) return "invalidGoals";
    return "invalidInput";
  }
  // The app asks for it in a dialog and then sends the form again, see use-confirmed.ts.
  if (error instanceof ConfirmationRequiredError) return error.needsCode ? "confirmWithCode" : "confirmPassword";
  if (error instanceof ForbiddenError) return "forbidden";
  if (error instanceof NotFoundError) return "notFound";
  if (error instanceof TwoFactorStateError) return "twoFactorState";
  if (error instanceof RateLimitedError) return "tooManyAttempts";
  if (error instanceof LoginFailedError) return "loginFailed";
  if (error instanceof InvalidCodeError) return "invalidCode";
  if (error instanceof ChallengeEndedError) return "challengeEnded";
  if (error instanceof InvalidTokenError) return "invalidLink";
  if (error instanceof EmailTakenError) return "emailTaken";
  if (error instanceof WeakPasswordError) return "weakPassword";
  if (error instanceof SetupClosedError) return "setupClosed";
  if (!(error instanceof BusyError)) console.error("Form failed:", describeError(error));
  return "unavailable";
}
