import { daysOf, todayInZurich } from "@/domain/dates";
import type { Section } from "@/domain/food";
import { sumGrams } from "@/domain/grams";
import { MOST_PIECES, shownPieces } from "@/domain/shop-amount";
import { isGone, MAX_STOCK_GRAMS } from "@/domain/stock";
import type { Portion } from "@/domain/units";
import { decimalNumber, wholeNumber } from "@/forms/typed-number";
import type { I18n } from "@/i18n/client";
import { displayAmount } from "@/i18n/display";
import { fill, formatNumber, plural } from "@/i18n/format";
import type { Locale } from "@/i18n/locale";
import type { PantryDetails, PantryFood } from "@/server/pantry";
import type { Failure } from "./stock-store";

// How the stock is arranged and written. Only types come from the server, so the browser can use all of it.

/**
 * The foods of a page that was read at `readAt`, with what the server has answered since. One that the page does
 * not know belongs to it once there is something about it, and not because somebody has opened it.
 */
export function withAnswers(foods: PantryFood[], readAt: string, answers: ReadonlyMap<string, PantryDetails>): PantryFood[] {
  const known = new Map(foods.map((food) => [food.id, food]));
  for (const answer of answers.values()) {
    if (answer.readAt >= readAt && (known.has(answer.id) || answer.changes.length > 0)) known.set(answer.id, answer);
  }
  return [...known.values()];
}

/** Whether something is there. "unclear" if nobody can tell, "gone" if it is known to be used up. */
export type Place = "there" | "unclear" | "gone";

/** An amount that nobody can vouch for still counts as there. */
export function stateOfStock(food: PantryFood): Place {
  if (food.tracking === "simple" && food.state === null) return "unclear";
  if (!isGone(food)) return "there";
  return food.isDoubtful ? "unclear" : "gone";
}

export type Group = { section: Section; foods: PantryFood[] };
type Arrangement = { groups: Group[]; unclear: PantryFood[]; gone: PantryFood[] };

/**
 * What is there by section, in the order of the shop, and the rest apart. `kept` names the place of foods that
 * somebody has just changed: they stay there, or the next one would jump under the finger.
 */
export function arrange(foods: PantryFood[], sections: Section[], kept: ReadonlyMap<string, Place>): Arrangement {
  const inOrder = foods.toSorted((a, b) => sections.indexOf(a.section) - sections.indexOf(b.section) || byName(a, b));
  const places = Map.groupBy(inOrder, (food) => kept.get(food.id) ?? stateOfStock(food));
  const bySection = Map.groupBy(places.get("there") ?? [], ({ section }) => section);
  return {
    groups: [...bySection].map(([section, foods]) => ({ section, foods })),
    unclear: places.get("unclear") ?? [],
    gone: places.get("gone") ?? [],
  };
}

type Named = { name: string };
// The names are German in every language.
const byName = (a: Named, b: Named) => a.name.localeCompare(b.name, "de");

/** The foods, or whatever else has a name, with this in it, those that begin with it first. */
export function findKnown<T extends Named>(foods: T[], search: string): T[] {
  const wanted = spellingsOf(search.trim());
  if (search.trim() === "") return [];
  const placeIn = ({ name }: Named) => {
    const places = spellingsOf(name).flatMap((spelling) => wanted.map((part) => spelling.indexOf(part)));
    return Math.min(...places.filter((place) => place >= 0));
  };
  return foods
    .map((food) => ({ food, isStart: placeIn(food) === 0, isFound: placeIn(food) < Infinity }))
    .filter(({ isFound }) => isFound)
    .sort((a, b) => Number(b.isStart) - Number(a.isStart) || byName(a.food, b.food))
    .map(({ food }) => food);
}

/** "Rüebli" is also typed "rueebli" and "ruebli". */
function spellingsOf(text: string): string[] {
  const small = text.toLowerCase();
  const plain = (letters: string) => letters.normalize("NFD").replace(/\p{M}/gu, "");
  const written = small.replaceAll("ä", "ae").replaceAll("ö", "oe").replaceAll("ü", "ue");
  return [...new Set([plain(small), plain(written)])];
}

