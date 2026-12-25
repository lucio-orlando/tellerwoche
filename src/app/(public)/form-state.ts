import { ZodError } from "zod";
import { t } from "@/messages/de-CH";
import { InvalidTokenError } from "@/server/access-tokens";
import { EmailTakenError, SetupClosedError } from "@/server/accounts";
import { ChallengeEndedError, LoginFailedError } from "@/server/auth";
import { describeError, InvalidCodeError } from "@/server/errors";
import { BusyError, WeakPasswordError } from "@/server/password";
import { RateLimitedError } from "@/server/rate-limit";

/** What a form shows after a failed attempt. `values` refills the fields, never with passwords or codes. */
export type FormState = { message?: string; values?: Record<string, string> };

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** The message for people. Unexpected errors are logged without their parameters, which can be secret. */
export function messageFor(error: unknown): string {
  if (error instanceof ZodError) {
    const field = error.issues[0]?.path[0];
    if (field === "email") return t.errors.invalidEmail;
    if (field === "password") return t.errors.invalidPassword;
    return t.errors.invalidInput;
  }
  if (error instanceof RateLimitedError) return t.errors.tooManyAttempts;
  if (error instanceof LoginFailedError) return t.errors.loginFailed;
  if (error instanceof InvalidCodeError) return t.errors.invalidCode;
  if (error instanceof ChallengeEndedError) return t.errors.challengeEnded;
  if (error instanceof InvalidTokenError) return t.errors.invalidLink;
  if (error instanceof EmailTakenError) return t.errors.emailTaken;
  if (error instanceof WeakPasswordError) return t.errors.weakPassword;
  if (error instanceof SetupClosedError) return t.setup.closed;
  if (!(error instanceof BusyError)) console.error("Form failed:", describeError(error));
  return t.errors.unavailable;
}
