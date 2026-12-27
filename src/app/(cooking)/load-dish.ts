import type { WrittenLine } from "@/domain/cooking";
import { dateOf, isStillToday, mondayOf, todayInZurich } from "@/domain/dates";
import { isSameAmount, readLine } from "@/domain/ingredient-line";
import type { MealStatus } from "@/domain/meal";
import { mentionsAmounts } from "@/domain/step-amounts";
import { linesOfStep } from "@/domain/step-lines";
import { type Shown, type Titled, titled } from "@/domain/translation";
import { type PieceNames, pieceNames, saysMore } from "@/domain/wording";
import type { I18n } from "@/i18n/client";
import { fill, formatDate } from "@/i18n/format";
import type { Lang } from "@/i18n/locale";
import type { MemberCtx } from "@/server/ctx";
import { NotFoundError } from "@/server/errors";
import { idInput } from "@/server/ids";
import { findMeal } from "@/server/meal-choices";
import { listEveryone } from "@/server/people";
import { getRecipe, type IngredientView, inOriginal, type RecipeView } from "@/server/recipes";
import { nameOf, whenText } from "../(app)/plan/texts";

// What the browser gets for cooking: no values and no goals, only what everybody sees in the week.

export type DishLine = WrittenLine & Shown & {
  id: string;
  food: string | null;
  /** Of `food`, if it is in another language than the page. */
  foodLang?: Lang;
  pieces: PieceNames;
  /** Whether the wording tells more than amount and food do. */
  saysMore: boolean;
};
export type DishStep = Shown & {
  /** Whether the text names amounts, which nobody converts. */
  hasAmounts: boolean;
  /** The IDs of the ingredients that it names, as far as the app can tell. */
  needs: string[];
};
export type Dish = Titled & {
  recipeId: string;
  /** All amounts are for this many. Null if the recipe does not say. */
  servings: number | null;
  lines: DishLine[];
  steps: DishStep[];
  /** The same as the recipe has it, if this is a translation. */
  original?: Dish;
};
export type MealToCook = {
  id: string;
  version: number;
  status: MealStatus;
  date: string;
  /** When the page was made. In the dark, only the colour of today is bright. */
  today: string;
  /** Such as "Mittwoch, Abendessen", with the date for a day of another week. */
  when: string;
  /** Such as "Mittwoch, 6. Januar", unless it is planned for today. Until four at night, yesterday counts as well. */
  otherDay: string | null;
  servings: number;
  /** Shares are basis points of the dish. */
  eaters: { id: string; name: string; share: number }[];
  guests: number;
  /** For all guests together. */
  guestShare: number;
  leftoverShare: number;
};

/** The title of the page, such as "Rote-Linsen-Dal kochen". */
export const titleOf = (dish: Dish | null | undefined, { t }: I18n) => (dish ? fill(t.cooking.of, { title: dish.title }) : t.cooking.title);

/** Null if the household has no such recipe. */
export async function loadDish(ctx: MemberCtx, recipeId: string): Promise<Dish | null> {
  const id = idInput.safeParse(recipeId);
  if (!id.success) return null;
  try {
    const recipe = await getRecipe(ctx, id.data);
    const dish = dishOf(recipe);
    return recipe.shown.isTranslated ? { ...dish, original: dishOf(inOriginal(recipe, ctx.language)) } : dish;
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/** The app only reads the original: what a line or a step says must not depend on its translation. */
function dishOf({ id, shown, servings, ingredients, steps }: RecipeView): Dish {
  const lines = ingredients.map(lineOf);
  // A food that nobody has confirmed is only called what the line calls it, so its other name means nothing.
  const written = ingredients.map(({ id, originalLine: text, foodName, storedFoodName }, i) => ({
    id, text, food: lines[i]!.food === foodName ? storedFoodName : null,
  }));
  return {
    recipeId: id, ...titled(shown.title), servings, lines,
    steps: steps.map((text, i) => {
      const step = shown.steps[i]!;
      // Two languages find more than one does.
      const needs = new Set([...linesOfStep(text, written), ...linesOfStep(step.text, lines)]);
      return { ...step, hasAmounts: mentionsAmounts(text), needs: [...needs] };
    }),
  };
}

/** Null if the household has no such meal, or one that nobody cooks, such as a note or a leftover. */
export async function loadMealToCook(ctx: MemberCtx, mealId: string, i18n: I18n): Promise<{ meal: MealToCook; dish: Dish } | null> {
  if (!idInput.safeParse(mealId).success) return null;
  const meal = await findMeal(ctx, mealId);
  if (meal?.type !== "recipe") return null;
  const [dish, everyone] = await Promise.all([loadDish(ctx, meal.recipeId), listEveryone(ctx)]);
  if (!dish) return null;
  const { id, version, status, date, servingsToCook: servings, guests, guestShare, leftoverShare } = meal;
  const today = todayInZurich();
  const shares = new Map(meal.eaters.map(({ personId, share }) => [personId, share ?? 0]));
  const eaters = everyone.flatMap((person) => {
    const share = shares.get(person.id);
    return share === undefined ? [] : [{ id: person.id, name: nameOf(person, i18n), share }];
  });
  return {
    dish,
    meal: {
      id, version, status, date, today, servings, eaters, guests, guestShare, leftoverShare,
      when: whenText(meal, i18n, mondayOf(today)),
      otherDay: isStillToday(date) ? null : formatDate(dateOf(date), i18n.locale, { weekday: "long", day: "numeric", month: "long" }),
    },
  };
}

function lineOf({ id, originalLine, shownLine, foodName, quantity, unit, grams, status, uncertain }: IngredientView): DishLine {
  const read = readLine(originalLine);
  const { text, lang } = shownLine;
  const written = { quantity: read.quantity, unit: read.unit };
  const isConfirmed = status === "ok" && !uncertain && quantity !== null;
  const hasAmount = read.hasAmount && !read.isNoFood;
  const base = (food: string | null) => ({
    id, ...shownLine, hasAmount, food, pieces: pieceNames(text, isConfirmed ? foodName : null), saysMore: food === null || saysMore(text, food),
  });
  if (isConfirmed) return { ...base(foodName), amount: { quantity, unit, grams }, isAsWritten: isSameAmount(written, { quantity, unit }) };
  // Often only the food is not certain. Then the amount counts all the same, with the food as the recipe calls it.
  // Further on in the line, it can be one of something else: "Saft von 1 Zitrone".
  const isClear = hasAmount && startsWithAmount(originalLine) && read.isClear && (!quantity || isSameAmount(written, { quantity, unit }));
  if (!isClear || !read.quantity) return { ...base(foodName), amount: null, isAsWritten: false };
  const { name } = text === originalLine ? read : readLine(text);
  return { ...base(name || foodName), ...(name && lang && { foodLang: lang }), amount: { quantity: read.quantity, unit: read.unit, grams: null }, isAsWritten: true };
}

const ABOUT = /^(?:ca|circa|etwa|about|approx|aprox)(?:\. ?| )/i;

/** Whether the first word alone, such as "200", "2-3", "zwei" or "Prise", is already an amount of something. */
function startsWithAmount(line: string): boolean {
  const [first] = line.trim().replace(ABOUT, "").split(/\s/, 1);
  return readLine(`${first} Ei`).hasAmount;
}
