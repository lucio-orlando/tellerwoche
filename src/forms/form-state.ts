import { ZodError } from "zod";
import type { ErrorCode, SuccessCode } from "@/messages";
import { InvalidTokenError } from "@/server/access-tokens";
import { EmailTakenError, SetupClosedError } from "@/server/accounts";
import { ChallengeEndedError, LoginFailedError } from "@/server/auth";
import { ConfirmationRequiredError } from "@/server/confirmation";
import { LeftoverMovedError } from "@/server/dishes";
import {
  ConflictError, describeError, ForbiddenError, ImportRunningError, InvalidCodeError, NotFoundError,
} from "@/server/errors";
import { BusyError, WeakPasswordError } from "@/server/password";
import {
  HasLeftoversError, LeftoverTooEarlyError, MealSettledError, NoServingsError, NotEnoughLeftError, RecipeArchivedError,
} from "@/server/plan";
import { RateLimitedError } from "@/server/rate-limit";
import { ListFullError } from "@/server/shopping-ops";
import { MealDeletedError } from "@/server/stock";
import { TwoFactorStateError } from "@/server/two-factor";

/**
 * The answer to a form. `values` refills the fields, never with passwords or codes: after an error
 * with what was typed, after a success with what was saved. `fields` names those with the error, if
 * the code alone does not. `facts` fills in the placeholders of the error, already in the language of
 * the person.
 */
export type FormState = {
  error?: ErrorCode;
  success?: SuccessCode;
  values?: Record<string, string>;
  fields?: string[];
  facts?: Record<string, string>;
};

export type FormAction<S extends FormState = FormState> = (previous: S, form: FormData) => Promise<S>;

const GOALS = new Set<unknown>(["kcal", "protein", "fat", "carbs"]);

/** What is wrong with an input, by the name of its field. */
const INPUT_ERRORS: Record<string, ErrorCode> = {
  email: "invalidEmail",
  password: "invalidPassword",
  per100g: "invalidNutrients",
  servings: "invalidServings",
  steps: "tooManySteps",
  ingredientLines: "tooManyIngredients",
  quantity: "invalidAmount",
  grams: "invalidWeight",
  endDate: "invalidEndDate",
  text: "invalidText",
  date: "dayTooFar",
};
/** Of these, the error itself knows the fields. */
const WITH_FIELDS = new Set<ErrorCode>([
  "invalidGoals", "invalidNutrients", "invalidServings", "tooManySteps", "tooManyIngredients", "invalidAmount", "invalidWeight",
  "invalidEndDate", "invalidText",
]);

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/** Complete groups of thousands with one kind of separator, as in 2’600, 2'600, 2.600, 2,600 and 2 600. */
const GROUPED = /^\d{1,3}(?=([\s.,'’]))(?:\1\d{3})+$/;

/**
 * Null for an empty field, and NaN for anything that is not a whole number. "2.6" stays wrong, as
 * leaving out the point would turn it into 26.
 */
export function wholeNumber(typed: string): number | null {
  const text = typed.trim();
  if (text === "") return null;
  if (GROUPED.test(text)) return Number(text.replace(/\D/g, ""));
  return /^\d+$/.test(text) ? Number(text) : Number.NaN;
}

/** Null for an empty field, and NaN for anything but a number with at most one point or comma. */
export function decimalNumber(typed: string): number | null {
  const text = typed.trim();
  if (text === "") return null;
  return /^\d+(?:[.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : Number.NaN;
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
    return { ...failureOf(error), values };
  }
}

function failureOf(error: unknown): Pick<FormState, "error" | "fields"> {
  const code = errorCodeOf(error);
  if (!WITH_FIELDS.has(code) || !(error instanceof ZodError)) return { error: code };
  // The values of a food are one level deeper, and each has a field of its own.
  return { error: code, fields: error.issues.map(({ path }) => String(path[0] === "per100g" ? path[1] : path[0])) };
}

/** What went wrong, for people. Unexpected errors are logged without their parameters, which can be secret. */
export function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof ZodError) {
    const field = error.issues[0]?.path[0];
    if (GOALS.has(field)) return "invalidGoals";
    return INPUT_ERRORS[String(field)] ?? "invalidInput";
  }
  // The app asks for it in a dialog and then sends the form again, see use-confirmed.ts.
  if (error instanceof ConfirmationRequiredError) return error.needsCode ? "confirmWithCode" : "confirmPassword";
  if (error instanceof ForbiddenError) return "forbidden";
  if (error instanceof NotFoundError) return "notFound";
  if (error instanceof LeftoverMovedError) return "leftoverMoved";
  if (error instanceof MealDeletedError) return "mealDeleted";
  if (error instanceof ConflictError) return "conflict";
  if (error instanceof ListFullError) return "listFull";
  if (error instanceof ImportRunningError) return "importRunning";
  if (error instanceof HasLeftoversError) return "hasLeftovers";
  if (error instanceof LeftoverTooEarlyError) return "leftoverTooEarly";
  if (error instanceof MealSettledError) return "mealSettled";
  if (error instanceof NoServingsError) return "noServings";
  if (error instanceof NotEnoughLeftError) return "notEnoughLeft";
  if (error instanceof RecipeArchivedError) return "recipeArchived";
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
