import { ZodError } from "zod";
import { NUTRIENTS } from "@/domain/nutrition";
import type { ErrorCode, SuccessCode } from "@/messages";
import { InvalidTokenError } from "@/server/access-tokens";
import { EmailTakenError, SetupClosedError } from "@/server/accounts";
import { ChallengeEndedError, LoginFailedError } from "@/server/auth";
import { ConfirmationRequiredError } from "@/server/confirmation";
import { LeftoverMovedError } from "@/server/dishes";
import {
  ConflictError, describeError, ForbiddenError, ImportRunningError, InvalidCodeError, NotFoundError,
} from "@/server/errors";
import { FoodInUseError } from "@/server/own-foods";
import { BusyError, WeakPasswordError } from "@/server/password";
import {
  HasLeftoversError, LeftoverTooEarlyError, MealSettledError, NoServingsError, NotEnoughLeftError, RecipeArchivedError,
} from "@/server/plan";
import { RateLimitedError, WINDOW_SEC } from "@/server/rate-limit";
import { NewListNeededError } from "@/server/shopping";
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

const GOALS = new Set<unknown>(NUTRIENTS);

/** What is wrong with an input, by the name of its field. */
const INPUT_ERRORS: Record<string, ErrorCode> = {
  email: "invalidEmail",
  password: "invalidPassword",
  per100g: "invalidNutrients",
  extras: "invalidExtras",
  servings: "invalidServings",
  steps: "tooManySteps",
  ingredientLines: "tooManyIngredients",
  quantity: "invalidAmount",
  grams: "invalidWeight",
  endDate: "invalidEndDate",
  text: "invalidText",
  date: "dayTooFar",
  weight: "invalidOwnWeight",
};
/** Of these, the error itself knows the fields. */
const WITH_FIELDS = new Set<ErrorCode>([
  "invalidGoals", "invalidNutrients", "invalidExtras", "invalidServings", "tooManySteps", "tooManyIngredients", "invalidAmount", "invalidWeight",
  "invalidEndDate", "invalidText",
]);

/** The first one that fits counts, so `LeftoverMovedError` comes before its parent, `ConflictError`. */
const CODES: [type: new (...args: never[]) => Error, code: ErrorCode][] = [
  [ForbiddenError, "forbidden"],
  [NotFoundError, "notFound"],
  [LeftoverMovedError, "leftoverMoved"],
  [MealDeletedError, "mealDeleted"],
  [ConflictError, "conflict"],
  [FoodInUseError, "foodInUse"],
  [NewListNeededError, "newListNeeded"],
  [ListFullError, "listFull"],
  [ImportRunningError, "importRunning"],
  [HasLeftoversError, "hasLeftovers"],
  [LeftoverTooEarlyError, "leftoverTooEarly"],
  [MealSettledError, "mealSettled"],
  [NoServingsError, "noServings"],
  [NotEnoughLeftError, "notEnoughLeft"],
  [RecipeArchivedError, "recipeArchived"],
  [TwoFactorStateError, "twoFactorState"],
  [LoginFailedError, "loginFailed"],
  [InvalidCodeError, "invalidCode"],
  [ChallengeEndedError, "challengeEnded"],
  [InvalidTokenError, "invalidLink"],
  [EmailTakenError, "emailTaken"],
  [WeakPasswordError, "weakPassword"],
  [SetupClosedError, "setupClosed"],
];

export function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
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
  return { error: code, fields: error.issues.map(({ path }) => String(fieldOf(path))) };
}

/** The values of a food are one level deeper, and each has a field of its own. Undefined if all of them together are wrong. */
export const fieldOf = (path: PropertyKey[]): PropertyKey | undefined => (path[0] === "per100g" || path[0] === "extras" ? path[1] : path[0]);

/** What went wrong, for people. Unexpected errors are logged without their parameters, which can be secret. */
export function errorCodeOf(error: unknown): ErrorCode {
  if (error instanceof ZodError) {
    const field = error.issues[0]?.path[0];
    // Each value is possible, but not all of them together.
    if (field === "per100g" && error.issues[0]?.code === "custom") return "heavyNutrients";
    if (GOALS.has(field)) return "invalidGoals";
    return INPUT_ERRORS[String(field)] ?? "invalidInput";
  }
  // The app asks for it in a dialog and then sends the form again, see use-confirmed.ts.
  if (error instanceof ConfirmationRequiredError) return error.needsCode ? "confirmWithCode" : "confirmPassword";
  if (error instanceof RateLimitedError) return error.windowSec > WINDOW_SEC ? "tooManyToday" : "tooManyAttempts";
  const code = CODES.find(([type]) => error instanceof type)?.[1];
  if (code) return code;
  if (!(error instanceof BusyError)) console.error("Form failed:", describeError(error));
  return "unavailable";
}
