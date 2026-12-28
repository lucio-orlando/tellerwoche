/**
 * How the names of foods are compared. The build of the food data and the search in the database both
 * use these rules, so a term and a question about it always look the same.
 */

const MAX_LENGTH = 200;
const MAX_WORDS = 8;
const MAX_WORD_LENGTH = 40;

/** Foods are bought raw, so the source's word for that says nothing new. */
const IMPLIED = ["roh"];

const NOT_COOKED = /(?<!\p{L})(?:(?:(?:noch )?nicht |un)gekocht(?:e[mnrs]?)?|not (?:yet )?cooked|uncooked|to be cooked|sin (?:cocer|cocinar)|non (?:cuite?s?|cott[aeio]))(?!\p{L})/giu;
/** "Reis, ungekocht" is raw. Its words alone would tell of cooked rice. */
export const withRaw = (text: string) => text.replace(NOT_COOKED, "roh");

/** Leaves most foods the same, but not those that are only known dried or in oil. */
const FRESH = "frisch";

/** Words that leave the food and its values the same. */
const NEUTRAL = [
  FRESH, "bio", "gross", "mittelgross", "klein", "reif", "kalt", "warm", "lauwarm", "heiss", "weich",
  "extra", "vergine", "nativ", "kaltgepresst",
];

/** Words that make it another food, or perhaps another one. */
const DISTINGUISHING = [
  "rot", "grün", "gelb", "weiss", "schwarz", "braun", "hell", "dunkel", "süss", "mild", "scharf", "mager", "ganz", "fein", "grob",
  "gekocht", "gedämpft", "gedünstet", "gebraten", "gebacken", "geschmort", "geröstet", "frittiert", "geräuchert",
  "getrocknet", "gefriergetrocknet", "tiefgekühlt", "konserve", "eingelegt", "abgetropft", "gemahlen", "gehackt",
  "gerieben", "gewürfelt", "geschnitten", "geschält", "ungeschält", "gesalzen", "ungesalzen", "gezuckert", "ungezuckert",
];

/** Different words for the same quality. */
const SAME_QUALITY: Record<string, string> = {
  dose: "konserve", dosen: "konserve", büchse: "konserve", tk: "tiefgekühlt", gefroren: "tiefgekühlt",
  gedörrt: "getrocknet", trocken: "getrocknet", dunkle: "dunkel", dunkler: "dunkel", dunkles: "dunkel", dunklen: "dunkel",
};

const ENDINGS = ["", "e", "er", "es", "en", "em"];

/**
 * As typed on a keyboard without umlauts, with "ue" for "ü" or just "u". Both sides are written this
 * way before they are compared, so it does not matter that this also shortens the "ue" in "Steuer".
 */
export const withoutUmlauts = (text: string) =>
  text.replace(/ä|ae/g, "a").replace(/ö|oe/g, "o").replace(/ü|ue/g, "u");

const QUALITIES = new Map(
  [...IMPLIED, ...NEUTRAL, ...DISTINGUISHING].map((word) => [word, word] as const)
    .concat(Object.entries(SAME_QUALITY))
    .map(([word, quality]) => [withoutUmlauts(word), quality]),
);

/** Lower case, without punctuation and accents. Umlauts stay, as "Öl" is no "Ol". */
function allWords(text: string): string[] {
  return text
    .slice(0, MAX_LENGTH)
    .normalize("NFKC")
    // Soft hyphens and other invisible characters from websites.
    .replace(/\p{Cf}/gu, "")
    .toLowerCase()
    .replaceAll("ß", "ss")
    .replaceAll("œ", "oe")
    .replace(/[^\x00-\x7fäöü]/g, (letter) => letter.normalize("NFD").replace(/\p{M}/gu, ""))
    .split(/[^\p{L}\p{N}]/u)
    .filter(Boolean);
}

/** The first words, cut to a length that is quick to compare. */
export const plainWords = (text: string) =>
  allWords(text)
    .slice(0, MAX_WORDS)
    .map((word) => word.slice(0, MAX_WORD_LENGTH));

/** A name as a household confirms it. Longer ones are not remembered, as two of them could look the same. */
export const MAX_WORDING_LENGTH = MAX_LENGTH;
export const wordingOf = (name: string) => allWords(name).join(" ");

/** Whether a name is compared as a whole. Of a longer one, only the first words are. */
export const isShortName = (name: string) => name.length <= MAX_LENGTH && allWords(name).length <= MAX_WORDS;

/**
 * Ends of names that make them a dish, whatever stands before. "Dill-Sauce" is no dill, which would even
 * count as nothing.
 */
