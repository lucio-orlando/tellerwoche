import { and, asc, eq, gt, isNull, lt, ne, or } from "drizzle-orm";
import { z } from "zod";
import type { Transaction } from "@/db/client";
import { ITEM_STATES, REOPENED, shoppingItem, shoppingList, shoppingOp } from "@/db/schema/shopping";
import { sumGrams } from "@/domain/grams";
import { amountToBuy } from "@/domain/shop-amount";
import { knownGrams, MAX_STOCK_GRAMS } from "@/domain/stock";
import type { MemberCtx } from "./ctx";
import { ConflictError } from "./errors";
import { getFoods, lockFoods } from "./foods";
import { idInput } from "./ids";
import { oneLine } from "./input";
import { changeList, findActiveList, type ListRow } from "./list-change";
import { correctTick, lastScan } from "./purchases";
import { mealsOf } from "./shopping";
import { type NewChange, recordChange, restate, stocksForList, type TrackedFood, voidChange } from "./stock";

/** There are so many manual items on the list that it can take no more. */
export class ListFullError extends Error {
  constructor() {
    super("The list is full");
  }
}

const MAX_MANUAL_ITEMS = 200;
const MAX_ITEM_TEXT = 200;
/** More than a list of a few weeks has lines with the same text. */
const MAX_ROW = 500;
/** Long after the last repetition of a request. */
const REMEMBERED_MS = 7 * 86_400_000;

// `at` is what the phone believes. Order and stock go by the time of the server, so it is only checked.
const opBase = { opId: idInput, at: z.iso.datetime({ offset: true }) };
// Any number, as an absurd one is no broken request, but a rejected one.
const amount = z.custom<number | null>((value) => value === null || typeof value === "number");
const itemIds = z.array(idInput).min(1).max(MAX_ROW).transform((ids) => [...new Set(ids)]);
const opInput = z.discriminatedUnion("kind", [
  z
    .object({
      ...opBase, kind: z.literal("set_state"), itemIds, state: z.enum(ITEM_STATES), grams: amount,
      isAssumed: z.boolean().default(false), corrects: z.number().optional(),
    })
    .refine((op) => op.itemIds.length === 1 || op.grams === null, { path: ["grams"] })
    .refine((op) => op.corrects === undefined || !op.isAssumed, { path: ["corrects"] }),
  z.object({ ...opBase, kind: z.literal("add_manual"), itemId: idInput, listId: idInput, text: oneLine(MAX_ITEM_TEXT) }),
  z.object({ ...opBase, kind: z.literal("remove_manual"), itemId: idInput }),
]);
type Op = z.infer<typeof opInput>;
/**
 * One change of the list. The browser chooses `opId`, and `itemId` for a new item, and keeps both when it
 * asks again.
 *
 * `itemIds` are all items of one row, see `ListItem`, of which only a food has an amount. `grams` is what was
 * bought, or found at home beside the known stock: the amount that the person saw, or has entered for a
 * larger package. It is null for an item without an amount, and says nothing for "needed". If it is null for
 * an item that has one, the amount on the list counts, see `amountToBuy`. `isAssumed` is for a tick that only
 * repeats what the list shows, as nobody has said that amount: packages that are scanned afterwards replace it.
 *
 * `corrects` is for another amount of an item that is settled already: the one that the person has seen as
 * booked. If somebody has set another amount since, theirs stays. If they have taken the tick back, the last word
 * wins, and it is ticked again with this amount. Without `corrects`, the first amount stays.
 */
export type ItemOp = z.input<typeof opInput>;

export type RejectReason =
  /** The item has left the list, or was never on it. */
  | "gone"
  /** It is open on a closed list, and the active one does not need it, or somebody has ticked it since. */
  | "not_needed"
  /** Somebody has set the same state with another amount than this person knows of, and that one stays. */
  | "already_settled"
  /** Taking back what is open on a closed list, although this person has ticked it since, on a newer one. That tick stays. */
  | "list_closed"
  /** The amount is missing or absurd, or the household tracks the food in another way since. */
  | "grams"
  /** Items of the plan cannot be removed, only ticked. */
  | "from_plan";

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

/** Makes a change that a phone has sent. `input` should be an `ItemOp`, and anything else is a `ZodError`. */
export async function applyItemOp(ctx: MemberCtx, input: unknown): Promise<OpResult> {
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
  }
}

type ItemRow = typeof shoppingItem.$inferSelect;
type SetState = Extract<Op, { kind: "set_state" }>;

