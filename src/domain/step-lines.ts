import { isNoun, plainWords, withoutUmlauts, wordingOf } from "./food-words";
import { readLine } from "./ingredient-line";
import { isIn, isNoFood, kindsOf, SHAPES } from "./line-words";
import { isSameWord } from "./wording";

// Which ingredients a step of a recipe names. It is a help for whoever cooks and may miss one, so the others have to be in sight as well.

type NamedLine = { id: string; text: string; food: string | null };
type Food = { id: string; words: string[] };

const EVERYTHING = /(?<!\p{L})(?:alle|sämtliche|all(?: of)?(?: the)?|tod[ao]s l[ao]s|tous les|tutti gli) (?:zutaten|ingr[eé]dients|ingredientes|ingredienti)(?!\p{L})/iu;
/** Shorter words are the beginning or the end of many others. */
const MIN_PART = 4;
/** What is made of eggs, as "ei" is too short for a part. */
const OF_EGG = /^ei(?:gelb|weiss|klar|schnee|masse)/;
const ARTICLE = /^(?:der|die|das|den|dem)$/i;

/** For each step, the IDs of the lines whose food it names. */
export function linesOfSteps(steps: string[], lines: NamedLine[]): Set<string>[] {
  // Once for all steps, as it takes longer than all the rest.
  const foods = lines.filter(({ text }) => !isNoFood(text)).map((line) => ({ id: line.id, words: foodWordsOf(line) }));
  return steps.map((step) => foodsIn(step, foods));
}

/** A food with the very same name counts before one that only ends or begins like it. */
function foodsIn(step: string, foods: Food[]): Set<string> {
  if (EVERYTHING.test(step)) return new Set(foods.map(({ id }) => id));
  const named = new Set<string>();
  const words = step.match(/\p{L}+/gu) ?? [];
  // Without an article, a shape is what something is cut into: "in Streifen", but "die Streifen" are there already.
  const isShape = (word: string, i: number) => isIn(SHAPES, wordingOf(word)) && !ARTICLE.test(words[i - 1] ?? "");
  const isDone = (word: string) => word === "braten";
  for (const written of new Set(words.filter((word, i) => !isShape(word, i) && !isDone(word)))) {
    const word = wordingOf(written);
    const find = (isMeant: (food: string) => boolean) => foods.filter(({ words }) => words.some(isMeant));
    const same = find((food) => isSameWord(withoutUmlauts(word), withoutUmlauts(food)));
    // In German, a food has a capital letter: "braten" is no "Rindsbraten".
    const found = same.length > 0 || !/^\p{Lu}/u.test(written) ? same : find((food) => isPartOf(word, food));
    for (const { id } of found) named.add(id);
  }
  return named;
}

/** What the recipe and the household call the food, without its qualities and what it is for. */
function foodWordsOf({ text, food }: NamedLine): string[] {
  const names = [readLine(text).plainName, food ?? ""];
  return [...new Set(names.flatMap((name) => {
    const words = plainWords(name);
    const kinds = kindsOf(words);
    return words.filter((word, i) => kinds[i] === "telling" && isNoun(word) && /\p{L}{2}/u.test(word));
  }))];
}

/** "Öl" for "Rapsöl", and "Zitronensaft" for "Zitrone". */
function isPartOf(word: string, food: string): boolean {
  if (word === "öl") return food.endsWith("öl");
  if (OF_EGG.test(word)) return food === "ei" || food === "eier";
  // Most often it is the one that is being made, and not one from a bottle.
  if (word === "sauce") return false;
  const [plain, plainFood] = [withoutUmlauts(word), withoutUmlauts(food)];
  if (plain.length >= MIN_PART && plainFood.endsWith(plain)) return true;
  return plainFood.length >= MIN_PART && plain.startsWith(plainFood);
}
