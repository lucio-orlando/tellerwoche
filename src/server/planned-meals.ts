import { and, asc, eq, gte, lte, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type Reader } from "@/db/client";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { stockChange } from "@/db/schema/stock";
import { servingsOf } from "@/domain/dividing";
import { sumGrams } from "@/domain/grams";
import { type MealFigures, type MealSnapshot, type MealStatus, type Slot, SLOTS } from "@/domain/meal";
import { scale, type Total } from "@/domain/nutrition";
import type { PlannedLine } from "@/domain/planned";
import { personTotal, WHOLE } from "@/domain/portions";
import { type Titled, titled } from "@/domain/translation";
import type { MemberCtx } from "./ctx";
import { getFoods, type WeighedFood } from "./foods";
import { getRecipes, type RecipeView } from "./recipes";

// Reads planned meals. Amounts and values are always calculated from the recipes and foods as they are
// now, and the week and the shopping list both start from the same `LoadedMeal`.

export type MealRow = typeof plannedMeal.$inferSelect;

/** Of a dish somebody eats a `share`, of a single food `grams`, and of a note neither. */
export type EaterView = { personId: string; share: number | null; grams: number | null };

/** How much of a dish is left over, and how much of that is planned already. What was skipped is not. */
type Leaving = { leftoverShare: number; leftoverTaken: number };

/** A meal that eats what is left of another one. It can lie in another week. */
type LeftoverView = { mealId: string; date: string; slot: Slot };

/** What one serving has that is left over: of what was in the pot, or until the dish is cooked, of its recipe. */
type LeftoverServing = { kcalPerServing: number | null; missing: number };

/**
 * The totals of single people are not here, but in the day, where hidden ones are left out. The title is that of the
 * recipe or the food, or the text of a note.
 */
export type MealView = Titled & {
  id: string;
  /** Send it back with a change. */
  version: number;
  date: string;
  slot: Slot;
  status: MealStatus;
  /** In the order of `WeekView.people`. */
  eaters: EaterView[];
  /** Ingredients without values: of the recipe as it is now, or for a leftover as in `LeftoverServing`. */
  missing: number;
  /** Ingredients that are only suggested. */
  uncertain: number;
  /**
   * Of a cooked meal: the energy of one serving, or of 100 g of a food, and what was missing, as everybody got
   * it. `kcal` is null if nobody knew. The rest of this view is as of now.
   */
  asEaten: { kcal: number | null; missing: number } | null;
  /** Whether food is off the stock for it. */
  usedStock: boolean;
} & (
  | (Leaving & {
      type: "recipe";
      recipeId: string;
      imageId: string | null;
      kcalPerServing: number | null;
      /** Null if somebody has taken them out since. Then nobody knows what one serving is. */
      recipeServings: number | null;
      servingsToCook: number;
      guests: number;
      /** For all guests together. */
      guestShare: number;
      sharesByHand: boolean;
      leftoverServing: LeftoverServing;
      /** Planned from this dish, by date. Another recipe changes them too. */
      leftovers: LeftoverView[];
    })
  | { type: "food"; foodId: string; kcalPer100g: number }
  | {
      type: "leftover";
      recipeId: string;
      imageId: string | null;
      kcalPerServing: number | null;
      /** `isPotKnown`: the recipe as it is now does not matter to it any more. */
      source: Leaving & { mealId: string; date: string; servingsToCook: number; isPotKnown: boolean };
    }
  | { type: "note" }
);

/** A meal with everything that its values depend on. */
export type LoadedMeal = {
  row: MealRow;
  eaters: EaterView[];
  /** What is cooked: the meal itself, or the one that a leftover is from. */
  dish: { row: MealRow; taken: number; recipe: RecipeView } | null;
  /** What is planned of a dish itself. A leftover has none. */
  leftovers: LeftoverView[];
  food: WeighedFood | null;
  foods: Map<string, WeighedFood>;
  usedStock: boolean;
};

