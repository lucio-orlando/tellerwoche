"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";
import { findMeal } from "@/server/meal-choices";
import { setMealStatus } from "@/server/meal-status";

/** `usedStock` if marking it has really taken something off the stock. */
export type CookedState = FormState & { usedStock?: boolean };

/**
 * Marks the meal as cooked, as it was seen. After a conflict the page shows what it is now. A meal that is gone
 * does not reload it, as the dish is on the table all the same.
 */
export async function markCookedAction(_previous: CookedState, form: FormData): Promise<CookedState> {
  const ctx = await requireMember();
  return answer<CookedState>(async () => {
    const id = text(form, "id");
    try {
      const { stock } = await setMealStatus(ctx, id, "cooked", { version: Number(text(form, "version")), removeLeftovers: false });
      if (!(await findMeal(ctx, id))) return { error: "mealGone" };
      refresh();
      return { success: "saved", usedStock: stock === "used" };
    } catch (error) {
      if (!(error instanceof ConflictError || error instanceof NotFoundError)) throw error;
      if (!(await isDish(ctx, id))) return { error: "mealGone" };
      refresh();
      return { error: "mealChanged" };
    }
  });
}

/**
 * Loads the page again for somebody who comes back to it, as the meal can have changed. If it is gone, the page
 * stays as it is. An action, as a page that cannot be loaded for lack of a connection would take the old one away.
 */
export async function lookAgainAction(mealId?: string): Promise<{ isGone: boolean }> {
  const ctx = await requireMember();
  if (mealId !== undefined && !(await isDish(ctx, mealId))) return { isGone: true };
  refresh();
  return { isGone: false };
}

/** Whether there is still a meal that somebody cooks. It may be a note by now. */
async function isDish(ctx: MemberCtx, mealId: string): Promise<boolean> {
  const id = idInput.safeParse(mealId);
  return id.success && (await findMeal(ctx, id.data))?.type === "recipe";
}
