import { readAddition } from "./addition";
import { withRaw } from "./food-words";
import { type Purpose, purposeOf, saysSmall, type State, stateOf } from "./line-hints";
import { isNoFood, kindsOf } from "./line-words";
import { CONTAINER_NAMES, isContainer, MEASURE, type Measure, measureOf, startsWithMeasure } from "./measures";
import { GRAMS, MILLILITRES, type Quantity, type Unit } from "./units";

// Reads an ingredient line without AI: every amount in it, and all words that matter. What the app may
// take for certain depends on that, as only a reading that leaves nothing out can be.

const MAX_LENGTH = 500;
/** For one line, in any unit. */
export const MAX_AMOUNT = 100_000;

export const FRACTIONS: Record<string, number> = {
  "½": 1 / 2, "¼": 1 / 4, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};
export const SIGNS = Object.keys(FRACTIONS).join("");

/**
 * "1 1/2", "1/2", "1½", "1,5" and "1’000". Not "1.000", which is a thousand in Germany and one elsewhere:
 * no part of a longer number may pass for a whole one.
 */
const NUMBER = String.raw`(?:\d{1,3} \d{1,2}[/⁄]\d{1,2}|\d{1,2}[/⁄]\d{1,2}|(?:\d{1,3}(?:[’']\d{3})+|\d{1,6})(?:[.,]\d{1,2}| ?[${SIGNS}])?|[${SIGNS}])(?![.,’'/⁄]?[\d${SIGNS}])`;
export const AMOUNT = String.raw`(${NUMBER})(?: ?(?:[-‐-―−]|bis|oder|to|or|ou|a|à|o) ?(${NUMBER}))?`;
const TYPED = new RegExp(`^${AMOUNT}$`, "iu");
const SIZE =
  String.raw`(?:mittel|m\.-)?gro(?:ss|ß)\p{L}{0,2}|klein\p{L}{0,2}|mittel|mittlere?|mini|large|medium|small|big|` +
  "petite?s?|gros|grande?s?|moyen(?:ne)?s?|piccol[aoei]|grandi";
/** How full a spoon is. An ordinary one is neither, so it counts the same. */
export const FILLED = String.raw`(?:gestr\p{L}*|geh(?:äuft\p{L}*)?|level|heap(?:ed|ing)|ras(?:e?s?|as?|[io])|colmad[ao]s?|bombée?s?|bonnes?|belles?|colm[aoei])(?!\p{L})\.?`;
/** An amount anywhere in a line, or two that are multiplied, as in "2 x 250 g", and the word after it. No "70 %", "180 °C" or "200-g-Packung". */
const WRITTEN = new RegExp(
  String.raw`(?<![\d.,’'/⁄${SIGNS}\p{L}])${AMOUNT}(?! ?[%°]|-\p{L})(?: ?[x×](?= ?\d) ?${AMOUNT})?(?: ?[x×](?!\p{L}))?((?: ${FILLED})?(?: (${SIZE}|(?:gr|kl)\.(?= ?(?:${CONTAINER_NAMES})(?!\p{L})))(?= ))?(?: ?(${MEASURE})(\.?))?)`,
  "giu",
);

/** What somebody typed as an amount. Null if the field is empty, undefined if it makes no sense. */
export function readAmount(typed: string): Quantity | undefined {
  const text = tidy(typed);
  if (text === "") return null;
  const [, from, to] = TYPED.exec(text) ?? [];
  return from === undefined ? undefined : (toQuantity(from, to) ?? undefined);
}

export type Amount = { quantity: Quantity; unit: Unit | null };

type Counted = { count: NonNullable<Quantity>; written: Amount };

