import { and, desc, eq, gt, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { food, foodPref } from "@/db/schema/foods";
import { person } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { recipe, recipeTranslation } from "@/db/schema/recipes";
import { shoppingItem, shoppingList } from "@/db/schema/shopping";
import { addDays, todayInZurich } from "@/domain/dates";
import type { Section } from "@/domain/food";
import { isPossibleEnd, latestEnd } from "@/domain/list-days";
import { type Slot, SLOTS } from "@/domain/meal";
import { isOver } from "@/domain/planned";
import { amountToBuy } from "@/domain/shop-amount";
import type { Item } from "@/domain/shopping-merge";
import type { Stock } from "@/domain/stock";
import { type Shown, shownIn, type Titled, titled } from "@/domain/translation";
import type { Portion } from "@/domain/units";
import type { Lang, Locale } from "@/i18n/locale";
import type { MemberCtx } from "./ctx";
import { describeError, NotFoundError } from "./errors";
import { getFoods, nameFor } from "./foods";
import { idInput } from "./ids";
import { changeList, findActiveList, type ListRow } from "./list-change";
import { lockList } from "./locks";
import { settlePastMeals } from "./meal-settling";
import { translationFor } from "./recipe-translations";
import { getSections } from "./sections";
import { stocksForList } from "./stock";

/**
 * `grams` is what to buy of an open item, see `amountToBuy`, and what was booked of a settled one. Round it only
 * to show it, with `displayAmount` and `portions`. An open item of a closed list is still what is missing, in
 * whole pieces of now, as `portions` weigh now as well: the old weight would make 2.7 onions of three.
 * `plannedGrams` is in whole pieces too.
 */
export type ListItem = Omit<Item, "stockChangeId"> & {
  /**
   * Items with the same `row` are shown as one, with the meals of all, and ticked in one request. These are
   * lines with the same text, which no food could add up, and which were ticked together if they are settled.
   */
  row: string;
  /** Of `text`, if it is in another language than the page. */
  textLang?: Lang;
  /** What the units of the food weigh. Empty for an item without a food. */
  portions: Portion[];
  /**
   * What the stock says now, beside which `grams` are missing. Doubtful stock counts as nothing, and is the
   * reason why something comes back that was bought a while ago. `confirmedAt` is when somebody last checked or
   * bought it, as an ISO time. Null without a food, and on a closed list.
   */
  atHome: (Pick<Stock, "grams" | "state" | "doubtful" | "isUsed"> & { confirmedAt: string | null }) | null;
  /** Needed on top of what was already settled of the same food on this list. */
  isExtra: boolean;
  /** Who has ticked it and when, as an ISO time. `by` is a name, or null for somebody who has left the household. */
  settled: { by: string | null; at: string } | null;
  /** `grams` is not what `settled.by` has ticked, as somebody has corrected it or packages were scanned since. */
  isCorrected: boolean;
};

/** A meal that needs an item, by its recipe or food. */
export type ListMeal = Titled & { id: string; date: string; slot: Slot };

export type ListView = {
  id: string;
  /** Only to show it. Everything that is missing from today on is on the list. */
  startDate: string;
  endDate: string;
  /** There is a newer one. Nothing on it changes any more, unless somebody corrects a tick. */
  isClosed: boolean;
  /** The last day is over. An empty list then says nothing about what is missing. */
  hasEnded: boolean;
  /** The latest last day that it can get, see `latestEnd` in the domain. For any later one, it takes a new list. */
  latestEnd: string;
  /** The meals to shop for after the last day, in the order of time. None for a closed list. */
  uncovered: ListMeal[];
  /** In the order of the household's shop sections, see `getSections`, and by name within one. */
  items: ListItem[];
  /** Those named by `mealIds`, in the order of time. One that was deleted is missing. */
  meals: ListMeal[];
};

/** `counts` says how many items are in each state. Those still needed were never bought with this list. */
export type ClosedList = Pick<ListView, "id" | "startDate" | "endDate"> & { counts: Record<Item["state"], number> };

export const MAX_CLOSED_LISTS = 10;
/** Nobody sees a difference sooner, and phones ask every few seconds. */
const RENEW_AFTER_MS = 60_000;
/** Households whose list could not be calculated, and until when it is left alone. */
const postponed = new Map<string, number>();

/** A last day that a list can have, which begins at `first`. */
export const endFrom = (first?: string) => z.iso.date({ abort: true }).refine((day) => isPossibleEnd(day, todayInZurich(), first));
const newListInput = z.object({ endDate: endFrom(), carryOver: z.boolean(), replaces: idInput.nullable() });

/** The list that people shop with, or null if there has never been one. */
export async function getActiveList(ctx: MemberCtx): Promise<ListView | null> {
  await settlePastMeals(ctx);
  await renew(ctx);
  return inOneMoment(async (tx) => {
    const list = await findActiveList(tx, ctx);
    return list ? viewOf(tx, ctx, list) : null;
  });
}

/** One list of the household, for looking back at a closed one. */
export async function getList(ctx: MemberCtx, id: string): Promise<ListView> {
  const isOwn = and(eq(shoppingList.id, idInput.parse(id)), eq(shoppingList.householdId, ctx.householdId));
  return inOneMoment(async (tx) => {
    const [list] = await tx.select().from(shoppingList).where(isOwn);
    if (!list) throw new NotFoundError();
    return viewOf(tx, ctx, list);
  });
}

/** The latest closed lists, the last one first. One that nobody has used is left out. */
export async function getClosedLists(ctx: MemberCtx): Promise<ClosedList[]> {
  const { id, startDate, endDate, closedAt } = shoppingList;
  const count = (state: Item["state"]) => sql<number>`count(*) filter (where ${shoppingItem.state} = ${state})::int`;
  return db
    .select({ id, startDate, endDate, counts: { needed: count("needed"), have: count("have"), bought: count("bought") } })
    .from(shoppingList)
    .innerJoin(shoppingItem, eq(shoppingItem.listId, id))
    .where(and(eq(shoppingList.householdId, ctx.householdId), isNotNull(closedAt)))
    .groupBy(id)
    .orderBy(desc(closedAt))
    .limit(MAX_CLOSED_LISTS);
}

/** Or the items could be those of a list that has just been closed. */
const inOneMoment = <T>(read: (tx: Transaction) => Promise<T>): Promise<T> =>
  db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });

/**
 * Time alone changes the list as well: meals are over, and old stock becomes doubtful. A failure is logged
 * and the list shown as it is, as somebody may be standing in the shop with it.
 */
async function renew(ctx: MemberCtx): Promise<void> {
  if (Date.now() < (postponed.get(ctx.householdId) ?? 0)) return;
  try {
    if (!isOld(await findActiveList(db, ctx))) return;
    await db.transaction(async (tx) => {
      await lockList(tx, ctx.householdId);
      // Another phone may have asked first, while this one waited.
      if (isOld(await findActiveList(tx, ctx))) await changeList(ctx, async () => {}, tx);
    });
    postponed.delete(ctx.householdId);
  } catch (error) {
    postponed.set(ctx.householdId, Date.now() + RENEW_AFTER_MS);
    console.error("The shopping list is not up to date:", describeError(error));
  }
}

const isOld = (list: ListRow | undefined) =>
  list !== undefined && Math.abs(Date.now() - list.calculatedAt.getTime()) >= RENEW_AFTER_MS;

async function viewOf(reader: Reader, ctx: MemberCtx, list: ListRow): Promise<ListView> {
  const { id, startDate, endDate } = list;
  const isClosed = list.closedAt !== null;
  const rows = await rowsOf(reader, list);
  const meals = await mealsOf(reader, ctx, rows.flatMap(({ item }) => item.mealIds));
  const items = await itemsOf(reader, ctx, list, rows, meals);
  const uncovered = isClosed ? [] : await mealsAfter(reader, ctx, endDate);
  return {
    id, startDate, endDate, isClosed, uncovered, items, meals,
    hasEnded: endDate < todayInZurich(), latestEnd: latestEndOf(list),
  };
}

const latestEndOf = ({ createdAt, endDate }: ListRow) => latestEnd({ madeOn: todayInZurich(createdAt), endDate }, todayInZurich());

type ItemRow = { item: typeof shoppingItem.$inferSelect; by: string | null };

const rowsOf = (reader: Reader, { id }: ListRow): Promise<ItemRow[]> =>
  reader
    .select({ item: shoppingItem, by: person.name })
    .from(shoppingItem)
    .leftJoin(person, and(eq(person.id, shoppingItem.settledBy), isNull(person.removedAt)))
    .where(eq(shoppingItem.listId, id));