const DISH = /(?:sauce|sosse|suppe|dressing|dip|marinade|paste|risotto|kuchen|wurst|eintopf|pfanne|likör|mousse|creme)$/;

/** Dishes that are called like the spice in them: "Pouletcurry", "Linsen-Chili" and "Rehpfeffer". */
const SPICE_DISH = /(?:.(?:curry|chill?i)s?|(?:reh|hirsch|hasen?|kaninchen|g[aäe]ms|wild(?:schwein|sau)?|rinds|schweins|kalbs|lamm)pfeffer)$/;

/** What follows them is only added or missing: "Gurken mit Dill" are cucumbers, and so are "Gurken ohne Salz". */
const COMPANIONS = new Set(["mit", "ohne", "with", "without", "con", "sin", "avec", "sans", "senza"]);

const COMPANY = new RegExp(String.raw`(?<!\p{L})(?:${[...COMPANIONS].join("|")})(?!\p{L})[^,;()]*`, "giu");

/** Words between several things, so the first of them can be meant: "Dill für die Sauce", "Salz und Curry". */
const LINKS = new Set([
  ...COMPANIONS, "und", "oder", "für", "fur", "in", "im", "an", "am", "auf", "aus", "von", "vom", "zu", "zum", "zur", "nach", "etwas", "wenig",
]);

/** Signs that link things as well: "Salz, Curry" and "Salz & Curry", but not "Curry, mild". */
const SIGNS = /[,&/]/;

const isSpiceDish = ({ nouns, isOneThing }: Parts) => isOneThing && SPICE_DISH.test(nouns.join(""));

/** "sauce" for "Dill-Sauce". Only another sauce can be a different spelling of it. */
export const dishEndOf = (name: string) => DISH.exec(partsOf(name).nouns.at(-1) ?? "")?.[0];

type Parts = { nouns: string[]; qualities: string[]; isOneThing: boolean };

function partsOf(name: string): Parts {
  // "Zwiebel(n)" means one or several.
  const text = withRaw(name.slice(0, MAX_LENGTH)).replace(/(\p{L})\((?:n|en|e|er|s)\)/gu, "$1");
  const things = text.split(SIGNS).filter((part) => plainWords(part).some(isNoun));
  const parts: Parts = { nouns: [], qualities: [], isOneThing: things.length <= 1 };
  for (const word of plainWords(text)) {
    const quality = qualityOf(word);
    if (quality === undefined) parts.nouns.push(word);
    else if (!IMPLIED.includes(quality)) parts.qualities.push(quality);
  }
  // "Pelati (Konserve) aus der Dose"
  parts.qualities = [...new Set(parts.qualities)].sort();
  parts.isOneThing &&= !parts.nouns.some((noun) => LINKS.has(noun));
  return parts;
}

/** Whether a name says that the food is raw. A term leaves that out. */
export const saysRaw = (name: string): boolean =>
  plainWords(withRaw(name.slice(0, MAX_LENGTH))).some((word) => IMPLIED.includes(qualityOf(word) ?? ""));

/** Whether a word names a thing and not a quality, such as "rot" or "gehackt". */
export const isNoun = (word: string) => qualityOf(word) === undefined;

function qualityOf(word: string): string | undefined {
  const plain = withoutUmlauts(word);
  return ENDINGS.filter((ending) => plain.endsWith(ending))
    .map((ending) => QUALITIES.get(plain.slice(0, plain.length - ending.length)))
    .find((quality) => quality !== undefined);
}

const joined = (nouns: string[], qualities: string[]) => [...nouns, ...qualities].join(" ");

/** The form in which a name is stored and found: "grüne Erbsen" and "Erbsen, grün, roh" are the same. */
export function termOf(name: string): string {
  const { nouns, qualities } = partsOf(name);
  return joined(nouns, qualities);
}

/** One spelling to look up. Only a `whole` one stands for everything the name says. */
export type Candidate = { term: string; whole: boolean };

/**
 * The terms a name could be stored under, the best first: the name itself, then without the words that
 * describe it, then its main word, then the end of that.
 */
