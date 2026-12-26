"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { TRACKINGS } from "@/domain/food";
import { answer, errorCodeOf, type FormState, text } from "@/forms/form-state";
import type { ErrorCode } from "@/messages";
import { type MemberCtx, memberOfPage } from "@/server/ctx";
import { ConflictError } from "@/server/errors";
import { updateFoodPrefs } from "@/server/foods";
import { getPantryFood, type PantryDetails, undoChange } from "@/server/pantry";
import { setTracking } from "@/server/stock";

/** `details` is the food as it is now, also after an error that has to do with a change of somebody else. */
export type FoodState = FormState & { details?: PantryDetails };

/**
 * Every action sends the ID of its food as `food`, and the person of the page as `person`. `conflict` says what it means if somebody was faster. The
 * page behind is out of date then as well as after a success.
 */
async function change(form: FormData, conflict: ErrorCode, work: (ctx: MemberCtx, foodId: string) => Promise<unknown>): Promise<FoodState> {
  const ctx = await memberOfPage(text(form, "person"));
  // Not to the login at once, or what is typed would be gone.
  if (typeof ctx === "string") return { error: ctx };
  const foodId = text(form, "food");
  return answer<FoodState>(async () => {
    let error: ErrorCode | undefined;
    try {
      await work(ctx, foodId);
    } catch (thrown) {
      if (!(thrown instanceof ConflictError)) return { error: errorCodeOf(thrown) };
      error = conflict;
    }
    refresh();
    return { error, details: await getPantryFood(ctx, foodId) };
  });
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
