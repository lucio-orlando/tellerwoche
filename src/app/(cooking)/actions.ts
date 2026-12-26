"use server";

import { refresh } from "next/cache";
import { answer, type FormState, text } from "@/forms/form-state";
import { requireMember } from "@/server/ctx";
import { ConflictError, NotFoundError } from "@/server/errors";
import { findMeal } from "@/server/meal-choices";
import { setMealStatus } from "@/server/meal-status";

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
      await setMealStatus(ctx, id, "cooked", { version: Number(text(form, "version")), removeLeftovers: false });
    } catch (error) {
      if (!(error instanceof ConflictError || error instanceof NotFoundError)) throw error;
      // It may be another kind of meal by now, which nobody cooks.
      if ((await findMeal(ctx, id))?.type !== "recipe") return { error: "mealGone" };
      refresh();
      return { error: "mealChanged" };
    }
    const cooked = await findMeal(ctx, id);
    if (!cooked) return { error: "mealGone" };
    refresh();
    return { success: "saved", usedStock: cooked.usedStock };
  });
}
