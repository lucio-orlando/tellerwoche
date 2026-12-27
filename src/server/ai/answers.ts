import { z } from "zod";
import { MAX_AMOUNT } from "@/domain/ingredient-line";
import type { Dictionary } from "@/domain/translation";
import { type Quantity, UNITS } from "@/domain/units";
import { langOf, type Locale } from "@/i18n/locale";
import { cut, textLines } from "../import/html";
import { INGREDIENTS, MAX_TITLE, STEPS } from "../import/json-ld";
import type { IngredientLine, ReadRecipe, SplitLine } from "./provider";

// What the model is asked for. Free text never comes last in a list's items, or lists may end early.
const parts = {
  quantity: z.object({ min: z.number(), max: z.number() }).nullable(),
  unit: z.enum(UNITS).nullable(),
  foodName: z.string().nullable(),
  note: z.string().nullable(),
  kind: z.enum(["food", "to_taste", "not_food"]),
};

export const linesForm = z.object({ lines: z.array(z.object({ index: z.number(), ...parts })) });

export const recipeForm = z.object({
  recipe: z
    .object({
      title: z.string(),
      servings: z.number().nullable(),
      ingredients: z.array(z.object({ line: z.string(), ...parts })),
      steps: z.array(z.string()),
    })
    .nullable(),
});

/** Only with the languages that somebody pays for. */
export const translationForm = (languages: Locale[]) =>
  z.object({
    texts: z.array(z.object({ ...Object.fromEntries(languages.map((language) => [langOf(language), z.string()])), index: z.number() })),
  });

// How the answer is read. It is paid for, so one odd value costs no more than its own line. The API also
// promises no lengths and no ranges of numbers, which are corrected below.
const lowerCase = (value: unknown) => (typeof value === "string" ? value.toLowerCase() : value);
const readParts = z.object({
  ...parts,
  unit: z.preprocess(lowerCase, parts.unit),
  kind: z.preprocess(lowerCase, parts.kind),
});

export const linesAnswer = z.object({ lines: z.array(z.looseObject({ index: z.number() }).nullable().catch(null)) });

export const recipeAnswer = z.object({
  recipe: z
    .object({
      title: z.string(),
      servings: z.number().nullable().catch(null),
      ingredients: z.array(z.looseObject({ line: z.string() }).catch({ line: "" })),
      steps: z.array(z.string().catch("")),
    })
    .nullable(),
});

export const translationAnswer = z.object({ texts: z.array(z.looseObject({ index: z.number() }).nullable().catch(null)) });

const MIN_AMOUNT = 0.001;
const MAX_SERVINGS = 999;
/** A longer one is no name of a food. */
const MAX_NAME = 100;
const MAX_NOTE = 200;

/** Matches by index alone, so that a line that is missing or given twice never shifts the others. */
export function toSplitLines(asked: IngredientLine[], { lines }: z.infer<typeof linesAnswer>): SplitLine[] {
  return asked.map(({ index }) => {
    const [answer, ...others] = lines.filter((line) => line?.index === index);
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

/** Again by index alone. What is missing, empty or given twice is left out. */
export function toDictionaries(
  texts: string[],
  languages: Locale[],
  answer: z.infer<typeof translationAnswer>,
): Partial<Record<Locale, Dictionary>> {
  const answers = texts.map((_text, index) => {
    const [found, ...others] = answer.texts.filter((one) => one?.index === index);
    return others.length === 0 ? found : undefined;
  });
  const dictionaryIn = (language: Locale): Dictionary =>
    Object.fromEntries(
      texts.flatMap((text, index) => {
        const translated = answers[index]?.[langOf(language)];
        const plain = typeof translated === "string" ? inSpelling(language, tidy(translated, STEPS.length)) : "";
        return plain ? [[text, plain]] : [];
      }),
    );
  return Object.fromEntries(languages.map((language) => [language, dictionaryIn(language)]));
}

/** Null without a title or ingredients, like a page's structured data. */
export function toRecipe({ recipe }: z.infer<typeof recipeAnswer>): Omit<ReadRecipe, "isCut"> | null {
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

function split(index: number, answer: object): SplitLine {
  const { data } = readParts.safeParse(answer);
  if (!data) return unsplit(index);
  const { quantity, unit, foodName, note, kind } = data;
  const name = inSpelling("de-CH", tidy(foodName ?? "", MAX_NAME + 1));
  const hasAmount = kind !== "to_taste";
  return {
    index,
    quantity: hasAmount && quantity ? toQuantity(quantity) : null,
    unit: hasAmount ? unit : null,
    foodName: name.length <= MAX_NAME ? name || null : null,
    note: tidy(note ?? "", MAX_NOTE) || null,
    kind,
  };
}

function toQuantity({ min, max }: NonNullable<Quantity>): Quantity {
  const [low, high] = [Math.min(min, max), Math.max(min, max)];
  return low >= MIN_AMOUNT && high <= MAX_AMOUNT ? { min: low, max: high } : null;
}

const isBetween = (min: number, value: number, max: number) => value >= min && value <= max;

/** Switzerland has no "ß". */
const inSpelling = (language: Locale, text: string) =>
  language === "de-CH" ? text.replaceAll("ß", "ss").replaceAll("ẞ", "SS") : text;

/** Plain text in one line. The model may repeat whatever a page contains. */
const tidy = (text: string, max: number) => cut(textLines(text).join(" "), max);
