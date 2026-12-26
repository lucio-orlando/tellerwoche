import { z } from "zod";
import { MAX_TEXT_LENGTH } from "@/domain/recipe-text";
import { tidyLines } from "@/domain/tidy-lines";
import { unsplit } from "../ai/answers";
import { getAi, type ReadRecipe, type RecipeAi } from "../ai/provider";
import type { MemberCtx } from "../ctx";
import { describeError, ImportRunningError } from "../errors";
import { isWithinLimit } from "../rate-limit";
import { createRecipe, fillUntouchedLines, findAdded, findUntouchedLines, type NewRecipe, recipeInput } from "../recipes";
import { decodeHtml } from "./decode-html";
import { InvalidImageError, removeImage, saveImage } from "./images";
import { INGREDIENTS, readJsonLd } from "./json-ld";
import { readPlainText } from "./plain-text";
import { QueueFullError } from "./queue";
import { readableText } from "./readable-text";
import { type AiProblem, aiProblemOf, type KnownParts, resolveLines } from "./resolve-lines";
import { areServingsStated, compareWithSource } from "./source-check";
import { FetchFailedError, type FetchFailure, safeFetch, UnsafeUrlError } from "./safe-fetch";

const IMPORTS = { max: 20, windowSec: 60 * 60 };
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_LINK_LENGTH = 2_048;

/** "busy": this person's last import still runs. "too_many": the imports of this hour are used up. */
export type FailReason = FetchFailure | "no_recipe" | "unsafe_url" | "ai_unavailable" | "too_long" | "busy" | "too_many";

/**
 * With `ai`, the AI could not help: a saved recipe then waits for a person, and without recipe data on
 * the page, there is none. With `isCut`, the page was too long to be read to its end.
 */
export type ImportResult =
  | { recipeId: string; ai?: AiProblem; isCut?: true }
  | { failed: FailReason; ai?: AiProblem };

/** What an import needs from outside. Tests bring their own. */
export type ImportTools = { fetch: typeof safeFetch; ai: RecipeAi | null };
const toolsFor = (ctx: MemberCtx): ImportTools => ({ fetch: safeFetch, ai: getAi(ctx) });

/** `newId` comes from the browser, see `addOnce`. */
type ImportOptions = { newId?: string; tools?: ImportTools };

export async function importFromUrl(
  ctx: MemberCtx,
  typed: string,
  { newId, tools = toolsFor(ctx) }: ImportOptions = {},
): Promise<ImportResult> {
  const link = readLink(typed);
  if (!link) return { failed: "unsafe_url" };
  return limited(ctx, newId, async () => {
    const page = await openPage(link, tools.fetch);
    if ("failed" in page) return page;
    const { html, sourceUrl } = page;
    const found = readJsonLd(html, sourceUrl);
    if (found) return store(ctx, { ...found, id: newId, sourceUrl }, tools);
    const text = readableText(html);
    const read = await readWithAi(text, tools.ai);
    if ("problem" in read) return { failed: "ai_unavailable", ai: read.problem };
    return read.found ? storeRead(ctx, read.found, { id: newId, text, sourceUrl }, tools) : { failed: "no_recipe" };
  });
}

/** `link` is where the text comes from, for a page that could not be imported. `untitled` replaces a missing title. */
export async function importFromText(
  ctx: MemberCtx,
  text: string,
  { link = "", untitled = "?", newId, tools = toolsFor(ctx) }: ImportOptions & { link?: string; untitled?: string } = {},
): Promise<ImportResult> {
  const clean = tidyLines(text.slice(0, MAX_TEXT_LENGTH + 1)).join("\n");
  if (!clean) return { failed: "no_recipe" };
  if (text.length > MAX_TEXT_LENGTH) return { failed: "too_long" };
  return limited(ctx, newId, async () => {
    const sourceUrl = readLink(link);
    const read = await readWithAi(clean, tools.ai);
    if (!("problem" in read)) {
      return read.found ? storeRead(ctx, read.found, { id: newId, text: clean, sourceUrl }, tools) : { failed: "no_recipe" };
    }
    const found = readPlainText(clean);
    if (!found) return { failed: "no_recipe" };
    // Asking again for the lines would only fail again, and with a limit, count twice.
    const fields = { ...found, id: newId, title: found.title || untitled, servingsText: null, sourceUrl };
    const result = await store(ctx, fields, { ...tools, ai: null });
    return "ai" in result ? { ...result, ai: read.problem } : result;
  });
}