export function candidatesOf(name: string): Candidate[] {
  const all = partsOf(name);
  const { nouns, qualities } = all;
  const last = nouns.at(-1);
  if (last === undefined) return [];
  const telling = qualities.filter((quality) => !NEUTRAL.includes(quality));
  const tellingOrFresh = qualities.filter((quality) => quality === FRESH || !NEUTRAL.includes(quality));
  const before = nouns.slice(0, -1);
  const phrases = singulars(last).map((noun) => [...before, noun]);
  const main = mainThingOf(name, all);

  const whole = [qualities, tellingOrFresh, telling].flatMap((some) => phrases.map((phrase) => joined(phrase, some)));
  const parts = [
    ...phrases.map((phrase) => joined(phrase, [])),
    // "Poulet-Brust"
    ...phrases.map((phrase) => phrase.join("")),
    ...(main === null ? mainWordTermsOf(all, telling) : candidatesOf(main).map(({ term }) => term)),
  ];
  const found = new Map<string, Candidate>();
  for (const term of whole.flatMap(spellings)) if (!found.has(term)) found.set(term, { term, whole: true });
  for (const term of parts.flatMap(spellings)) if (!found.has(term)) found.set(term, { term, whole: false });
  return [...found.values()];
}

/** "Joghurt" for "Joghurt mit gezuckerten Erdbeeren". Null if nothing is added or missing. */
function mainThingOf(name: string, { nouns }: Parts): string | null {
  const end = nouns.findIndex((noun, index) => index > 0 && COMPANIONS.has(noun));
  return end < 0 ? null : joined(nouns.slice(0, end), partsOf(name.replace(COMPANY, "")).qualities);
}

/**
 * A German compound is what it ends with: "Reisessig" is a vinegar and no rice, so its beginning is never
 * tried. Neither is that of a dish.
 */
function mainWordTermsOf(all: Parts, telling: string[]): string[] {
  const [first, last] = [all.nouns[0]!, all.nouns.at(-1)!];
  const isDish = all.isOneThing && DISH.test(last);
  const words = isSpiceDish(all) ? [] : isDish ? [last] : [last, first];
  return [
    ...words.flatMap((word) => [telling, []].flatMap((some) => singulars(word).map((one) => joined([one], some)))),
    ...words.flatMap(endsOf),
  ];
}

/** What the food in a can is called, also where a household remembers it. */
export const inCan = (name: string) => `${name} Dose`;

/** For what comes in a can: that food itself, then the cooked one, and the plain one only if there is neither. */
export function cannedCandidatesOf(name: string): Candidate[] {
  const wholeOf = (words: string) => candidatesOf(words).filter(({ whole }) => whole);
  const others = [...wholeOf(`${name} gekocht`), ...candidatesOf(name)].map(({ term }) => ({ term, whole: false }));
  return [...wholeOf(inCan(name)), ...others];
}

const spellings = (term: string) => [term, withoutUmlauts(term)];

/** The same term in the singular and with its words joined: "Borlotti-Bohnen" and "Borlottibohne". */
export function formsOf(term: string): string[] {
  const { nouns, qualities } = partsOf(term);
  const before = nouns.slice(0, -1);
  return singulars(nouns.at(-1) ?? "").flatMap((noun) =>
    [" ", ""].map((space) => joined([[...before, noun].join(space)], qualities)),
  );
}

/** The word, and what it could be the plural of, with the longest first: "Kirschen" is from "Kirsche", not "Kirsch". */
function singulars(word: string): string[] {
  return ["", "n", "en", "e", "er", "s"]
    // Short words would become others: "Eis" is no "Ei", and "Reis" nothing at all.
    .filter((ending) => word.endsWith(ending) && word.length - ending.length >= (ending === "s" ? 4 : ending ? 3 : 1))
    .map((ending) => word.slice(0, word.length - ending.length));
}

/** What to compare with other spellings if no candidate is known. Nothing for "Pouletcurry", which is no curry powder. */
export function mainWordsOf(name: string): string {
  const parts = partsOf(name);
  return isSpiceDish(parts) ? "" : parts.nouns.join(" ");
}

/**
 * The words of somebody who is still typing, each with its other spellings. One spelling of every word
 * has to be somewhere in the term.
 */
export function searchWordsOf(query: string): string[][] {
  const words = plainWords(query);
  return words
    // "roh" may be the beginning of "Rohschinken".
    .filter((word, index) => !IMPLIED.includes(qualityOf(word) ?? "") || index === words.length - 1)
    .map((word) => [...new Set([qualityOf(word) ?? word, ...spellings(word)])]);
}

const MIN_END = 4;

function endsOf(word: string): string[] {
  const starts = Array.from({ length: Math.max(word.length - MIN_END, 0) }, (_, index) => index + 1);
  const ends = starts.flatMap((start) => singulars(word.slice(start))).filter((end) => end.length >= MIN_END);
  return word.endsWith("öl") ? [...ends, "öl"] : ends;
}
