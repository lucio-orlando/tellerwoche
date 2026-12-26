"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { answer, decimalNumber, errorCodeOf, type FormState, text } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { findMeal } from "@/server/meal-choices";
import type { MealInput } from "@/server/meal-input";
import { deleteMeal, saveMeal } from "@/server/plan";
import type { MealView } from "@/server/planned-meals";

/** `stored` is what somebody else has made of the meal meanwhile, or null if it is gone. */
export type MealState = FormState & { stored?: MealView | null };

const MAX_LENGTH = 20_000;

/** Reads what the sheet sends. `saveMeal` checks every value of it. */
const sentMeal = z
  .string()
  .max(MAX_LENGTH)
  .transform((sent, { issues }) => {
    try {
      return JSON.parse(sent) as unknown;
    } catch {
      issues.push({ code: "custom", message: "Not JSON", input: sent });
      return z.NEVER;
    }
  })
  .pipe(z.looseObject({ id: z.string().optional(), gramsByPerson: z.record(z.string(), z.string()).optional() }));

export async function saveMealAction(_previous: MealState, form: FormData): Promise<MealState> {
  const ctx = await requireMember();
  return answer<MealState>(async () => {
    const { gramsByPerson, ...meal } = sentMeal.parse(text(form, "meal"));
    const grams = gramsByPerson && Object.fromEntries(Object.entries(gramsByPerson).map(([id, typed]) => [id, decimalNumber(typed)]));
    try {
      await saveMeal(ctx, { ...meal, gramsByPerson: grams } as unknown as MealInput);
    } catch (error) {
      return failure(ctx, meal.id, error);
    }
    refresh();
    return {};
  });
}

async function failure(ctx: MemberCtx, id: string | undefined, error: unknown): Promise<MealState> {
  if (error instanceof z.ZodError) return { error: inputErrorOf(error) };
  if (error instanceof ConflictError || error instanceof NotFoundError) {
    const stored = id ? await findMeal(ctx, id) : undefined;
    if (id && !stored) return changed({ error: "mealGone", stored: null });
    if (stored && error instanceof ConflictError) return changed({ error: "mealConflict", stored });
  }
  return changed({ error: errorCodeOf(error) });
}

/** The week behind the sheet may be out of date too. */
function changed(state: MealState): MealState {
  refresh();
  return state;
}

function inputErrorOf(error: z.ZodError): ErrorCode {
  const [field, person] = error.issues[0]!.path;
  if (field === "gramsByPerson" && person !== undefined) return "invalidGrams";
  if (field === "gramsByPerson" || field === "shares") return "nobodyEats";
  if (field === "text") return "noteMissing";
  return errorCodeOf(error);
}

export async function deleteMealAction(_previous: FormState, form: FormData): Promise<FormState> {
  const ctx = await requireMember();
  return answer(async () => {
    try {
      await deleteMeal(ctx, text(form, "id"), { withLeftovers: text(form, "withLeftovers") === "yes" });
    } catch (error) {
      // Somebody else was faster, and the result is the same.
      if (!(error instanceof NotFoundError)) return changed({ error: errorCodeOf(error) });
    }
    refresh();
    return {};
  });
}
