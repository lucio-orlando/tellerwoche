import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { z } from "zod";
import type { Transaction } from "@/db/client";
import { foodPref } from "@/db/schema/foods";
import { shoppingItem, shoppingList } from "@/db/schema/shopping";
import { stockChange } from "@/db/schema/stock";
import { sumGrams } from "@/domain/grams";
import type { PlannedLine } from "@/domain/planned";
import { isCounted, pieceWeight } from "@/domain/shop-amount";
import { countingOf, currentStock, STOCK_STATES, type Stock, switchesOf } from "@/domain/stock";
import { fullNameOf } from "@/domain/wording";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { type FoodView, getFoods, lockFoods, searchFoods, type WeighedFood } from "./foods";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { type ListMeal, mealsOf } from "./shopping";
import { gramsInput, knownFoods, type LedgerRow, ledgersOf, lockedStock, readStock, recordChange, voidChange } from "./stock";

// The stock as people see and correct it. What it means and how it is stored is in stock.ts.

/** A food with its stock. It holds only plain values, so it survives JSON unchanged. */
export type PantryFood = Pick<FoodView, "id" | "name" | "section" | "tracking" | "regular"> &
  Pick<Stock, "grams" | "state"> & {
    /** Helps to choose between similar foods, see `fullNameOf`. */
    fullName: string | null;
    /** What one piece weighs, if the food is counted in pieces. */
    gramsPerPiece: number | null;
    /** People count its pieces however many there are. */
    isCounted: boolean;
    /** Somebody should look, see `Stock`. */
    isDoubtful: boolean;
    /** Food has come or gone since somebody last looked, so the amount is only about right. */
    isEstimate: boolean;
    /** As an ISO time, or null if nobody has ever looked. */
    confirmedAt: string | null;
  };

/**
 * Whether a change can be taken back, and if not, why: somebody has looked since, so that it makes no
 * difference any more, a meal has used it, that meal is deleted, it was bought for a list that is closed, it
 * switched the tracking, or it is from before that.
 */
export type Undo = "possible" | "overtaken" | "cooked" | "mealDeleted" | "closedList" | "switched" | "beforeSwitch";

export type PantryChange = Pick<LedgerRow, "mode" | "grams" | "state" | "reason"> & {
  /** Null for a meal that is over, but not settled yet. */
  id: string | null;
  /** As an ISO time. */
  at: string;
  /** What has used it, as long as that exists. */
  meal: Omit<ListMeal, "id"> | null;
  undo: Undo;
};

export type PantryDetails = PantryFood & {
  /** As an ISO time. What was read later knows more. */
  readAt: string;
  /** The last ones, the newest first. */
  changes: PantryChange[];
};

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
    return { ...withStock(food, ledger, now), readAt: now.toISOString(), changes: await lastChanges(tx, ctx, id, ledger) };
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
    fullName: fullNameOf(name, food.sourceName),
    gramsPerPiece: pieceWeight(portions),
    isCounted: isCounted(portions),
    isDoubtful: doubtful,
    isEstimate: doubtful || countingOf(ledger).at(-1)?.reason !== "check",
    confirmedAt: confirmedAt?.toISOString() ?? null,
  };
}

async function lastChanges(tx: Transaction, ctx: MemberCtx, foodId: string, ledger: LedgerRow[]): Promise<PantryChange[]> {
  const undos = await undosOf(tx, ctx, foodId, ledger);
  const last = ledger.toSorted(newestFirst).slice(0, MAX_CHANGES);
  const meals = new Map((await mealsOf(tx, ctx, last.flatMap(({ mealId }) => mealId ?? []))).map((meal) => [meal.id, meal]));
  return last.map((row) => {
    const { id = null, at, mode, grams, state, reason, mealId } = row;
    const meal = meals.get(mealId ?? "");
    return {
      id, at: at.toISOString(), mode, grams, state, reason,
      meal: meal ? { date: meal.date, slot: meal.slot, title: meal.title, titleLang: meal.titleLang } : null,
      undo: undos.get(row)!,
    };
  });
}

const newestFirst = (a: LedgerRow, b: LedgerRow) => b.at.getTime() - a.at.getTime() || b.seq - a.seq;

/** What the screen offers for each change, and `undoChange` allows. `ledger` is all that counts for the food. */
async function undosOf(tx: Transaction, ctx: MemberCtx, foodId: string, ledger: LedgerRow[]): Promise<Map<LedgerRow, Undo>> {
  const isVoided = and(eq(stockChange.householdId, ctx.householdId), eq(stockChange.foodId, foodId), isNotNull(stockChange.voidedAt));
  const switches = switchesOf<LedgerRow>([...ledger, ...(await tx.select().from(stockChange).where(isVoided))]);
  const rows = ledger.toSorted(newestFirst);
  const lastSwitch = rows.findIndex((row) => switches.has(row));
  const lists = await listsOf(tx, ctx, ledger.flatMap(({ id }) => id ?? []));
  const counting = new Set(countingOf(ledger));
  return new Map(
    rows.map((row, index) => {
      if (switches.has(row)) return [row, "switched"];
      if (lastSwitch >= 0 && index > lastSwitch) return [row, "beforeSwitch"];
      return [row, undoOf(row, counting.has(row), lists.get(row.id ?? ""))];
    }),
  );
}