/** One query for each kind of data, however many meals there are. */
export async function loadMeals(
  ctx: MemberCtx,
  { from, to }: { from?: string; to?: string },
  where?: SQL,
  reader: Reader = db,
): Promise<LoadedMeal[]> {
  const source = alias(plannedMeal, "source");
  const rows = await reader
    .select({
      row: plannedMeal,
      source,
      // Together with the meal, so that a change in between cannot mix two versions of it.
      eaters: sql<EaterView[]>`(
        select coalesce(json_agg(json_build_object('personId', person_id, 'share', share, 'grams', grams)), '[]')
        from ${mealShare} where meal_id = ${plannedMeal.id})`,
      taken: sql<number>`(
        select coalesce(sum(share), 0)::int from ${mealShare} join ${plannedMeal} as leftover on leftover.id = meal_id
        where leftover.source_meal_id = coalesce(${plannedMeal.sourceMealId}, ${plannedMeal.id}) and leftover.status <> 'skipped')`,
      leftovers: sql<LeftoverView[]>`(
        select coalesce(json_agg(json_build_object('mealId', id, 'date', date, 'slot', slot) order by date, created_at, id), '[]')
        from ${plannedMeal} as leftover where leftover.source_meal_id = ${plannedMeal.id})`,
      usedStock: sql<boolean>`exists (
        select from ${stockChange} where meal_id = ${plannedMeal.id} and voided_at is null and grams <> 0)`,
    })
    .from(plannedMeal)
    .leftJoin(source, eq(source.id, plannedMeal.sourceMealId))
    .where(
      and(
        eq(plannedMeal.householdId, ctx.householdId),
        from ? gte(plannedMeal.date, from) : undefined,
        to ? lte(plannedMeal.date, to) : undefined,
        where,
      ),
    )
    .orderBy(asc(plannedMeal.date), asc(plannedMeal.createdAt), asc(plannedMeal.id));
  const recipes = await getRecipes(ctx, unique(rows.map(({ row, source }) => (source ?? row).recipeId)), reader);
  const ingredients = [...recipes.values()].flatMap((found) => found.ingredients);
  const foodIds = unique([...rows.map(({ row }) => row.foodId), ...ingredients.map(({ foodId }) => foodId)]);
  const foods = await getFoods(ctx, foodIds, reader);
  return rows
    .map(({ row, source, eaters, taken, leftovers, usedStock }) => {
      const cooked = source ?? row;
      const found = recipes.get(cooked.recipeId ?? "");
      return {
        row, eaters, leftovers, foods, usedStock,
        food: foods.get(row.foodId ?? "") ?? null,
        dish: found ? { row: cooked, taken, recipe: found } : null,
      };
    })
    .sort((a, b) => (a.row.date === b.row.date ? SLOTS.indexOf(a.row.slot) - SLOTS.indexOf(b.row.slot) : 0));
}

const unique = (ids: (string | null)[]) => [...new Set(ids.filter((id) => id !== null))];

/** What everybody gets. Without an entry, nobody knows. */
export function figuresOf({ row, eaters, dish, food }: LoadedMeal): MealFigures {
  if (row.snapshot) {
    const { pot: _ofNobody, ...figures } = row.snapshot;
    return figures;
  }
  const pot = row.type === "leftover" ? potOf(dish) : undefined;
  const totalOf = ({ share, grams }: EaterView): Total | null => {
    if (food) return scale({ macros: food.per100g, missing: 0 }, grams! / 100);
    if (pot) return scale(pot, share! / WHOLE);
    if (!dish?.recipe.servings) return null;
    return personTotal(dish.recipe.total, dish.recipe.servings, dish.row.servingsToCook!, share!);
  };
  return Object.fromEntries(
    eaters.flatMap((eater) => {
      const total = totalOf(eater);
      return total ? [[eater.personId, total]] : [];
    }),
  );
}

/** What was in the pot of a dish that is cooked. */
const potOf = (dish: LoadedMeal["dish"]): Total | undefined => dish?.row.snapshot?.pot;

/** What to store of a meal that is cooked now, or anew. */
export function snapshotOf(meal: LoadedMeal): MealSnapshot {
  const figures = figuresOf({ ...meal, row: { ...meal.row, snapshot: null } });
  const { row, dish } = meal;
  if (row.type !== "recipe" || !dish?.recipe.servings) return figures;
  return { ...figures, pot: scale(dish.recipe.total, row.servingsToCook! / dish.recipe.servings) };
}

