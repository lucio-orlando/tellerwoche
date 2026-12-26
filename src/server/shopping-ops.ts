import { and, asc, eq, isNull, lt } from "drizzle-orm";
import { z } from "zod";
import { ITEM_STATES, REOPENED, shoppingItem, shoppingList, shoppingOp } from "@/db/schema/shopping";
import { sumGrams } from "@/domain/grams";
import { knownGrams } from "@/domain/stock";
import type { MemberCtx } from "./ctx";
import { ConflictError } from "./errors";
import { lockFoods } from "./foods";
import { idInput } from "./ids";
import { oneLine } from "./input";
import { changeList, findActiveList, type ListRow } from "./list-change";
import type { Transaction } from "./session";
import { lockedStock, MAX_GRAMS, type NewChange, recordChange, type TrackedFood, voidChange } from "./stock";

/** There are so many manual items on the list that it can take no more. */
export class ListFullError extends Error {
  constructor() {
    super("The list is full");
  }
}

const MAX_MANUAL_ITEMS = 200;
const MAX_ITEM_TEXT = 200;
const MAX_BARCODE = 40;
/** Long after the last repetition of a request. */
const REMEMBERED_MS = 7 * 86_400_000;

// `at` is what the phone believes. Order and stock go by the time of the server, so it is only checked.
const opBase = { opId: idInput, at: z.iso.datetime({ offset: true }) };
// Any number, as an absurd one is no broken request, but a rejected one.
const amount = z.custom<number | null>((value) => value === null || typeof value === "number");
const opInput = z.discriminatedUnion("kind", [
  z.object({ ...opBase, kind: z.literal("set_state"), itemId: idInput, state: z.enum(ITEM_STATES), grams: amount }),
  z.object({ ...opBase, kind: z.literal("add_manual"), itemId: idInput, listId: idInput, text: oneLine(MAX_ITEM_TEXT) }),
  z.object({ ...opBase, kind: z.literal("remove_manual"), itemId: idInput }),
  z.object({ ...opBase, kind: z.literal("scan"), barcode: z.string().max(MAX_BARCODE) }),
]);
type Op = z.infer<typeof opInput>;
/**
 * One change of the list. The browser chooses `opId`, and `itemId` for a new item, and keeps both when it asks
 * again. `grams` is what was bought, or found at home beside the known stock: the amount that the person saw,
 * or has entered for a larger package. It is null for an item without an amount, and says nothing for "needed".
 */
export type ItemOp = z.input<typeof opInput>;

export type RejectReason =
  /** The item has left the list, or was never on it. */
  | "gone"
  /** It is open on a closed list, and the active one does not need it, or somebody has ticked it there. */
  | "not_needed"
  /** Unticking what is open on a closed list. Its tick, if there was one, is on the active list. */
  | "list_closed"
  /** The amount is missing or absurd, or the household tracks the food in another way since. */
  | "grams"
  /** Items of the plan cannot be removed, only ticked. */
  | "from_plan"
  | "unknown_product";

/**
 * "duplicate": it was made before, and nothing happened now. "rejected": it cannot be made any more. Nothing
 * happened either, and the list has to be read again.
 */
export type OpResult = { result: "applied" | "duplicate" } | { result: "rejected"; reason: RejectReason };

/** Takes everything back that the transaction has written so far. */
class Rejected extends Error {
  constructor(readonly reason: RejectReason) {
    super(`Rejected: ${reason}`);
  }
}

export async function applyItemOp(ctx: MemberCtx, input: ItemOp): Promise<OpResult> {
  const op = opInput.parse(input);
  try {
    return await changeList(ctx, async (tx) => {
      if (!(await remember(tx, ctx, op.opId))) return { result: "duplicate" };
      await apply(tx, ctx, op);
      return { result: "applied" };
    });
  } catch (error) {
    if (error instanceof Rejected) return { result: "rejected", reason: error.reason };
    // The purchase no longer fits how the food is tracked.
    if (error instanceof ConflictError) return { result: "rejected", reason: "grams" };
    throw error;
  }
}

/** False if it is known already. If the change fails, this is forgotten with it. */
async function remember(tx: Transaction, { householdId }: MemberCtx, opId: string): Promise<boolean> {
  const now = new Date();
  const isOld = lt(shoppingOp.at, new Date(now.getTime() - REMEMBERED_MS));
  await tx.delete(shoppingOp).where(and(eq(shoppingOp.householdId, householdId), isOld));
  const added = await tx
    .insert(shoppingOp)
    .values({ householdId, opId, at: now })
    .onConflictDoNothing()
    .returning({ opId: shoppingOp.opId });
  return added.length > 0;
}

function apply(tx: Transaction, ctx: MemberCtx, op: Op): Promise<void> {
  switch (op.kind) {
    case "set_state":
      return setState(tx, ctx, op);
    case "add_manual":
      return addManual(tx, ctx, op);
    case "remove_manual":
      return removeManual(tx, ctx, op);
    case "scan":
      throw new Rejected("unknown_product");
  }
}

type ItemRow = typeof shoppingItem.$inferSelect;

const ownItem = (ctx: MemberCtx, id: string) => and(eq(shoppingItem.householdId, ctx.householdId), eq(shoppingItem.id, id));

