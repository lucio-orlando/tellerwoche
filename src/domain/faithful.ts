import { FILLED, FRACTIONS, SIGNS } from "./ingredient-line";
import { MEASURE, MEASURE_OF_WORDS, measureOf } from "./measures";
import { numbersInWords } from "./step-amounts";
import type { Unit } from "./units";

// Whether a translation can stand in for its original, as far as a machine can tell. With another amount a dish is
// spoilt, and nobody would notice. But a good translation is paid for as well, so what is only put in another way passes.

/** `measure` is empty if nothing here knows it, as with "2 eggs". */
type Amount = { value: number; measure: string };

/**
 * A translation has the very same numbers. Its weights, volumes and spoons are the same and in the same order: two of
 * them that have changed places cannot be told from two that were mixed up. Times and degrees, which languages put in
 * many ways, only must not contradict each other.
 */
export function isFaithful(original: string, translated: string): boolean {
  if (!translated.trim() || translated.length > maxLength(original)) return false;
  // Only the French put a space into a number. In the original, "1 200 g" can be a pack of 200 g.
  const [originals, translations] = [readingsOf(original, NO_BREAK_SPACE), readingsOf(translated, /[ \u00a0\u202f]/)];
  return originals.some((one) => translations.some((other) => saysTheSame(one, other)));
}

const NO_BREAK_SPACE = /[\u00a0\u202f]/;
const CUBIC_CENTIMETRES = /(?<=\d ?)c\.? ?c(?!\p{L})/giu;

/** What a text can mean: "5 cc" are spoons for coffee or millilitres, and "1 200 g" can be one number. */
function readingsOf(text: string, space: RegExp): string[] {
  const joined = text.replace(new RegExp(String.raw`(?<![\d.,])(\d{1,3})(?:${space.source})(?=\d{3}(?!\d))`, "gu"), "$1");
  return [...new Set([text, joined].flatMap((one) => [one, one.replace(CUBIC_CENTIMETRES, "ml")]))];
}

function saysTheSame(original: string, translated: string): boolean {
  const [from, to] = [amountsIn(original), amountsIn(translated)];
  const [here, there] = [from, to].map((amounts) => Map.groupBy(amounts, ({ value }) => value)) as [Map<number, Amount[]>, Map<number, Amount[]>];
  const measuresOf = (amounts: Amount[] = []) => amounts.map(({ measure }) => measure);
  return (
    isSame(from.map(({ value }) => `${value}`).sort(), to.map(({ value }) => `${value}`).sort()) &&
    isSame(exactIn(from), exactIn(to)) &&
    ![...here].some(([value, amounts]) => areOthers(measuresOf(amounts), measuresOf(there.get(value)))) &&
    !areOthers(measuresIn(original, from), measuresIn(translated, to)) &&
    !areOthers(numbersInWords(original), numbersInWords(translated))
  );
}

/** Some languages need more words than others, and short texts far more. */
const maxLength = (original: string) => 3 * original.length + 40;

const isSame = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

/** Whether each has a measure or a number that the other has not. If only one has more, it says something in other words. */
const areOthers = <T extends string | number>(a: T[], b: T[]) => hasMore(new Set(a), new Set(b)) && hasMore(new Set(b), new Set(a));
const hasMore = <T>(a: Set<T>, b: Set<T>) => [...a].some((one) => one && !b.has(one));

// ---- Numbers

const DIGITS = String.raw`\d(?:[\d.,’']*\d)?`;
const NUMBERS = new RegExp(String.raw`(\d+) (\d+)[/⁄](\d+)|(\d+)[/⁄](\d+)|(?:(${DIGITS}) ?)?([${SIGNS}])|(${DIGITS})`, "gu");
/** "1.000" and "1,000". Below one, it is a decimal place: "0.125". */
const THOUSANDS = /^[1-9]\d{0,2}(?:[.,]\d{3})+$/;

function amountsIn(text: string): Amount[] {
  // "200-g-Packung", "30-Minuten-Pasta" and "a 10-minute rest", with any kind of hyphen.
  const line = text.replace(/\s+/gu, " ").replace(/(?<=\d)[-‐‑](?=\p{L})/gu, " ");
  return [...line.matchAll(NUMBERS)].map((match) => {
    const value = valueOf(match);
    return { value, measure: measureAfter(value, line.slice(match.index + match[0].length)) };
  });
}

function valueOf([, whole, above, below, onlyAbove, onlyBelow, before, sign, digits]: RegExpExecArray): number {
  const value = () => {
    if (whole) return Number(whole) + Number(above) / Number(below);
    if (onlyAbove) return Number(onlyAbove) / Number(onlyBelow);
    return (before ? readDigits(before) : 0) + (sign ? FRACTIONS[sign]! : 0) + (digits ? readDigits(digits) : 0);
  };
  return Math.round(value() * 100) / 100;
}