/** What a meal takes from the kitchen. Tap water is no part of it, as nobody buys it or looks whether there is any. */
export function linesOf({ row, eaters, dish, food, foods }: LoadedMeal): PlannedLine[] {
  const meal = { mealId: row.id, date: row.date, slot: row.slot };
  if (food?.isTapWater) return [];
  if (food) return [{ ...meal, food: listed(food), text: food.name, grams: sumGrams(eaters.map(({ grams }) => grams!)) }];
  if (!dish || row.type === "leftover") return [];
  return linesOfRecipe(dish.recipe, foods, row.servingsToCook!).map((line) => ({ ...meal, ...line }));
}

/** What a recipe needs for so many servings, whether it is planned or not. Again without tap water. */
export function linesOfRecipe(
  { servings, ingredients }: Pick<RecipeView, "servings" | "ingredients">,
  foods: ReadonlyMap<string, WeighedFood>,
  servingsToCook: number,
): Pick<PlannedLine, "food" | "text" | "grams">[] {
  return ingredients
    .filter(({ status, foodId }) => status !== "ignored" && !foods.get(foodId ?? "")?.isTapWater)
    .map(({ status, foodId, originalLine, grams }) => {
      // Nobody has said yet what an unresolved line is.
      const known = status === "unresolved" ? undefined : foods.get(foodId ?? "");
      const isWeighed = status === "ok" && grams !== null && servings !== null;
      return {
        food: known ? listed(known) : null,
        text: originalLine,
        grams: isWeighed ? (grams * servingsToCook) / servings : null,
      };
    });
}

const listed = ({ id, name, section, tracking }: WeighedFood) => ({ id, name, section, tracking });

/** Tells nothing about single people: every serving has the same, and everybody's part lacks the same lines. */
function asEatenOf({ row: { snapshot }, eaters, dish }: LoadedMeal): MealView["asEaten"] {
  if (!snapshot) return null;
  const unitsOf = ({ share, grams }: EaterView) => (grams ?? 0) / 100 || (servingsOf(share ?? 0, dish?.row.servingsToCook ?? 0));
  // The largest part is the least affected by rounding.
  const [most] = eaters.toSorted((a, b) => unitsOf(b) - unitsOf(a));
  if (!most || unitsOf(most) === 0) return null;
  const eaten = snapshot[most.personId];
  return { kcal: eaten ? eaten.macros.kcal / unitsOf(most) : null, missing: eaten?.missing ?? 0 };
}

export function viewOf(meal: LoadedMeal): MealView {
  const { row, eaters, dish, food, leftovers, usedStock } = meal;
  const { id, version, date, slot, status } = row;
  const base = {
    id, version, date, slot, status, eaters, usedStock,
    ...(dish ? titled(dish.recipe.shown.title) : { title: food?.name ?? row.note ?? "" }),
    missing: dish?.recipe.total.missing ?? 0,
    uncertain: dish?.recipe.uncertain ?? 0,
    asEaten: asEatenOf(meal),
  };
  if (!dish) {
    return food
      ? { ...base, type: "food", foodId: food.id, kcalPer100g: food.per100g.kcal }
      : { ...base, type: "note" };
  }
  const { id: recipeId, imageId, servings: recipeServings, perServing } = dish.recipe;
  const kcalPerServing = perServing?.macros.kcal ?? null;
  const pot = potOf(dish);
  const leftoverServing: LeftoverServing = pot
    ? { kcalPerServing: pot.macros.kcal / dish.row.servingsToCook!, missing: pot.missing }
    : { kcalPerServing, missing: dish.recipe.total.missing };
  const leaving = { leftoverShare: dish.row.leftoverShare!, leftoverTaken: dish.taken };
  if (row.type === "leftover") {
    const { id: mealId, date, servingsToCook } = dish.row;
    const source = { mealId, date, servingsToCook: servingsToCook!, isPotKnown: pot !== undefined, ...leaving };
    return { ...base, type: "leftover", recipeId, imageId, ...leftoverServing, source };
  }
  return {
    ...base, ...leaving, leftovers, type: "recipe", recipeId, imageId, kcalPerServing, recipeServings, leftoverServing,
    servingsToCook: row.servingsToCook!, guests: row.guests!, guestShare: row.guestShare!, sharesByHand: row.sharesByHand!,
  };
}