export type ReadLine = Amount & {
  /** What the line calls its food, with all other words that matter. */
  name: string;
  /** The same without how it is prepared, if that is something else. */
  plainName: string;
  /** Everything beside the amounts, so the same for the same line with another amount. */
  wording: string;
  /** Whether the amount is the only way to understand the line. Then no number is left out. */
  isClear: boolean;
  hasAmount: boolean;
  /** Every amount in the line, also as part of another: 2 packs, 150 g and 300 g. */
  amounts: Amount[];
  /** Baking paper, or the title of a part of the list. */
  isNoFood: boolean;
  /** Whether the food comes from a can or a jar, which can make it another one: canned lentils are cooked. */
  isCanned: boolean;
  /**
   * What stands on each can or jar, and how many there are. Null if the line does not say. `isDrained` if that
   * is the weight without the liquid.
   */
  can: { count: NonNullable<Quantity>; each: Amount; isSmall: boolean; isDrained: boolean } | null;
  /** Whether the line speaks of a drained weight. Only "drained" can be what to do with the can. */
  isDrained: boolean;
  /** Several pieces with a weight, as in "4 Pouletbrüstchen (600 g)". It can be that of all of them, or of each. */
  pieces: Counted | null;
  /** The same for several cans with one drained weight: "2 Dosen (Abtropfgewicht 480 g)", or big ones. */
  drainedCans: (Counted & { hasSize: boolean }) | null;
  /** What can turn the food or its amount into something else. That depends on the food, see doubts.ts. */
  purpose: Purpose | null;
  state: State | null;
};

const PLURAL = /(\p{L}{3}|\bei)(?:\((?:n|en|e|er|s|es|x)\)|\/-?(?:n|en|e|er|s|es)(?!\p{L}))/giu;
/** Joined to one word, the number of a flour is no amount. The French write "T45", and Italians "farina 00". */
const FLOUR_TYPE = /(?<!\p{L})(?:(?:type?|tipo)[.-]? ?|t(?=[456]5(?!\d))|(?<=farina )(?=00?(?![.,]?\d)))(\d{1,4})(?!\d)/giu;
const QUOTED_TYPE = /["“”«]\s?(00?)\s?["“”»]/gu;
const JOINED_TYPE = /(?<!\p{L})Typ(\d+)/gu;

export function readLine(line: string): ReadLine {
  const text = withDigits(tidy(line).replace(PLURAL, "$1").replace(QUOTED_TYPE, "$1").replace(FLOUR_TYPE, "Typ$1"));
  // How much fat or cocoa it has belongs to the name of the food.
  const { found, rest: written } = findAmounts(readAddition(text).named.replace(/(\d) %/g, "$1%"));
  const isCanned = found.some(isInContainer) || FROM_CAN.test(written);
  const rest = (isCanned ? withoutContainer(written) : written).replace(TO_BE_COOKED, "");
  const { name, plainName, count } = namesIn(rest);
  const [only] = found;
  if (only && found.length === 1 && count && !only.measure) only.measure = { unit: count, factor: 1, clear: true };
  for (const amount of found) {
    if (amount.measure?.pieceOf?.test(plainName)) amount.measure = { unit: "stueck", factor: 1, clear: true };
  }
  // What is no part of an amount stands for something that is not understood.
  const isRead = !found.some(isFractionOrRange) && !UNREAD.test(rest.replace(PERCENT, "").replace(JOINED_TYPE, ""));
  const joined = joinSame(found);
  const meant = isRead ? meaningOf(joined) : undefined;
  const first = found[0] && partOf(found[0]);
  const { quantity, unit } = meant ?? first ?? NOTHING;
  const isDrained = SAYS_DRAINED_WEIGHT.test(text);
  const isSmall = saysSmall(line);
  const drained = isRead ? drainedOf(joined, isDrained) : null;
  const content = drained && isOfOneCan(joined, drained) ? drained : meant ? contentOf(joined, meant) : null;
  const can = content && { isDrained, ...content, isSmall };
  return {
    quantity, unit,
    name: name.replace(JOINED_TYPE, "Typ $1"),
    plainName: plainName.replace(JOINED_TYPE, "Typ $1"),
    wording: rest,
    isClear: meant !== undefined,
    hasAmount: found.length > 0 || !isRead,
    // "1 x 400 g tin" is also one tin.
    amounts: [...found.flatMap(allOf), ...(meant ? [meant] : []), ...(can ? [{ quantity: can.count, unit: "dose" as const }] : [])],
    isNoFood: isNoFood(line),
    isCanned,
    can,
    isDrained,
    pieces: isRead && !meant ? piecesIn(joined) : null,
    drainedCans:
      drained?.isDrained && !can && !isSmall
        ? { count: drained.count, written: drained.each, hasSize: joined.some(isPackOfSomeSize) }
        : null,
    purpose: purposeOf(readAddition(line).own),
    state: stateOf(withRaw(line)),
  };
}

