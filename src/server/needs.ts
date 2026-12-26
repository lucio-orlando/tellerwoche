import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { foodPref } from "@/db/schema/foods";
import { productScan } from "@/db/schema/products";
import { todayInZurich } from "@/domain/dates";
import { type Needs, needsOf } from "@/domain/needs";
import { neededAt } from "@/domain/planned";
import type { ForList, Stock } from "@/domain/stock";
import type { MemberCtx } from "./ctx";
import { getFoods, lockFoods } from "./foods";
import { getPlannedLines } from "./plan";
import type { Transaction } from "./session";
import { stocksOf } from "./stock";

/** For a regular food of which nobody knows what a package holds. */
const USUAL_GRAMS = 500;

export type CurrentNeeds = { needs: Needs; regularIds: string[]; stocks: Map<string, Stock>; now: Date };

/**
 * What the household needs from now to the last day, and what is there of it for a list that was made at
 * `madeAt`, or is about to be made. Part of a `changeList`, so nobody else changes the plan or the stock until
 * the transaction ends.
 */
export async function readNeeds(tx: Transaction, ctx: MemberCtx, endDate: string, madeAt?: Date): Promise<CurrentNeeds> {
  const today = todayInZurich();
  // Today as well after the last day, as what a meal has used is gone before it is settled.
  const planned = await getPlannedLines(ctx, { to: endDate > today ? endDate : today }, tx);
  const isRegular = and(eq(foodPref.householdId, ctx.householdId), eq(foodPref.regular, true));
  const regular = await tx.select({ id: foodPref.foodId }).from(foodPref).where(isRegular);
  const regularIds = regular.map(({ id }) => id);
  const foods = await lockFoods(tx, ctx, [...regularIds, ...planned.flatMap(({ food }) => food?.id ?? [])]);
  const usual = await usualGramsOf(tx, ctx, regularIds);
  const regularFoods = regularIds.map((id) => {
    const { name, section, tracking } = foods.get(id)!;
    return { id, name, section, tracking, usualGrams: tracking === "simple" ? null : usual.get(id)! };
  });
  // Not before, or a stock change of this transaction could be later than now.
  const now = new Date();
  const needs = needsOf(planned, regularFoods, { endDate, now });
  const forLists = needs.foods.map(({ food, mealIds }): [string, ForList] => {
    const meals = planned.filter(({ mealId }) => mealIds.includes(mealId));
    return [food.id, { neededAt: neededAt(meals, now), madeAt: madeAt ?? now }];
  });
  const stocks = await stocksOf(tx, ctx, needs.foods.map(({ food }) => food), planned, now, new Map(forLists));
  return { needs, regularIds, stocks, now };
}

/** What the household buys at a time: the last scanned package, or else what a pack or a piece weighs. */
async function usualGramsOf(tx: Transaction, ctx: MemberCtx, foodIds: string[]): Promise<Map<string, number>> {
  if (foodIds.length === 0) return new Map();
  const scans = await tx
    .selectDistinctOn([productScan.foodId], { foodId: productScan.foodId, grams: productScan.grams })
    .from(productScan)
    .where(
      and(
        eq(productScan.householdId, ctx.householdId),
        inArray(productScan.foodId, foodIds),
        isNull(productScan.takenBackAt),
        isNotNull(productScan.grams),
      ),
    )
    .orderBy(productScan.foodId, desc(productScan.seq));
  const scanned = new Map(scans.map(({ foodId, grams }) => [foodId, grams]));
  const foods = await getFoods(ctx, foodIds, tx);
  return new Map(
    foodIds.map((id) => {
      const weightOf = (unit: "packung" | "stueck") => foods.get(id)!.portions.find((portion) => portion.unit === unit)?.grams;
      return [id, scanned.get(id) ?? weightOf("packung") ?? weightOf("stueck") ?? USUAL_GRAMS];
    }),
  );
}
