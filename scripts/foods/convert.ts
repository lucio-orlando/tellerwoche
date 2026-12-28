import type { FoodData } from "@/db/seed-foods";
import { defaultTracking, SECTIONS } from "@/domain/food";
import { FOOD_SOURCE } from "@/domain/food-source";
import { type Portion, UNITS } from "@/domain/units";
import { OTHER_LOCALES, type OtherLocale } from "@/i18n/locale";
import { addOwnFoods, NO_OWN_FOODS, type OwnFoods } from "./own-foods";
import { type Cell, readSource, type Skipped, type SourceFood } from "./read-source";
import { isFruit, isProduce, sectionOf } from "./sections";
import { addNames, type Decision, type Decisions, displayNames, groupBy, termsOf } from "./words";

/** What a common piece weighs, without peel and stone. See data/portions.json. */
export type Piece = {
  food: number;
  source: string;
  unit: string;
  grams: number;
  /** For a can, whether that is the whole content or what is left without the liquid. */
  basis?: "whole" | "drained";
  /** People count it however many there are. The app reads this itself, see `withCounted`. */
  counted?: boolean;
};

/** Common words for a food in the other languages. `suggest` holds those that can mean another one. See data/translations.json. */
export type Translation = { food: number; source: string; suggest?: string[] } & Partial<Record<OtherLocale, string[]>>;

/** What the app calls a food in its other languages. See data/food-names.json. */
export type FoodNames = { food: number; source: string } & Record<OtherLocale, string>;

/** Foods that are sold in cans or jars without any liquid. See data/no-liquid.json. */
export type NoLiquid = { food: number; source: string };

export function convertFoods(
  rows: Cell[][],
  sourceDecisions: Decisions,
  pieces: Piece[],
  own: OwnFoods = NO_OWN_FOODS,
  translations: Translation[] = [],
  noLiquid: NoLiquid[] = [],
  otherNames: FoodNames[] = [],
): { data: FoodData; skipped: Skipped[] } {
  const { foods: sourceFoods, skipped } = readSource(rows);
  assertKnown(sourceFoods, [
    ...Object.entries(sourceDecisions).map(([id, { source }]) => ({ id: Number(id), source })),
    ...own.varieties.map(({ like, source }) => ({ id: like, source })),
  ]);
  const { foods, decisions: germanDecisions } = addOwnFoods(sourceFoods, sourceDecisions, own);
  assertKnown(foods, [...pieces, ...translations, ...noLiquid, ...otherNames].map(({ food, source }) => ({ id: food, source })));
  const decisions = translated(germanDecisions, translations);
  const originOf = new Map(own.varieties.map(({ id, source }) => [id, source]));
  const names = displayNames(foods, decisions);
  const canned = new Set([...pieces.filter(({ unit }) => unit === "dose"), ...noLiquid].map(({ food }) => food));
  const terms = termsOf(foods, names, decisions, canned);
  addNames(terms, otherNames);
  const namesOf = new Map(otherNames.map(({ food, source: _source, ...own }) => [food, own]));
  const piecesOf = groupBy(pieces, ({ food }) => food);
  const seeds = foods.map((food) => {
    const section = decidedSection(decisions[food.id]) ?? sectionOf(food.category, food.name);
    return {
      id: food.id,
      name: names.get(food.id)!,
      ...(namesOf.has(food.id) && { names: namesOf.get(food.id) }),
      sourceName: food.id < 0 ? (originOf.get(food.id) ?? null) : food.name,
      section,
      tracking: isFruit(food.category) ? ("simple" as const) : defaultTracking(section),
      per100g: food.per100g,
      extras: food.extras,
      portions: portionsOf(food, piecesOf.get(food.id) ?? []),
      terms: terms.get(food.id)!,
      ...(isProduce(food.category, food.name) && { isProduce: true }),
      ...(decisions[food.id]?.isTapWater && { isTapWater: true }),
    };
  });
  return { data: { source: FOOD_SOURCE, foods: seeds }, skipped };
}

function translated(decisions: Decisions, translations: Translation[]): Decisions {
  const all = { ...decisions };
  for (const { food, source, suggest = [], ...own } of translations) {
    const known = all[food] ?? { source };
    all[food] = { ...known, same: [...(known.same ?? []), ...OTHER_LOCALES.flatMap((locale) => own[locale] ?? [])], suggest: [...(known.suggest ?? []), ...suggest] };
  }
  return all;
}

/** One line per food, so that a new version of the source can be compared with the old one. */
export function print({ source, foods }: FoodData): string {
  const lines = foods.map((food) => `    ${JSON.stringify(food)}`);
  return `{\n  "source": ${JSON.stringify(source)},\n  "foods": [\n${lines.join(",\n")}\n  ]\n}\n`;
}

function assertKnown(foods: SourceFood[], used: { id: number; source: string }[]) {
  const names = new Map(foods.map(({ id, name }) => [id, name]));
  const unknown = used.filter(({ id, source }) => names.get(id) !== source);
  if (unknown.length > 0) {
    throw new Error(`Not in the source: ${unknown.map(({ id, source }) => `${id} "${source}"`).join(", ")}`);
  }
}

function portionsOf(food: SourceFood, pieces: Piece[]): Portion[] {
  const portions = pieces.map(({ unit, grams }) => ({ unit: oneOf(UNITS, unit), grams }));
  const hasOwnDensity = portions.some(({ unit }) => unit === "ml");
  return food.density && !hasOwnDensity ? [{ unit: "ml", grams: food.density }, ...portions] : portions;
}

const decidedSection = (decision?: Decision) =>
  decision?.section === undefined ? undefined : oneOf(SECTIONS, decision.section);

function oneOf<T extends string>(allowed: readonly T[], value: string): T {
  const found = allowed.find((one) => one === value);
  if (!found) throw new Error(`"${value}" is none of ${allowed.join(", ")}`);
  return found;
}