/** Whether a line starts like most ingredients do. */
export const startsWithAmount = (line: string): boolean => START.test(tidy(line));

const NOTHING: Amount = { quantity: null, unit: null };

/** Whether two amounts say the same, such as 0.5 kg and 500 g. Without a unit, pieces are meant. */
export function isSameAmount(a: Amount, b: Amount): boolean {
  const [one, other] = [inSmallUnit(a), inSmallUnit(b)];
  if (!one || !other) return one === other;
  const isClose = (x: number, y: number) => Math.abs(x - y) <= 0.005 * y;
  return one.unit === other.unit && isClose(one.min, other.min) && isClose(one.max, other.max);
}

function inSmallUnit({ quantity, unit }: Amount) {
  if (!quantity) return null;
  const [grams, millilitres] = [GRAMS[unit ?? "stueck"], unit && isVolume(unit) ? MILLILITRES[unit] : undefined];
  const factor = grams ?? millilitres ?? 1;
  return { min: quantity.min * factor, max: quantity.max * factor, unit: grams ? "g" : millilitres ? "ml" : (unit ?? "stueck") };
}

const isVolume = (unit: Unit) => unit === "ml" || unit === "dl" || unit === "l";

/** An amount of a line. `before` and `after` are the texts up to the next one. */
type Found = {
  /** The first number of a product. */
  count: Quantity;
  each: NonNullable<Quantity>;
  measure: Measure | undefined;
  /** "4/5" and "3/4" */
  hasSlash: boolean;
  /** "gross" or "klein" before the measure. */
  hasSize: boolean;
  before: string;
  after: string;
};

/** All amounts, and the line without them. "|" stands where one was. */
function findAmounts(text: string): { found: Found[]; rest: string } {
  const found: Found[] = [];
  const pieces: string[] = [];
  let end = 0;
  for (const match of text.matchAll(WRITTEN)) {
    const [all, from, to, eachFrom, eachTo, tail, size, word, stop] = match;
    const count = eachFrom === undefined ? null : toQuantity(from!, to);
    const each = eachFrom === undefined ? toQuantity(from!, to) : toQuantity(eachFrom, eachTo);
    if (!each || (eachFrom !== undefined && !count)) continue;
    const measure = word === undefined ? undefined : measureOf(word, stop !== "", each.max);
    pieces.push(text.slice(end, match.index));
    end = match.index + all.length - (measure ? 0 : tail!.length);
    found.push({ count, each, measure, hasSlash: /^[2-9][/⁄]\d+$/.test(from!), hasSize: size !== undefined, before: "", after: "" });
  }
  pieces.push(text.slice(end));
  found.forEach((amount, index) => Object.assign(amount, { before: pieces[index], after: pieces[index + 1] }));
  return { found, rest: pieces.join("|") };
}

/** "4/5 pomodori" are four or five, and "3/4 Zwiebel" is less than one. Nobody writes "4/5 cups" for four or five of them. */
const isFractionOrRange = ({ hasSlash, measure }: Found) => hasSlash && measure === undefined;

/** The amount in one of our units, if it has one. */
function partOf({ count, each, measure }: Found): Amount | undefined {
  if (measure?.unit === null) return undefined;
  return { quantity: times(times(each, count ?? ONE), one(measure?.factor ?? 1)), unit: measure?.unit ?? null };
}

/** With the parts of a product, and the bare number of a measure that is none of our units. */
function allOf(found: Found): Amount[] {
  const { count, each, measure } = found;
  const isOurs = measure === undefined || (measure.unit !== null && measure.factor === 1);
  const bare = [...(count ? [count] : []), ...(isOurs ? [] : [each])].map((quantity) => ({ quantity, unit: null }));
  return [partOf(found), partOf({ ...found, count: null }), ...bare].filter((amount) => amount !== undefined);
}

