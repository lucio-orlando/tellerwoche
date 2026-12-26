import { and, asc, eq, isNull, ne } from "drizzle-orm";
import { expect } from "vitest";
import { db } from "@/db/client";
import { foodPref } from "@/db/schema/foods";
import { plannedMeal } from "@/db/schema/plan";
import { product, productScan } from "@/db/schema/products";
import { recipeIngredient } from "@/db/schema/recipes";
import { shoppingItem, shoppingList } from "@/db/schema/shopping";
import { isNoticeable } from "@/domain/grams";
import { needsOf, wantedItems } from "@/domain/needs";
import { amountToBuy } from "@/domain/shop-amount";
import { type Item, mergeItems } from "@/domain/shopping-merge";
import { isOver, neededAt, type PlannedLine, usedAt } from "@/domain/planned";
import type { ForList } from "@/domain/stock";
import type { MemberCtx } from "@/server/ctx";
import { getFoods, getPortions } from "@/server/foods";
import { getPlannedLines } from "@/server/plan";
import { createList, getActiveList } from "@/server/shopping";
import { applyItemOp, type ItemOp } from "@/server/shopping-ops";
import { stocksOf } from "@/server/stock";

export const activeList = async (ctx: MemberCtx) =>
  (await db.select().from(shoppingList).where(and(eq(shoppingList.householdId, ctx.householdId), isNull(shoppingList.closedAt))))[0];

/** As the screen does it: in place of the list that is active now. */
export const newList = async (ctx: MemberCtx, endDate: string, carryOver = true) =>
  createList(ctx, { endDate, carryOver, replaces: (await activeList(ctx))?.id ?? null });

/** As stored, without the look at the clock that `getActiveList` takes first. */
export const itemsOn = (listId: string) =>
  db.select().from(shoppingItem).where(eq(shoppingItem.listId, listId)).orderBy(asc(shoppingItem.text), asc(shoppingItem.id));

export const openOf = (items: Item[]) => items.filter(({ state, origin }) => state === "needed" && origin === "plan");

const base = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });
/** The answer in one word, with the reason: "applied" or "rejected: gone". */
const apply = async (ctx: MemberCtx, op: ItemOp) => {
  const answer = await applyItemOp(ctx, op);
  return answer.result === "rejected" ? `rejected: ${answer.reason}` : answer.result;
};
const gramsShown = async (ctx: MemberCtx, id: string) => {
  const [item] = await db.select().from(shoppingItem).where(and(eq(shoppingItem.householdId, ctx.householdId), eq(shoppingItem.id, id)));
  if (item?.state !== "needed" || item.foodId === null || item.grams === null) return item?.grams ?? null;
  return amountToBuy(item.grams, await getPortions(ctx, item.foodId));
};
/** Without `grams`, it is what a screen shows that is up to date, and nobody has said it. `corrects` is the amount that is booked. */
export const setItem = async (
  ctx: MemberCtx,
  item: string | string[],
  state: Item["state"],
  { grams, isAssumed = grams === undefined, ...ids }: { grams?: number | null; isAssumed?: boolean; opId?: string; corrects?: number } = {},
) => {
  const itemIds = [item].flat();
  const amount = grams === undefined ? await gramsShown(ctx, itemIds[0]!) : grams;
  return apply(ctx, { ...base(), ...ids, kind: "set_state", itemIds, state, grams: amount, isAssumed });
};
export const addItem = (ctx: MemberCtx, listId: string, text: string, ids: { itemId?: string; opId?: string } = {}) =>
  apply(ctx, { ...base(), itemId: crypto.randomUUID(), ...ids, kind: "add_manual", listId, text });
export const removeItem = (ctx: MemberCtx, itemId: string, opId?: string) =>
  apply(ctx, { ...base(), ...(opId && { opId }), kind: "remove_manual", itemId });

export async function shown(ctx: MemberCtx) {
  const list = await getActiveList(ctx);
  if (!list) throw new Error("There is no list");
  return list;
}

type Shown = Pick<Item, "text" | "grams" | "state">;
/** What a person reads: "Reis 300", with the state unless it is needed. */
export const read = (items: Shown[]) =>
  items.map(({ text, grams, state }) => [text, grams, state === "needed" ? null : state].filter((part) => part !== null).join(" "));
export const readList = async (ctx: MemberCtx) => read((await shown(ctx)).items);

