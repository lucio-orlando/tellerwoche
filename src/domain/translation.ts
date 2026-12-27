import { type Lang, langOf, type Locale } from "@/i18n/locale";
import { AMOUNT, FILLED, FRACTIONS, SIGNS } from "./ingredient-line";
import { measureOf } from "./measures";
import { languageOfTexts } from "./recipe-language";
import type { Unit } from "./units";

// A recipe keeps its own texts for good. Beside them, there can be one dictionary for each other language of the
// household: what AI makes of each text. So whatever somebody changes in a recipe is missing there, and nothing else.

/** The translation of each text. One that stands for itself stays as it is, and nobody asks for it again. */
export type Dictionary = Record<string, string>;

export type RecipeTexts = { title: string; steps: string[]; lines: string[] };

export const textsOf = ({ title, lines, steps }: RecipeTexts): string[] => [...new Set([title, ...lines, ...steps])];

/** Never `texts[text]`: a text can be "constructor". */
const isIn = (texts: Dictionary, text: string) => Object.hasOwn(texts, text);

/** Those of the household in which nobody has written the recipe. If that is not clear, all of them. */
export function languagesFor(recipe: RecipeTexts, languages: Locale[]): Locale[] {
  if (languages.length === 0) return [];
  const own = languageOfTexts(textsOf(recipe));
  return languages.filter((language) => language !== own);
}

/** Texts that are missing in exactly these languages, so that one request can ask for all of them. */
export type Wanted = { texts: string[]; languages: Locale[] };

/** What is missing of a recipe in the `languages` of the household. Empty if there is nothing to do. */
export function wantedFor(recipe: RecipeTexts, languages: Locale[], known: Partial<Record<Locale, Dictionary>>): Wanted[] {
  const all = textsOf(recipe);
  const missing = languagesFor(recipe, languages).map((language) => ({
    language, texts: all.filter((text) => !isIn(known[language] ?? {}, text)),
  }));
  return [...Map.groupBy(missing, ({ texts }) => JSON.stringify(texts)).values()]
    .map((group) => ({ texts: group[0]!.texts, languages: group.map(({ language }) => language) }))
    .filter(({ texts }) => texts.length > 0);
}

/** A text for somebody. `lang` is there if it is in another language than the page around it. */
export type Shown = { text: string; lang?: Lang };
/** The same for the name of a dish beside other things. */
export type Titled = { title: string; titleLang?: Lang };
export const titled = ({ text, lang }: Shown): Titled => ({ title: text, ...(lang && { titleLang: lang }) });

/**
 * What to show of a recipe to somebody who reads `language`. `texts` are those in it, if there are any. If nobody can tell
 * in which language it is written, there can be some all the same, see `languagesFor`.
 */
export function shownIn(recipe: RecipeTexts, language: Locale, texts: Dictionary | null): (text: string) => Shown {
  const own = languageOfTexts(textsOf(recipe));
  if (own === language) return (text) => ({ text });
  return (text) => {
    const translated = texts && isIn(texts, text) ? texts[text]! : text;
    return translated === text && own ? { text, lang: langOf(own) } : { text: translated };
  };
}

/** Some languages need more words than others, and short texts far more. */
const maxLength = (original: string) => 3 * original.length + 40;

/**
 * Whether a translation can stand in for the original as far as a machine can tell: it has the very same numbers, each
 * with the same measure. With another amount, a dish is spoilt, and nobody would notice. Another language can turn a
 * sentence around, but it names two weights in the same order. If it does not, they may have been mixed up.
 */
export function isFaithful(original: string, translated: string): boolean {
  if (!translated.trim() || translated.length > maxLength(original)) return false;
  return isSame(numbersIn(original), numbersIn(translated)) && isSame(measuresIn(original), measuresIn(translated));
}

const isSame = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

const DIGITS = String.raw`\d(?:[\d.,’']*\d)?`;
const NUMBERS = new RegExp(String.raw`(\d+) (\d+)[/⁄](\d+)|(\d+)[/⁄](\d+)|(?:(${DIGITS}) ?)?([${SIGNS}])|(${DIGITS})`, "gu");
/** "1.000" and "1,000". Below one, it is a decimal place: "0.125". */
const THOUSANDS = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/;