async function itemsOf(reader: Reader, ctx: MemberCtx, list: ListRow, rows: ItemRow[], meals: ListMeal[]): Promise<ListItem[]> {
  const now = new Date();
  const foods = await getFoods(ctx, [...new Set(rows.flatMap(({ item }) => item.foodId ?? []))], reader);
  const open = rows.map(({ item }) => item).filter(({ foodId, state }) => foodId !== null && state === "needed");
  const mealsByFood = new Map(open.map(({ foodId, mealIds }) => [foodId!, meals.filter(({ id }) => mealIds.includes(id))]));
  const stocks = list.closedAt ? new Map<string, Stock>() : await stocksForList(reader, ctx, [...foods.values()], { madeAt: list.createdAt, meals: mealsByFood }, now);
  const order = (await getSections(ctx, reader)).map(({ section }) => section);
  const shown = await linesFor(reader, ctx, rows.map(({ item }) => item));
  const settledFoods = new Set(rows.flatMap(({ item }) => (item.state === "needed" ? [] : item.foodId)));
  return rows
    .map(({ item, by }): ListItem => {
      const { id, foodId, text, grams, plannedGrams, section, state, origin, mealIds, settledAt, tickedGrams } = item;
      const food = foods.get(foodId ?? "");
      const portions = food?.portions ?? [];
      return {
        id, foodId, section, state, origin, mealIds, portions,
        ...shownText(food && text === food.storedName ? { text: food.name } : shown(item)),
        grams: state === "needed" && grams !== null ? amountToBuy(grams, portions) : grams,
        plannedGrams: plannedGrams && amountToBuy(plannedGrams, portions),
        row: foodId === null && origin === "plan" ? JSON.stringify([text, section, state, by, settledAt]) : id,
        atHome: atHomeOf(stocks.get(foodId ?? "")),
        isExtra: state === "needed" && foodId !== null && settledFoods.has(foodId),
        settled: settledAt && { by, at: settledAt.toISOString() },
        isCorrected: item.isCorrected || (tickedGrams !== null && tickedGrams !== grams),
      };
    })
    .sort(inShopOrder(order, ctx.language));
}

type StoredItem = ItemRow["item"];
const shownText = ({ text, lang }: Shown) => ({ text, ...(lang && { textLang: lang }) });

/** For what is no food yet, the line of its recipe as the reader sees it. Anything else is what somebody has typed. */
async function linesFor(reader: Reader, ctx: MemberCtx, items: StoredItem[]): Promise<(item: StoredItem) => Shown> {
  const isLine = ({ foodId, origin }: StoredItem) => foodId === null && origin === "plan";
  const mealIds = [...new Set(items.filter(isLine).flatMap(({ mealIds }) => mealIds))];
  const recipes = mealIds.length === 0 ? [] : await reader
    .select({ mealId: plannedMeal.id, title: recipe.title, steps: recipe.steps, texts: recipeTranslation.texts })
    .from(plannedMeal)
    .innerJoin(recipe, eq(recipe.id, plannedMeal.recipeId))
    .leftJoin(recipeTranslation, translationFor(ctx))
    .where(and(eq(plannedMeal.householdId, ctx.householdId), inArray(plannedMeal.id, mealIds)));
  const showOf = new Map(recipes.map(({ mealId, texts, ...written }) => [mealId, shownIn({ ...written, lines: [] }, ctx.language, texts)]));
  return (item) => {
    const shown = isLine(item) ? item.mealIds.flatMap((id) => showOf.get(id)?.(item.text) ?? []) : [];
    return shown.find(({ lang }) => !lang) ?? shown[0] ?? { text: item.text };
  };
}

function atHomeOf(stock: Stock | undefined): ListItem["atHome"] {
  if (!stock) return null;
  const { confirmedAt, ...rest } = stock;
  return { ...rest, confirmedAt: confirmedAt?.toISOString() ?? null };
}

const inShopOrder = (sections: Section[], language: Locale) => (a: ListItem, b: ListItem) =>
  sections.indexOf(a.section) - sections.indexOf(b.section) || a.text.localeCompare(b.text, language) || (a.id < b.id ? -1 : 1);

/** Those of these meals that still exist, in the order of time. */
export async function mealsOf(reader: Reader, ctx: MemberCtx, ids: string[]): Promise<ListMeal[]> {
  return ids.length === 0 ? [] : readMeals(reader, ctx, inArray(plannedMeal.id, [...new Set(ids)]));
}

/** Nobody shops for a note or a leftover, nor for a meal that is over. */
async function mealsAfter(reader: Reader, ctx: MemberCtx, date: string): Promise<ListMeal[]> {
  const isShoppedFor = and(eq(plannedMeal.status, "planned"), inArray(plannedMeal.type, ["recipe", "food"]), gt(plannedMeal.date, date));
  const now = new Date();
  return (await readMeals(reader, ctx, isShoppedFor)).filter((meal) => !isOver(meal, now));
}

