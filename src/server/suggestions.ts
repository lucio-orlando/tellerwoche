import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { plannedMeal } from "@/db/schema/plan";
import { type AtHome, atHomeOf, inShort, type Kitchen, leftAfter, type RecipeLine } from "@/domain/at-home";
import { todayInZurich } from "@/domain/dates";
import { type DayOf, fitsDay, hasBigMeals, tableOf } from "@/domain/day-fit";
import { dayTotalOf, PLANNED_DAYS, type Slot, SLOTS } from "@/domain/meal";
import { needsOf } from "@/domain/needs";
import { isOver, type PlannedLine } from "@/domain/planned";
import { WHOLE } from "@/domain/portions";
import { byWhatIsMissing, type Reason, suggest } from "@/domain/suggestions";
import type { MemberCtx } from "./ctx";
import { getFoods } from "./foods";
import { idInput } from "./ids";
import { choiceOf, likingOf, type RecipeChoice } from "./meal-choices";
import { dayWithin } from "./meal-input";
import { listPeople, type PersonView } from "./people";
import { figuresOf, linesOf, linesOfRecipe, type LoadedMeal, loadMeals } from "./planned-meals";
import { findRecipes, type RecipeSummary, type RecipeView, summaryOf } from "./recipes";
import type { Transaction } from "./session";
import { readSettled, readStock, stocksOf } from "./stock";

// Recipes seen from the side of the household: what is there, what the day still needs and what was eaten
// lately. All of it is worked out while somebody waits, and nothing is stored.

const MAX_PEOPLE = 100;

/**
 * The meal that somebody is planning. Without a `table`, everybody in the household eats one serving, as the
 * next step suggests. `shares` are those that somebody has divided by hand. `insteadOf` is the meal that gets
 * another dish.
 */
export const occasionInput = z.object({
  date: dayWithin(PLANNED_DAYS),
  slot: z.enum(SLOTS),
  table: z
    .object({
      eaters: z.array(idInput).max(MAX_PEOPLE),
      guests: z.int().min(0).max(MAX_PEOPLE),
      servingsToCook: z.number().positive().max(1000).multipleOf(0.01),
      shares: z.record(idInput, z.int().min(0).max(WHOLE)).optional(),
    })
    .optional(),
  insteadOf: idInput.optional(),
});
export type Occasion = z.input<typeof occasionInput>;

export type SuggestedRecipe = { recipe: RecipeChoice; reasons: Reason[] };

/** What stands out for a meal, the best first. Often that is nothing. */
export async function suggestFor(ctx: MemberCtx, occasion: Occasion, now = new Date()): Promise<SuggestedRecipe[]> {
  const { date, slot, table, insteadOf } = occasionInput.parse(occasion);
  // Whoever adds what they ate looks for that, and not for an idea.
  if (isOver({ date, slot }, now)) return [];
  const [people, liking] = await Promise.all([listPeople(ctx), likingOf(ctx)]);
  const eaters = people.filter(({ id }) => !table || table.eaters.includes(id));
  const { guests = 0, servingsToCook = Math.max(1, eaters.length), shares } = table ?? {};
  return readSettled(ctx, now, async (tx) => {
    const recipes = (await findRecipes(ctx, "", tx)).filter(isPlannable);
    if (recipes.length === 0) return [];
    // What is over by now lies on days up to today, and so before the day that is planned.
    const meals = await loadMeals(ctx, { to: date }, or(eq(plannedMeal.status, "planned"), eq(plannedMeal.date, date)), tx);
    const planned = meals.filter(({ row }) => row.status === "planned").flatMap(linesOf);
    const kitchen = await kitchenOf(tx, ctx, recipes, planned, { until: date, insteadOf, now });
    const others = meals.filter(({ row }) => row.date === date && row.id !== insteadOf);
    const settled = SLOTS.filter((one) => one === slot || isOver({ date, slot: one }, now));
    const seated = tableOf(eaters.map((eater) => dayOf(eater, others, settled)), { servingsToCook, guests, shares });
    const eatenOn = await daysOfRecipes(tx, ctx, date);
    const byLiking = recipes.toSorted((a, b) => (liking.get(b.id) ?? 0) - (liking.get(a.id) ?? 0));
    const candidates = byLiking.map((recipe) => ({
      id: recipe.id,
      atHome: atHomeOf(linesToCook(recipe, kitchen, servingsToCook), kitchen),
      fitsFor: fitsDay(recipe, seated),
      ...(eatenOn.get(recipe.id) ?? NEVER),
    }));
    const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
    const suggested = suggest(candidates, date).map(({ id, reasons }) => ({ recipe: byId.get(id)!, reasons }));
    const shorten = shortenerFor(suggested.map(({ recipe }) => recipe), kitchen);
    return suggested.map(({ recipe, reasons }) => ({
      recipe: choiceOf(recipe),
      reasons: reasons.map((reason) => (reason.kind === "atHome" ? { ...reason, atHome: shorten(reason.atHome) } : reason)),
    }));
  });
}

export type RecipeAtHome = RecipeSummary & { atHome: AtHome };
export type RecipesByStock = {
  recipes: RecipeAtHome[];
  /**
   * So many are not among them. Of those `withoutStock`, there is not enough of any ingredient, or nobody has
   * entered it. Those that are `unclear` have nothing that could be compared with the stock.
   */
  leftOut: { withoutServings: number; withoutStock: number; unclear: number };
};

