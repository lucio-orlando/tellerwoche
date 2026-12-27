import { and, eq, isNull } from "drizzle-orm";
import { db, type Reader, type Transaction } from "@/db/client";
import { shoppingList } from "@/db/schema/shopping";
import type { MemberCtx } from "./ctx";
import { lockList } from "./locks";

export type ListRow = typeof shoppingList.$inferSelect;

export async function findActiveList(reader: Reader, ctx: MemberCtx): Promise<ListRow | undefined> {
  const isActive = and(eq(shoppingList.householdId, ctx.householdId), isNull(shoppingList.closedAt));
  const [found] = await reader.select().from(shoppingList).where(isActive);
  return found;
}

/**
 * Whatever is written down is for the whole household. The texts of the list would change with every person who opens it
 * otherwise.
 */
const inStoredLanguage = (ctx: MemberCtx): MemberCtx => ({ ...ctx, language: "de-CH" });

const changing = new WeakSet<Transaction>();

/**
 * Runs a change of anything that the shopping list depends on, and then brings the active list in line with
 * it. Both happen or neither. Without an active list, this costs two short queries.
 *
 * With `outer`, it is part of that transaction, which must not have locked any meal or food yet. Changes
 * inside of each other calculate the list once, at the end of the outermost.
 */
export async function changeList<T>(
  ctx: MemberCtx,
  change: (tx: Transaction) => Promise<T>,
  outer?: Transaction,
): Promise<T> {
  if (!outer) return db.transaction((tx) => changeList(ctx, change, tx));
  if (changing.has(outer)) return change(outer);
  changing.add(outer);
  await lockList(outer, ctx.householdId);
  const result = await change(outer).finally(() => changing.delete(outer));
  // Only now, as the change can be a new list.
  const list = await findActiveList(outer, ctx);
  if (list) {
    // It reads meals, recipes, foods and stock, whose files all import this one.
    const { recalculate } = await import("./list-calculation");
    await recalculate(outer, inStoredLanguage(ctx), list);
  }
  return result;
}
