import { and, asc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { stockChange } from "@/db/schema/stock";
import { todayInZurich } from "@/domain/dates";
import { cookedNow } from "@/domain/planned";
import type { MemberCtx } from "./ctx";
import { describeError } from "./errors";
import { lockFoods } from "./foods";
import { figuresOf, linesOf, loadMeals } from "./planned-meals";
import type { Transaction } from "./session";

// What happens to a meal that is no plan any more: its figures are kept, and its food comes off the stock.

/** A recipe can have 200 lines, and one statement takes 65,535 values. */
const BATCH = 25;

/**
 * Counts all meals of past days as cooked. Call it before reading a week, the stock or a list, which then
 * need no scheduler. It never fails, as they can be shown without it: a meal that is over counts as eaten
 * even before it is settled, see `deductionsOf`.
 */
export async function settlePastMeals(ctx: MemberCtx, now: Date = new Date()): Promise<void> {
  const isDue = and(
    eq(plannedMeal.householdId, ctx.householdId),
    // Written out, so that the index of the meals that are still planned is used.
    sql`${plannedMeal.status} = 'planned'`,
    lt(plannedMeal.date, todayInZurich(now)),
  );
  const findDue = () => db.select({ id: plannedMeal.id }).from(plannedMeal).where(isDue).limit(1);
  try {
    while ((await findDue()).length > 0) {
      await db.transaction(async (tx) => {
        // Those that another request has settled while this one waited are no longer among them.
        const due = await tx
          .select({ id: plannedMeal.id })
          .from(plannedMeal)
          .where(isDue)
          .orderBy(sql`${plannedMeal.type} = 'leftover'`, asc(plannedMeal.id))
          .limit(BATCH)
          .for("no key update");
        await markCooked(tx, ctx, due.map(({ id }) => id), now);
      });
    }
  } catch (error) {
    console.error("Past meals are not settled yet:", describeError(error));
  }
}

/** For meals that the caller has locked and that are not cooked yet. Without `now`, it is when the foods are locked. */
export async function markCooked(tx: Transaction, ctx: MemberCtx, mealIds: string[], now?: Date): Promise<void> {
  if (mealIds.length === 0) return;
  const meals = await loadMeals(ctx, {}, inArray(plannedMeal.id, mealIds), tx);
  const lines = meals.flatMap(linesOf);
  const foods = await lockFoods(tx, ctx, lines.flatMap(({ food }) => food?.id ?? []));
  // Somebody may have switched a food since the lines were read.
  const current = lines.map((line) => ({ ...line, food: line.food && foods.get(line.food.id)! }));
  const deductions = cookedNow(current, now ?? new Date()).map(({ seq: _given, ...row }) => ({
    householdId: ctx.householdId, ...row,
  }));
  if (deductions.length > 0) await tx.insert(stockChange).values(deductions);
  const figures = JSON.stringify(Object.fromEntries(meals.map((meal) => [meal.row.id, figuresOf(meal)])));
  await tx
    .update(plannedMeal)
    .set({ status: "cooked", snapshot: sql`${figures}::jsonb -> ${plannedMeal.id}::text` })
    .where(inArray(plannedMeal.id, mealIds));
}

/** Voids what a locked meal has taken off the stock, as if it had never been cooked. */
export async function giveBack(tx: Transaction, ctx: MemberCtx, mealId: string): Promise<void> {
  const isDeduction = and(eq(stockChange.mealId, mealId), isNull(stockChange.voidedAt));
  const used = await tx.select({ foodId: stockChange.foodId }).from(stockChange).where(isDeduction);
  await lockFoods(tx, ctx, used.map(({ foodId }) => foodId));
  await tx.update(stockChange).set({ voidedAt: new Date() }).where(isDeduction);
}