const writtenInput = recipeInput.extend({
  ingredientLines: z
    .array(z.string().transform((line) => tidyLines(line).join(" ")).pipe(z.string().max(INGREDIENTS.length)))
    .transform((lines) => lines.filter(Boolean))
    .pipe(z.array(z.string()).max(INGREDIENTS.lines)),
});

/** A recipe that somebody writes down. Its lines are read like those of a page. */
export async function writeRecipe(
  ctx: MemberCtx,
  input: { newId?: string; title: string; servings: number | null; ingredientLines: string[]; steps: string[] },
  tools = toolsFor(ctx),
): Promise<ImportResult> {
  const fields = { ...writtenInput.parse(input), id: input.newId, servingsText: null, sourceUrl: null, imageUrl: null };
  return addOnce(ctx, input.newId, () => store(ctx, fields, tools));
}

/**
 * Reads the lines again that are still open and that nobody has touched. What the AI could not do is
 * thrown as an `AiLimitError` or `AiUnavailableError`, after everything else is done.
 */
export async function retrySplit(ctx: MemberCtx, recipeId: string, ai = getAi(ctx)): Promise<void> {
  const open = [...(await findUntouchedLines(ctx, recipeId))];
  // A line that was read already only lacks its food, which the household may know by now.
  const known: KnownParts = new Map(
    open.flatMap(([, { quantity, unit, foodWord, note }], index) =>
      foodWord ? [[index, { index, quantity, unit, foodName: foodWord, note, kind: "food" }]] : [],
    ),
  );
  const work = async () => {
    const texts = open.map(([, { originalLine }]) => originalLine);
    const { lines, error } = await resolveLines(ctx, texts, ai, { known });
    const read = lines.flatMap((line, index) =>
      line.status === "unresolved" && !line.foodWord ? [] : [[open[index]![0], line] as const],
    );
    await fillUntouchedLines(ctx, recipeId, new Map(read));
    if (error) throw error;
  };
  if ((await oneAtATime(ctx, work, "busy")) === "busy") throw new ImportRunningError();
}

/** The address of a website, without a user name and password that somebody copied along with it. */
function readLink(typed: string): string | null {
  const text = typed.trim();
  if (!text || text.length > MAX_LINK_LENGTH) return null;
  const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
  url.username = "";
  url.password = "";
  return url.href;
}

/** People whose import runs at this moment, so that slow links of one person leave room for the others. */
const importing = new Set<string>();

async function oneAtATime<T, B>({ personId }: MemberCtx, work: () => Promise<T>, busy: B): Promise<T | B> {
  if (importing.has(personId)) return busy;
  importing.add(personId);
  try {
    return await work();
  } finally {
    importing.delete(personId);
  }
}

/**
 * Adds a recipe under an ID from the browser. If the answer to an earlier try was lost, the recipe is there
 * already: then nobody is asked again, neither a website nor the AI, and it does not count as another import.
 */
const addOnce = (ctx: MemberCtx, newId: string | undefined, add: () => Promise<ImportResult>): Promise<ImportResult> =>
  oneAtATime<ImportResult, ImportResult>(
    ctx,
    async () => {
      const recipeId = newId === undefined ? null : await findAdded(ctx, newId);
      return recipeId ? { recipeId } : add();
    },
    { failed: "busy" },
  );

const limited = (ctx: MemberCtx, newId: string | undefined, work: () => Promise<ImportResult>): Promise<ImportResult> =>
  addOnce(ctx, newId, async () =>
    (await isWithinLimit({ key: `import:${ctx.personId}`, ...IMPORTS })) ? work() : { failed: "too_many" },
  );

type Page = { html: string; sourceUrl: string };

