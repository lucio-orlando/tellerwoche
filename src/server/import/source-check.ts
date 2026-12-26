import { readLine } from "@/domain/ingredient-line";
import { cut } from "./html";
import { INGREDIENTS } from "./json-ld";
import { BULLET, isIngredient } from "./plain-text";
import { statedServings } from "./servings";

// The AI may copy a line wrongly, shorten it or leave one out. What it says about a recipe is therefore
// compared with the text that it was given.

export type SourceCheck = {
  /** Lines, by their index, that do not stand in the text like this, or only as a part of a line there. */
  doubted: ReadonlySet<number>;
  /** Ingredients of the text that the AI left out, each with the index of the line that it comes before. */
  missing: { before: number; line: string }[];
};

/** Lines between two ingredients that hold none, such as titles or advertising. */
const MAX_GAP = 5;

type Word = { word: string; line: number };
/** Where a line stands in the text: a range of its words. */
type Place = { index: number; from: number; to: number };

export function compareWithSource(ingredientLines: string[], text: string): SourceCheck {
  const source = text.split("\n");
  const words = source.flatMap((written, line) => wordsOf(written).map((word) => ({ word, line })));
  const find = searchIn(words);
  const places = ingredientLines.flatMap((line, index) => find(wordsOf(line)).map((place) => ({ ...place, index })));

  const isCovered = new Uint8Array(words.length);
  for (const { from, to } of places) isCovered.fill(1, from, to);
  const cutLines = new Set(words.filter((_word, at) => !isCovered[at]).map(({ line }) => line));
  // From "2 x 250 g Mehl", "250 g Mehl" would be wrong, although it stands there.
  const whole = places.filter(({ from, to }) => words.slice(from, to).every(({ line }) => !cutLines.has(line)));
  const found = new Set(whole.map(({ index }) => index));
  const doubted = new Set(ingredientLines.keys().filter((index) => !found.has(index)));

  const indexOf = new Map<number, number>();
  for (const { index, from, to } of whole) for (const { line } of words.slice(from, to)) indexOf.set(line, index);
  const doubtedWords = new Set([...doubted].flatMap((index) => wordsOf(ingredientLines[index]!)));
  const touched = new Set(words.filter((_word, at) => isCovered[at]).map(({ line }) => line));
  const isLeftOut = (line: number) => {
    const written = source[line] ?? "";
    // What the AI has only put in other words is there already.
    const isRephrased = wordsOf(readLine(written).name).every((word) => doubtedWords.has(word));
    return !touched.has(line) && isIngredient(written) && !isRephrased;
  };
  const missing = listAround([...indexOf.keys()], isLeftOut)
    .filter(isLeftOut)
    .map((line) => ({ line: cut(source[line]!.replace(BULLET, ""), INGREDIENTS.length), before: indexBefore(line, indexOf) }));
  return { doubted, missing };
}

/** Whether the text says for how many people the recipe is, and nothing else. */
export function areServingsStated(servings: number, text: string): boolean {
  const stated = statedServings(text.split("\n"));
  return stated.length > 0 && stated.every((count) => count === servings);
}

/** Without spaces, bullets and other signs, and in lower case. "1/2" and "1.5" stay whole. */
const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/\d+(?:[.,/⁄'’]\d+)*|[½¼¾⅓⅔⅛⅜⅝⅞%]|\p{L}+/gu) ?? [];

/** Finds lines in the words of a text. As one string, even a page that repeats a word forever is searched quickly. */
function searchIn(words: Word[]): (line: string[]) => Omit<Place, "index">[] {
  const text = ` ${words.map(({ word }) => word).join(" ")} `;
  const wordAt = new Map<number, number>();
  let start = 0;
  words.forEach(({ word }, at) => {
    wordAt.set(start, at);
    start += word.length + 1;
  });
  return (line) => {
    const wanted = ` ${line.join(" ")} `;
    const places: Omit<Place, "index">[] = [];
    // The space at the end is also the one before the next word.
    for (let at = text.indexOf(wanted); line.length > 0 && at >= 0; at = text.indexOf(wanted, at + wanted.length - 1)) {
      const from = wordAt.get(at)!;
      places.push({ from, to: from + line.length });
    }
    return places;
  };
}

/** The lines of the list: from the first to the last that is known, and those next to them that belong to it. */
function listAround(known: number[], belongs: (line: number) => boolean): number[] {
  // The same words can also stand in the steps or in a comment, so the longest list is the right one.
  const lists: number[][] = [];
  for (const line of known.toSorted((a, b) => a - b)) {
    const last = lists.at(-1);
    if (last && line - last.at(-1)! <= MAX_GAP + 1) last.push(line);
    else lists.push([line]);
  }
  const [list] = lists.toSorted((a, b) => b.length - a.length);
  if (!list) return [];
  let [start, end] = [list[0]!, list.at(-1)!];
  while (belongs(start - 1)) start--;
  while (belongs(end + 1)) end++;
  return Array.from({ length: end - start + 1 }, (_, offset) => start + offset);
}

/** Behind the closest line above it, or at the start. */
function indexBefore(line: number, indexOf: Map<number, number>): number {
  for (let above = line - 1; above >= 0; above--) {
    const index = indexOf.get(above);
    if (index !== undefined) return index + 1;
  }
  return 0;
}
