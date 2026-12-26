import type { DefaultTreeAdapterTypes as Tree } from "parse5";
import { cut, elementsOf, parseHtml, textLines } from "./html";
import { parseServings, writtenServings } from "./servings";

/** A recipe as a page or the AI gives it, before anything is matched. All texts are plain text. */
export type RawRecipe = {
  title: string;
  servings: number | null;
  ingredientLines: string[];
  steps: string[];
  imageUrl: string | null;
};

/** `servingsText` is how the page itself puts the servings, such as "1 Kuchen". */
export type PageRecipe = RawRecipe & { servingsText: string | null };

type Json = Record<string, unknown>;
/** How much is read of one part, before any of it is turned into plain text. */
type Limits = { strings: number; characters: number };

const MAX_BLOCKS = 50;
const MAX_BLOCK_LENGTH = 1_000_000;
/** How deep a recipe may be hidden, and how much is searched for it. */
const MAX_DEPTH = 10;
const MAX_VALUES = 50_000;
const MAX_RECIPES = 5;
const MAX_URL = 2048;
export const MAX_TITLE = 200;
export const INGREDIENTS = { lines: 200, length: 500 };
export const STEPS = { lines: 100, length: 2000 };
const PART: Limits = { strings: 200, characters: 100_000 };

/**
 * Reads the recipe that a page describes as schema.org data, or null if there is none with a title
 * and ingredients. The data comes from strangers and is rarely tidy, so nothing about it is certain.
 */
export function readJsonLd(html: string, pageUrl: string): PageRecipe | null {
  const { blocks, title } = readPage(parseHtml(html));
  const { recipes, images } = search(blocks);
  for (const recipe of recipes) {
    const ingredientLines = readIngredients(recipe.recipeIngredient ?? recipe.ingredients);
    const name = firstText(recipe.name) ?? firstText(recipe.headline) ?? firstText(title);
    if (!name || ingredientLines.length === 0) continue;
    return {
      title: cut(name, MAX_TITLE),
      servings: parseServings(recipe.recipeYield),
      servingsText: writtenServings(recipe.recipeYield),
      ingredientLines,
      steps: readSteps(recipe.recipeInstructions),
      imageUrl: readImage(recipe.image, images, pageUrl),
    };
  }
  return null;
}

function readPage(document: Tree.Document) {
  const blocks: unknown[] = [];
  let title = "";
  for (const { tagName, attrs, childNodes } of elementsOf(document)) {
    const [content] = childNodes;
    if (!content || !("value" in content)) continue;
    if (tagName === "title") title ||= content.value;
    const type = tagName === "script" && attrs.find(({ name }) => name === "type")?.value;
    if (type && /^\s*application\/ld\+json\s*(;|$)/i.test(type) && content.value.length <= MAX_BLOCK_LENGTH) {
      blocks.push(parseJson(content.value));
      if (blocks.length === MAX_BLOCKS) break;
    }
  }
  return { blocks, title };
}

/** Undefined if it is beyond repair. */
function parseJson(text: string): unknown {
  for (const attempt of [() => text, () => repair(text)]) {
    try {
      return JSON.parse(attempt());
    } catch {
      // Broken data is common, and other blocks may be fine.
    }
  }
  return undefined;
}

/**
 * Removes what does not belong into JSON: comments, wrappers from the time of XHTML, semicolons and
 * commas at the end. Inside strings, it corrects line breaks and needless backslashes. Every
 * alternative also matches without its end, or else open quotes would take quadratic time.
 */
const repair = (text: string) =>
  text.replace(
    /("[^"\\]*(?:\\[^][^"\\]*)*"?)|\/\*[^]*?(?:\*\/|$)|\/\/[^\n]*|<!--|-->|<!\[CDATA\[|\]\]>|;|,(?=\s*[}\]])/g,
    (_match, string?: string) =>
      string
        ?.replace(/\\([^])/g, (pair, character: string) => ('"\\/bfnrtu'.includes(character) ? pair : character))
        .replace(/[\0-\x1f]+/g, " ") ?? "",
  );

/** Finds recipes, those closest to the surface first, and images that they may refer to by ID. */
function search(blocks: unknown[]) {
  const recipes: Json[] = [];
  const images = new Map<unknown, Json>();
  let level = blocks;
  let left = MAX_VALUES;
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
    const next: unknown[] = [];
    for (const value of level) {
      if (--left < 0) return { recipes, images };
      if (isObject(value)) {
        if (isRecipe(value) && recipes.length < MAX_RECIPES) recipes.push(value);
        if (value["@id"] && (value.url || value.contentUrl)) images.set(value["@id"], value);
      }
      if (typeof value === "object" && value !== null) for (const inner of Object.values(value)) next.push(inner);
    }
    level = next;
  }
  return { recipes, images };
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isRecipe = (value: Json) =>
  [value["@type"]]
    .flat()
    .some((type) => typeof type === "string" && /^(https?:\/\/schema\.org\/|schema:)?Recipe$/.test(type));