function undoOf({ reason, mealId }: LedgerRow, isCounting: boolean, list: "open" | "closed" | undefined): Undo {
  // Without a purchase, its item on the open list would be another one, whatever the stock is.
  if (!isCounting && list !== "open") return "overtaken";
  if (reason === "cooked") return mealId ? "cooked" : "mealDeleted";
  return list === "closed" ? "closedList" : "possible";
}

/** For the changes that an item of a shopping list has written, whether that list is still open. */
async function listsOf(tx: Transaction, ctx: MemberCtx, changeIds: string[]): Promise<Map<string, "open" | "closed">> {
  const items = await tx
    .select({ changeId: shoppingItem.stockChangeId, closedAt: shoppingList.closedAt })
    .from(shoppingItem)
    .innerJoin(shoppingList, eq(shoppingList.id, shoppingItem.listId))
    .where(and(eq(shoppingItem.householdId, ctx.householdId), inArray(shoppingItem.stockChangeId, changeIds)));
  return new Map(items.map(({ changeId, closedAt }) => [changeId!, closedAt ? "closed" : "open"]));
}

/** `confirmedAt` as it was in front of the person. */
const seenAtInput = z.iso.datetime().nullable();
const isSeen = ({ confirmedAt }: Stock, seenAt: string | null) => (confirmedAt?.toISOString() ?? null) === seenAt;

const amountInput = z.object({ foodId: idInput, grams: gramsInput, seen: z.number().min(0), seenAt: seenAtInput });

/**
 * Says how much is there. `seen` is the amount that the person had in front of them, and `seenAt` its
 * `confirmedAt`. If a meal or somebody else has changed it since, it is a `ConflictError`: "that is right" would
 * then confirm something else. The amount alone would not tell, as it can be the same again, nor would the time,
 * as a meal leaves that as it is.
 */
export async function checkAmount(ctx: MemberCtx, amount: z.input<typeof amountInput>): Promise<void> {
  const { foodId, grams, seen, seenAt } = amountInput.parse(amount);
  await changeList(ctx, async (tx) => {
    const food = (await lockFoods(tx, ctx, [foodId])).get(foodId)!;
    const stock = await lockedStock(tx, ctx, food, new Date());
    // If it is what they say already, the answer to their first attempt was lost.
    const isNow = (said: number) => sumGrams([stock.grams, -said]) === 0;
    if (!isNow(grams) && !(isNow(seen) && isSeen(stock, seenAt))) throw new ConflictError();
    await recordChange(ctx, { reason: "check", foodId, grams }, tx);
  });
}

const stateInput = z.object({ foodId: idInput, state: z.enum(STOCK_STATES), seenAt: seenAtInput });

/**
 * Says whether something is there. `seenAt` is the `confirmedAt` that the person had in front of them. If
 * somebody has looked or bought since, it is a `ConflictError`, or a request that was held up on its way would
 * win over a newer one. The state alone would not tell, as the newer one may have only confirmed it.
 */
export async function checkState(ctx: MemberCtx, said: z.input<typeof stateInput>): Promise<void> {
  const { foodId, state, seenAt } = stateInput.parse(said);
  await changeList(ctx, async (tx) => {
    const food = (await lockFoods(tx, ctx, [foodId])).get(foodId)!;
    const stock = await lockedStock(tx, ctx, food, new Date());
    if (isSeen(stock, seenAt)) await recordChange(ctx, { reason: "check", foodId, state }, tx);
    else if (stock.state !== state) throw new ConflictError();
  });
}

/**
 * `voidChange` for a person, who has to learn if there is nothing to take back any more, as the change is gone
 * or no longer matters. Then it is a `ConflictError`, and `getPantryFood` says why.
 */
export async function undoChange(ctx: MemberCtx, changeId: string): Promise<void> {
  const id = idInput.parse(changeId);
  await changeList(ctx, async (tx) => {
    const isOwn = and(eq(stockChange.id, id), eq(stockChange.householdId, ctx.householdId));
    const [found] = await tx.select({ foodId: stockChange.foodId }).from(stockChange).where(isOwn);
    if (!found) throw new NotFoundError();
    await lockFoods(tx, ctx, [found.foodId]);
    // Meals that are not settled yet only take away, which makes no difference here.
    const ledger = (await ledgersOf(tx, ctx, [found.foodId], [], new Date())).get(found.foodId) ?? [];
    const undo = [...(await undosOf(tx, ctx, found.foodId, ledger))].find(([row]) => row.id === id)?.[1];
    // What a meal has used stays as well, but there `voidChange` has an error that says why.
    if (undo !== "possible" && undo !== "cooked" && undo !== "mealDeleted") throw new ConflictError();
    await voidChange(ctx, id, tx);
  });
}