/**
 * The recipes of which something is at home now, those that lack the least first. Everybody eats, and the other
 * meals of today get their food first.
 */
export async function recipesByStock(ctx: MemberCtx, search = "", now = new Date()): Promise<RecipesByStock> {
  const servingsToCook = (await listPeople(ctx)).length;
  return readStock(ctx, now, async (tx, planned) => {
    const found = await findRecipes(ctx, search, tx);
    const plannable = found.filter(isPlannable);
    const kitchen = await kitchenOf(tx, ctx, plannable, planned, { until: todayInZurich(now), now });
    const judged = plannable.map((recipe) => ({ recipe, atHome: atHomeOf(linesToCook(recipe, kitchen, servingsToCook), kitchen) }));
    const listed = byWhatIsMissing(judged);
    const unclear = judged.filter(({ atHome }) => !atHome.canBeKnown).length;
    const shorten = shortenerFor(listed.map(({ recipe }) => recipe), kitchen);
    return {
      recipes: listed.map(({ recipe, atHome }) => ({ ...summaryOf(recipe), atHome: shorten(atHome) })),
      leftOut: { withoutServings: found.length - plannable.length, withoutStock: judged.length - listed.length - unclear, unclear },
    };
  });
}

type PlannableRecipe = RecipeView & { servings: number };
/** Nobody knows what a serving needs otherwise. */
const isPlannable = (recipe: RecipeView): recipe is PlannableRecipe => recipe.servings !== null;

/** `planned` holds at least everything planned up to today and until that day. */
async function kitchenOf(
  tx: Transaction,
  ctx: MemberCtx,
  recipes: RecipeView[],
  planned: PlannedLine[],
  { until, insteadOf, now }: { until: string; insteadOf?: string; now: Date },
): Promise<KitchenOfHousehold> {
  const ids = recipes.flatMap(({ ingredients }) => ingredients.flatMap(({ foodId }) => foodId ?? []));
  const foods = await getFoods(ctx, [...new Set(ids)], tx);
  const stocks = await stocksOf(tx, ctx, [...foods.values()], planned, now);
  const others = planned.filter(({ mealId }) => mealId !== insteadOf);
  return { foods, left: leftAfter(stocks, needsOf(others, [], { endDate: until, now }).foods) };
}

type KitchenOfHousehold = Kitchen & { foods: Awaited<ReturnType<typeof getFoods>> };

const linesToCook = (recipe: RecipeView, { foods }: KitchenOfHousehold, servingsToCook: number): RecipeLine[] =>
  recipe.ingredients.flatMap((ingredient) =>
    linesOfRecipe({ ...recipe, ingredients: [ingredient] }, foods, servingsToCook).map((line) => ({
      ...line, isToTaste: ingredient.status === "to_taste",
    })),
  );

/** Calls foods by a short name, unless something else in these recipes would be called the same. */
function shortenerFor(recipes: RecipeView[], { foods }: KitchenOfHousehold): (atHome: AtHome) => AtHome {
  const nameOf = inShort(recipes.flatMap(({ ingredients }) => ingredients.flatMap(({ foodId }) => foods.get(foodId ?? "")?.name ?? [])));
  return (atHome) => ({ ...atHome, missing: [...new Set(atHome.missing.map(nameOf))] });
}

/**
 * What is planned for somebody besides the meal in question. Of a person with hidden goals, nothing. `settled`
 * are the meals about which nothing is open for anybody.
 */
function dayOf({ id: personId, goals }: PersonView, others: LoadedMeal[], settled: Slot[]): DayOf {
  if (!goals) return { personId, goals: null, planned: null, uncounted: 0, hasBigMeals: false };
  const meals = others.map((meal) => ({ status: meal.row.status, slot: meal.row.slot, eaters: meal.eaters, figures: figuresOf(meal) }));
  const { total, uncounted } = dayTotalOf(meals, personId);
  const eaten = meals.filter(({ status, eaters }) => status !== "skipped" && eaters.some((eater) => eater.personId === personId));
  return { personId, goals, planned: total, uncounted, hasBigMeals: hasBigMeals([...settled, ...eaten.map(({ slot }) => slot)]) };
}

const NEVER = { before: null, after: null };

/** When each recipe is or was eaten next to this day, before it and from it on. What is left of it counts as well. */
async function daysOfRecipes(tx: Transaction, ctx: MemberCtx, date: string) {
  const dish = alias(plannedMeal, "dish");
  const id = sql<string>`coalesce(${plannedMeal.recipeId}, ${dish.recipeId})`;
  const rows = await tx
    .select({
      id,
      before: sql<string | null>`(max(${plannedMeal.date}) filter (where ${plannedMeal.date} < ${date}))::text`,
      after: sql<string | null>`(min(${plannedMeal.date}) filter (where ${plannedMeal.date} >= ${date}))::text`,
    })
    .from(plannedMeal)
    .leftJoin(dish, eq(dish.id, plannedMeal.sourceMealId))
    .where(
      and(eq(plannedMeal.householdId, ctx.householdId), inArray(plannedMeal.type, ["recipe", "leftover"]), ne(plannedMeal.status, "skipped")),
    )
    .groupBy(id);
  return new Map(rows.map(({ id, before, after }) => [id, { before, after }]));
}
