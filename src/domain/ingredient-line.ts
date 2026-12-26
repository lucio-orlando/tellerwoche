import { plainWords, withoutUmlauts } from "./food-words";
import type { Quantity, Unit } from "./units";

// Reads the plain part of an ingredient line without AI: an amount at its start, a unit and a name. It
// fills in what a person then checks, and tells whether a line really says what the AI read in it.

const MAX_LENGTH = 500;
export const MAX_AMOUNT = 100_000;

const FRACTIONS: Record<string, number> = {
  "½": 1 / 2, "¼": 1 / 4, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};
const SIGNS = Object.keys(FRACTIONS).join("");

/**
 * "1 1/2", "1/2", "1½", "1,5" and "1’000". Not "1.000", which is a thousand in Germany and one elsewhere:
 * no part of a longer number may pass for a whole one.
 */
const NUMBER = String.raw`(?:\d{1,3} \d{1,2}[/⁄]\d{1,2}|\d{1,2}[/⁄]\d{1,2}|(?:\d{1,3}(?:[’']\d{3})+|\d{1,6})(?:[.,]\d{1,2}| ?[${SIGNS}])?|[${SIGNS}])(?![.,’'/⁄]?[\d${SIGNS}])`;
const AMOUNT = String.raw`(${NUMBER})(?: ?(?:[-‐-―−]|bis|oder|to|or|a|à|o) ?(${NUMBER}))?`;
const TYPED = new RegExp(`^${AMOUNT}$`, "iu");
/** With the word after it. "2 x 200 g" is no "2". */
const START = new RegExp(String.raw`^(?:(?:ca\.?|circa|etwa|about|unos|unas) )?${AMOUNT}(?! ?[x×] ?\d)(?: ?(\p{L}+)(?:\.|(?!\p{L})))?`, "iu");
const ANYWHERE = new RegExp(String.raw`(?<![\d.,’'/⁄${SIGNS}])${AMOUNT}(?! ?[x×] ?\d)(?: ?(\p{L}+))?`, "giu");

const words = (unit: Unit, names: string) => names.split(" ").map((name) => [name, unit] as const);
const UNIT_WORDS = new Map<string, Unit>([
  ...words("g", "g gr gramm gram grams gramo gramos"),
  ...words("kg", "kg kilo kilos kilogramm"),
  ...words("ml", "ml milliliter mililitros"),
  ...words("dl", "dl deziliter"),
  ...words("l", "l liter litre litres litro litros"),
  ...words("el", "el esslöffel tbsp tablespoon tablespoons cucharada cucharadas cda cdas"),
  ...words("tl", "tl teelöffel kaffeelöffel kl tsp teaspoon teaspoons cucharadita cucharaditas cdta cdtas"),
  ...words("prise", "prise prisen pinch pinches pizca pizcas"),
  ...words("stueck", "stück stücke stk piece pieces unidad unidades"),
  ...words("zehe", "zehe zehen clove cloves diente dientes"),
  ...words("bund", "bund bunch bunches manojo manojos"),
  ...words("dose", "dose dosen büchse büchsen can cans tin tins lata latas"),
  ...words("packung", "packung packungen pack päckchen pkg packet packets paquete paquetes beutel"),
]);

/** Measures that we have no unit for. Without this, "2 cups flour" would be two pieces. */
const OTHER_MEASURES = new Set(
  ("cup cups oz ounce ounces lb lbs pound pounds pint quart taza tazas vaso vasos tasse tassen glas gläser " +
    "becher handvoll handful puñado cm mm scheibe scheiben slice slices rebanada rebanadas zweig zweige sprig sprigs " +
    "rama ramas blatt blätter stange stangen cl msp messerspitze würfel tropfen schuss spritzer").split(" "),
);

/** What somebody typed as an amount. Null if the field is empty, undefined if it makes no sense. */
export function readAmount(typed: string): Quantity | undefined {
  const text = tidy(typed);
  if (text === "") return null;
  const [, from, to] = TYPED.exec(text) ?? [];
  return from === undefined ? undefined : (toQuantity(from, to) ?? undefined);
}