/** Amounts that say the same twice become one, as in "225g/8oz" or "1 Pfund (500 g)". */
function joinSame(found: Found[]): Found[] {
  return found.reduce<Found[]>((joined, amount) => {
    const last = joined.at(-1);
    if (!last || !isAttached(amount)) return [...joined, amount];
    // In "2 x 400g/14oz tins", the second is the size of one.
    const isEachSame = last.count !== null && weighSame({ ...last, count: null }, amount);
    if (!isEachSame && !weighSame(last, amount)) return [...joined, amount];
    // Rather what the line says itself than what we converted.
    const isConverted = last.measure?.unit && last.measure.factor !== 1;
    const kept = isConverted ? amount : last;
    return [...joined.slice(0, -1), { ...kept, count: isEachSame ? last.count : kept.count, before: last.before, after: amount.after }];
  }, []);
}

function weighSame(a: Found, b: Found): boolean {
  const [one, other] = [weightOf(a), weightOf(b)];
  return one !== null && other !== null && [one.min / other.min, one.max / other.max].every((ratio) => Math.abs(ratio - 1) < 0.06);
}

/** In grams or millilitres, which are close enough to recognise the same amount. */
function weightOf(found: Found): Quantity {
  const amount = isWeight(found) ? inSmallUnit(partOf(found)!) : null;
  return amount && { min: amount.min, max: amount.max };
}

/** What a line with one amount says, or with two that explain each other. All else is up to a person. */
function meaningOf(found: Found[]): Amount | undefined {
  const [first, second] = found;
  if (!first) return NOTHING;
  if (found.some(({ measure }) => measure?.unit && !measure.clear) || found.length > 2) return undefined;
  if (!second) return isPackOfSomeSize(first) ? undefined : partOf(first);
  const [weight, other] = isWeight(second) ? [second, first] : [first, second];
  if (!isWeight(weight) || isWeight(other)) return undefined;
  // "2 (400 g) cans" are cans of that size.
  if (isEach(second) || isBeforeContainer(second)) {
    const { quantity, unit } = partOf(second) ?? NOTHING;
    return weight === second ? { quantity: times(quantity, times(first.each, first.count ?? ONE)), unit } : undefined;
  }
  if (!isAttached(second)) return undefined;
  // "2 Dosen (400 g)" can mean each or both, but nobody weighs every single spoon.
  const isOne = !first.count && first.each.min === 1 && first.each.max === 1;
  const isTotal = weight === first || isOne || isSpoonOrCup(first) || TOTAL.test(second.before) || TOTAL.test(second.after);
  return isTotal ? partOf(weight) : undefined;
}

/** Without its weight, nobody knows how big a big can is. */
const isPackOfSomeSize = ({ measure, hasSize, after }: Found) =>
  (measure?.isContainer || measure?.unit === "packung") && (hasSize || SIZE_AFTER.test(after) || SIZE_ALONE.test(after));

function piecesIn(found: Found[]): ReadLine["pieces"] {
  const [pieces, weight] = found;
  if (!pieces || !weight || found.length > 2 || !isWeight(weight) || !isAttached(weight)) return null;
  const isCounted = !pieces.count && pieces.each.min > 1 && (!pieces.measure || pieces.measure.unit === "stueck");
  return isCounted ? { count: pieces.each, written: partOf(weight)! } : null;
}

type Content = { count: NonNullable<Quantity>; each: Amount; isDrained?: boolean };

/** What stands on one can, if all of them together weigh what is `meant`. */
function contentOf(found: Found[], meant: Amount): Content | null {
  const count = countCans(found);
  if (!count || !meant.quantity || !isWeightUnit(meant.unit)) return null;
  const { min, max } = meant.quantity;
  return { count, each: { quantity: { min: min / count.min, max: max / count.max }, unit: meant.unit } };
}

function countCans(found: Found[]): Quantity {
  const container = found.find(isInContainer);
  if (!container) return null;
  if (!isBeforeContainer(container)) return container.each;
  // In "2 x 400 g cans" and "1 (400 g) can", the word follows the weight.
  return container.count ?? (container === found[0] ? ONE : found[0]!.each);
}

/** The drained weight, alone or beside the one with the liquid: "400 g, Abtropfgewicht 240 g". */
function drainedOf(found: Found[], isNamed: boolean): Content | null {
  const count = countCans(found);
  const weights = found.filter(isWeight);
  const [drained, ...others] = weights.filter(isDrained);
  const [whole, ...more] = weights.filter((weight) => weight !== drained);
  if (!count || !drained || others.length > 0 || more.length > 0) return null;
  if (whole && weightOf(whole)!.min <= weightOf(drained)!.max) return null;
  // "400 g abgetropft" alone can also be what to do with a can of 400 g.
  return { count, each: partOf(drained)!, isDrained: whole !== undefined || isNamed };
}

