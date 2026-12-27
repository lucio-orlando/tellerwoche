import type { Macros } from "./nutrition";
import type { Extras } from "./strengths";

// What a package says about itself, entered by strangers. Whatever is not clear counts as unknown.

const MAX_TEXT_LENGTH = 60;
/** The most that a household carries home as one package. */
export const MAX_PACKAGE_GRAMS = 50_000;

/** Millilitres count as grams. */
const UNIT_GRAMS: Record<string, number> = {
  g: 1, gr: 1, gramm: 1, grammes: 1, kg: 1000,
  ml: 1, cl: 10, dl: 100, l: 1000, liter: 1000, litre: 1000, litres: 1000,
};

const COUNT = String.raw`(\d{1,3})`;
const SIZE = String.raw`(\d{1,3}['’]\d{3}|\d{1,5})(?:[.,](\d{1,3}))? ?(${Object.keys(UNIT_GRAMS).join("|")})\.?`;
const SINGLE = new RegExp(`^(?:${COUNT} ?[x×*] ?)?${SIZE}$`);
const SINGLE_FIRST = new RegExp(`^${SIZE} ?[x×*] ?${COUNT}$`);

/**
 * The weight of a package from texts such as "500 g", "6 x 125 g" or "500 g (4 x 125 g)". Null if it is
 * not clear, for example with a second, different weight, which is often the one without the liquid.
 */
export function packageGrams(text: string): number | null {
  if (text.length > MAX_TEXT_LENGTH) return null;
  const plain = text.toLowerCase().replace(/\s+/g, " ").trim();
  // The mark for packages that are filled by EU rules, often typed as an "e".
  const unmarked = plain.replace(/ ?℮$| e$/, "");
  const sizes = unmarked.split(/[(=/)]/).map((part) => part.trim()).filter(Boolean).map(gramsOf);
  const [grams] = sizes;
  if (!grams || sizes.some((other) => other !== grams)) return null;
  return grams >= 1 && grams <= MAX_PACKAGE_GRAMS ? grams : null;
}

function gramsOf(size: string): number | null {
  const [, count, whole, decimals, unit] = SINGLE.exec(size) ?? reordered(SINGLE_FIRST.exec(size)) ?? [];
  if (!whole || !unit) return null;
  const factor = UNIT_GRAMS[unit]!;
  // "1.000 g" is a thousand grams for some people and one for others.
  if (factor === 1 && decimals?.length === 3) return null;
  const amount = Number(`${whole.replace(/['’]/, "")}.${decimals ?? 0}`);
  return Math.round(Number(count ?? 1) * amount * factor * 1000) / 1000;
}

const reordered = (match: RegExpExecArray | null) => match && [match[0], match[4], match[1], match[2], match[3]];

const MAX_KCAL = 900;
/** The energy of 1 g of protein, fat and carbohydrates, and of one percent of alcohol by volume, in kcal. */
const ENERGY = { protein: 4, fat: 9, carbs: 4, alcohol: 5.5 };

const isPossible = (name: string, value: number) => value >= 0 && value <= (name === "kcal" ? MAX_KCAL : 100);
/** Whether each value on its own can be true: 100 g hold no more than 100 g of anything, and no more energy than fat. */
export const arePossible = (values: Macros): boolean => Object.entries(values).every(([name, value]) => isPossible(name, value));

/** Protein, fat and carbohydrates cannot weigh more than the food. Added up, 100 g can be a little more. */
export const isTooHeavy = ({ protein, fat, carbs }: Omit<Macros, "kcal">): boolean => protein + fat + carbs > 100.001;

/**
 * Whether the energy does not fit the rest. Kilojoules in place of kilocalories are four times too much. The room
 * below that is for fibre, which adds energy, and for sweeteners, which lack it.
 */
function isOddEnergy({ kcal, protein, fat, carbs }: Macros, alcoholPercent = 0): boolean {
  const expected =
    protein * ENERGY.protein + fat * ENERGY.fat + carbs * ENERGY.carbs + alcoholPercent * ENERGY.alcohol;
  return kcal > 2 * expected + 20 || kcal < expected / 2 - 20;
}

/**
 * The values per 100 g without those that are hardly true, for what strangers have entered. A few foods, such as
 * erythritol, are really like that and lose true values. Whoever types them is asked, see `questionAbout`.
 */
export function plausibleValues(values: Partial<Macros>, alcoholPercent = 0): Partial<Macros> {
  const possible: Partial<Macros> = Object.fromEntries(
    Object.entries(values).filter(([name, value]) => isPossible(name, value)),
  );
  const { kcal, protein, fat, carbs } = possible;
  if (protein === undefined || fat === undefined || carbs === undefined) return possible;
  if (isTooHeavy({ protein, fat, carbs })) return kcal === undefined ? {} : { kcal };
  if (kcal === undefined) return possible;
  return isOddEnergy({ kcal, protein, fat, carbs }, alcoholPercent) ? {} : possible;
}

/**
 * The same for fibre and saturated fat, next to `values` that are plausible. Where those are not known, nobody can tell
 * whether the rest is about the same food.
 */
export function plausibleExtras({ fibre, saturatedFat }: Partial<Extras>, { fat, carbs }: Partial<Macros>): Extras {
  const isKnown = (value: number | null | undefined, max: number | undefined): value is number =>
    typeof value === "number" && max !== undefined && value >= 0 && value <= max;
  return {
    fibre: carbs !== undefined && isKnown(fibre, 100) ? fibre : null,
    saturatedFat: isKnown(saturatedFat, fat) ? saturatedFat : null,
  };
}

/** What to ask once before a household saves these values: four zeros are usually values that nobody has entered. */
export function questionAbout(values: Macros): "no_values" | "odd_energy" | null {
  if (Object.values(values).every((value) => value === 0)) return "no_values";
  return isOddEnergy(values) ? "odd_energy" : null;
}