/** The days from today on with a meal to shop for, to choose the last day of a list by. */
export async function getMealDays(ctx: MemberCtx): Promise<string[]> {
  const meals = await mealsAfter(db, ctx, addDays(todayInZurich(), -1));
  return [...new Set(meals.map(({ date }) => date))];
}

async function readMeals(reader: Reader, ctx: MemberCtx, isWanted: SQL | undefined): Promise<ListMeal[]> {
  const meals = await reader
    .select({
      id: plannedMeal.id,
      date: plannedMeal.date,
      slot: plannedMeal.slot,
      foodName: nameFor(ctx),
      title: recipe.title,
      steps: recipe.steps,
      texts: recipeTranslation.texts,
    })
    .from(plannedMeal)
    .leftJoin(recipe, eq(recipe.id, plannedMeal.recipeId))
    .leftJoin(recipeTranslation, translationFor(ctx))
    .leftJoin(food, eq(food.id, plannedMeal.foodId))
    .leftJoin(foodPref, and(eq(foodPref.foodId, food.id), eq(foodPref.householdId, ctx.householdId)))
    .where(and(eq(plannedMeal.householdId, ctx.householdId), isWanted));
  const views = meals.map(({ id, date, slot, foodName, title, steps, texts }): ListMeal => {
    const name = title === null ? { text: foodName } : shownIn({ title, steps: steps!, lines: [] }, ctx.language, texts)(title);
    return { id, date, slot, ...titled(name) };
  });
  return views.sort(
    (a, b) => a.date.localeCompare(b.date) || SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || (a.id < b.id ? -1 : 1),
  );
}

/**
 * Starts a new list and closes the active one, which keeps what was settled on it. With `carryOver`, manual
 * items that are still open move to the new list. Those of the plan are calculated anew either way.
 *
 * `replaces` is the active list that the person sees, or null if there is none. If somebody has started
 * another one since, or the same tap comes twice, that one stays. Returns the ID of the list that is active then.
 */
export async function createList(
  ctx: MemberCtx,
  input: { endDate: string; carryOver: boolean; replaces: string | null },
): Promise<string> {
  const { endDate, carryOver, replaces } = newListInput.parse(input);
  return changeList(ctx, async (tx) => {
    const previous = await findActiveList(tx, ctx);
    if (previous && previous.id !== replaces) return previous.id;
    if (!previous && replaces) throw new NotFoundError();
    if (previous) await tx.update(shoppingList).set({ closedAt: new Date() }).where(eq(shoppingList.id, previous.id));
    const startDate = startAfter(previous, endDate);
    const [added] = await tx
      .insert(shoppingList)
      .values({ householdId: ctx.householdId, startDate, endDate, createdAt: new Date() })
      .returning({ id: shoppingList.id });
    if (previous && carryOver) await moveOpenManualItems(tx, previous.id, added!.id);
    return added!.id;
  });
}

/** The day after the last list, so that both together read like a calendar. Today, if that is over or beyond the end. */
function startAfter(previous: ListRow | undefined, endDate: string): string {
  const today = todayInZurich();
  const next = previous ? addDays(previous.endDate, 1) : today;
  return next > today && next <= endDate ? next : today;
}

/** They keep their IDs, so a tap on a phone that still shows the old list reaches them. */
async function moveOpenManualItems(tx: Transaction, fromId: string, toId: string): Promise<void> {
  const isOpen = and(eq(shoppingItem.listId, fromId), eq(shoppingItem.origin, "manual"), eq(shoppingItem.state, "needed"));
  await tx.update(shoppingItem).set({ listId: toId }).where(isOpen);
}

/** The list cannot go on for so long, see `latestEnd`. */
export class NewListNeededError extends Error {
  constructor() {
    super("The list cannot be extended to this day");
  }
}

/** Moves the last day of the active list, not before its first. Settled and manual items stay as they are. */
export async function changeRange(ctx: MemberCtx, input: { endDate: string }): Promise<void> {
  await changeList(ctx, async (tx) => {
    const list = await findActiveList(tx, ctx);
    if (!list) throw new NotFoundError();
    const { endDate } = z.object({ endDate: endFrom(list.startDate) }).parse(input);
    if (endDate > latestEndOf(list)) throw new NewListNeededError();
    await tx.update(shoppingList).set({ endDate }).where(eq(shoppingList.id, list.id));
  });
}