async function setState(tx: Transaction, ctx: MemberCtx, { itemId, state, grams }: Extract<Op, { kind: "set_state" }>) {
  const [item] = await tx.select().from(shoppingItem).where(ownItem(ctx, itemId));
  // Whoever asks cannot tell whether it was never there, or belongs to others.
  if (!item) throw new Rejected("gone");
  // On a closed list, for a phone that has not noticed yet.
  const active = (await findActiveList(tx, ctx))!;
  if (state === "needed") return untick(tx, ctx, item, active);
  const isLeftOpen = item.listId !== active.id && item.state === "needed";
  await tick(tx, ctx, isLeftOpen ? await sameOn(tx, active, item) : item, state, grams);
}

async function tick(tx: Transaction, ctx: MemberCtx, item: ItemRow, state: "bought" | "have", grams: number | null) {
  if (item.state === state) return;
  if (item.stockChangeId) await voidChange(ctx, item.stockChangeId, tx);
  const settled = item.foodId ? await book(tx, ctx, item.foodId, state, grams) : NOTHING_BOOKED;
  await tx.update(shoppingItem).set({ state, ...settled, settledBy: ctx.personId, settledAt: new Date() }).where(ownItem(ctx, item.id));
}

/** A manual item of a closed list moves to the active one, or nobody would see that it is needed again. */
async function untick(tx: Transaction, ctx: MemberCtx, item: ItemRow, active: ListRow) {
  const isClosed = item.listId !== active.id;
  // What this phone has ticked is on the active list, so saying yes would leave the purchase in the stock.
  if (item.state === "needed" && isClosed) throw new Rejected("list_closed");
  if (item.stockChangeId) await voidChange(ctx, item.stockChangeId, tx);
  const isMoving = isClosed && item.origin === "manual";
  if (isMoving) await assertRoom(tx, active);
  await tx
    .update(shoppingItem)
    .set({ ...REOPENED, listId: isMoving ? active.id : item.listId })
    .where(ownItem(ctx, item.id));
}

/** The open item of the active list for the same food or text, for the same meal if there are more. */
async function sameOn(tx: Transaction, active: ListRow, { foodId, text, origin, mealIds }: ItemRow): Promise<ItemRow> {
  const isSame = foodId ? eq(shoppingItem.foodId, foodId) : and(isNull(shoppingItem.foodId), eq(shoppingItem.text, text));
  const open = await tx
    .select()
    .from(shoppingItem)
    .where(and(eq(shoppingItem.listId, active.id), eq(shoppingItem.state, "needed"), isSame))
    .orderBy(asc(shoppingItem.id));
  const isClosest = (item: ItemRow) => item.origin === origin && String(item.mealIds) === String(mealIds);
  const found = open.find(isClosest) ?? open.find((item) => item.origin === origin) ?? open[0];
  if (!found) throw new Rejected("not_needed");
  return found;
}

type Booked = Pick<ItemRow, "grams" | "stockChangeId">;
/** A manual item, and a line that no stock knows. */
const NOTHING_BOOKED: Booked = { grams: null, stockChangeId: null };

/** Writes to the stock what somebody has bought or found, which can be more or less than what is needed. */
async function book(tx: Transaction, ctx: MemberCtx, foodId: string, state: "bought" | "have", grams: number | null): Promise<Booked> {
  const food = (await lockFoods(tx, ctx, [foodId])).get(foodId)!;
  const amount = food.tracking === "amount" ? possible(grams) : null;
  const change: NewChange = state === "bought" ? { reason: "bought", foodId, grams: amount } : await found(tx, ctx, food, amount);
  return { grams: amount, stockChangeId: await recordChange(ctx, change, tx) };
}

/** The list shows what is missing beside the known stock, so "have it" means that there is as much more. */
async function found(tx: Transaction, ctx: MemberCtx, food: TrackedFood, amount: number | null): Promise<NewChange> {
  if (amount === null) return { reason: "check", foodId: food.id, state: "have" };
  const known = knownGrams(await lockedStock(tx, ctx, food, new Date()));
  return { reason: "check", foodId: food.id, grams: possible(sumGrams([amount, known])) };
}

function possible(grams: number | null): number {
  if (grams === null || !(grams > 0 && grams <= MAX_GRAMS)) throw new Rejected("grams");
  return grams;
}

/** A list is only closed by a new one. What somebody adds to it then belongs on that, or nobody would see it. */
async function addManual(tx: Transaction, ctx: MemberCtx, { itemId, listId, text }: Extract<Op, { kind: "add_manual" }>) {
  const isOwn = and(eq(shoppingList.id, listId), eq(shoppingList.householdId, ctx.householdId));
  if ((await tx.$count(shoppingList, isOwn)) === 0) throw new Rejected("gone");
  const active = (await findActiveList(tx, ctx))!;
  await assertRoom(tx, active);
  await tx
    .insert(shoppingItem)
    .values({
      householdId: ctx.householdId, id: itemId, listId: active.id, text,
      section: "sonstiges", state: "needed", origin: "manual", mealIds: [],
    })
    .onConflictDoNothing();
}

async function assertRoom(tx: Transaction, active: ListRow): Promise<void> {
  const isManual = and(eq(shoppingItem.listId, active.id), eq(shoppingItem.origin, "manual"));
  if ((await tx.$count(shoppingItem, isManual)) >= MAX_MANUAL_ITEMS) throw new ListFullError();
}

/**
 * Of any list, ticked or not. One that is gone already is what was asked for. An item of the plan would only
 * come back with the next calculation.
 */
async function removeManual(tx: Transaction, ctx: MemberCtx, { itemId }: Extract<Op, { kind: "remove_manual" }>) {
  const [removed] = await tx.delete(shoppingItem).where(ownItem(ctx, itemId)).returning({ origin: shoppingItem.origin });
  if (removed?.origin === "plan") throw new Rejected("from_plan");
}
