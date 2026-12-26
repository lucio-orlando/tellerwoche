"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { TRACKINGS } from "@/domain/food";
import { STOCK_STATES } from "@/domain/stock";
import { answer, errorCodeOf, type FormState, text } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { currentMember, type MemberCtx } from "@/server/ctx";
import { ConflictError } from "@/server/errors";
import { updateFoodPrefs } from "@/server/foods";
import { checkAmount, getPantryFood, type PantryDetails, undoChange } from "@/server/pantry";
import { recordChange, setTracking } from "@/server/stock";

/** `details` is the food as it is now, also after an error that has to do with a change of somebody else. */
export type FoodState = FormState & { details?: PantryDetails };

/**
 * Every action sends the ID of its food as `food`. `conflict` says what it means if somebody was faster. The
 * page behind is out of date then as well as after a success.
 */
async function change(form: FormData, conflict: ErrorCode, work: (ctx: MemberCtx, foodId: string) => Promise<unknown>): Promise<FoodState> {
  const ctx = await currentMember();
  // Not to the login at once, or what is typed would be gone.
  if (!ctx) return { error: "signedOut" };
  const foodId = text(form, "food");
  return answer<FoodState>(async () => {
    let error: ErrorCode | undefined;
    try {
      await work(ctx, foodId);
    } catch (thrown) {
      if (!(thrown instanceof ConflictError)) return { error: errorOf(thrown) };
      error = conflict;
    }
    refresh();
    return { error, details: await getPantryFood(ctx, foodId) };
  });
}

const errorOf = (error: unknown): ErrorCode =>
  error instanceof z.ZodError && error.issues[0]?.path[0] === "grams" ? "invalidStock" : errorCodeOf(error);

/** Sends `grams` and `seen`, both as JavaScript writes a number. */
export async function checkAmountAction(_previous: FoodState, form: FormData): Promise<FoodState> {
  const number = (name: string) => Number(text(form, name) || Number.NaN);
  return change(form, "stockChanged", (ctx, foodId) => checkAmount(ctx, { foodId, grams: number("grams"), seen: number("seen") }));
}

export async function setStateAction(_previous: FoodState, form: FormData): Promise<FoodState> {
  return change(form, "trackingChanged", (ctx, foodId) =>
    recordChange(ctx, { reason: "check", foodId, state: z.enum(STOCK_STATES).parse(text(form, "state")) }),
  );
}

/** Sends the ID of the change as `change`. */
export async function undoAction(_previous: FoodState, form: FormData): Promise<FoodState> {
  return change(form, "undoneAlready", (ctx) => undoChange(ctx, text(form, "change")));
}

export async function setTrackingAction(_previous: FoodState, form: FormData): Promise<FoodState> {
  return change(form, "conflict", (ctx, foodId) => setTracking(ctx, foodId, z.enum(TRACKINGS).parse(text(form, "tracking"))));
}

export async function setRegularAction(_previous: FoodState, form: FormData): Promise<FoodState> {
  return change(form, "conflict", (ctx, foodId) => updateFoodPrefs(ctx, foodId, { regular: text(form, "regular") === "yes" }));
}
