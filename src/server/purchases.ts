import { and, asc, eq, inArray, isNotNull, isNull, max } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { type LIST_EFFECTS, type product, productScan } from "@/db/schema/products";
import { REOPENED, shoppingItem, shoppingList } from "@/db/schema/shopping";
import { stockChange } from "@/db/schema/stock";
import { correctPurchase, type Counted, countPurchases, keepParts, type Parts, type Scan, type Tick } from "@/domain/purchase";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { lockFoods } from "./foods";
import { idInput } from "./ids";
import { changeList, findActiveList } from "./list-change";
import { lockedStock, recordChange, restate, takeOut, type TrackedFood } from "./stock";

// What scanned packages do to the stock and to the shopping list. `countPurchases` decides what counts, from
// what was ticked and scanned. The ledger follows: a tick has one change, which counts the packages that belong
// to it, and every other package has a change of its own. Everything here is part of a `changeList`.
//
// This file and stock.ts import each other: a package changes the stock, and a change of the stock that is taken
// back also takes out the packages that it counts.

/**
 * What a package did to the shopping list:
 * - "none": the food was not on it.
 * - "ticked": it ticked the open item.
 * - "counted": the item was ticked before, and the stock has changed to what is in the packages.
 * - "included": the item was ticked before, and the stock is the same. The package is part of the amount that
 *   somebody has said, or of what somebody has seen since.
 */
export type ListEffect = (typeof LIST_EFFECTS)[number];

/** Books one package of a product whose food is locked. For a food tracked by amount, its weight has to be known. */
export async function bookPackage(
  tx: Transaction,
  ctx: MemberCtx,
  food: TrackedFood,
  { opId, id: productId, packageGrams }: Pick<typeof product.$inferSelect, "id" | "packageGrams"> & { opId: string },
): Promise<void> {
  const { householdId } = ctx;
  const grams = food.tracking === "amount" ? packageGrams : null;
  const now = new Date();
  await tx.insert(productScan).values({ householdId, opId, productId, foodId: food.id, grams, effect: "none", at: now });
  const { counted } = await purchasesOf(tx, ctx, food.id);
  const isPartOfTick = (counted.partOf.get(opId)?.size ?? 0) > 0;
  const result = isPartOfTick ? await bookWithTick(tx, ctx, food, now) : await bookAlone(tx, ctx, food.id, grams);
  await tx.update(productScan).set(result).where(ownScan(ctx, opId));
}

async function bookWithTick(tx: Transaction, ctx: MemberCtx, food: TrackedFood, now: Date) {
  const before = await lockedStock(tx, ctx, food, now);
  await recount(tx, ctx, food);
  const after = await lockedStock(tx, ctx, food, now);
  return { effect: before.grams === after.grams ? "included" : "counted" } as const;
}

async function bookAlone(tx: Transaction, ctx: MemberCtx, foodId: string, grams: number | null) {
  const active = await findActiveList(tx, ctx);
  const stockChangeId = await recordChange(ctx, { reason: "scan", foodId, grams }, tx);
  const ticked = active
    ? await tx
        .update(shoppingItem)
        .set({ ...REOPENED, state: "bought", grams, stockChangeId, settledBy: ctx.personId, settledAt: new Date() })
        .where(and(eq(shoppingItem.listId, active.id), eq(shoppingItem.foodId, foodId), eq(shoppingItem.state, "needed")))
        .returning({ id: shoppingItem.id })
    : [];
  return { stockChangeId, effect: ticked.length > 0 ? "ticked" : "none" } as const;
}

/**
 * Takes one package back, as if it had never been scanned. Doing it twice is harmless. An item that was ticked
 * before keeps its tick with what counted then, and one that the package has ticked is open again. If the
 * household tracks the food in another way since, it is a `ConflictError`.
 */