async function openPage(link: string, fetch: typeof safeFetch): Promise<Page | { failed: FailReason }> {
  try {
    const { body, contentType, finalUrl } = await fetch(link, { maxBytes: MAX_PAGE_BYTES, accept: "html" });
    return { html: decodeHtml(body, contentType), sourceUrl: finalUrl };
  } catch (error) {
    if (error instanceof UnsafeUrlError) return { failed: "unsafe_url" };
    if (error instanceof FetchFailedError) return { failed: error.reason };
    throw error;
  }
}

async function readWithAi(text: string, ai: RecipeAi | null): Promise<{ found: ReadRecipe | null } | { problem: AiProblem }> {
  if (!ai) return { problem: "off" };
  try {
    return { found: await ai.readRecipe(text) };
  } catch (error) {
    return { problem: aiProblemOf(error) };
  }
}

/** Stores what the AI read in `text`. What does not stand there like this is left to a person. */
async function storeRead(
  ctx: MemberCtx,
  { recipe, lines, isCut }: ReadRecipe,
  { id, text, sourceUrl }: { id: string | undefined; text: string; sourceUrl: string | null },
  tools: ImportTools,
): Promise<ImportResult> {
  const { doubted, missing } = compareWithSource(recipe.ingredientLines, text);
  const read = recipe.ingredientLines.map((line, index) => ({ line, parts: lines[index]!, isDoubted: doubted.has(index) }));
  // Lines that the AI left out wait as unread ones. From the last to the first, so that all places stay right.
  for (const { line, before } of missing.toReversed()) {
    read.splice(before, 0, { line, parts: unsplit(before), isDoubted: false });
  }
  const isStated = recipe.servings !== null && areServingsStated(recipe.servings, text);
  const fields = {
    ...recipe,
    id,
    ingredientLines: read.map(({ line }) => line),
    servings: isStated ? recipe.servings : null,
    servingsText: isStated ? null : (recipe.servings?.toString() ?? null),
    sourceUrl,
  };
  const result = await store(ctx, fields, tools, {
    known: new Map(read.map(({ parts }, index) => [index, parts])),
    doubted: new Set(read.flatMap(({ isDoubted }, index) => (isDoubted ? [index] : []))),
  });
  return "recipeId" in result && isCut ? { ...result, isCut: true } : result;
}

type Fields = Omit<NewRecipe, "imageId"> & { ingredientLines: string[]; imageUrl: string | null };

/** Fetches the picture and reads the lines first. Only then, everything is written at once. */
async function store(
  ctx: MemberCtx,
  { ingredientLines, imageUrl, ...recipe }: Fields,
  { fetch, ai }: ImportTools,
  checks?: Parameters<typeof resolveLines>[3],
): Promise<ImportResult> {
  const picture = imageUrl ? keepPicture(ctx, imageUrl, fetch) : null;
  try {
    const { lines, error } = await resolveLines(ctx, ingredientLines, ai, checks);
    const recipeId = await createRecipe(ctx, { ...recipe, imageId: await picture }, lines);
    return { recipeId, ...(error !== undefined && { ai: aiProblemOf(error) }) };
  } catch (error) {
    await dropPicture(ctx, await picture);
    throw error;
  }
}

/** Null if it does not work, for whatever reason: a recipe without a picture is better than none. */
async function keepPicture(ctx: MemberCtx, url: string, fetch: typeof safeFetch): Promise<string | null> {
  try {
    const { body } = await fetch(url, { maxBytes: MAX_IMAGE_BYTES, accept: "image" });
    return await saveImage(ctx, body);
  } catch (error) {
    const isOrdinary = [UnsafeUrlError, FetchFailedError, InvalidImageError, QueueFullError].some(
      (kind) => error instanceof kind,
    );
    // Anything else is a fault of the installation, which somebody should repair.
    if (!isOrdinary) console.error("A picture could not be saved:", describeError(error));
    return null;
  }
}

async function dropPicture(ctx: MemberCtx, id: string | null) {
  if (!id) return;
  try {
    await removeImage(ctx, id);
  } catch (error) {
    console.error("A picture stays without a recipe:", describeError(error));
  }
}
