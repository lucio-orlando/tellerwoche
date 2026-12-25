import { ZodError } from "zod";
import type { ErrorCode, SuccessCode } from "@/messages";
import { InvalidTokenError } from "@/server/access-tokens";
import { EmailTakenError, SetupClosedError } from "@/server/accounts";
import { ChallengeEndedError, LoginFailedError } from "@/server/auth";
import { describeError, InvalidCodeError } from "@/server/errors";
import { BusyError, WeakPasswordError } from "@/server/password";
import { RateLimitedError } from "@/server/rate-limit";

/**
 * The answer to a form. `values` refills the fields, never with passwords or codes: after an error
 * with what was typed, after a success with what was saved.
 */
export type FormState = { error?: ErrorCode; success?: SuccessCode; values?: Record<string, string> };

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** What went wrong, for people. Unexpected errors are logged without their parameters, which can be secret. */
export function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof ZodError) {
    const field = error.issues[0]?.path[0];
    if (field === "email") return "invalidEmail";
    if (field === "password") return "invalidPassword";
    return "invalidInput";
  }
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
