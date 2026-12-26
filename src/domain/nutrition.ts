import { isAmount } from "./units";

/** Energy in kcal, everything else in grams. */
export type Macros = { kcal: number; protein: number; fat: number; carbs: number };
/** In the order in which people read them. */
export const NUTRIENTS = ["kcal", "protein", "fat", "carbs"] as const satisfies (keyof Macros)[];

/** One ingredient. Null stands for what is not known yet. */
export type Line = { status: "ok" | "to_taste" | "ignored"; grams: number | null; per100g: Macros | null };

/**
 * With `missing` above 0, the macros are too low, and every screen has to say so. A food whose values are
 * all 0, such as salt or oregano, adds nothing in any amount and so is never missing.
 */
export type Total = { macros: Macros; missing: number };

const NOTHING: Total = { macros: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, missing: 0 };

/** Lines to taste, and ignored ones such as baking paper, are neither counted nor missing. */
export function sumLines(lines: Line[]): Total {
  return addTotals(lines.filter(({ status }) => status === "ok").map(totalOf));
}

/** Such as salt. However much of it there is, it adds nothing, so nobody has to weigh it. */
export const hasNoValues = (per100g: Macros): boolean => Object.values(per100g).every((value) => value === 0);

function totalOf({ grams, per100g }: Line): Total {
  if (per100g !== null && hasNoValues(per100g)) return NOTHING;
  if (grams === null || !isAmount(grams) || per100g === null) return { ...NOTHING, missing: 1 };
  return { macros: times(per100g, grams / 100), missing: 0 };
}

export const kcalOfServings = (kcalPerServing: number, servings: number): number => kcalPerServing * servings;
export const kcalOfGrams = (kcalPer100g: number, grams: number): number => (kcalPer100g * grams) / 100;

/** A share of a meal lacks as many lines as the whole meal. */
export function scale({ macros, missing }: Total, factor: number): Total {
  return { macros: times(macros, factor), missing };
}

export function addTotals(totals: Total[]): Total {
  return totals.reduce(
    (sum, { macros, missing }) => ({
      macros: {
        kcal: sum.macros.kcal + macros.kcal,
        protein: sum.macros.protein + macros.protein,
        fat: sum.macros.fat + macros.fat,
        carbs: sum.macros.carbs + macros.carbs,
      },
      missing: sum.missing + missing,
    }),
    NOTHING,
  );
}

const times = ({ kcal, protein, fat, carbs }: Macros, factor: number): Macros => ({
  kcal: kcal * factor,
  protein: protein * factor,
  fat: fat * factor,
  carbs: carbs * factor,
});
