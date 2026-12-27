import { z } from "zod";
import type { Transaction } from "@/db/client";
import { SECTIONS, type Tracking } from "@/domain/food";
import type { Need } from "@/domain/needs";
import { isFresh, isGone, knownGrams, type Stock, SURE_FOR_MS } from "@/domain/stock";
import type { Portion } from "@/domain/units";
import type { Locale } from "@/i18n/locale";
import type { MemberCtx } from "./ctx";
import { ConflictError } from "./errors";
import { type FoodView, getFoods, lockFoods } from "./foods";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { readNeeds } from "./needs";
import { endFrom, type ListMeal, mealsOf } from "./shopping";
import { lockedStock, recordChange } from "./stock";

/** A food of which somebody should say how much is left, before the list is made. */
export type Question = {
  foodId: string;
  name: string;
  tracking: Tracking;
  /** For all planned meals together. Null if no meal needs it, or if nobody can say how much, see `Need`. */
  needed: number | null;
  /** What to send with the answer "enough". Null for a simply tracked food. */
  enough: number | null;
  portions: Portion[];
  /** What was there according to the stock, however long ago. Null if nothing was, or nobody has ever looked. */
  known: Pick<Stock, "grams" | "state"> | null;
  meals: ListMeal[];
};

/**
 * So many foods that a meal needs. Only those in doubt are ever left out, as they go on the list if nobody is
 * asked. Any other would be missing without a word. Those stay that may well be there, as an answer saves buying
 * them again.
 */
const MAX_QUESTIONS = 15;

const rangeInput = z.object({ endDate: endFrom() });
const answerInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("enough"), grams: z.number().positive().nullable() }),
  z.object({ kind: z.literal("some"), grams: z.number().min(0).optional() }),
  z.object({ kind: z.literal("none") }),
]);
/**
 * `grams` is for foods tracked by amount: with "enough" the amount that the person was asked about, as the
 * plan may have changed since, and with "some" what is left. A simply tracked food has none.
 */
export type Answer = z.input<typeof answerInput>;

/**
 * Regular foods that are not known to be gone, as nobody records what is eaten of them, and foods in doubt
 * that a meal needs up to the last day, see `MAX_QUESTIONS`. Those of the plan come first, and then they go by
 * shop section.
 */
export async function getQuickCheck(ctx: MemberCtx, range: { endDate: string }): Promise<Question[]> {
  const { endDate } = rangeInput.parse(range);
  return changeList(ctx, async (tx) => {
    const { needs, regularIds, stocks, now } = await readNeeds(tx, ctx, endDate);
    const isRegular = ({ food }: Need) => regularIds.includes(food.id);
    const stockOf = ({ food }: Need) => stocks.get(food.id)!;
    const isAsked = (need: Need) => {
      const stock = stockOf(need);
      if (stock.doubtful) return need.mealIds.length > 0 || isRegular(need);
      return isRegular(need) && !isGone(stock) && now.getTime() - stock.confirmedAt!.getTime() > SURE_FOR_MS;
    };
    const all = needs.foods.filter(isAsked).sort(byPlanAndSection(ctx.language));
    const ofThePlan = all.filter(({ mealIds }) => mealIds.length > 0);
    const isListedAnyway = (need: Need) => stockOf(need).doubtful;
    const room = Math.max(0, MAX_QUESTIONS - ofThePlan.filter((need) => !isListedAnyway(need)).length);
    const worthOf = (need: Need) => worthAsking(need, stockOf(need), isRegular(need));
    const doubted = ofThePlan.filter(isListedAnyway).sort((a, b) => worthOf(b) - worthOf(a));
    const leftOut = new Set(doubted.slice(room));
    const asked = all.filter((need) => !leftOut.has(need));
    const foods = await getFoods(ctx, asked.map(({ food }) => food.id), tx);
    const meals = await mealsOf(tx, ctx, asked.flatMap(({ mealIds }) => mealIds));
    return asked.map((need) => ({
      foodId: need.food.id,
      name: need.food.name,
      tracking: need.food.tracking,
      needed: need.needed || null,
      enough: need.food.tracking === "simple" ? null : need.needed || need.usualGrams,
      portions: foods.get(need.food.id)!.portions,
      known: knownOf(stockOf(need)),
      meals: meals.filter(({ id }) => need.mealIds.includes(id)),
    }));
  });
}

const knownOf = (stock: Stock): Question["known"] =>
  stock.confirmedAt === null || isGone(stock) ? null : { grams: stock.grams, state: stock.state };

/**
 * How likely an answer saves buying it. Hardly for what was never there or is gone. What the household buys every
 * week is most likely eaten, and goes on the list anyway. Cream or cheese is rather left than a salad, and rice than both.
 */
function worthAsking({ food }: Need, stock: Stock, isRegular: boolean): number {
  if (knownOf(stock) === null) return 0;
  if (!isFresh(food.section)) return 4;
  if (isRegular) return 1;
  return food.section === "milch_eier" ? 3 : 2;
}

const byPlanAndSection = (language: Locale) => (a: Need, b: Need) =>
  Number(b.mealIds.length > 0) - Number(a.mealIds.length > 0) ||
  SECTIONS.indexOf(a.food.section) - SECTIONS.indexOf(b.food.section) ||
  a.food.name.localeCompare(b.food.name, language);

const STATES = { enough: "have", some: "low", none: "out" } as const;

/** Writes to the stock what somebody has found at home. The last answer counts, so it can be changed. */
export async function answerQuickCheck(ctx: MemberCtx, foodId: string, answer: Answer): Promise<void> {
  const id = idInput.parse(foodId);
  const said = answerInput.parse(answer);
  await changeList(ctx, async (tx) => {
    const food = (await lockFoods(tx, ctx, [id])).get(id)!;
    const amount = "grams" in said ? (said.grams ?? null) : null;
    // The household tracks the food in another way since it was asked about.
    if (said.kind !== "none" && (amount === null) !== (food.tracking === "simple")) throw new ConflictError();
    await recordChange(ctx, { reason: "check", foodId: id, ...(await found(tx, ctx, food, said.kind, amount)) }, tx);
  });
}

/** "Enough" never takes away what is known to be there. */
async function found(tx: Transaction, ctx: MemberCtx, food: FoodView, kind: Answer["kind"], amount: number | null) {
  if (food.tracking === "simple") return { state: STATES[kind] };
  const known = kind === "enough" ? knownGrams(await lockedStock(tx, ctx, food, new Date())) : 0;
  return { grams: Math.max(amount ?? 0, known) };
}