/** Of several cans, it can be the weight of all of them. */
const isOfOneCan = (found: Found[], { count }: Content) =>
  count.max === 1 || found.some((amount) => isWeight(amount) && (isEach(amount) || isBeforeContainer(amount)));

const isEach = ({ before, after }: Found) => EACH_BEFORE.test(before) || EACH_AFTER.test(after);
const isDrained = ({ before, after }: Found) => DRAINED_BEFORE.test(before) || DRAINED_AFTER.test(after);
const isBeforeContainer = (found: Found) => isWeight(found) && isContainer(NEXT_WORD.exec(found.after)?.[1] ?? "");
const isInContainer = (found: Found) => found.measure?.isContainer === true || isBeforeContainer(found);
/** Grams, and the volumes that are printed on a pack. */
export const isWeightUnit = (unit: Unit | null) => unit !== null && (GRAMS[unit] !== undefined || isVolume(unit));
const isWeight = ({ measure }: Found) => measure !== undefined && isWeightUnit(measure.unit);
const isSpoonOrCup = ({ measure }: Found) =>
  measure !== undefined && (measure.unit === null ? measure.isCup : measure.unit === "el" || measure.unit === "tl");

const ABOUT = String.raw`(?:(?:ca|circa|etwa|about|approx|aprox|env|environ)\.? ?)?`;
const SIZE_AFTER = /^ ?(?:(?:grande|pequeñ[ao])s?|grandi|piccol[aoei])(?!\p{L})/iu;
/** "1 Dose Bohnen (gross)", but not "1 Dose Bohnen, klein gehackt". */
const SIZE_ALONE = new RegExp(String.raw`[ ,;(](?:${SIZE}|grandes?|pequeñ[ao]s?) ?(?:[,;()]|$)`, "iu");
const NEXT_WORD = /^[) ]*(\p{L}+)/u;
const WORD_AFTER_AMOUNT = /\|([) ]*)(\p{L}+)/gu;
/** What is drained is what counts of a can anyway. Without a can, drained lentils are cooked ones. */
const DRAINED_WEIGHT = String.raw`(?:abtropfgew(?:icht)?|atg|einwaage|abgetropft gewogen|drained weight|peso (?:neto )?escurrido|poids (?:net )?égoutté|peso (?:netto )?sgocciolato)`;
const SAID_DRAINED = String.raw`(?:${DRAINED_WEIGHT}|abgetropft\p{L}*|drained|escurrid[oa]s?|égouttée?s?|sgocciolat[aoei]|scolat[aoei])`;
const NOT_NEGATED = String.raw`(?<!\p{L}|(?<!\p{L})(?:nicht|ohne|kein|not|un|no|non|sans|senza|pas)[ -])`;
const DRAINED = new RegExp(String.raw`${NOT_NEGATED}${SAID_DRAINED}(?!\p{L})`, "giu");
const SAYS_DRAINED_WEIGHT = new RegExp(String.raw`${NOT_NEGATED}${DRAINED_WEIGHT}(?!\p{L})`, "iu");
const DRAINED_BEFORE = new RegExp(String.raw`${NOT_NEGATED}${SAID_DRAINED}[.:]* ?(?:(?:à|je|jeweils|von|of|de|di) ?)?${ABOUT}$`, "iu");
const DRAINED_AFTER = new RegExp(String.raw`^ ?${SAID_DRAINED}(?!\p{L})`, "iu");
/** Not every "tin", as that can be one for baking. */
const SOME_CAN = "(?:dose|büchse|glas|konserve|can|tin|jar|lata|bote|bo[iî]te|conserve|bocal|scatola|lattina|barattolo)";
const FROM_CAN = new RegExp(
  String.raw`(?<!\p{L})(?:(?:aus (?:der|dem|einer|einem)|from (?:a|the)|de|en|in) ${SOME_CAN}|canned|tinned)(?!\p{L})|\(${SOME_CAN}\)`,
  "iu",
);
const withoutContainer = (rest: string) =>
  rest
    .replace(WORD_AFTER_AMOUNT, (all, between: string, word: string) => (isContainer(word) ? `|${between}` : all))
    .replace(FROM_CAN, "")
    .replace(DRAINED, "");