export async function takeBackScan(ctx: MemberCtx, scanId: string): Promise<void> {
  const opId = idInput.parse(scanId);
  await changeList(ctx, async (tx) => {
    const [scan] = await tx.select().from(productScan).where(ownScan(ctx, opId));
    if (!scan) throw new NotFoundError();
    if (scan.takenBackAt) return;
    if (scan.isClosed) throw new ConflictError();
    const food = (await lockFoods(tx, ctx, [scan.foodId])).get(scan.foodId)!;
    await takeOutScans(tx, ctx, food, [opId]);
  });
}

/** Nobody scans as many while the app is open. */
const MAX_ASKED = 500;
const askedInput = z.object({ opIds: z.array(idInput).max(MAX_ASKED), foodIds: z.array(idInput).max(MAX_ASKED) });

/**
 * `counting` are the packages that nobody has taken back, `changedFoods` the foods of those that somebody has, and
 * `openFoods` those that are open on the active list.
 */
export type ScansNow = { counting: string[]; changedFoods: string[]; openFoods: string[] };

/**
 * For a screen that shows packages as booked. Whoever undoes a tick or a change of the stock, or corrects an amount,
 * can take them back as well. What the household does not know is nowhere in the answer.
 */
export async function scansNow({ householdId }: MemberCtx, asked: z.input<typeof askedInput>): Promise<ScansNow> {
  const { opIds, foodIds } = askedInput.parse(asked);
  // The packages first: if one is taken back in between, it still counts here, and the next question tells both.
  const scans = await db
    .select({ opId: productScan.opId, foodId: productScan.foodId, takenBackAt: productScan.takenBackAt })
    .from(productScan)
    .where(and(eq(productScan.householdId, householdId), inArray(productScan.opId, opIds)));
  const open = await db
    .selectDistinct({ foodId: shoppingItem.foodId })
    .from(shoppingItem)
    .innerJoin(shoppingList, eq(shoppingList.id, shoppingItem.listId))
    .where(
      and(
        eq(shoppingItem.householdId, householdId),
        isNull(shoppingList.closedAt),
        eq(shoppingItem.state, "needed"),
        inArray(shoppingItem.foodId, foodIds),
      ),
    );
  return {
    counting: scans.filter(({ takenBackAt }) => !takenBackAt).map(({ opId }) => opId),
    changedFoods: [...new Set(scans.filter(({ takenBackAt }) => takenBackAt).map(({ foodId }) => foodId))],
    openFoods: open.map(({ foodId }) => foodId!),
  };
}

/** Takes these packages out of what they counted for. All others stay with what they belong to. */
export async function takeOutScans(tx: Transaction, ctx: MemberCtx, food: TrackedFood, opIds: string[]): Promise<void> {
  if (opIds.length === 0) return;
  const isAmong = and(eq(productScan.householdId, ctx.householdId), inArray(productScan.opId, opIds));
  const scans = await tx.select().from(productScan).where(isAmong);
  const before = (await purchasesOf(tx, ctx, food.id)).counted.partOf;
  await tx.update(productScan).set({ takenBackAt: new Date(), stockChangeId: null, fixedParts: null }).where(isAmong);
  for (const { stockChangeId } of scans) if (stockChangeId) await takeOut(tx, ctx, food, stockChangeId);
  const { purchased, packages } = await purchasesOf(tx, ctx, food.id);
  await fix(tx, ctx, keepParts(purchased, packages, before));
  await recount(tx, ctx, food);
}

async function fix(tx: Transaction, ctx: MemberCtx, fixed: ReadonlyMap<string, Parts>): Promise<void> {
  for (const [opId, parts] of fixed) {
    await tx.update(productScan).set({ fixedParts: Object.fromEntries(parts) }).where(ownScan(ctx, opId));
  }
}