/** When a meal has last used each food, from all meals that are cooked, or over and not settled yet. */
async function lastUsesOf(ctx: MemberCtx, planned: PlannedLine[], now: Date): Promise<Map<string, Date>> {
  const cooked = await db.select().from(plannedMeal).where(and(eq(plannedMeal.householdId, ctx.householdId), eq(plannedMeal.status, "cooked")));
  const lines = (await db.select().from(recipeIngredient)).filter(({ status }) => status !== "ignored" && status !== "unresolved");
  const uses = [
    ...cooked.flatMap((meal) =>
      [meal.foodId, ...lines.filter(({ recipeId }) => recipeId === meal.recipeId).map(({ foodId }) => foodId)].map((id) => ({ id, at: usedAt(meal, meal.cookedAt!) })),
    ),
    ...planned.filter((line) => isOver(line, now)).map((line) => ({ id: line.food?.id, at: usedAt(line, now) })),
  ];
  const last = new Map<string, Date>();
  for (const { id, at } of uses.toSorted((a, b) => a.at.getTime() - b.at.getTime())) if (id) last.set(id, at);
  return last;
}

/** The open items of the plan, from all plans, settings and changes there are, without looking at the open items. */
async function fromNothing(ctx: MemberCtx, list: { endDate: string; createdAt: Date }) {
  const now = new Date();
  const planned = await getPlannedLines(ctx, {});
  const prefs = await db.select().from(foodPref).where(and(eq(foodPref.householdId, ctx.householdId), eq(foodPref.regular, true)));
  const foods = await getFoods(ctx, prefs.map(({ foodId }) => foodId));
  const packages = await db.select().from(productScan).where(eq(productScan.householdId, ctx.householdId)).orderBy(asc(productScan.seq));
  const products = await db.select().from(product);
  const scans = packages.filter(({ takenBackAt }) => !takenBackAt).flatMap(({ productId, foodId }) => {
    const grams = products.find((one) => one.id === productId && one.foodId === foodId)?.packageGrams;
    return grams ? [{ foodId, grams }] : [];
  });
  const regular = [...foods.values()].map(({ id, name, section, tracking, portions }) => {
    const weights = ["packung", "stueck"].map((unit) => portions.find((portion) => portion.unit === unit)?.grams);
    const usual = [scans.findLast(({ foodId }) => foodId === id)?.grams, ...weights, 500].find(Boolean)!;
    return { id, name, section, tracking, usualGrams: tracking === "simple" ? null : usual };
  });
  const needs = needsOf(planned, regular, { endDate: list.endDate, now });
  const uses = await lastUsesOf(ctx, planned, now);
  const forLists = needs.foods.map(({ food, mealIds }): [string, ForList] => [
    food.id,
    { neededAt: neededAt(planned.filter(({ mealId }) => mealIds.includes(mealId)), now), usedAt: uses.get(food.id) ?? null, madeAt: list.createdAt },
  ]);
  const stocks = await stocksOf(db, ctx, needs.foods.map(({ food }) => food), planned, now, new Map(forLists));
  const portions = new Map([...(await getFoods(ctx, needs.foods.map(({ food }) => food.id))).values()].map((food) => [food.id, food.portions]));
  const settled = await db.select().from(shoppingItem).where(and(eq(shoppingItem.householdId, ctx.householdId), ne(shoppingItem.state, "needed")));
  return mergeItems([], wantedItems(needs, stocks, portions), settled).create;
}

const known = ({ foodId, text, section, mealIds }: Pick<Item, "foodId" | "text" | "section" | "mealIds">) =>
  JSON.stringify({ foodId, text, section, mealIds: mealIds.toSorted() });

/** Checks the stored list against one that is calculated from nothing. */
export async function expectRight(ctx: MemberCtx, context = "") {
  const list = (await activeList(ctx))!;
  const open = openOf(await itemsOn(list.id));
  const wanted = await fromNothing(ctx, list);
  expect(open.map(known).sort(), context).toEqual(wanted.map(known).sort());
  for (const want of wanted.filter(({ foodId }) => foodId !== null)) {
    const { grams } = open.find(({ foodId }) => foodId === want.foodId)!;
    const isSame = grams === null || want.grams === null ? grams === want.grams : !isNoticeable(grams - want.grams, want.grams);
    expect(isSame, `${context}: ${want.text} ${grams} for ${want.grams}`).toBe(true);
  }
}
