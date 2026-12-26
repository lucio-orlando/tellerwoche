import { AMOUNT, COUNTED, DIGITS, SIGNS } from "./ingredient-line";
import { measureOf } from "./measures";

// Whether a step of a recipe names amounts. Those are for the servings of the recipe, as nobody converts them.

const JOINT = "(?:und|and|y)";
const UNTIL_WORD_ENDS = String.raw`(?!\p{L})`;
/** What stays the same however much is cooked: times, temperatures, lengths, and how many times. */
const FIXED_UNITS = [
  "grad|degrees?|grados?|watts?|vatios?",
  "min|mins|minuten?|minutes?|minutos?|minütig\\p{L}*",
  "std|stdn|stunden?|stündig\\p{L}*|h(?:\\d{1,2})?|hrs?|hours?|horas?",
  "s|sek|sekunden?|secs?|seconds?|seg|segundos?",
  "tage?n?|days?|d[ií]as?|wochen?|weeks?|semanas?|nächten?|nights?|noches?",
  "cm|mm|zentimetern?|millimetern?|centimet(?:re|er)s?|millimet(?:re|er)s?|cent[ií]metros?|mil[ií]metros?|zoll|inch|inches|pulgadas?",
  "mal|times|vez|veces|x(?! ?\\d)",
  "teile?n?|hälften|schichten|halves|layers|partes|mitades|capas",
].join("|");
const FIXED = new RegExp(
  String.raw`(?<![\d${SIGNS}\p{L}]|\d[.,’'])(?:${AMOUNT} ${JOINT} )?${AMOUNT}[ -]?(?:[°º%]|(?:${FIXED_UNITS})${UNTIL_WORD_ENDS})`,
  "giu",
);
/** Celsius and Fahrenheit without their sign. A small "c" is a cup. */
const HEAT = new RegExp(String.raw`\d{2,3} ?[CF]${UNTIL_WORD_ENDS}`, "gu");
/** Numbers that name something. */
const NAMED = /(?<!\p{L})(?:stufe|gas mark|level|nivel|schritt|step|paso|typ|type|tipo) ?\d{1,4}/giu;

/** "Once" is eleven in Spanish, but far more often "one time" in English. */
const NUMBER_WORD = new RegExp(String.raw`(?<!\p{L})(?!once(?!\p{L}))(?:${COUNTED})(?![\p{L}-])`, "giu");
/** In "a fuego medio", it is no half, and "half of the onions" is as much of them as there is. */
const HALF = /(?<!\p{L}|(?:fuego|temperatura|potencia) )(?:halbe[rsn]?|half(?! (?:of|the)(?!\p{L}))|medi[ao])(?= \p{L})(?! (?:höhe|menge|altura)(?!\p{L}))(?: an?(?!\p{L}))?/giu;
const ONE_AND_A_HALF = /(?<!\p{L})(?:anderthalb|eineinhalb)(?!\p{L})/giu;
const ARTICLE = "(?:eine?|eine[mnr]|an?|one|una?)";
/** Before a measure, a quarter and "a" are amounts: "a pan" is not, and "in a tin" is where something goes. */
const BEFORE_MEASURE = new RegExp(
  String.raw`(?<!\p{L})((?:in|into|en) )?(?:(?:${ARTICLE} )?(?:viertel|quarter|cuarto)(?: (?:of an?|of|an?|de))?|${ARTICLE}) (\p{L}+)`,
  "giu",
);

/** In "Das Mehl sieben", it is no seven. That one stands before a noun: "sieben Eier". */
const SIFT = /(?<!\p{L})[Ss]ieben(?! \p{Lu})/gu;

export function mentionsAmounts(step: string): boolean {
  const inDigits = step
    .replace(/\s+/g, " ")
    .replace(SIFT, "")
    .replace(ONE_AND_A_HALF, "1½")
    .replace(HALF, "½")
    .replace(NUMBER_WORD, (word) => (DIGITS[word.toLowerCase()] === 1 ? word : String(DIGITS[word.toLowerCase()])))
    .replace(BEFORE_MEASURE, (all, inside: string | undefined, word: string) => (isMeasure(word, inside !== undefined) ? "1" : all));
  const left = [NAMED, HEAT, FIXED].reduce((text, fixed) => text.replace(fixed, ""), inDigits);
  return new RegExp(`[\\d${SIGNS}]`, "u").test(left);
}

function isMeasure(word: string, isInside: boolean): boolean {
  const measure = measureOf(word, false, 1);
  if (!measure) return false;
  const isVessel = measure.isContainer === true || (measure.unit === null && measure.isCup);
  return isVessel ? !isInside : measure.unit !== null;
}
