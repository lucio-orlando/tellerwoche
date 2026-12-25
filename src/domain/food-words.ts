/**
 * How the names of foods are compared. The build of the food data and the search in the database both
 * use these rules, so a term and a question about it always look the same.
 */

const MAX_LENGTH = 200;
const MAX_WORDS = 8;
const MAX_WORD_LENGTH = 40;

/** Foods are bought raw and dry, so the source's words for that say nothing new. */
const IMPLIED = new Set(["roh", "trocken"]);

/** Words that leave the food and its values the same. */
const NEUTRAL = new Set([
  "frisch", "bio", "gross", "mittelgross", "klein", "reif", "kalt", "warm", "lauwarm", "heiss", "weich",
  "extra", "vergine", "nativ", "kaltgepresst",
]);

/** Words that make it another food, or perhaps another one. */
const DISTINGUISHING = new Set([
  "rot", "grün", "gelb", "weiss", "schwarz", "braun", "hell", "dunkel", "süss", "mager", "ganz", "fein", "grob",
  "gekocht", "gedämpft", "gedünstet", "gebraten", "gebacken", "geschmort", "geröstet", "frittiert", "geräuchert",
  "getrocknet", "gefriergetrocknet", "tiefgekühlt", "konserve", "eingelegt", "abgetropft", "gemahlen", "gehackt",
  "gerieben", "gewürfelt", "geschnitten", "geschält", "ungeschält", "gesalzen", "ungesalzen", "gezuckert", "ungezuckert",
]);

/** Different words for the same quality. */
const SAME_QUALITY: Record<string, string> = {
  dose: "konserve", dosen: "konserve", büchse: "konserve", tk: "tiefgekühlt", gefroren: "tiefgekühlt",
  gedörrt: "getrocknet", dunkle: "dunkel", dunkler: "dunkel", dunkles: "dunkel", dunklen: "dunkel",
};

const ENDINGS = ["", "e", "er", "es", "en", "em"];

/** Lower case, without punctuation and accents. Umlauts stay, as "Öl" is no "Ol". */
function allWords(text: string): string[] {
  return text
    .slice(0, MAX_LENGTH)
    .normalize("NFKC")
    // Soft hyphens and other invisible characters from websites.
    .replace(/\p{Cf}/gu, "")
    .toLowerCase()
    .replaceAll("ß", "ss")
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

type Parts = { nouns: string[]; qualities: string[] };

function partsOf(text: string): Parts {
  // "Zwiebel(n)" means one or several.
  const words = plainWords(text.slice(0, MAX_LENGTH).replace(/(\p{L})\((?:n|en|e|er|s)\)/gu, "$1"));
  const parts: Parts = { nouns: [], qualities: [] };
  for (const word of words) {
    const quality = qualityOf(word);
    if (quality === undefined) parts.nouns.push(word);
    else if (!IMPLIED.has(quality)) parts.qualities.push(quality);
  }
  parts.qualities.sort();
  return parts;
}

function qualityOf(word: string): string | undefined {
  if (Object.hasOwn(SAME_QUALITY, word)) return SAME_QUALITY[word];
  return ENDINGS.filter((ending) => word.endsWith(ending))
    .map((ending) => word.slice(0, word.length - ending.length))
    .find((stem) => IMPLIED.has(stem) || NEUTRAL.has(stem) || DISTINGUISHING.has(stem));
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
 * describe it, then its main word, then the end of that. A German compound is what it ends with:
 * "Reisessig" is a vinegar and no rice, so its beginning is never tried.
 */
export function candidatesOf(name: string): Candidate[] {
  const { nouns, qualities } = partsOf(name);
  const [first, last] = [nouns[0], nouns.at(-1)];
  if (first === undefined || last === undefined) return [];
  const telling = qualities.filter((quality) => !NEUTRAL.has(quality));
  const before = nouns.slice(0, -1);
  const phrases = singulars(last).map((noun) => [...before, noun]);

  const whole = [qualities, telling].flatMap((some) => phrases.map((phrase) => joined(phrase, some)));
  const parts = [
    ...phrases.map((phrase) => joined(phrase, [])),
    // "Poulet-Brust"
    ...phrases.map((phrase) => phrase.join("")),
    ...[last, first].flatMap((noun) => [telling, []].flatMap((some) => singulars(noun).map((one) => joined([one], some)))),
    ...[last, first].flatMap(endsOf),
  ];
  const found = new Map<string, Candidate>();
  for (const term of whole) if (!found.has(term)) found.set(term, { term, whole: true });
  for (const term of parts) if (!found.has(term)) found.set(term, { term, whole: false });
  return [...found.values()];
}

/** The word, and what it could be the plural of, with the longest first: "Kirschen" is from "Kirsche", not "Kirsch". */
function singulars(word: string): string[] {
  const stems = ["", "n", "en", "e", "er", "s"]
    // Short words would become others: "Eis" is no "Ei", and "Reis" nothing at all.
    .filter((ending) => word.endsWith(ending) && word.length - ending.length >= (ending === "s" ? 4 : ending ? 3 : 1))
    .map((ending) => word.slice(0, word.length - ending.length));
  return stems.flatMap((stem) => [stem, withoutUmlauts(stem)]);
}

const withoutUmlauts = (word: string) =>
  word.replaceAll("ä", "a").replaceAll("ö", "o").replaceAll("ü", "u");

/** What to compare with other spellings if no candidate is known. */
export const mainWordsOf = (name: string) => partsOf(name).nouns.join(" ");

/** The words of somebody who is still typing. All of them have to be somewhere in the term. */
export function searchWordsOf(query: string): string[] {
  const words = plainWords(query).map((word) => qualityOf(word) ?? word);
  // "roh" may be the beginning of "Rohschinken".
  return words.filter((word, index) => !IMPLIED.has(word) || index === words.length - 1);
}

const MIN_END = 4;

function endsOf(word: string): string[] {
  const starts = Array.from({ length: Math.max(word.length - MIN_END, 0) }, (_, index) => index + 1);
  const ends = starts.flatMap((start) => singulars(word.slice(start))).filter((end) => end.length >= MIN_END);
  return word.endsWith("öl") ? [...ends, "öl"] : ends;
}