function readDigits(digits: string): number {
  const plain = digits.replace(/[’']/g, "");
  return THOUSANDS.test(plain) ? Number(plain.replace(/[.,]/g, "")) : Number.parseFloat(plain.replace(",", "."));
}

// ---- Measures

const namesOf = (names: Record<string, string>) =>
  new Map(Object.entries(names).flatMap(([measure, words]) => words.split(" ").map((word) => [word, measure])));

/** Measures that also count without a number in digits, as in "two teaspoons". Only words that hardly mean anything else. */
const WORDS = namesOf({
  s: "sekunde sekunden second seconds segundo segundos seconde secondes secondo secondi",
  min: "minute minuten minutes minuto minutos minuti",
  h: "stunde stunden hour hours hora horas heure heures ora ore",
  d: "tag tage tagen day days día días dia dias jour jours giorno giorni",
  week: "woche wochen week weeks semana semanas semaine semaines settimana settimane",
  month: "monat monate monaten month months mes meses mois mese mesi",
  "°C": "celsius",
  "°F": "fahrenheit",
  "el 1": "esslöffel tablespoon tablespoons cucharada cucharadas cucchiaio cucchiai",
  "tl 1": "teelöffel teaspoon teaspoons cucharadita cucharaditas cucchiaino cucchiaini",
  cup: "tasse tassen cup cups tasses taza tazas tazza tazze",
  pinch: "prise prisen pinch pinches pizca pizcas pincée pincées pizzico pizzichi",
  cm: "cm zentimeter centimetre centimetres centimeter centimeters centímetro centímetros centimètre centimètres centimetro centimetri",
  inch: "zoll inch inches pulgada pulgadas pouce pouces pollice pollici",
});
/** Those that only mean it right after a number. */
const SHORT = namesOf({ s: "s sec secs sek seg", min: "min mins mn", h: "h hr hrs std" });

const AFTER = new RegExp(String.raw`^(?: ${FILLED})?( ?[°º]|['’′](?!\p{L}))? ?(?:(${MEASURE})(\.?)(?: (${MEASURE}))?)?`, "iu");
/** An oven of a home does not reach so many degrees Celsius. */
const SURELY_FAHRENHEIT = 320;
/** Below, "2 C" are cups. */
const MIN_HEAT = 20;

function measureAfter(value: number, after: string): string {
  const [, sign, first = "", stop, second = ""] = AFTER.exec(after)!;
  if (sign && !/[°º]/.test(sign)) return "min";
  if (sign) return heatOf(value, first);
  if (/^(?:grad|grados?|gradi|degrees?|degrés?)$/i.test(first)) return heatOf(value, second) || (/^(?:g|degré)/i.test(first) ? "°C" : "");
  if (/^[CF]$/.test(first) && value >= MIN_HEAT) return `°${first}`;
  // "5 more minutes" and "1 scant tbsp". So far away, a short word can be anything, such as "el" in Spanish.
  const isClear = second.length > 2 || /^[ET]L$/.test(second);
  return measureCalled(first, stop === ".", value) || (isClear ? measureCalled(second, false, value) : "");
}

/** Empty if the text does not say of which kind the degrees are. */
function heatOf(value: number, word: string): string {
  if (/^(?:f|fahrenheit)$/i.test(word)) return "°F";
  if (/^(?:c|celsius)$/i.test(word)) return "°C";
  return value >= SURELY_FAHRENHEIT ? "°F" : "";
}

function measureCalled(word: string, hasStop: boolean, value: number): string {
  const measure = measureOf(word, hasStop, value);
  if (measure?.unit && EXACT.has(measure.unit)) return `${measure.unit} ${measure.factor}`;
  if (measure?.unit === "prise") return "pinch";
  return SHORT.get(word.toLowerCase()) ?? WORDS.get(word.toLowerCase()) ?? "";
}

/** Everything else, such as a bunch or a clove, is often part of another word: "Knoblauchzehen". */
const EXACT = new Set<string>(["g", "kg", "ml", "dl", "l", "el", "tl"] satisfies Unit[]);

/** Such as "g 1: 200, 50" for each weight, volume and spoon. A pound is not everywhere the same. */
function exactIn(amounts: Amount[]): string[] {
  const exact = amounts.filter(({ measure }) => EXACT.has(measure.split(" ")[0]!));
  return [...Map.groupBy(exact, ({ measure }) => measure)].map(([measure, own]) => `${measure}: ${own.map(({ value }) => value).join(", ")}`).sort();
}

/** All that a text names, with a number or without. */
const measuresIn = (text: string, amounts: Amount[]): string[] =>
  [
    ...amounts.map(({ measure }) => measure),
    ...(text.toLowerCase().match(/\p{L}+/gu) ?? []).map((word) => WORDS.get(word) ?? ""),
    // Not "el", which is "the" in Spanish.
    ...(text.match(/(?<!\p{L})[ET]L(?!\p{L})/gu) ?? []).map((spoon) => measureCalled(spoon, false, 1)),
    ...(text.match(MEASURE_OF_WORDS) ?? []).map((words) => measureCalled(words, false, 1)),
  ];
