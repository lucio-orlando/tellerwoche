import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Transaction } from "@/db/client";
import { foodPref } from "@/db/schema/foods";
import { product, productScan } from "@/db/schema/products";
import { todayInZurich } from "@/domain/dates";
import { type Needs, needsOf } from "@/domain/needs";
import type { Stock } from "@/domain/stock";
import type { MemberCtx } from "./ctx";
import { getFoods, lockFoods } from "./foods";
import { getPlannedLines } from "./plan";
import { stocksForList } from "./stock";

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
  const meals = new Map(needs.foods.map(({ food, mealIds }) => [food.id, planned.filter(({ mealId }) => mealIds.includes(mealId))]));
  const stocks = await stocksForList(tx, ctx, needs.foods.map(({ food }) => food), { madeAt: madeAt ?? now, meals }, now, planned);
  return { needs, regularIds, stocks, now };
}

/**
 * What the household buys at a time: what the last scanned package weighs by now, as somebody may have put its
 * product right since, or else what a pack or a piece weighs.
 */
async function usualGramsOf(tx: Transaction, ctx: MemberCtx, foodIds: string[]): Promise<Map<string, number>> {
  if (foodIds.length === 0) return new Map();
  const scans = await tx
    .selectDistinctOn([productScan.foodId], { foodId: productScan.foodId, grams: product.packageGrams })
    .from(productScan)
    .innerJoin(product, and(eq(product.id, productScan.productId), eq(product.foodId, productScan.foodId)))
    .where(
      and(
        eq(productScan.householdId, ctx.householdId),
        inArray(productScan.foodId, foodIds),
        isNull(productScan.takenBackAt),
        isNotNull(product.packageGrams),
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
