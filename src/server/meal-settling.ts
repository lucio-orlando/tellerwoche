import { and, asc, eq, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { plannedMeal } from "@/db/schema/plan";
import { stockChange } from "@/db/schema/stock";
import { todayInZurich } from "@/domain/dates";
import { cookedNow } from "@/domain/planned";
import type { MemberCtx } from "./ctx";
import { describeError } from "./errors";
import { type FoodView, lockFoods } from "./foods";
import { linesOf, type LoadedMeal, loadMeals, snapshotOf } from "./planned-meals";
import type { Transaction } from "./session";
import { lockList } from "./user-lock";

// What happens to a meal that is no plan any more: its figures are kept, and its food comes off the stock.

/** A recipe can have 200 lines, and one statement takes 65,535 values. */
const BATCH = 25;

/** Meals that could not be settled, and until when they are left alone. Every read comes by here. */
const postponed = new Map<string, number>();
const RETRY_MS = 10 * 60 * 1000;

/**
 * Counts all meals of past days as cooked. Call it before reading a week, the stock or a list, which then
 * need no scheduler. It never fails, as they can be shown without it: a meal that is over counts as eaten
 * even before it is settled, see `deductionsOf`.
 */
export async function settlePastMeals(ctx: MemberCtx, now: Date = new Date()): Promise<void> {
  try {
    for (let due = await findDue(ctx, now); due.length > 0; due = await findDue(ctx, now)) await settle(ctx, due, now);
  } catch (error) {
    logUnsettled(error);
  }
}

const isDue = (ctx: MemberCtx, now: Date) =>
  and(
    eq(plannedMeal.householdId, ctx.householdId),
    // Written out, so that the index of the meals that are still planned is used.
    sql`${plannedMeal.status} = 'planned'`,
    lt(plannedMeal.date, todayInZurich(now)),
  );

async function findDue(ctx: MemberCtx, now: Date): Promise<string[]> {
  for (const [id, until] of postponed) if (until <= now.getTime()) postponed.delete(id);
  const isWaiting = postponed.size > 0 ? notInArray(plannedMeal.id, [...postponed.keys()]) : undefined;
  const due = await db.select({ id: plannedMeal.id }).from(plannedMeal).where(and(isDue(ctx, now), isWaiting)).limit(BATCH);
  return due.map(({ id }) => id);
}

/** Together, or one by one if that fails, so that one bad meal does not keep the others back. */
async function settle(ctx: MemberCtx, mealIds: string[], now: Date): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      // The list stays as it is: it counts meals that are over as eaten already.
      await lockList(tx, ctx.householdId);
      // Those that another request has settled while this one waited are no longer among them.
      const due = await tx
        .select({ id: plannedMeal.id })
        .from(plannedMeal)
        .where(and(isDue(ctx, now), inArray(plannedMeal.id, mealIds)))
        .orderBy(sql`${plannedMeal.type} = 'leftover'`, asc(plannedMeal.id))
        .for("no key update");
      await markCooked(tx, ctx, due.map(({ id }) => id), now);
    });
  } catch (error) {
    if (mealIds.length > 1) {
      for (const id of mealIds) await settle(ctx, [id], now);
      return;
    }
    for (const id of mealIds) postponed.set(id, now.getTime() + RETRY_MS);
    logUnsettled(error);
  }
}

const logUnsettled = (error: unknown) => console.error("Past meals are not settled yet:", describeError(error));

/**
 * For meals that the caller has locked and whose food is not off the stock. Without `now`, it is when the
 * foods are locked.
 */
export async function markCooked(tx: Transaction, ctx: MemberCtx, mealIds: string[], now?: Date): Promise<void> {
  if (mealIds.length === 0) return;
  const meals = await loadMeals(ctx, {}, inArray(plannedMeal.id, mealIds), tx);
  const lines = meals.flatMap(linesOf);
  const foods = await lockFoods(tx, ctx, lines.flatMap(({ food }) => food?.id ?? []));
  // Somebody may have switched a food since the lines were read.
  const current = lines.map((line) => ({ ...line, food: line.food && foods.get(line.food.id)! }));
  const cookedAt = now ?? new Date();
  const deductions = cookedNow(current, cookedAt).map(({ seq: _given, ...row }) => ({
    householdId: ctx.householdId, ...row,
  }));
  if (deductions.length > 0) await tx.insert(stockChange).values(deductions);
  await tx
    .update(plannedMeal)
    .set({ status: "cooked", cookedAt, snapshot: snapshotsOf(meals) })
    .where(areOwn(ctx, mealIds));
}

/** Calculates again what everybody got of these locked meals, which are cooked and stay so. */
export async function renewFigures(tx: Transaction, ctx: MemberCtx, mealIds: string[]): Promise<void> {
  if (mealIds.length === 0) return;
  const meals = await loadMeals(ctx, {}, inArray(plannedMeal.id, mealIds), tx);
  await tx.update(plannedMeal).set({ snapshot: snapshotsOf(meals) }).where(areOwn(ctx, mealIds));
}

const areOwn = (ctx: MemberCtx, mealIds: string[]) => and(eq(plannedMeal.householdId, ctx.householdId), inArray(plannedMeal.id, mealIds));

/** In one statement for all of them, as there can be many. */
function snapshotsOf(meals: LoadedMeal[]) {
  const snapshots = meals.map((meal) => [meal.row.id, snapshotOf(meal)]);
  return sql`${JSON.stringify(Object.fromEntries(snapshots))}::jsonb -> ${plannedMeal.id}::text`;
}

/**
 * Locks and returns what a locked meal has taken off the stock and what it would take now, as it may consist of other
 * foods since. The foods of the shopping list come with them, see `lockFoods`.
 */
export async function lockFoodsOf(tx: Transaction, ctx: MemberCtx, mealId: string): Promise<FoodView[]> {
  const used = await tx.select({ foodId: stockChange.foodId }).from(stockChange).where(isDeductionOf(ctx, mealId));
  const lines = (await loadMeals(ctx, {}, eq(plannedMeal.id, mealId), tx)).flatMap(linesOf);
  const foods = await lockFoods(tx, ctx, [...used.map(({ foodId }) => foodId), ...lines.flatMap(({ food }) => food?.id ?? [])]);
  return [...foods.values()];
}

/** Voids what a locked meal has taken off the stock, as if it had never been cooked. */
export async function giveBack(tx: Transaction, ctx: MemberCtx, mealId: string): Promise<void> {
  // All of them, as the meal is planned or cooked again afterwards.
  await lockFoodsOf(tx, ctx, mealId);
  await tx.update(stockChange).set({ voidedAt: new Date() }).where(isDeductionOf(ctx, mealId));
}

/** Lets what a locked meal has used count from another moment on, in the same amounts. Locks the same foods as `giveBack`. */
export async function countFrom(tx: Transaction, ctx: MemberCtx, mealId: string, at: Date): Promise<void> {
  const used = await tx.select().from(stockChange).where(isDeductionOf(ctx, mealId));
  if (used.every((row) => row.at.getTime() === at.getTime())) return;
  await giveBack(tx, ctx, mealId);
  await tx.insert(stockChange).values(used.map(({ id: _id, seq: _seq, ...row }) => ({ ...row, at })));
}

const isDeductionOf = (ctx: MemberCtx, mealId: string) =>
  and(eq(stockChange.householdId, ctx.householdId), eq(stockChange.mealId, mealId), isNull(stockChange.voidedAt));