/** All food is, so this belongs to no name. */
const TO_BE_COOKED = /(?<!\p{L})to be cooked(?!\p{L})/iu;

const START = new RegExp(`^${ABOUT}${AMOUNT}`, "iu");
const EACH_BEFORE = new RegExp(String.raw`(?:^|[ (,])(?:à|a|á|je|jeweils|zu|de|of|da|di) ?(?:je |jeweils )?${ABOUT}$`, "iu");
const EACH_AFTER = /^ ?(?:each|jeweils|pro|cada un[ao]|c\/u|chacune?|ciascun[ao]|l[’'](?:une?|un[ao]))(?!\p{L})/iu;
const ALL_TOGETHER = "(?:insgesamt|(?:au )?total|zusammen|gesamt|en tout|in tutto|in totale)";
const TOTAL = new RegExp(String.raw`(?:^|[ (,])${ALL_TOGETHER}(?!\p{L})`, "iu");
const ATTACHED_BEFORE = new RegExp(String.raw`[(/=,] ?${ABOUT}(?:${ALL_TOGETHER} ?${ABOUT})?$`, "iu");

/** Whether an amount explains the one before it: in brackets, after a slash, or after a comma. */
function isAttached({ before, after }: Found): boolean {
  if (!ATTACHED_BEFORE.test(before)) return false;
  // "1 cup/125g flour" and "1 Dose/400 g Pelati" go on with the food.
  if (/\/ ?$/.test(before)) return true;
  // In "1 Ei, 200 g Mehl" and "200 g Butter (2 EL für die Form)", it is about something else.
  const own = after.split(/[),/;]/)[0]!.replace(TOTAL, "");
  return !/\p{L}/u.test(own);
}

/**
 * The words that matter: those of the first part that has any, up to a comma or a bracket, and all that
 * stand further on. So "Linsen, gekocht" are no "Linsen".
 */
function namesIn(rest: string): { name: string; plainName: string; count?: Unit } {
  const parts = withArticlesApart(rest)
    // "3,5 %" is one number, and the only thing that tells two kinds of milk apart.
    .split(/[|;:()[\]+&/–—]|(?<!\d),|,(?!\d)| [-*•] /)
    .map((part) => part.replace(/^[^\p{L}\d]+|(?<!Typ\d{0,3})[^\p{L}%]+$/gu, "").split(/ +/).filter(Boolean))
    .filter((words) => words.length > 0)
    .map((words) => ({ words, kinds: kindsOf(words) }));
  const place = Math.max(parts.findIndex(({ kinds }) => kinds.includes("telling")), 0);
  const { words = [], kinds = [] } = parts[place] ?? {};
  const others = parts.flatMap((part, index) => (index === place ? [] : part.words.filter((_word, at) => part.kinds[at] === "telling")));
  const between = (isKept: (index: number) => boolean) => {
    const kept = words.map((_word, index) => index).filter(isKept);
    // "De thé" and "di more" are tea and blackberries, though both look like small English words.
    return kept.length > 0 ? words.slice(kept[0], kept.at(-1)! + 1) : words.slice(Math.max(words.findIndex((word) => /\p{L}{3}/u.test(word)), 0));
  };
  const own = between((index) => kinds[index] !== "small");
  const plain = between((index) => kinds[index] === "telling");
  // "2 Knoblauchzehen" and "2 garlic cloves" are counted like "2 Zehen Knoblauch".
  const joined = (name: string[]) => [...name, ...others].join(" ").replace(ARTICLE_APART, "$1");
  const cloves = /^(\p{L}{3,}?)(?:zehen?| cloves?)$/iu.exec(joined(plain));
  if (cloves) return { name: cloves[1]!, plainName: cloves[1]!, count: "zehe" };
  return { name: joined(own), plainName: joined(plain) };
}

/** "d’ huile d’ olive", as what is before the apostrophe is a word of its own. Not in "Grandma's". */
const SHORT_ARTICLE = String.raw`(?<!\p{L})((?:d|l|dell|all|dall|nell|sull|un)[’'])`;
const ARTICLE_TOGETHER = new RegExp(String.raw`${SHORT_ARTICLE}(?=\p{L})`, "giu");
const ARTICLE_APART = new RegExp(`${SHORT_ARTICLE} `, "giu");
const withArticlesApart = (text: string) => text.replace(ARTICLE_TOGETHER, "$1 ");

export const DIGITS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, dutzend: 12,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12,
  un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, docena: 12,
  une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, douzaine: 12,
  due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, dozzina: 12,
};
export const COUNTED = Object.keys(DIGITS).join("|");
const HALF = "halbe[rsn]?|half(?: an?)?|medi[ao]|demie?|mezz[ao]";
const START_HALF = new RegExp(String.raw`^(?:(?:eine?|einen|an?|one|une?|una|1(?= demi)) )?(?:${HALF}) `, "iu");
/** "Un demi-citron" is half of one, but "demi-écrémé" and "demi-sel" are kinds of milk and butter. */
const HALF_JOINED = /^((?:(?:une?|1) )?demie?)-(?!(?:sel|écrémé|crème|glace)(?!\p{L}))/iu;
const START_COUNT = new RegExp(String.raw`^(${COUNTED}) (?:(bis|oder|to|or|ou|à|o|a) (${COUNTED}) )?(?!(?:paar|wenig|bisschen|few|little|bit|poco|peu|po[’']?|${HALF})(?!\p{L}))`, "iu");
const PERCENT = /\d{1,3}(?:[.,]\d{1,2})?%/g;
/**
 * Numbers that are left over, as in "1 halbe Zwiebel", which is not one. Not the Spanish "once", as rice is
 * "rinsed once", nor what is done with "Mehl, sieben und beiseitestellen".
 */