export type ReadLine = { quantity: Quantity; unit: Unit | null; name: string };

/** The amount and unit at the start of a line, if they are certain, and what is left as the name of the food. */
export function readLine(line: string): ReadLine {
  const text = tidy(line);
  const [start = "", from, to, word] = START.exec(text) ?? [];
  const quantity = from === undefined ? null : toQuantity(from, to);
  if (!quantity) return { quantity: null, unit: null, name: nameIn(text) };
  const { unit, isMeasure } = measureOf(word);
  const rest = text.slice(isMeasure ? start.length : start.length - (word?.length ?? 0));
  return { quantity: unit === undefined ? null : quantity, unit: unit ?? null, name: nameIn(rest) };
}

/**
 * Whether a line contains exactly this amount, unit and name. A correct translation or conversion does
 * not pass either: it may be right, but only a person can say so.
 */
export function isBackedBy(line: string, read: { quantity: Quantity; unit: Unit | null; foodName: string }): boolean {
  const text = tidy(line);
  const written = plainWords(text).map(withoutUmlauts);
  const isWritten = (word: string) => written.some((other) => isSameWord(word, other));
  if (!plainWords(read.foodName).map(withoutUmlauts).every(isWritten)) return false;
  if (!read.quantity) return !new RegExp(`[\\d${SIGNS}]`).test(text);
  const { min, max } = read.quantity;
  const isSame = (amount: string, to: string | undefined, word: string | undefined) => {
    const quantity = toQuantity(amount, to);
    const { unit } = measureOf(word);
    return quantity?.min === min && quantity.max === max && unit !== undefined && orPieces(unit) === orPieces(read.unit);
  };
  // What a line starts with counts: in "2 Dosen à 400 g", 400 g is only half of it.
  const start = START.exec(text);
  if (start) return isSame(start[1]!, start[2], start[3]);
  return [...text.matchAll(ANYWHERE)].some(([, from, to, word]) => isSame(from!, to, word));
}

/** Apart from its ending, as in "Zwiebel" and "Zwiebeln". "Butter" is not in "Butternuss". */
const isSameWord = (a: string, b: string) => (a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 2;

const orPieces = (unit: Unit | null): Unit => unit ?? "stueck";

/** `unit` is undefined for a measure that we cannot weigh. */
function measureOf(word = ""): { unit: Unit | null | undefined; isMeasure: boolean } {
  const known = word.toLowerCase();
  const unit = UNIT_WORDS.get(known);
  if (unit) return { unit, isMeasure: true };
  return OTHER_MEASURES.has(known) ? { unit: undefined, isMeasure: true } : { unit: null, isMeasure: false };
}

/** Up to the first comma, without what stands in brackets before it. */
const nameIn = (rest: string) =>
  rest
    .replace(/^[. ]*(?:\([^)]*\) *)?(?:(?:of|de|von) |d['’])?/i, "")
    .replace(/ ?[,;(].*$/, "")
    .trim();

function toQuantity(from: string, to = from): Quantity {
  const [min, max] = [valueOf(from), valueOf(to)];
  return min > 0 && max >= min && max <= MAX_AMOUNT ? { min, max } : null;
}

function valueOf(number: string): number {
  const [, whole = "0", top, bottom, sign] = /^(?:(\d+) )?(?:(\d+)[/⁄](\d+))?$|^.*?([^\d.,’' ])$/.exec(number) ?? [];
  if (top) return Number(whole) + Number(top) / Number(bottom);
  const digits = Number(number.replace(sign ?? "", "").replace(/[’' ]/g, "").replace(",", "."));
  return digits + (sign ? FRACTIONS[sign]! : 0);
}

const tidy = (text: string) => text.slice(0, MAX_LENGTH).replace(/\s+/g, " ").trim();