function readIngredients(value: unknown): string[] {
  const parts = textsOf(value);
  let lines = linesFrom(parts);
  // One text without line breaks. A comma only separates if an amount follows: "3 Eier, verquirlt, 1 dl Milch".
  // Directly between two digits, it is a decimal comma.
  if (typeof value === "string" && lines.length === 1) lines = lines[0]!.split(/(?:, |(?<!\d),)(?=[\d¼-¾⅐-⅞])/);
  return lines.slice(0, INGREDIENTS.lines).map((line) => cut(line, INGREDIENTS.length));
}

const readSteps = (value: unknown) =>
  linesFrom(textsOf(value))
    .flatMap(withoutNumbers)
    .flatMap((step) => inPieces(step, STEPS.length))
    .filter(Boolean)
    .slice(0, STEPS.lines);

/**
 * The app numbers the steps itself. "1. Kochen. 2. Essen." is two steps, also with "1)" or "1.)". A
 * number only counts as one at the start of a sentence, and if it is the next, or else "Am 2. Tag"
 * would start a step, too.
 */
function withoutNumbers(line: string): string[] {
  const first = /^(\d{1,2})[.)]{1,2}(?![\d.)]) ?/.exec(line);
  if (!first) return [line];
  const steps: string[] = [];
  let start = first[0].length;
  let next = Number(first[1]) + 1;
  for (const { 0: marker, 1: number, index } of line.matchAll(/(?<=[.!?:;)] )(\d{1,2})[.)]{1,2}(?![\d.)]) ?/g)) {
    if (Number(number) !== next) continue;
    steps.push(line.slice(start, index).trim());
    start = index + marker.length;
    next++;
  }
  return [...steps, line.slice(start)].filter(Boolean);
}

/** Splits a long text, best at the end of a sentence, or else between words. */
function inPieces(text: string, max: number): string[] {
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > max) {
    // One more, as the piece may end right before a space.
    const start = rest.slice(0, max + 1);
    // After a single letter, the dot belongs to an abbreviation such as "z. B.".
    const sentenceEnd = [...start.matchAll(/(?<=[\p{L}\d]{2})[.!?]["»”)]? (?=[\p{Lu}"«„“¿¡])/gu)].at(-1);
    const end = sentenceEnd ? sentenceEnd.index + sentenceEnd[0].length - 1 : start.lastIndexOf(" ");
    const piece = cut(rest, end > 0 ? end : max);
    pieces.push(piece);
    rest = rest.slice(piece.length).trimStart();
  }
  return [...pieces, cut(rest, max)];
}

/** A single text holds everything, one per line. Of several, each is one line, however it is wrapped. */
const linesFrom = (parts: string[]) =>
  parts.length === 1 ? textLines(parts[0]!) : parts.map((part) => textLines(part).join(" ")).filter(Boolean);

const firstText = (value: unknown): string | undefined =>
  textLines(textsOf(value, { strings: 1, characters: 2000 })[0] ?? "").join(" ") || undefined;

/** The first texts of a value, cut before the work of turning them into plain text. */
function textsOf(value: unknown, { strings, characters }: Limits = PART): string[] {
  const texts: string[] = [];
  let left = characters;
  for (const text of stringsIn(value)) {
    texts.push(text.slice(0, left));
    left -= text.length;
    if (texts.length === strings || left <= 0) break;
  }
  return texts;
}

/**
 * The texts of lists, steps and sections in their order. The name of a section introduces its first
 * step, unless it is the only section.
 */
function* stringsIn(value: unknown, isOneOfSeveral = false, depth = 0): Generator<string> {
  if (typeof value === "string" && value) yield value;
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) for (const item of value) yield* stringsIn(item, value.length > 1, depth + 1);
  if (!isObject(value)) return;
  const { itemListElement, item, text, name, description } = value;
  const inner = itemListElement ?? item;
  if (!inner) return yield* stringsIn(text || name || description || value["@value"], false, depth + 1);
  let heading = isOneOfSeveral && typeof name === "string" && name ? `${name}: ` : "";
  for (const step of stringsIn(inner, false, depth + 1)) {
    yield heading + step;
    heading = "";
  }
}

function readImage(value: unknown, images: Map<unknown, Json>, pageUrl: string): string | null {
  for (const address of imageAddresses(value, images)) {
    const url = URL.parse(address, pageUrl);
    if (url && /^https?:$/.test(url.protocol) && url.href.length <= MAX_URL) return url.href;
  }
  return null;
}

function* imageAddresses(value: unknown, images: Map<unknown, Json>, depth = 0): Generator<string> {
  if (typeof value === "string" && value.length <= MAX_URL) yield* textLines(value).slice(0, 1);
  // References can lead in circles.
  if (depth > 3) return;
  if (Array.isArray(value)) for (const item of value.slice(0, 10)) yield* imageAddresses(item, images, depth + 1);
  if (isObject(value)) {
    yield* imageAddresses(value.contentUrl || value.url || images.get(value["@id"]), images, depth + 1);
  }
}