const UNREAD = /[\d½¼¾⅓⅔⅛⅜⅝⅞]|(?<!\p{L})(?:zwei|drei|vier|fünf|sechs|sieben(?= (?!und )\p{L})|acht|neun|zehn|elf|zwölf|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|deux|trois|quatre|cinq|sept|huit|neuf|dix|onze|douze|due|tre|quattro|cinque|sei|sette|otto|nove|dieci|undici|dodici|halbe[rsn]?|half|medi[ao](?! ?(?:[|,;)]|$))|(?<=(?<!\p{L})y )medi[ao]|demie?(?!-)|mezz[ao]|anderthalb|eineinhalb|viertel|quarter|cuarto|dutzend|dozen|docena|douzaine|dozzina|paar|paire|paio)(?!\p{L})/iu;

/** "3/4 de litre de lait" */
const FRACTION_OF = new RegExp(
  String.raw`(?<=(?:\d[/⁄]\d{1,2}|[${SIGNS}]) ?) d[ei] (?=(?:litres?|litros?|kilos?|chilo|livre|tasse|taza|tazza|k?g|[dc]?l)(?!\p{L})|(?:cuill|cuchara|cucchiai)\p{L})`,
  "giu",
);

/** With digits for a number that is written out at the start, and one before "Prise Salz". */
function withDigits(text: string): string {
  const spaced = text.replace(/(?<=\p{L})\/(?=\d)/gu, " / ").replace(/\bfl\.? ?oz\b/gi, "floz").replace(HALF_JOINED, "$1 ").replace(/^un[’'](?=\p{L})/iu, "un ")
    .replace(/^mezz[’'](?=\p{L})/iu, "mezzo ").replace(FRACTION_OF, " ");
  if (START_HALF.test(spaced)) return spaced.replace(START_HALF, "½ ");
  const counted = START_COUNT.exec(spaced);
  if (counted) {
    const [all, from, joint, to] = counted;
    const digit = (word: string) => DIGITS[word.toLowerCase()];
    return `${digit(from!)} ${joint ? `${joint} ${digit(to!)} ` : ""}${spaced.slice(all.length)}`;
  }
  return startsWithMeasure(spaced) && /^\p{L}+\.? \p{L}/u.test(spaced) ? `1 ${spaced}` : spaced;
}

const one = (amount: number) => ({ min: amount, max: amount });
const ONE = one(1);
const times = (a: Quantity, b: Quantity): Quantity => a && b && { min: a.min * b.min, max: a.max * b.max };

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