/** The packages that a change of the stock counts. Whoever takes it back means these as well. */
export async function scansIn(tx: Transaction, ctx: MemberCtx, { id, foodId }: { id: string; foodId: string }): Promise<string[]> {
  const isOwn = and(eq(productScan.householdId, ctx.householdId), eq(productScan.stockChangeId, id));
  const alone = await tx.select({ opId: productScan.opId }).from(productScan).where(isOwn);
  const { ticks, counted } = await purchasesOf(tx, ctx, foodId);
  const ticked = ticks.find(({ stockChangeId }) => stockChangeId === id);
  return [...alone.map(({ opId }) => opId), ...(ticked ? partsOf(counted, ticked.id) : [])];
}

const partsOf = ({ partOf }: Counted, tickId: string) => [...partOf].filter(([, parts]) => (parts.get(tickId) ?? 0) > 0).map(([opId]) => opId);

/**
 * Somebody says how much a ticked item of a locked food really was. It stays the purchase of that time.
 * `correctPurchase` says what that means for the packages, and no other item changes.
 */
export async function correctTick(
  tx: Transaction,
  ctx: MemberCtx,
  food: TrackedFood,
  item: typeof shoppingItem.$inferSelect,
  grams: number,
): Promise<void> {
  const { scans, packages, counted } = await purchasesOf(tx, ctx, food.id);
  const tickedBy = scans.find(({ stockChangeId }) => stockChangeId === item.stockChangeId);
  // From before the tracking was switched, so no package has to do with it any more.
  if (!tickedBy && item.tickedGrams === null) return restate(tx, ctx, food, item, grams);
  // What a package has ticked becomes a tick from right before it, to which the package then belongs.
  const afterScan = tickedBy ? tickedBy.seq - 1 : item.afterScan;
  const partOf = new Map<string, Parts>(counted.partOf);
  if (tickedBy) partOf.set(tickedBy.opId, new Map([[item.id, item.grams!]]));
  const { says, fixed, takenBack } = correctPurchase(
    { id: item.id, at: item.settledAt!, afterScan },
    { was: item.grams!, is: grams },
    packages,
    partOf,
    await freeAfter(tx, ctx, food.id, item.stockChangeId!, scans),
  );
  if (tickedBy) await tx.update(productScan).set({ stockChangeId: null }).where(ownScan(ctx, tickedBy.opId));
  await fix(tx, ctx, fixed);
  for (const opId of takenBack) await tx.update(productScan).set({ takenBackAt: new Date() }).where(ownScan(ctx, opId));
  const isOwn = and(eq(shoppingItem.householdId, ctx.householdId), eq(shoppingItem.id, item.id), eq(shoppingItem.foodId, food.id));
  const said = { tickedGrams: says, isAssumed: false, afterScan };
  const [own] = await tx.update(shoppingItem).set(said).where(isOwn).returning({ id: shoppingItem.id });
  if (!own) throw new NotFoundError();
  await recount(tx, ctx, food);
  if (tickedBy) await tx.update(stockChange).set({ reason: "bought" }).where(eq(stockChange.id, item.stockChangeId!));
}

/**
 * The packages that count by themselves, have ticked nothing, and only add to what this purchase was. If the stock
 * starts anew in between, as somebody has looked, they would be lost with the purchase.
 */
async function freeAfter(
  tx: Transaction,
  { householdId }: MemberCtx,
  foodId: string,
  changeId: string,
  scans: Purchases["scans"],
): Promise<Set<string>> {
  const rows = await tx
    .select({ id: stockChange.id, mode: stockChange.mode, itemId: shoppingItem.id })
    .from(stockChange)
    .leftJoin(shoppingItem, eq(shoppingItem.stockChangeId, stockChange.id))
    .where(and(eq(stockChange.householdId, householdId), eq(stockChange.foodId, foodId), isNull(stockChange.voidedAt)))
    .orderBy(asc(stockChange.at), asc(stockChange.seq));
  const later = rows.slice(rows.findIndex(({ id }) => id === changeId) + 1);
  const anew = later.findIndex(({ mode }) => mode === "set");
  const adding = later.slice(0, anew < 0 ? undefined : anew).filter(({ itemId }) => itemId === null);
  return new Set(scans.filter(({ stockChangeId }) => adding.some(({ id }) => id === stockChangeId)).map(({ opId }) => opId));
}

