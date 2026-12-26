import type { Transaction } from "@/db/client";
import type { MemberCtx } from "./ctx";
import { changeList } from "./list-change";

/**
 * A `changeList` for every change of what planned meals consist of: recipes, their lines, what a unit of a
 * food weighs, and how a food is tracked. Past meals are settled first, as they were eaten as it was until
 * now, even if nobody has opened the week since. Tonight's dinner still follows the change after its usual
 * end: that is when people correct a recipe that they have just cooked.
 */
export async function changeContents<T>(ctx: MemberCtx, work: (tx: Transaction) => Promise<T>): Promise<T> {
  // Loaded late, because settling itself reads recipes and foods.
  const { settlePastMeals } = await import("./meal-settling");
  await settlePastMeals(ctx);
  return changeList(ctx, work);
}