const ownItem = (ctx: MemberCtx, id: string) => and(eq(shoppingItem.householdId, ctx.householdId), eq(shoppingItem.id, id));

/** Lines of one row are settled as far as they are still there. */
async function setState(tx: Transaction, ctx: MemberCtx, op: SetState) {
  const { itemIds, state } = op;
  const active = await findActiveList(tx, ctx);
  // Without a list, there has never been an item.
  if (!active) throw new Rejected("gone");
  const now = new Date();
  const done = new Set<string>();
  const refused: RejectReason[] = [];
  for (const id of itemIds) {
    const item = await meantBy(tx, ctx, active, id, op, done);
    if (typeof item === "string") {
      refused.push(item);
      continue;
    }
    if (item.state === state) await sayAmount(tx, ctx, item, op);
    else if (state === "needed") await untick(tx, ctx, active, item);
    else await tick(tx, ctx, active, item, { ...op, state, now });
    done.add(item.id);
  }
  // Nobody may think that a row is taken back of which one line is still ticked on another list.
  if (refused.includes("list_closed")) throw new Rejected("list_closed");
  if (done.size === 0) throw new Rejected(refused[0]!);
}

/**
 * The item that has to change, as a phone may not have noticed yet that its list is closed. `done` are those
 * that the same request has changed already.
 */
async function meantBy(
  tx: Transaction,
  ctx: MemberCtx,
  active: ListRow,
  id: string,
  { state, grams, corrects }: SetState,
  done: ReadonlySet<string>,
): Promise<ItemRow | RejectReason> {
  const [item] = await tx.select().from(shoppingItem).where(ownItem(ctx, id));
  // Whoever asks cannot tell whether it was never there, or belongs to others.
  if (!item) return "gone";
  if (item.state !== "needed") {
    const isKnown = [null, grams, corrects].includes(item.grams);
    return item.state === state && grams !== null && !isKnown ? "already_settled" : item;
  }
  if (item.listId === active.id) return item;
  const same = await sameSince(tx, ctx, active, item, done);
  const settled = same.filter((one) => one.state !== "needed");
  const own = settled.filter(({ settledBy }) => settledBy === ctx.personId);
  // What this phone has ticked is on the active list, so saying yes would leave the purchase in the stock.
  if (state === "needed") return own.length > 0 ? "list_closed" : item;
  if (settled.length === 0) return same.find(({ origin }) => origin === item.origin) ?? same[0] ?? "not_needed";
  // The purchase that this phone corrects is there as well.
  const corrected = corrects === undefined ? [] : own.filter((one) => one.state === state);
  if (corrected.length === 0) return "not_needed";
  const having = (amount: number | null | undefined) => corrected.find((one) => one.grams === amount);
  // Without the one it was, that amount can be there already.
  return having(corrects) ?? having(grams) ?? "already_settled";
}

/**
 * What stands for an open item of a closed list, on the active one and among what was settled since that was
 * closed: the items for the same food, or for the same line, or if that is gone, for other lines with the same
 * text. If anybody has settled one of them, it may well be this purchase, and nobody could tell afterwards why
 * it is in the stock twice. Whoever has really bought more finds the rest on the active list.
 */
async function sameSince(
  tx: Transaction,
  ctx: MemberCtx,
  active: ListRow,
  { listId, foodId, text, mealIds }: ItemRow,
  done: ReadonlySet<string>,
): Promise<ItemRow[]> {
  const [closed] = await tx.select({ at: shoppingList.closedAt }).from(shoppingList).where(eq(shoppingList.id, listId));
  const rows = await tx
    .select({ item: shoppingItem })
    .from(shoppingItem)
    .innerJoin(shoppingList, eq(shoppingList.id, shoppingItem.listId))
    .where(
      and(
        eq(shoppingItem.householdId, ctx.householdId),
        foodId ? eq(shoppingItem.foodId, foodId) : and(isNull(shoppingItem.foodId), eq(shoppingItem.text, text)),
        or(isNull(shoppingList.closedAt), gt(shoppingList.closedAt, closed!.at!)),
        or(eq(shoppingItem.listId, active.id), ne(shoppingItem.state, "needed")),
      ),
    )
    .orderBy(asc(shoppingItem.id));
  const same = rows.map(({ item }) => item).filter(({ id }) => !done.has(id));
  // A manual item has no meal, and a line of a recipe has one.
  const lines = foodId ? [] : same.filter((item) => String(item.mealIds) === String(mealIds));
  return lines.length > 0 ? lines : same;
}