/** The number of the last package, for a tick that comes after it. */
export async function lastScan(reader: Reader, { householdId }: MemberCtx): Promise<number> {
  const [last] = await reader.select({ seq: max(productScan.seq) }).from(productScan).where(eq(productScan.householdId, householdId));
  return last?.seq ?? 0;
}

/** For a food that is tracked in another way from now on. What was ticked until now, no later package belongs to. */
export async function closePurchases(tx: Transaction, { householdId }: MemberCtx, foodId: string): Promise<void> {
  const { tickedGrams, isAssumed, afterScan } = REOPENED;
  await tx
    .update(shoppingItem)
    .set({ tickedGrams, isAssumed, afterScan })
    .where(and(eq(shoppingItem.householdId, householdId), eq(shoppingItem.foodId, foodId)));
  await tx
    .update(productScan)
    .set({ isClosed: true })
    .where(and(eq(productScan.householdId, householdId), eq(productScan.foodId, foodId)));
}

const ownScan = (ctx: MemberCtx, opId: string) => and(eq(productScan.householdId, ctx.householdId), eq(productScan.opId, opId));

type Purchases = {
  ticks: (typeof shoppingItem.$inferSelect)[];
  /** The same, as `countPurchases` takes them. */
  purchased: Tick[];
  /** Without those that were taken back. */
  scans: (typeof productScan.$inferSelect)[];
  /** All of them, as `countPurchases` takes them. */
  packages: Scan[];
  counted: Counted;
};

async function purchasesOf(tx: Transaction, { householdId }: MemberCtx, foodId: string): Promise<Purchases> {
  const isTick = and(eq(shoppingItem.householdId, householdId), eq(shoppingItem.foodId, foodId), isNotNull(shoppingItem.tickedGrams));
  const ticks = await tx.select().from(shoppingItem).where(isTick);
  const scans = await tx
    .select()
    .from(productScan)
    .where(
      and(
        eq(productScan.householdId, householdId),
        eq(productScan.foodId, foodId),
        isNotNull(productScan.grams),
        eq(productScan.isClosed, false),
      ),
    );
  const packages = scans.map(({ opId, at, grams, seq, takenBackAt, fixedParts }) => ({
    id: opId, at, grams: grams!, seq, isTakenBack: takenBackAt !== null, fixed: fixedParts && new Map(Object.entries(fixedParts)),
  }));
  const purchased = ticks.map(({ id, settledAt, tickedGrams, isAssumed, afterScan }) => ({
    id, at: settledAt!, grams: tickedGrams!, isAssumed, afterScan,
  }));
  return { ticks, purchased, scans: scans.filter(({ takenBackAt }) => !takenBackAt), packages, counted: countPurchases(purchased, packages) };
}

/**
 * Brings the ledger in line with what counts. A package can only move from its own change to a tick, when an amount
 * is corrected, and never back. Should that ever be wrong, nothing is written, or the package would be lost.
 */
async function recount(tx: Transaction, ctx: MemberCtx, food: TrackedFood): Promise<void> {
  const { ticks, scans, counted } = await purchasesOf(tx, ctx, food.id);
  for (const { opId, stockChangeId } of scans) {
    const isPartOfTick = counted.partOf.get(opId)!.size > 0;
    if (!stockChangeId && !isPartOfTick) throw new Error("A scanned package no longer belongs to its tick");
    if (!stockChangeId || !isPartOfTick) continue;
    await tx.update(productScan).set({ stockChangeId: null }).where(ownScan(ctx, opId));
    await takeOut(tx, ctx, food, stockChangeId);
  }
  const changed = ticks.filter(({ id, grams }) => counted.ticks.get(id) !== grams);
  for (const tick of changed) await restate(tx, ctx, food, tick, counted.ticks.get(tick.id)!);
}
