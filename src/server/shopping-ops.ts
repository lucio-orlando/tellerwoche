import { and, eq, lt } from "drizzle-orm";
import { z } from "zod";
import { ITEM_STATES, shoppingItem, shoppingList, shoppingOp } from "@/db/schema/shopping";
import { enoughGrams } from "@/domain/needs";
import type { MemberCtx } from "./ctx";
import { ConflictError } from "./errors";
import { lockFoods } from "./foods";
import { idInput } from "./ids";
import { oneLine } from "./input";
import { changeList, findActiveList } from "./list-change";
import { readNeeds } from "./needs";
import type { Transaction } from "./session";
import { type NewChange, recordChange, stocksOf, voidChange } from "./stock";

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
const opInput = z.discriminatedUnion("kind", [
  z.object({ ...opBase, kind: z.literal("set_state"), itemId: idInput, state: z.enum(ITEM_STATES) }),
  z.object({ ...opBase, kind: z.literal("add_manual"), itemId: idInput, listId: idInput, text: oneLine(MAX_ITEM_TEXT) }),
  z.object({ ...opBase, kind: z.literal("remove_manual"), itemId: idInput }),
  z.object({ ...opBase, kind: z.literal("scan"), barcode: z.string().max(MAX_BARCODE) }),
]);
type Op = z.infer<typeof opInput>;
/** One change of the list. The browser chooses `opId`, and `itemId` for a new item, and keeps both when it asks again. */
export type ItemOp = z.input<typeof opInput>;

export type RejectReason =
  /** The item has left the list, or was never on it. */
  | "gone"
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

/** The item can be on a closed list, on a phone that has not noticed yet. */
async function setState(tx: Transaction, ctx: MemberCtx, { itemId, state }: Extract<Op, { kind: "set_state" }>) {
  const isItem = ownItem(ctx, itemId);
  const [item] = await tx.select().from(shoppingItem).where(isItem);
  // Whoever asks cannot tell whether it was never there, or belongs to others.
  if (!item) throw new Rejected("gone");
  if (item.state === state) return;
  if (item.stockChangeId) await voidChange(ctx, item.stockChangeId, tx);
  const change = await changeFor(tx, ctx, item, state);
  const stockChangeId = change && (await recordChange(ctx, change, tx));
  await tx.update(shoppingItem).set({ state, stockChangeId }).where(isItem);
}

/** What the new state says about the stock. Nothing for a manual item, and for a line that no stock knows. */
async function changeFor(
  tx: Transaction,
  ctx: MemberCtx,
  item: ItemRow,
  state: ItemRow["state"],
): Promise<NewChange | null> {
  const { foodId, grams } = item;
  if (!foodId || state === "needed") return null;
  if (state === "bought") return { reason: "bought", foodId, grams };
  return enoughOf(tx, ctx, { foodId, grams });
}

/** "Have it" means that there is enough for the whole need, of which the item may be only the missing part. */
async function enoughOf(
  tx: Transaction,
  ctx: MemberCtx,
  { foodId, grams }: { foodId: string; grams: number | null },
): Promise<NewChange> {
  const food = (await lockFoods(tx, ctx, [foodId])).get(foodId)!;
  if (food.tracking === "simple") return { reason: "check", foodId, state: "have" };
  const list = await findActiveList(tx, ctx);
  const { needs, planned, now } = await readNeeds(tx, ctx, list!.endDate);
  const stock = (await stocksOf(tx, ctx, [food], planned, now)).get(foodId);
  // An item of a closed list may be needed no more. Then only what it says itself is known.
  const need = needs.foods.find((some) => some.food.id === foodId) ?? { needed: 0, usualGrams: grams };
  const enough = enoughGrams(need, stock);
  if (enough === 0) throw new Rejected("grams");
  return { reason: "check", foodId, grams: enough };
}

/** A list is only closed by a new one. What somebody adds to it then belongs on that, or nobody would see it. */
async function addManual(tx: Transaction, ctx: MemberCtx, { itemId, listId, text }: Extract<Op, { kind: "add_manual" }>) {
  const isOwn = and(eq(shoppingList.id, listId), eq(shoppingList.householdId, ctx.householdId));
  if ((await tx.$count(shoppingList, isOwn)) === 0) throw new Rejected("gone");
  const active = (await findActiveList(tx, ctx))!;
  const isManual = and(eq(shoppingItem.listId, active.id), eq(shoppingItem.origin, "manual"));
  if ((await tx.$count(shoppingItem, isManual)) >= MAX_MANUAL_ITEMS) throw new ListFullError();
  await tx
    .insert(shoppingItem)
    .values({
      householdId: ctx.householdId, id: itemId, listId: active.id, text,
      section: "sonstiges", state: "needed", origin: "manual", mealIds: [],
    })
    .onConflictDoNothing();
}

/**
 * Of any list, ticked or not. One that is gone already is what was asked for. An item of the plan would only
 * come back with the next calculation.
 */
async function removeManual(tx: Transaction, ctx: MemberCtx, { itemId }: Extract<Op, { kind: "remove_manual" }>) {
  const [removed] = await tx.delete(shoppingItem).where(ownItem(ctx, itemId)).returning({ origin: shoppingItem.origin });
  if (removed?.origin === "plan") throw new Rejected("from_plan");
}