type Tick = Pick<SetState, "grams" | "isAssumed"> & { state: "bought" | "have"; now: Date };

async function tick(tx: Transaction, ctx: MemberCtx, active: ListRow, item: ItemRow, { state, grams, isAssumed, now }: Tick) {
  if (item.stockChangeId) await voidChange(ctx, item.stockChangeId, tx);
  const booked = item.foodId ? await book(tx, ctx, active, item, state, grams ?? (await amountOnList(tx, ctx, item))) : NOTHING_BOOKED;
  const said = state === "bought" && booked.grams !== null
    ? { tickedGrams: booked.grams, isAssumed: isAssumed || grams === null, afterScan: await lastScan(tx, ctx) }
    : {};
  await tx
    .update(shoppingItem)
    .set({ ...REOPENED, state, ...booked, ...said, settledBy: ctx.personId, settledAt: now })
    .where(ownItem(ctx, item.id));
}

/** An amount for what is in this state already: another one, or the same, which nobody has said until now. */
async function sayAmount(tx: Transaction, ctx: MemberCtx, item: ItemRow, { grams, isAssumed }: SetState) {
  if (item.stockChangeId === null || item.grams === null || grams === null || isAssumed) return;
  const said = item.isAssumed ? null : (item.tickedGrams ?? item.grams);
  if (grams === item.grams && grams === said) return;
  const food = (await lockFoods(tx, ctx, [item.foodId!])).get(item.foodId!)!;
  if (food.tracking !== "amount") throw new Rejected("grams");
  if (item.state === "bought") await correctTick(tx, ctx, food, item, possible(grams));
  else await restate(tx, ctx, food, item, possible(grams));
  if (grams !== item.grams) await tx.update(shoppingItem).set({ isCorrected: true }).where(ownItem(ctx, item.id));
}

/** A manual item of a closed list moves to the active one, or nobody would see that it is needed again. */
async function untick(tx: Transaction, ctx: MemberCtx, active: ListRow, item: ItemRow) {
  if (item.stockChangeId) await voidChange(ctx, item.stockChangeId, tx);
  const isMoving = item.listId !== active.id && item.origin === "manual";
  if (isMoving) await assertRoom(tx, active);
  await tx
    .update(shoppingItem)
    .set({ ...REOPENED, listId: isMoving ? active.id : item.listId })
    .where(ownItem(ctx, item.id));
}

/** As the list shows it. What is settled is already what was bought or found. */
async function amountOnList(tx: Transaction, ctx: MemberCtx, { state, foodId, grams }: ItemRow): Promise<number | null> {
  if (state !== "needed" || foodId === null || grams === null) return grams;
  return amountToBuy(grams, (await getFoods(ctx, [foodId], tx)).get(foodId)!.portions);
}

type Booked = Pick<ItemRow, "grams" | "stockChangeId">;
/** A manual item, and a line that no stock knows. */
const NOTHING_BOOKED: Booked = { grams: null, stockChangeId: null };

/** Writes to the stock what somebody has bought or found, which can be more or less than what is needed. */
async function book(
  tx: Transaction, ctx: MemberCtx, active: ListRow, item: ItemRow, state: "bought" | "have", grams: number | null,
): Promise<Booked> {
  const foodId = item.foodId!;
  const food = (await lockFoods(tx, ctx, [foodId])).get(foodId)!;
  const amount = food.tracking === "amount" ? possible(grams) : null;
  const change: NewChange = state === "bought" ? { reason: "bought", foodId, grams: amount } : await found(tx, ctx, active, item, food, amount);
  return { grams: amount, stockChangeId: await recordChange(ctx, change, tx) };
}

/** The list shows what is missing beside the stock that it counts on, so "have it" means that there is as much more. */
async function found(
  tx: Transaction, ctx: MemberCtx, active: ListRow, item: ItemRow, food: TrackedFood, amount: number | null,
): Promise<NewChange> {
  if (amount === null) return { reason: "check", foodId: food.id, state: "have" };
  const now = new Date();
  const ofList = { madeAt: active.createdAt, meals: new Map([[food.id, await mealsOf(tx, ctx, item.mealIds)]]) };
  const known = knownGrams((await stocksForList(tx, ctx, [food], ofList, now)).get(food.id)!);
  return { reason: "check", foodId: food.id, grams: possible(sumGrams([amount, known])) };
}

function possible(grams: number | null): number {
  if (grams === null || !(grams > 0 && grams <= MAX_STOCK_GRAMS)) throw new Rejected("grams");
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
