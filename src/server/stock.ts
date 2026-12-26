import { and, eq, gte, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { foodPref } from "@/db/schema/foods";
import { plannedMeal } from "@/db/schema/plan";
import { recipeIngredient } from "@/db/schema/recipes";
import { REOPENED, shoppingItem } from "@/db/schema/shopping";
import { stockChange } from "@/db/schema/stock";
import { addDays, todayInZurich } from "@/domain/dates";
import { type Tracking, TRACKINGS } from "@/domain/food";
import { sumGrams } from "@/domain/grams";
import { deductionsOf, isOver, type MealTime, neededAt, type PlannedLine, usedAt } from "@/domain/planned";
import { currentStock, type ForList, isGone, type LedgerEntry, MAX_STOCK_GRAMS, saidInstead, type Stock, STOCK_STATES, type StockState } from "@/domain/stock";
import { changeContents } from "./change-contents";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { type FoodView, getFoods, lockFoods } from "./foods";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { settlePastMeals } from "./meal-settling";
import { getPlannedLines, MealSettledError } from "./plan";
import { closePurchases, scansIn, takeOutScans } from "./purchases";

/**
 * What a person can say about the stock. Meals write their own changes, see meal-settling.ts. A check says
 * what is there. A purchase says what has come in, and `grams` is null if nobody knows the weight, which is
 * enough for a simply tracked food.
 */
export type NewChange =
  | { reason: "check"; foodId: string; grams: number }
  | { reason: "check"; foodId: string; state: StockState }
  | { reason: "bought" | "scan"; foodId: string; grams: number | null };

export const gramsInput = z.number().min(0).max(MAX_STOCK_GRAMS);
const changeInput = z.union([
  z.strictObject({ reason: z.literal("check"), foodId: idInput, grams: gramsInput }),
  z.strictObject({ reason: z.literal("check"), foodId: idInput, state: z.enum(STOCK_STATES) }),
  z.strictObject({ reason: z.enum(["bought", "scan"]), foodId: idInput, grams: gramsInput.positive().nullable() }),
]);

export type TrackedFood = Pick<FoodView, "id" | "section" | "tracking">;

/**
 * What is there of these foods, or of all that anything is known about. A food without any check is in it
 * as doubtful. From its usual end on, a meal counts as eaten even if it is not settled yet. Only tests call
 * this one: the screens read more at once with `readStock`, and the list has `stocksForList`.
 */
export async function getStock(ctx: MemberCtx, foodIds?: string[], now: Date = new Date()): Promise<Map<string, Stock>> {
  const wanted = z.array(idInput).optional().parse(foodIds);
  return readStock(ctx, now, async (tx, planned) => {
    const ids = [...new Set(wanted ?? (await knownFoods(tx, ctx, planned, now)))];
    const foods = await getFoods(ctx, ids, tx);
    if (foods.size < ids.length) throw new NotFoundError();
    return stocksOf(tx, ctx, [...foods.values()], planned, now);
  });
}

/**
 * Settles past meals and then reads everything as of one moment, or a meal that is settled meanwhile would
 * count twice or not at all. `read` gets the meals that can be over by now.
 */
export const readStock = <T>(ctx: MemberCtx, now: Date, read: (tx: Transaction, planned: PlannedLine[]) => Promise<T>): Promise<T> =>
  readSettled(ctx, now, async (tx) => read(tx, await plannedUntil(tx, ctx, now)));

/** The same for whoever loads the planned meals anyway. */
export async function readSettled<T>(ctx: MemberCtx, now: Date, read: (tx: Transaction) => Promise<T>): Promise<T> {
  await settlePastMeals(ctx, now);
  return db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/** Everything planned that can be over by now, also meals of past days that could not be settled. */
const plannedUntil = (reader: Reader, ctx: MemberCtx, now: Date) => getPlannedLines(ctx, { to: todayInZurich(now) }, reader);

/** The foods that anything is known about, by their IDs. The same one can be in it more than once. */
export async function knownFoods(reader: Reader, ctx: MemberCtx, planned: PlannedLine[], now: Date): Promise<string[]> {
  const changed = await reader
    .selectDistinct({ foodId: stockChange.foodId })
    .from(stockChange)
    .where(and(eq(stockChange.householdId, ctx.householdId), isNull(stockChange.voidedAt)));
  return [...changed, ...deductionsOf(planned, now)].map(({ foodId }) => foodId);
}

/**
 * The stock as part of a larger transaction. Lock the foods with `lockFoods` first and read `planned` after
 * that, so that no meal is settled in between. `planned` holds at least the lines of all meals up to today.
 * `forLists` says for what a list needs a food, see `currentStock`.
 */
export async function stocksOf(
  reader: Reader,
  ctx: MemberCtx,
  foods: TrackedFood[],
  planned: PlannedLine[],
  now: Date,
  forLists?: ReadonlyMap<string, ForList>,
): Promise<Map<string, Stock>> {
  const ledgers = await ledgersOf(reader, ctx, foods.map(({ id }) => id), planned, now);
  return new Map(foods.map((food) => [food.id, currentStock(ledgers.get(food.id) ?? [], food, now, forLists?.get(food.id))]));
}

/** When a list was made, and the meals that need each food, by its ID. */
export type OfList = { madeAt: Date; meals: ReadonlyMap<string, readonly MealTime[]> };

/** The same as a list has to take it, see `currentStock`. Without `planned`, it is read here, as of the same moment. */
export async function stocksForList(
  reader: Reader, ctx: MemberCtx, foods: TrackedFood[], { madeAt, meals }: OfList, now: Date, planned?: PlannedLine[],
): Promise<Map<string, Stock>> {
  const current = planned ?? (await plannedUntil(reader, ctx, now));
  const simple = foods.filter(({ tracking }) => tracking === "simple").map(({ id }) => id);
  const uses = await lastUses(reader, ctx, simple, current, now);
  const forLists = foods.map(({ id }): [string, ForList] => [
    id, { neededAt: neededAt(meals.get(id) ?? [], now), usedAt: uses.get(id) ?? null, madeAt },
  ]);
  return stocksOf(reader, ctx, foods, current, now, new Map(forLists));
}

/** Longer ago, a food that is not known to be gone is in doubt anyway. */
const USES_COUNT_FOR_DAYS = 61;

/** When meals have last used these foods. The ledger does not say it, as it only takes amounts off. */
async function lastUses(reader: Reader, ctx: MemberCtx, foodIds: string[], planned: PlannedLine[], now: Date): Promise<Map<string, Date>> {
  if (foodIds.length === 0) return new Map();
  const { date, slot, cookedAt } = plannedMeal;
  const usedFood = sql<string>`coalesce(${plannedMeal.foodId}, ${recipeIngredient.foodId})`;
  const cooked = await reader
    .selectDistinct({ foodId: usedFood, date, slot, cookedAt })
    .from(plannedMeal)
    .leftJoin(recipeIngredient, and(eq(recipeIngredient.recipeId, plannedMeal.recipeId), notInArray(recipeIngredient.status, ["ignored", "unresolved"])))
    .where(
      and(
        eq(plannedMeal.householdId, ctx.householdId),
        eq(plannedMeal.status, "cooked"),
        gte(date, addDays(todayInZurich(now), -USES_COUNT_FOR_DAYS)),
        inArray(usedFood, foodIds),
      ),
    );
  const over = planned.flatMap(({ food, ...meal }) => (food && isOver(meal, now) ? [{ foodId: food.id, date: meal.date, slot: meal.slot, cookedAt: now }] : []));
  const last = new Map<string, Date>();
  for (const { foodId, cookedAt, ...meal } of [...cooked, ...over]) {
    const at = usedAt(meal, cookedAt!);
    if (at > (last.get(foodId) ?? 0)) last.set(foodId, at);
  }
  return last;
}

/** A row that is stored, or what a meal has used that is over but not settled yet, which has no ID. */
export type LedgerRow = LedgerEntry & { id?: string; foodId: string; mealId: string | null };

/** Everything that counts for the stock of these foods, by food. For `planned`, see `stocksOf`. */
export async function ledgersOf(
  reader: Reader,
  ctx: MemberCtx,
  foodIds: string[],
  planned: PlannedLine[],
  now: Date,
): Promise<Map<string, LedgerRow[]>> {
  const stored = await reader
    .select()
    .from(stockChange)
    .where(and(eq(stockChange.householdId, ctx.householdId), inArray(stockChange.foodId, foodIds), isNull(stockChange.voidedAt)));
  return Map.groupBy<string, LedgerRow>([...stored, ...deductionsOf(planned, now)], ({ foodId }) => foodId);
}

/**
 * Writes what somebody has checked, bought or scanned, and returns the ID with which it can be undone. A
 * change that does not fit the way in which the food is tracked now is a `ConflictError`. As part of a larger
 * transaction, pass that, which must not have locked any meal or food outside of `changeList`.
 */
export async function recordChange(ctx: MemberCtx, change: NewChange, tx?: Transaction): Promise<string> {
  const wanted = changeInput.parse(change);
  const record = async (inner: Transaction) => {
    const food = (await lockFoods(inner, ctx, [wanted.foodId])).get(wanted.foodId)!;
    // Only now, or a change that had to wait would come before the one it waited for.
    const now = new Date();
    const says = wanted.reason === "check" ? checked(food, wanted) : await purchased(inner, ctx, food, wanted.grams, now);
    return write(inner, ctx, { foodId: food.id, reason: wanted.reason, at: now, ...says });
  };
  return changeList(ctx, record, tx);
}

type Says = Pick<typeof stockChange.$inferInsert, "mode" | "grams" | "state">;

function checked({ tracking }: TrackedFood, says: { grams: number } | { state: StockState }): Says {
  if ("grams" in says !== (tracking === "amount")) throw new ConflictError();
  return "grams" in says ? { mode: "set", grams: says.grams } : { mode: "set", state: says.state };
}

/**
 * The only place that decides what a purchase means. It adds to stock that is known. If the old rest is
 * doubtful, only what was bought is sure, so the ledger starts anew with it.
 */
async function purchased(tx: Transaction, ctx: MemberCtx, food: TrackedFood, amount: number | null, now: Date): Promise<Says> {
  if (food.tracking === "simple") return { mode: "set", state: "have" };
  if (amount === null) throw new ConflictError();
  const { doubtful } = await lockedStock(tx, ctx, food, now);
  return { mode: doubtful ? "set" : "delta", grams: amount };
}

/** The stock of a food that is locked. */
export async function lockedStock(tx: Transaction, ctx: MemberCtx, food: TrackedFood, now: Date): Promise<Stock> {
  return (await stocksAt(tx, ctx, [food], now)).get(food.id)!;
}

/** `stocksOf` with the meals that it needs. Both have to be read as of one moment. */
export const stocksAt = async (reader: Reader, ctx: MemberCtx, foods: TrackedFood[], now: Date) =>
  stocksOf(reader, ctx, foods, await plannedUntil(reader, ctx, now), now);

async function write(tx: Transaction, { householdId }: MemberCtx, row: Omit<typeof stockChange.$inferInsert, "householdId">) {
  const [written] = await tx.insert(stockChange).values({ householdId, ...row }).returning({ id: stockChange.id });
  return written!.id;
}

/** The meal that has used the food is deleted. Only a new check can correct the stock. */
export class MealDeletedError extends Error {
  constructor() {
    super("The meal of this change is deleted");
  }
}

/**
 * Takes a change back, as if it had never been written. Doing it twice is harmless. An item of a shopping list
 * that has written it is open again, and packages that it counts are taken back with it. What a meal has used
 * only comes back with `setMealStatus`, or the meal would stay cooked without any food.
 */
export async function voidChange(ctx: MemberCtx, changeId: string, tx?: Transaction): Promise<void> {
  const own = and(eq(stockChange.id, idInput.parse(changeId)), eq(stockChange.householdId, ctx.householdId));
  const undo = async (inner: Transaction) => {
    const [found] = await inner.select().from(stockChange).where(own);
    if (!found) throw new NotFoundError();
    if (found.voidedAt) return;
    if (found.reason === "cooked") throw found.mealId ? new MealSettledError() : new MealDeletedError();
    const food = (await lockFoods(inner, ctx, [found.foodId])).get(found.foodId)!;
    const scans = await scansIn(inner, ctx, found);
    // The tick goes first, or its packages would first give back what it had said.
    await takeOut(inner, ctx, food, found.id);
    await takeOutScans(inner, ctx, food, scans);
  };
  await changeList(ctx, undo, tx);
}

type StoredChange = typeof stockChange.$inferSelect;

async function findChange(tx: Transaction, ctx: MemberCtx, id: string): Promise<StoredChange> {
  const isOwn = and(eq(stockChange.id, id), eq(stockChange.householdId, ctx.householdId));
  const [found] = await tx.select().from(stockChange).where(isOwn);
  if (!found) throw new NotFoundError();
  return found;
}

/** Voids a change of a locked food unless that is done, and opens the item again that has written it. */
export async function takeOut(tx: Transaction, ctx: MemberCtx, food: TrackedFood, changeId: string): Promise<void> {
  const change = await findChange(tx, ctx, changeId);
  if (change.voidedAt) return;
  await correctLater(tx, ctx, food, change, null);
  await tx.update(stockChange).set({ voidedAt: new Date() }).where(eq(stockChange.id, change.id));
  await tx.update(shoppingItem).set(REOPENED).where(eq(shoppingItem.stockChangeId, change.id));
}

/** Lets what an item of a list has booked of a locked food count for another amount, as if it had been that from the start. */
export async function restate(tx: Transaction, ctx: MemberCtx, food: TrackedFood, item: BookedItem, grams: number): Promise<void> {
  const change = await findChange(tx, ctx, item.stockChangeId!);
  const says = change.reason === "check" ? inAll(change, item, grams) : grams;
  await correctLater(tx, ctx, food, change, says);
  await correct(tx, change, { grams: says });
  await tx.update(shoppingItem).set({ grams }).where(eq(shoppingItem.stockChangeId, change.id));
}

/** An item of a list with an amount, and the change that it has written. */
export type BookedItem = Pick<typeof shoppingItem.$inferSelect, "stockChangeId" | "grams">;

/** "Have it" says how much there is beside what was known then. More than any stock can be is a `ConflictError`. */
function inAll(change: StoredChange, item: BookedItem, grams: number): number {
  const all = sumGrams([change.grams!, -item.grams!, grams]);
  if (all > MAX_STOCK_GRAMS) throw new ConflictError();
  return all;
}

/** Corrects later changes that have counted this one in, see `saidInstead`. */
async function correctLater(tx: Transaction, ctx: MemberCtx, food: TrackedFood, changed: StoredChange, instead: number | null): Promise<void> {
  const isOfFood = and(eq(stockChange.householdId, ctx.householdId), eq(stockChange.foodId, food.id), isNull(stockChange.voidedAt));
  const rows = await tx
    .select({ change: stockChange, booked: shoppingItem.grams })
    .from(stockChange)
    .leftJoin(shoppingItem, eq(shoppingItem.stockChangeId, stockChange.id))
    .where(isOfFood);
  const booked = new Map(rows.flatMap(({ change, booked }) => (booked === null ? [] : [[change.id, booked] as const])));
  const now = new Date();
  const used = deductionsOf(await plannedUntil(tx, ctx, now), now).filter(({ foodId }) => foodId === food.id);
  for (const { id, ...says } of saidInstead([...rows.map(({ change }) => change), ...used], changed, instead, booked, food)) {
    await correct(tx, rows.find(({ change }) => change.id === id)!.change, says);
  }
}

/** It keeps its ID, so that whoever has entered it can still undo it. A voided copy keeps what it said before. */
async function correct(tx: Transaction, { id, seq: _seq, ...before }: StoredChange, says: Partial<Says>): Promise<void> {
  await tx.insert(stockChange).values({ ...before, voidedAt: new Date() });
  await tx.update(stockChange).set(says).where(eq(stockChange.id, id));
}

/**
 * Switches how the household tracks a food, shared or its own. Amounts and states do not mix, so the stock
 * is unknown afterwards. Only from a known amount to simple, it can be said whether something is there. The
 * ledger says so either way, or what was true before an earlier switch would count again.
 */
export async function setTracking(ctx: MemberCtx, foodId: string, tracking: Tracking): Promise<void> {
  const id = idInput.parse(foodId);
  const wanted = z.enum(TRACKINGS).parse(tracking);
  await changeContents(ctx, async (tx) => {
    const food = (await lockFoods(tx, ctx, [id])).get(id)!;
    if (food.tracking === wanted) return;
    const now = new Date();
    const stock = await lockedStock(tx, ctx, food, now);
    const isKnown = wanted === "simple" && !stock.doubtful;
    const state = isKnown ? (isGone(stock) ? "out" : "have") : null;
    await write(tx, ctx, { foodId: id, reason: "check", at: now, mode: "set", state });
    await closePurchases(tx, ctx, id);
    await tx
      .update(foodPref)
      .set({ tracking: wanted })
      .where(and(eq(foodPref.householdId, ctx.householdId), eq(foodPref.foodId, id)));
  });
}
