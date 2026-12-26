import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { foodPref } from "@/db/schema/foods";
import { shoppingItem } from "@/db/schema/shopping";
import { stockChange } from "@/db/schema/stock";
import { sumGrams } from "@/domain/grams";
import type { PlannedLine } from "@/domain/planned";
import { countingOf, currentStock, type Stock } from "@/domain/stock";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { type FoodView, getFoods, lockFoods, searchFoods, type WeighedFood } from "./foods";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import type { Transaction } from "./session";
import { type ListMeal, mealsOf } from "./shopping";
import { gramsInput, knownFoods, type LedgerRow, ledgersOf, lockedStock, readStock, recordChange, voidChange } from "./stock";

// The stock as people see and correct it. What it means and how it is stored is in stock.ts.

/** A food with its stock. It holds only plain values, so it survives JSON unchanged. */
export type PantryFood = Pick<FoodView, "id" | "name" | "section" | "tracking" | "regular"> &
  Pick<Stock, "grams" | "state"> & {
    /** What one piece weighs, if the food is counted in pieces. */
    gramsPerPiece: number | null;
    /** Somebody should look, see `Stock`. */
    isDoubtful: boolean;
    /** Food has come or gone since somebody last looked, so the amount is only about right. */
    isEstimate: boolean;
    /** As an ISO time, or null if nobody has ever looked. */
    confirmedAt: string | null;
  };

/**
 * Whether a change can be taken back, and if not, why: somebody has looked since, so that it makes no
 * difference any more, a meal has used it, that meal is deleted, or the change only switched the tracking.
 */
export type Undo = "possible" | "overtaken" | "cooked" | "mealDeleted" | "switched";

export type PantryChange = Pick<LedgerRow, "mode" | "grams" | "state" | "reason"> & {
  /** Null for a meal that is over, but not settled yet. */
  id: string | null;
  /** As an ISO time. */
  at: string;
  /** What has used it, as long as that exists. */
  meal: Omit<ListMeal, "id"> | null;
  undo: Undo;
};

export type PantryDetails = PantryFood & { /** The last ones, the newest first. */ changes: PantryChange[] };

const MAX_CHANGES = 10;
const MAX_FOUND = 12;

/** Every food that anything is known about, and the regular ones, in no particular order. */
export async function getPantry(ctx: MemberCtx, now = new Date()): Promise<PantryFood[]> {
  return readStock(ctx, now, async (tx, planned) => {
    const isRegular = and(eq(foodPref.householdId, ctx.householdId), eq(foodPref.regular, true));
    const regular = await tx.select({ id: foodPref.foodId }).from(foodPref).where(isRegular);
    const ids = [...(await knownFoods(tx, ctx, planned, now)), ...regular.map(({ id }) => id)];
    return foodsWithStock(tx, ctx, [...new Set(ids)], planned, now);
  });
}