/** Between the two numbers of a range, which have one measure. */
const RANGE = /^ ?(?:[-–—]|(?:bis|oder|und|to|or|and|a|o|y|hasta) ) ?$/i;
/** What a cook measures besides food. A degree without a letter is one of Celsius. */
const HEAT_AND_TIME: [measure: string, written: RegExp][] = [
  ["°F", /^ ?(?:[°º] ?|(?:Grad|degrees?|grados?) )?(?:F|Fahrenheit)(?!\p{L})/u],
  ["°C", /^ ?(?:[°º]|(?:Grad|degrees?|grados?|C)(?!\p{L}))/u],
  ["min", /^(?: ?(?:min|mins|minuten?|minutes?|minutos?)(?!\p{L})|['’′](?!\p{L}))/iu],
  ["h", /^ ?(?:h|hrs?|std|stunden?|hours?|horas?)(?!\p{L})/iu],
  ["s", /^ ?(?:s|sek|sec|sekunden?|seconds?|segundos?)(?!\p{L})/iu],
  ["d", /^ ?(?:tage?n?|days?|días?)(?!\p{L})/iu],
];

/** The numbers of a text by their measure, such as "g: 200, 50". Those with the same one stay in the order of the text. */
function numbersIn(text: string): string[] {
  const line = tidy(text);
  const found = [...line.matchAll(NUMBERS)].map((match) => ({ start: match.index, end: match.index + match[0].length, number: valueOf(match) }));
  const measures: string[] = [];
  for (let i = found.length - 1; i >= 0; i--) {
    const next = found[i + 1];
    const isRange = next && RANGE.test(line.slice(found[i]!.end, next.start));
    measures[i] = isRange ? measures[i + 1]! : measureAt(line.slice(found[i]!.end));
  }
  const byMeasure = Map.groupBy(found.keys(), (i) => measures[i]!);
  return [...byMeasure].map(([measure, own]) => `${measure}: ${own.map((i) => found[i]!.number).join(", ")}`).sort();
}

function valueOf([, whole, above, below, onlyAbove, onlyBelow, before, sign, digits]: RegExpExecArray): number {
  const value = () => {
    if (whole) return Number(whole) + Number(above) / Number(below);
    if (onlyAbove) return Number(onlyAbove) / Number(onlyBelow);
    return (before ? readDigits(before) : 0) + (sign ? FRACTIONS[sign]! : 0) + (digits ? readDigits(digits) : 0);
  };
  return Math.round(value() * 100) / 100;
}

const WORD_AFTER = new RegExp(String.raw`^(?: ${FILLED})? ?(\p{L}+)(\.?)`, "iu");

/** Empty for pieces, and for everything that has no measure at all. */
function measureAt(after: string): string {
  const [heatOrTime] = HEAT_AND_TIME.find(([, written]) => written.test(after)) ?? [];
  if (heatOrTime) return heatOrTime;
  const [, word, stop] = WORD_AFTER.exec(after) ?? [];
  return word ? exactMeasure(word, stop) : "";
}

function readDigits(digits: string): number {
  const plain = digits.replace(/[’']/g, "");
  return THOUSANDS.test(plain) ? Number(plain.replace(/[.,]/g, "")) : Number.parseFloat(plain.replace(",", "."));
}

const MEASURED = new RegExp(String.raw`${AMOUNT}(?: ${FILLED})?(?: ?(\p{L}+)(\.?))?`, "giu");
/** Everything else, such as a bunch or a clove, is often part of another word: "Knoblauchzehen". */
const EXACT = new Set<Unit | null>(["g", "kg", "ml", "dl", "l", "el", "tl"]);

/** A weight, a volume or a spoon. A pound is not everywhere the same. */
function exactMeasure(word: string, stop: string | undefined): string {
  const measure = measureOf(word, stop === ".", 100);
  return measure?.unit && EXACT.has(measure.unit) ? `${measure.unit} ${measure.factor}` : "";
}

/** Also those after a number in words: "zwei Esslöffel". */
const measuresIn = (text: string): string[] =>
  [...tidy(text).matchAll(MEASURED)].flatMap(([, , , word, stop]) => (word && exactMeasure(word, stop)) || []).sort();

const tidy = (text: string) => text.replace(/\s+/gu, " ");
