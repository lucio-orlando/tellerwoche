import { and, arrayOverlaps, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { Transaction } from "@/db/client";
import { shoppingItem, shoppingList } from "@/db/schema/shopping";
import { type Needs, wantedItems } from "@/domain/needs";
import { type Item, mergeItems } from "@/domain/shopping-merge";
import type { MemberCtx } from "./ctx";
import { getFoods } from "./foods";
import type { ListRow } from "./list-change";
import { readNeeds } from "./needs";

/** Brings the open items of the active list in line with the plan and the stock. Only `changeList` calls it. */
export async function recalculate(tx: Transaction, ctx: MemberCtx, list: ListRow): Promise<void> {
  const { needs, stocks, now } = await readNeeds(tx, ctx, list.endDate, list.createdAt);
  const foods = await getFoods(ctx, needs.foods.map(({ food }) => food.id), tx);
  const portions = new Map([...foods.values()].map((food) => [food.id, food.portions]));
  const items = await tx.select().from(shoppingItem).where(eq(shoppingItem.listId, list.id));
  const settledEarlier = await settledLines(tx, ctx, list, needs);
  // Whatever is written down is for the whole household. It would change with the language of whoever opens the list.
  const wanted = wantedItems(needs, stocks, portions).map((item) => ({ ...item, text: foods.get(item.foodId!)?.storedName ?? item.text }));
  const { create, update, remove } = mergeItems(items, wanted, settledEarlier);
  const isOwn = eq(shoppingItem.householdId, ctx.householdId);
  if (remove.length > 0) await tx.delete(shoppingItem).where(and(isOwn, inArray(shoppingItem.id, remove)));
  if (create.length + update.length > 0) {
    await tx
      .insert(shoppingItem)
      .values([...update, ...create].map((item) => ({ householdId: ctx.householdId, listId: list.id, ...item })))
      .onConflictDoUpdate({
        target: [shoppingItem.householdId, shoppingItem.id],
        set: {
          text: sql`excluded.text`, grams: sql`excluded.grams`, plannedGrams: sql`excluded.planned_grams`,
          section: sql`excluded.section`, mealIds: sql`excluded.meal_ids`,
        },
      });
  }
  await tx.update(shoppingList).set({ calculatedAt: now }).where(eq(shoppingList.id, list.id));
}

/** What earlier lists have settled of the lines that no stock remembers. */
async function settledLines(tx: Transaction, ctx: MemberCtx, list: ListRow, { lines }: Needs): Promise<Item[]> {
  const mealIds = [...new Set(lines.flatMap((line) => line.mealIds))];
  if (mealIds.length === 0) return [];
  return tx
    .select()
    .from(shoppingItem)
    .where(
      and(
        eq(shoppingItem.householdId, ctx.householdId),
        isNull(shoppingItem.foodId),
        // Written out, so that the index of these lines is used.
        sql`${shoppingItem.origin} = 'plan' and ${shoppingItem.state} <> 'needed'`,
        ne(shoppingItem.listId, list.id),
        arrayOverlaps(shoppingItem.mealIds, mealIds),
      ),
    );
}