/** For typing: every food there is, also without any stock, the best match first. */
export async function searchPantry(ctx: MemberCtx, query: string, now = new Date()): Promise<PantryFood[]> {
  const found = await searchFoods(ctx, query, MAX_FOUND);
  if (found.length === 0) return [];
  const ids = found.map(({ id }) => id);
  const foods = await readStock(ctx, now, (tx, planned) => foodsWithStock(tx, ctx, ids, planned, now));
  return foods.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

/** One food with its last changes. */
export async function getPantryFood(ctx: MemberCtx, foodId: string, now = new Date()): Promise<PantryDetails> {
  const id = idInput.parse(foodId);
  return readStock(ctx, now, async (tx, planned) => {
    const food = (await getFoods(ctx, [id], tx)).get(id);
    if (!food) throw new NotFoundError();
    const ledger = (await ledgersOf(tx, ctx, [id], planned, now)).get(id) ?? [];
    return { ...withStock(food, ledger, now), changes: await lastChanges(tx, ctx, ledger) };
  });
}

async function foodsWithStock(tx: Transaction, ctx: MemberCtx, ids: string[], planned: PlannedLine[], now: Date) {
  const foods = await getFoods(ctx, ids, tx);
  const ledgers = await ledgersOf(tx, ctx, ids, planned, now);
  return [...foods.values()].map((food) => withStock(food, ledgers.get(food.id) ?? [], now));
}

function withStock(food: WeighedFood, ledger: LedgerRow[], now: Date): PantryFood {
  const { id, name, section, tracking, regular, portions } = food;
  const { grams, state, doubtful, confirmedAt } = currentStock(ledger, food, now);
  return {
    id, name, section, tracking, regular, grams, state,
    gramsPerPiece: portions.find(({ unit }) => unit === "stueck")?.grams ?? null,
    isDoubtful: doubtful,
    isEstimate: doubtful || countingOf(ledger).at(-1)?.reason !== "check",
    confirmedAt: confirmedAt?.toISOString() ?? null,
  };
}

async function lastChanges(tx: Transaction, ctx: MemberCtx, ledger: LedgerRow[]): Promise<PantryChange[]> {
  const last = ledger.toSorted((a, b) => b.at.getTime() - a.at.getTime() || b.seq - a.seq).slice(0, MAX_CHANGES);
  const meals = new Map((await mealsOf(tx, ctx, last.flatMap(({ mealId }) => mealId ?? []))).map((meal) => [meal.id, meal]));
  const listed = await listedAmong(tx, ctx, last.flatMap(({ id }) => id ?? []));
  const counting = new Set(countingOf(ledger));
  return last.map((row) => {
    const { id = null, at, mode, grams, state, reason, mealId } = row;
    const meal = meals.get(mealId ?? "");
    return {
      id, at: at.toISOString(), mode, grams, state, reason,
      meal: meal ? { date: meal.date, slot: meal.slot, title: meal.title } : null,
      undo: undoOf(row, counting.has(row) || listed.has(id ?? "")),
    };
  });
}

/** `matters`: the stock or the shopping list would be another one without the change. */
function undoOf({ reason, mealId, grams, state }: LedgerRow, matters: boolean): Undo {
  if (!matters) return "overtaken";
  if (reason === "cooked") return mealId ? "cooked" : "mealDeleted";
  return grams === null && state === null ? "switched" : "possible";
}

/** Those of these changes that an item of a shopping list has written. It is open again without them. */
async function listedAmong(tx: Transaction, ctx: MemberCtx, changeIds: string[]): Promise<Set<string | null>> {
  const isAmong = and(eq(shoppingItem.householdId, ctx.householdId), inArray(shoppingItem.stockChangeId, changeIds));
  const items = await tx.select({ id: shoppingItem.stockChangeId }).from(shoppingItem).where(isAmong);
  return new Set(items.map(({ id }) => id));
}

const amountInput = z.object({ foodId: idInput, grams: gramsInput, seen: z.number().min(0) });

/**
 * Says how much is there. `seen` is the amount that the person had in front of them. If a meal or somebody
 * else has changed it since, it is a `ConflictError`: "that is right" would then confirm something else.
 */
export async function checkAmount(ctx: MemberCtx, amount: z.input<typeof amountInput>): Promise<void> {
  const { foodId, grams, seen } = amountInput.parse(amount);
  await changeList(ctx, async (tx) => {
    const food = (await lockFoods(tx, ctx, [foodId])).get(foodId)!;
    const stock = await lockedStock(tx, ctx, food, new Date());
    // If it is what they say already, the answer to their first attempt was lost.
    const isExpected = [seen, grams].some((said) => sumGrams([stock.grams, -said]) === 0);
    if (!isExpected) throw new ConflictError();
    await recordChange(ctx, { reason: "check", foodId, grams }, tx);
  });
}

/** `voidChange` for a person, who has to learn if the change is already gone. Then it is a `ConflictError`. */
export async function undoChange(ctx: MemberCtx, changeId: string): Promise<void> {
  const isOwn = and(eq(stockChange.id, idInput.parse(changeId)), eq(stockChange.householdId, ctx.householdId));
  await changeList(ctx, async (tx) => {
    const [found] = await tx.select({ voidedAt: stockChange.voidedAt }).from(stockChange).where(isOwn);
    if (found?.voidedAt) throw new ConflictError();
    await voidChange(ctx, changeId, tx);
  });
}
