import { AMOUNT, COUNTED, DIGITS, SIGNS } from "./ingredient-line";
import { MEASURE, measureOf } from "./measures";

// Whether a step of a recipe names amounts. Those are for the servings of the recipe, as nobody converts them.

const JOINT = "(?:und|and|y|et|e)";
const UNTIL_WORD_ENDS = String.raw`(?!\p{L})`;
/** What stays the same however much is cooked: times, temperatures, lengths, and how many times. */
const FIXED_UNITS = [
  "grad|degr[eé]e?s?|grados?|gradi|watts?|vatios?",
  "min|mins|minuten?|minutes?|minutos?|minut[oi]|minütig\\p{L}*",
  "std|stdn|stunden?|stündig\\p{L}*|h(?:\\d{1,2})?|hrs?|hours?|horas?|heures?|or[ae]",
  "s|sek|sekunden?|secs?|seconde?s?|seg|segundos?|second[oi]",
  "tage?n?|days?|d[ií]as?|wochen?|weeks?|semanas?|nächten?|nights?|noches?|jours?|giorn[oi]|semaines?|settiman[ae]|nuits?|nott[ei]",
  "cm|mm|zentimetern?|millimetern?|centimet(?:re|er)s?|millimet(?:re|er)s?|cent[ií]metros?|mil[ií]metros?|centimètres?|millimètres?|centimetr[oi]|millimetr[oi]|zoll|inch|inches|pulgadas?|pouces?|pollic[ei]",
  "mal|times|vez|veces|fois|volt[ae]|x(?! ?\\d)",
  "teile?n?|hälften|schichten|halves|layers|partes|mitades|capas|parts?|parties|part[ei]|moitiés|metà|couches|strati",
].join("|");
const FIXED = new RegExp(
  String.raw`(?<![\d${SIGNS}\p{L}]|\d[.,’'])(?:${AMOUNT} ${JOINT} )?${AMOUNT}[ -]?(?:[°º%]|(?:${FIXED_UNITS})${UNTIL_WORD_ENDS})`,
  "giu",
);
/** Celsius and Fahrenheit without their sign. A small "c" is a cup. */
const HEAT = new RegExp(String.raw`\d{2,3} ?[CF]${UNTIL_WORD_ENDS}`, "gu");
/** Numbers that name something. */
const NAMED = /(?<!\p{L})(?:stufe|gas mark|level|nivel|niveau|livello|thermostat|th\.|schritt|step|paso|étape|passo|passaggio|typ|type|tipo) ?\d{1,4}/giu;

/**
 * Words that are a number in one language and something else in another: "once" in English, the oven in French, "es sei
 * denn" in German, "due to" in English, and a new pan in French.
 */
const NO_NUMBER = [
  String.raw`once(?!\p{L})`,
  String.raw`(?<=(?<!\p{L})(?:le|au|du|un|ce|votre|hors|de) )four(?!\p{L})|four (?:à|chaud|préchauffé|traditionnel|ventilé)(?!\p{L})`,
  String.raw`(?<=es )sei(?!\p{L})|sei (?:denn|vorsichtig)(?!\p{L})`,
  String.raw`due to(?!\p{L})`,
  String.raw`(?<=(?<!\p{L})(?:moule|plat) )neuf(?!\p{L})`,
].join("|");
const NUMBER_WORD = new RegExp(String.raw`(?<!\p{L})(?!${NO_NUMBER})(?:${COUNTED})(?![\p{L}-])`, "giu");
/** In "a fuego medio", it is no half, and "half of the onions" is as much of them as there is. */
const HALF =
  /(?<!\p{L}|(?:fuego|temperatura|potencia|fuoco|fiamma) )(?:halbe[rsn]?|half(?! (?:of|the)(?!\p{L}))|medi[ao]|demie?|mezz(?:[ao]|(?=[’'])))(?=[ ’'-]\p{L})(?![ -](?:höhe|menge|altura|altezza|cottura|sel|écrémé|crème)(?!\p{L}))(?: an?(?!\p{L})|[’'-])?/giu;
/** "An hour and a half": the half belongs to the hour. */
const TIME_AND_A_HALF = /(?<!\p{L})(heures?|or[ae]) (?:et|e) (?:demie?|mezz[ao])(?!\p{L})/giu;
const ONE_AND_A_HALF = /(?<!\p{L})(?:anderthalb|eineinhalb)(?!\p{L})/giu;
const ARTICLE = "(?:eine?|eine[mnr]|an?|one|une?|uno|una)";
/** Before a measure, a quarter and "a" are amounts: "a pan" is not, and "in a tin" is where something goes, or "avec une cuillère" what it is done with. */
const BEFORE_MEASURE = new RegExp(
  String.raw`(?<!\p{L})((?:in|into|en|dans|nel|nella|avec|con) )?(?:(?:${ARTICLE} )?(?:viertel|quarter|cuarto|quart|quarto)(?: (?:of an?|of|an?|de|di))?|${ARTICLE}) (${MEASURE})`,
  "giu",
);

/** In "Das Mehl sieben", it is no seven. That one stands before a noun: "sieben Eier". */
const SIFT = /(?<!\p{L})[Ss]ieben(?! \p{Lu})/gu;

export function mentionsAmounts(step: string): boolean {
  const inDigits = step
    .replace(/\s+/g, " ")
    .replace(SIFT, "")
    .replace(ONE_AND_A_HALF, "1½")
    .replace(TIME_AND_A_HALF, "$1")
    .replace(HALF, "½")
    .replace(NUMBER_WORD, (word) => (DIGITS[word.toLowerCase()] === 1 ? word : String(DIGITS[word.toLowerCase()])))
    .replace(BEFORE_MEASURE, (all, inside: string | undefined, word: string) => (isMeasure(word, inside !== undefined) ? "1" : all));
  const left = [NAMED, HEAT, FIXED].reduce((text, fixed) => text.replace(fixed, ""), inDigits);
  return new RegExp(`[\\d${SIGNS}]`, "u").test(left);
}

function isMeasure(word: string, isInside: boolean): boolean {
  const measure = measureOf(word, false, 1);
  if (!measure) return false;
  // A spoon without a word for its size is one to stir with, wherever nothing else says so.
  const isTool = measure.isContainer === true || (measure.unit === null && measure.isCup) || measure.unit === "el";
  return isTool ? !isInside : measure.unit !== null;
}
