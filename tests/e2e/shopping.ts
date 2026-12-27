import { addDays, mondayOf, todayInZurich } from "@/domain/dates";
import type { StockState } from "@/domain/stock";
import type { MemberCtx } from "@/server/ctx";
import { updateFoodPrefs } from "@/server/foods";
import { createList, getActiveList, type ListItem } from "@/server/shopping";
import { applyItemOp, type ItemOp } from "@/server/shopping-ops";
import { recordChange } from "@/server/stock";
import { db } from "./db";
import type { createKitchen } from "./recipes";
import { cookbook, foodNamed, planWeek } from "./swiss-week";

export const monday = addDays(mondayOf(todayInZurich()), 7);
export const sunday = addDays(monday, 6);
/** Where a new list begins. By itself, it only goes up to the Sunday of this week until Thursday, and nothing is planned there. */
export const NEW_LIST = `/einkauf/check?bis=${sunday}`;

/**
 * A planned week from next Monday on. At home are some rice, a little cheese, and potatoes and cream that
 * nobody has seen for days. Butter is bought again and again.
 */
export async function planShopping(kitchen: Awaited<ReturnType<typeof createKitchen>>) {
  const { ctx } = kitchen;
  await planWeek(kitchen, await cookbook(ctx), monday);
  await seen(ctx, "Reis", { grams: 120 }, 0);
  await seen(ctx, "Kartoffel", { grams: 600 }, 9);
  await seen(ctx, "Rahm (Durchschnitt)", { state: "have" }, 8);
  await seen(ctx, "Greyerzer", { state: "low" }, 1);
  await updateFoodPrefs(ctx, await foodNamed("Butter"), { regular: true });
}

async function seen(ctx: MemberCtx, name: string, there: { grams: number } | { state: StockState }, daysAgo: number) {
  const foodId = await foodNamed(name);
  await recordChange(ctx, { reason: "check", foodId, ...there });
  await db`update stock_change set at = at - make_interval(days => ${daysAgo}) where food_id = ${foodId}`;
}

export async function startList(ctx: MemberCtx, endDate = sunday, notes: string[] = []) {
  const active = await getActiveList(ctx);
  await createList(ctx, { endDate, carryOver: true, replaces: active?.id ?? null });
  for (const text of notes) await write(ctx, text);
}

const base = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });

export async function write(ctx: MemberCtx, text: string) {
  const list = await getActiveList(ctx);
  return applyItemOp(ctx, { ...base(), kind: "add_manual", itemId: crypto.randomUUID(), listId: list!.id, text });
}

export const itemsOf = async (ctx: MemberCtx) => (await getActiveList(ctx))!.items;

export async function itemNamed(ctx: MemberCtx, text: string): Promise<ListItem> {
  const item = (await itemsOf(ctx)).find((one) => one.text === text);
  if (!item) throw new Error(`Not on the list: ${text}`);
  return item;
}

/** As somebody else would tick it on another phone, with the amount on the list unless another one is given. */
export async function tick(ctx: MemberCtx, text: string, state: ListItem["state"] = "bought", other?: number) {
  const { id, grams: listed } = await itemNamed(ctx, text);
  const grams = other ?? listed;
  const op: ItemOp = { ...base(), kind: "set_state", itemIds: [id], state, grams: state === "needed" ? null : grams };
  return applyItemOp(ctx, op);
}

/** As somebody else would correct on another phone what is ticked there with `corrects` grams. */
export async function correct(ctx: MemberCtx, text: string, corrects: number, grams: number) {
  const { id } = (await itemsOf(ctx)).find((one) => one.text === text && one.state === "bought" && one.grams === corrects)!;
  return applyItemOp(ctx, { ...base(), kind: "set_state", itemIds: [id], state: "bought", grams, corrects });
}

export async function tickAll(ctx: MemberCtx) {
  for (const { text, state } of await itemsOf(ctx)) if (state === "needed") await tick(ctx, text);
}
