import { z } from "zod";
import { type Quantity, UNITS } from "@/domain/units";
import { cut, textLines } from "../import/html";
import { INGREDIENTS, MAX_TITLE, STEPS } from "../import/json-ld";
import type { IngredientLine, ReadRecipe, SplitLine } from "./provider";

// The API guarantees these forms, but no lengths and no ranges of numbers. What a person will see
// is therefore corrected below. Free text never comes last in a list's items, or lists may end early.
const parts = {
  quantity: z.object({ min: z.number(), max: z.number() }).nullable(),
  unit: z.enum(UNITS).nullable(),
  foodName: z.string().nullable(),
  note: z.string().nullable(),
  kind: z.enum(["food", "to_taste", "not_food"]),
};

export const linesAnswer = z.object({ lines: z.array(z.object({ index: z.number(), ...parts })) });

export const recipeAnswer = z.object({
  recipe: z
    .object({
      title: z.string(),
      servings: z.number().nullable(),
      ingredients: z.array(z.object({ line: z.string(), ...parts })),
      steps: z.array(z.string()),
    })
    .nullable(),
});

type Parts = Omit<SplitLine, "index">;

const MAX_AMOUNT = 100_000;
const MAX_SERVINGS = 999;
/** A longer one is no name of a food. */
const MAX_NAME = 100;
const MAX_NOTE = 200;

/** Matches by index alone, so that a line that is missing or given twice never shifts the others. */
export function toSplitLines(asked: IngredientLine[], { lines }: z.infer<typeof linesAnswer>): SplitLine[] {
  return asked.map(({ index }) => {
    const [answer, ...others] = lines.filter((line) => line.index === index);
    return answer && others.length === 0 ? split(index, answer) : unsplit(index);
  });
}

export const unsplit = (index: number): SplitLine => ({
  index,
  quantity: null,
  unit: null,
  foodName: null,
  note: null,
  kind: "food",
});

/** Null without a title or ingredients, like a page's structured data. */
export function toRecipe({ recipe }: z.infer<typeof recipeAnswer>): ReadRecipe | null {
  if (!recipe) return null;
  const title = tidy(recipe.title, MAX_TITLE);
  const ingredients = recipe.ingredients
    .slice(0, INGREDIENTS.lines)
    .map((ingredient) => ({ ...ingredient, line: tidy(ingredient.line, INGREDIENTS.length) }))
    .filter(({ line }) => line);
  if (!title || ingredients.length === 0) return null;
  const { servings, steps } = recipe;
  return {
    recipe: {
      title,
      servings: servings !== null && isBetween(1, servings, MAX_SERVINGS) && Number.isInteger(servings) ? servings : null,
      ingredientLines: ingredients.map(({ line }) => line),
      steps: steps.slice(0, STEPS.lines).map((step) => tidy(step, STEPS.length)).filter(Boolean),
      imageUrl: null,
    },
    lines: ingredients.map((ingredient, index) => split(index, ingredient)),
  };
}

function split(index: number, { quantity, unit, foodName, note, kind }: Parts): SplitLine {
  const name = tidy(foodName ?? "", MAX_NAME + 1).replaceAll("ß", "ss");
  return {
    index,
    quantity: quantity && toQuantity(quantity),
    unit,
    foodName: name.length <= MAX_NAME ? name || null : null,
    note: tidy(note ?? "", MAX_NOTE) || null,
    kind,
  };
}

function toQuantity({ min, max }: NonNullable<Quantity>): Quantity {
  const [low, high] = [Math.min(min, max), Math.max(min, max)];
  return low > 0 && high <= MAX_AMOUNT ? { min: low, max: high } : null;
}

const isBetween = (min: number, value: number, max: number) => value >= min && value <= max;

/** Plain text in one line. The model may repeat whatever a page contains. */
const tidy = (text: string, max: number) => cut(textLines(text).join(" "), max);