/** The stock in a few words, such as "ca. 2 Stück (200 g)" or "Knapp". */
export function stockText(food: PantryFood, { locale, t }: I18n): string {
  if (stateOfStock(food) === "unclear") return t.stock.unknown;
  if (food.tracking === "simple") return t.stock.states[food.state!];
  const amount = amountText(food.grams, food, { locale, t });
  return food.isEstimate ? fill(t.stock.about, { amount }) : amount;
}

type Pieces = Pick<PantryFood, "gramsPerPiece" | "isCounted">;
/** For what is only weighed, such as a package. */
export const NO_PIECES: Pieces = { gramsPerPiece: null, isCounted: false };

const portionsOf = ({ gramsPerPiece, isCounted }: Pieces): Portion[] =>
  gramsPerPiece ? [{ unit: "stueck", grams: gramsPerPiece, ...(isCounted && { isCounted }) }] : [];

export const amountText = (grams: number, food: Pieces, { locale, t }: I18n) =>
  displayAmount(grams, portionsOf(food), { locale, piece: { one: `{count} ${t.units.stueck.one}`, other: `{count} ${t.units.stueck.other}` } });

/** For the field: nobody weighs to a tenth of a gram, except for yeast. */
export const writeGrams = (grams: number, locale: Locale): string =>
  formatNumber(grams, locale, { useGrouping: false, maximumFractionDigits: grams < 10 ? 1 : 0 });

/** The weight of a package as it is printed on it, so that saving it again changes nothing. */
export const writeWeight = (grams: number, locale: Locale): string =>
  formatNumber(grams, locale, { useGrouping: false, maximumFractionDigits: 2 });

const STEP_GRAMS = 100;

/**
 * The next whole number of pieces, or of 100 g where only a weight is shown. It starts from the number that is shown,
 * or else one tap more on "8 Stück" for 7.5 would leave it at 8.
 */
export function stepAmount(grams: number, direction: 1 | -1, food: Pieces): number {
  const { gramsPerPiece, isCounted } = food;
  const shown = shownPieces(grams, portionsOf(food));
  const isPastPieces = (piece: number) => !isCounted && (shown === 0 ? grams > piece : shown === MOST_PIECES && direction > 0);
  const isWeighed = gramsPerPiece === null || isPastPieces(gramsPerPiece);
  const step = isWeighed ? STEP_GRAMS : gramsPerPiece;
  const steps = isWeighed ? grams / STEP_GRAMS : shown;
  const next = direction > 0 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1;
  return Math.max(0, sumGrams([next * step]));
}

/**
 * What is typed as a weight, in grams unless it says "kg". NaN if it is no number. In grams, "1.500" is far
 * more likely 1500 than one and a half, and in kilos it is the other way round.
 */
export function readGrams(typed: string): number {
  const text = typed.trim().toLowerCase();
  const number = text.replace(/k?g$/, "");
  const [whole, decimal] = [wholeNumber(number), decimalNumber(number)].map((read) => read ?? Number.NaN) as [number, number];
  if (text.endsWith("kg")) return sumGrams([1000 * (Number.isNaN(decimal) ? whole : decimal)]);
  return Number.isNaN(whole) ? decimal : whole;
}

/** What is wrong with a typed weight, or null. */
export function problemOf(typed: string): "wrong" | "tooMuch" | null {
  const grams = readGrams(typed);
  if (Number.isNaN(grams)) return "wrong";
  return grams > MAX_STOCK_GRAMS ? "tooMuch" : null;
}

/** Why something that was said does not count, or may not. What counts instead can change again, and is on the page. */
export function failureText({ said, error }: Failure, { t }: I18n): string {
  if (error === "stockChanged") return "state" in said ? t.stock.changedMeanwhile : t.stock.amountChangedMeanwhile;
  return error === "signedOut" ? t.stock.signedOut : t.errors[error];
}

/** Why somebody should look at the stock again, or null. */
export function doubtText(food: PantryFood, { locale, t }: I18n, now = new Date()): string | null {
  const { isDoubtful, confirmedAt } = food;
  if (!isDoubtful) return null;
  if (confirmedAt === null) return t.stock.neverChecked;
  if (isGone(food)) return t.stock.overused;
  return plural(t.stock.unchecked, daysOf(todayInZurich(new Date(confirmedAt)), todayInZurich(now)).length - 1, locale);
}
