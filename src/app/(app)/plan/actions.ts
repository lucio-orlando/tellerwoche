"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { answer, errorCodeOf, type FormState, text } from "@/forms/form-state";
import { sentJson } from "@/forms/sent-json";
import { readGrams } from "@/forms/typed-number";
import { MEAL_STATUSES } from "@/domain/meal";
import type { ErrorCode } from "@/messages";
import { currentMember, type MemberCtx } from "@/server/ctx";
import { LeftoverMovedError } from "@/server/dishes";
import { ConflictError, NotFoundError } from "@/server/errors";
import { correctMeal, saveNewMeal } from "@/server/correct-meal";
import { findMeal, whatIsGone } from "@/server/meal-choices";
import type { MealInput } from "@/server/meal-input";
import { type Marked, setMealStatus } from "@/server/meal-status";
import { deleteMeal } from "@/server/plan";
import type { MealView } from "@/server/planned-meals";

/**
 * `stored` is what somebody else has made of the meal meanwhile, or null if it is gone. `stock` is what marking it has
 * done to the stock.
 */
export type MealState = FormState & { stored?: MealView | null; stock?: Marked["stock"] };

const MAX_LENGTH = 20_000;

/** Reads what the sheet sends. The server checks every value of it. */
const sentMeal = sentJson(MAX_LENGTH).pipe(
  z.looseObject({
    id: z.string().optional(),
    version: z.number().optional(),
    // Only a meal that is planned for the first time has these two, see `saveNewMeal`.
    newId: z.string().optional(),
    isAgain: z.boolean().optional(),
    gramsByPerson: z.record(z.string(), z.string()).optional(),
  }),
);

// What was changed in the sheet is not saved yet. So whoever is signed out keeps it, instead of coming to the login.

export async function saveMealAction(_previous: MealState, form: FormData): Promise<MealState> {
  const ctx = await currentMember();
  if (!ctx) return { error: "signedOut" };
  return answer<MealState>(async () => {
    const { gramsByPerson, newId = "", isAgain = false, ...meal } = sentMeal.parse(text(form, "meal"));
    const grams = gramsByPerson && Object.fromEntries(Object.entries(gramsByPerson).map(([id, typed]) => [id, readGrams(typed)]));
    try {
      const input = { ...meal, gramsByPerson: grams } as unknown as MealInput & { id: string; version: number };
      // Also for a meal that is still planned: it may have been cooked since the sheet was opened.
      await (meal.id === undefined ? saveNewMeal(ctx, input, { newId, isAgain }) : correctMeal(ctx, input));
    } catch (error) {
      return failure(ctx, meal as unknown as MealInput, newId, error);
    }
    refresh();
    return {};
  });
}

async function failure(ctx: MemberCtx, meal: MealInput, newId: string, error: unknown): Promise<MealState> {
  if (error instanceof z.ZodError) return { error: inputErrorOf(error) };
  if (error instanceof ConflictError || error instanceof NotFoundError) {
    const stored = await findMeal(ctx, meal.id ?? newId);
    if (meal.id && !stored) return changed({ error: "mealGone", stored: null });
    if (stored && error instanceof ConflictError) return changed({ error: "mealConflict", stored });
    if (error instanceof NotFoundError) return changed({ error: await whatIsGone(ctx, meal) });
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

export async function deleteMealAction(_previous: MealState, form: FormData): Promise<MealState> {
  const ctx = await currentMember();
  if (!ctx) return { error: "signedOut" };
  return answer<MealState>(async () => {
    const id = text(form, "id");
    try {
      await deleteMeal(ctx, id, { version: Number(text(form, "version")), withLeftovers: text(form, "withLeftovers") === "yes" });
    } catch (error) {
      const state = await refused(ctx, id, error);
      // Then somebody else was faster, and the result is the same.
      return state.error === "mealGone" ? changed({}) : state;
    }
    return changed({});
  });
}

/** Why a meal could not be deleted or marked as it was seen. */
async function refused(ctx: MemberCtx, id: string, error: unknown): Promise<MealState> {
  if (!(error instanceof ConflictError) && !(error instanceof NotFoundError)) return changed({ error: errorCodeOf(error) });
  const stored = await findMeal(ctx, id);
  if (!stored) return changed({ error: "mealGone", stored: null });
  return changed({ error: error instanceof LeftoverMovedError ? "leftoverMoved" : "mealChanged", stored });
}

/** Cooked, skipped or only planned again. `stored` is the meal as it is then. */
export async function markMealAction(_previous: MealState, form: FormData): Promise<MealState> {
  const ctx = await currentMember();
  if (!ctx) return { error: "signedOut" };
  return answer<MealState>(async () => {
    const id = text(form, "id");
    const status = z.enum(MEAL_STATUSES).parse(text(form, "status"));
    try {
      const options = { version: Number(text(form, "version")), removeLeftovers: text(form, "removeLeftovers") === "yes" };
      const { version, stock } = await setMealStatus(ctx, id, status, options);
      const stored = await findMeal(ctx, id);
      // Somebody may have changed it again since. Then the next change ends in a conflict, instead of undoing that.
      return changed({ stored: stored && version ? { ...stored, version } : null, stock });
    } catch (error) {
      return refused(ctx, id, error);
    }
  });
}
