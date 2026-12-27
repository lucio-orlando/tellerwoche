import { isDeepStrictEqual } from "node:util";
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { INGREDIENT_STATUSES, recipe, recipeIngredient, recipeTranslation } from "@/db/schema/recipes";
import { isSameAmount, MAX_AMOUNT, readLine } from "@/domain/ingredient-line";
import { scale, sumLines, type Total } from "@/domain/nutrition";
import { type MeasuredLine, type Measures, measuresOf } from "@/domain/strengths";
import { tidyLines } from "@/domain/tidy-lines";
import { type Dictionary, type Shown, shownIn, type Titled, titled } from "@/domain/translation";
import { GRAMS, isUnusualWeight, type Portion, type Quantity, toGrams, type Unit, UNITS } from "@/domain/units";
import { weighWritten } from "@/domain/written-weight";
import type { Locale } from "@/i18n/locale";
import { changeContents } from "./change-contents";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError, UnusualWeightError } from "./errors";
import { getFoods, getPortions, savePortion, visibleFood, type WeighedFood } from "./foods";
import { idInput } from "./ids";
import { INGREDIENTS, MAX_TITLE, STEPS } from "./import/json-ld";
import { oneLine, searchText, versioned } from "./input";
import { rememberFood } from "./recipe-memory";
import { translationFor } from "./recipe-translations";

export type IngredientStatus = (typeof INGREDIENT_STATUSES)[number];

/** One line of a recipe, with what the app or a person made of it. */
export type IngredientView = {
  id: string;
  /** Counts the changes of this line. Send it back with a change. */
  version: number;
  /** The app reads this one, and people change it. */
  originalLine: string;
  /** What to show of it, which can be a translation. */
  shownLine: Shown;
  quantity: Quantity;
  unit: Unit | null;
  foodId: string | null;
  foodName: string | null;
  /** What the household calls it, in whatever language the reader sees. A recipe is most likely to use these words. */
  storedFoodName: string | null;
  /** Calculated from the amount and the weights of the food, so it can be null for a line that is fine. */
  grams: number | null;
  note: string | null;
  /** "ok" can still lack a weight, see `isMissing`. "unresolved" waits for a person. */
  status: IngredientStatus;
  /** Only suggested. A person has to accept it. */
  uncertain: boolean;
  /** Whether the total of the recipe is too low because of this line. */
  isMissing: boolean;
  /** The weight on the can includes the liquid, so less than that is suggested. */
  includesLiquid: boolean;
  /** Nobody has read this line yet, neither the AI nor a person. */
  isUnread: boolean;
};

export type RecipeView = {
  id: string;
  version: number;
  /** As the recipe has it, like `steps`. Whoever only reads it gets `shown`. */
  title: string;
  /** Title and steps for the reader, and whether anything of the recipe is translated for them. */
  shown: { title: Shown; steps: Shown[]; isTranslated: boolean };
  /** All amounts are for this many. Null until somebody enters them, and then it cannot be planned. */
  servings: number | null;
  servingsText: string | null;
  steps: string[];
  sourceUrl: string | null;
  imageId: string | null;
  isArchived: boolean;
  ingredients: IngredientView[];
  /** Of the whole recipe. */
  total: Total;
  perServing: Total | null;
  /** What is in a serving, for the ranking of all recipes. */
  measures: Measures;
  /** How many lines are only suggested. Their nutrition is part of the total. */
  uncertain: number;
};

export type RecipeSummary = Titled & Pick<RecipeView, "id" | "imageId" | "servings" | "perServing" | "uncertain"> & {
  /** Without any, the nutrition of 0 says nothing. */
  hasIngredients: boolean;
};

/** A line of a new recipe. What nobody could read stays "unresolved". */
export type NewLine = {
  originalLine: string;
  quantity: Quantity;
  unit: Unit | null;
  foodWord: string | null;
  foodId: string | null;
  note: string | null;
  status: IngredientStatus;
  uncertain: boolean;
};

export type NewRecipe = Pick<RecipeView, "title" | "servings" | "servingsText" | "steps" | "sourceUrl" | "imageId"> & {
  /** From the browser, see `findAdded`. */
  id?: string;
};

const servingsInput = z.int().min(1).max(999).nullable();
export const recipeInput = z.object({
  title: oneLine(MAX_TITLE),
  servings: servingsInput,
  steps: z
    .array(z.string().transform((step) => tidyLines(step).join(" ")).pipe(z.string().max(STEPS.length)))
    .transform((steps) => steps.filter(Boolean))
    .pipe(z.array(z.string()).max(STEPS.lines)),
});

const amount = z.number().positive().max(MAX_AMOUNT);
const ingredientInput = z.object({
  /** Of a new line, from the browser. Trying again after a lost answer then adds no second one. */
  newId: idInput.optional(),
  originalLine: oneLine(INGREDIENTS.length),
  quantity: z.object({ min: amount, max: amount }).refine(({ min, max }) => min <= max).nullable(),
  unit: z.enum(UNITS).nullable(),
  foodId: idInput.nullable(),
  grams: amount.nullish(),
  /** After an `UnusualWeightError`, a person has confirmed the weight. */
  isWeightSure: z.boolean().optional(),
  status: z.enum(INGREDIENT_STATUSES),
});
type Answer = z.infer<typeof ingredientInput>;

export type IngredientInput = z.input<typeof ingredientInput> & { id?: string; version?: number };

/** Also finds archived recipes, as meals can still use them. */
export async function getRecipe(ctx: MemberCtx, id: string): Promise<RecipeView> {
  const [found] = await loadRecipes(ctx, eq(recipe.id, idInput.parse(id)));
  if (!found) throw new NotFoundError();
  return found;
}

/** Several at once, by ID, also archived ones. Those that the household does not have are left out. */
export async function getRecipes(ctx: MemberCtx, ids: string[], reader?: Reader): Promise<Map<string, RecipeView>> {
  return new Map((await loadRecipes(ctx, inArray(recipe.id, ids), reader)).map((view) => [view.id, view]));
}

/** The recipes on offer, newest first. Every word of the search has to be in the title, or in what the reader sees of it. */
export async function listRecipes(ctx: MemberCtx, search = ""): Promise<RecipeSummary[]> {
  return (await findRecipes(ctx, search)).map(summaryOf);
}

/** The same with their ingredients. */
export async function findRecipes(ctx: MemberCtx, search = "", reader?: Reader): Promise<RecipeView[]> {
  const words = searchText.parse(search.slice(0, MAX_TITLE)).toLowerCase().split(/\s+/).filter(Boolean);
  const titles = sql`lower(concat_ws(' ', ${recipe.title}, ${recipeTranslation.texts} ->> ${recipe.title}))`;
  const isFound = words.map((word) => sql`strpos(${titles}, ${word}) > 0`);
  return loadRecipes(ctx, and(isNull(recipe.archivedAt), ...isFound), reader);
}

export const summaryOf = ({ id, shown, imageId, servings, perServing, uncertain, ingredients }: RecipeView): RecipeSummary => ({
  id, ...titled(shown.title), imageId, servings, perServing, uncertain, hasIngredients: ingredients.length > 0,
});

/** The recipe without its translation. */
export const inOriginal = (view: RecipeView, language: Locale): RecipeView => ({ ...view, ...shownFor(view, language, null) });

type Written<Line> = Pick<RecipeView, "title" | "steps"> & { ingredients: Line[] };

/** What is shown to whoever reads `language`, with the `texts` that there are in it. */
function shownFor<Line extends { originalLine: string }>(
  { title, steps, ingredients }: Written<Line>,
  language: Locale,
  texts: Dictionary | null,
): Pick<RecipeView, "shown"> & { ingredients: (Line & { shownLine: Shown })[] } {
  const originals = [title, ...steps, ...ingredients.map(({ originalLine }) => originalLine)];
  const show = shownIn({ title, steps, lines: originals.slice(1 + steps.length) }, language, texts);
  return {
    shown: { title: show(title), steps: steps.map(show), isTranslated: originals.some((text) => show(text).text !== text) },
    ingredients: ingredients.map((line) => ({ ...line, shownLine: show(line.originalLine) })),
  };
}

/**
 * Writes a new recipe without ingredients, or changes everything but the ingredients of one. If it is stored
 * already as it was sent, it is saved: most likely by an earlier try whose answer was lost.
 */
export async function saveRecipe(
  ctx: MemberCtx,
  input: { id?: string; title: string; servings: number | null; steps: string[]; version?: number },
): Promise<string> {
  const change = recipeInput.parse(input);
  const based = versioned.parse(input);
  if (!based.id) return createRecipe(ctx, { ...change, servingsText: null, sourceUrl: null, imageId: null }, []);
  const changed = await changeContents(ctx, (tx) =>
    tx
      .update(recipe)
      .set({ ...change, version: sql`${recipe.version} + 1` })
      .where(and(ownRecipe(ctx, based.id), eq(recipe.version, based.version)))
      .returning({ id: recipe.id }),
  );
  if (changed.length === 0) {
    const { title, servings, steps } = recipe;
    const [stored] = await db.select({ title, servings, steps }).from(recipe).where(ownRecipe(ctx, based.id));
    if (!stored) throw new NotFoundError();
    if (!isDeepStrictEqual(stored, change)) throw new ConflictError();
  }
  return based.id;
}

/** The recipe that an earlier try has stored under this ID from the browser, or null if there is none yet. */
export async function findAdded(ctx: MemberCtx, newId: string): Promise<string | null> {
  const [found] = await db
    .select({ id: recipe.id, householdId: recipe.householdId })
    .from(recipe)
    .where(eq(recipe.id, idInput.parse(newId)));
  if (found && found.householdId !== ctx.householdId) throw new NotFoundError();
  return found?.id ?? null;
}

/** Stores a recipe with its lines, all or nothing. For recipes that are already checked and cut. */
export async function createRecipe(ctx: MemberCtx, fields: NewRecipe, lines: NewLine[]): Promise<string> {
  return db.transaction(async (tx) => {
    const [added] = await tx
      .insert(recipe)
      .values({ householdId: ctx.householdId, ...fields })
      .returning({ id: recipe.id });
    const rows = lines.map((line, position) => ({
      householdId: ctx.householdId, recipeId: added!.id, position, ...columnsOf(line),
    }));
    if (rows.length > 0) await tx.insert(recipeIngredient).values(rows);
    return added!.id;
  });
}

/** Takes the recipe out of the list. Planned meals keep it. */
export const archiveRecipe = (ctx: MemberCtx, id: string): Promise<void> => setArchived(ctx, id, new Date());
export const restoreRecipe = (ctx: MemberCtx, id: string): Promise<void> => setArchived(ctx, id, null);

async function setArchived(ctx: MemberCtx, id: string, archivedAt: Date | null) {
  const changed = await db
    .update(recipe)
    .set({ archivedAt })
    .where(ownRecipe(ctx, idInput.parse(id)))
    .returning({ id: recipe.id });
  if (changed.length === 0) throw new NotFoundError();
}

/**
 * A person's answer to a line, or a new line at the end. The answer is certain from then on, and
 * the household remembers it: the food for its name in the line, and `grams`, the weight of the whole
 * amount, for one unit of the food. New recipes use the food, and all recipes the weight. Lines of other
 * recipes keep their food.
 */
export async function saveIngredient(ctx: MemberCtx, recipeId: string, input: IngredientInput): Promise<string> {
  const answer = withWeight(ingredientInput.parse(input));
  const based = versioned.parse(input);
  const ownId = idInput.parse(recipeId);
  const foodId = answer.status !== "ignored" && answer.foodId ? await visibleFood(ctx, answer.foodId) : null;
  const status = answer.status === "ok" && !foodId ? "unresolved" : answer.status;
  const { originalLine, quantity, unit } = answer;
  // Looked up before: a transaction must not wait for a second connection.
  const portion = foodId ? await newPortion(ctx, foodId, answer) : null;
  return changeContents(ctx, async (tx) => {
    const line = { quantity, unit, foodId, status, uncertain: false };
    const saved = based.id
      ? await changeLine(tx, ctx, ownId, based, { ...line, originalLine })
      : await addLine(tx, ctx, ownId, { ...line, originalLine, foodWord: null, note: null }, answer.newId);
    if (foodId) await rememberFood(ctx, saved.originalLine, foodId, tx);
    if (foodId && portion) await savePortion(ctx, foodId, portion.unit, portion.grams, tx);
    return saved.id;
  });
}

/** Removes a line for good. */
export async function removeIngredient(
  ctx: MemberCtx,
  recipeId: string,
  line: { id: string; version: number },
): Promise<void> {
  const based = z.object({ id: idInput, version: z.int() }).parse(line);
  const target = ownLine(ctx, idInput.parse(recipeId), based.id);
  const removed = await changeContents(ctx, (tx) =>
    tx
      .delete(recipeIngredient)
      .where(and(target, eq(recipeIngredient.version, based.version)))
      .returning({ id: recipeIngredient.id }),
  );
  if (removed.length === 0) await refuseLine(db, target);
}

/** Lines that are still open and that no person has touched, by their ID. */
export async function findUntouchedLines(ctx: MemberCtx, recipeId: string): Promise<Map<string, NewLine>> {
  const id = idInput.parse(recipeId);
  const [found] = await db.select({ id: recipe.id }).from(recipe).where(ownRecipe(ctx, id));
  if (!found) throw new NotFoundError();
  const rows = await db
    .select()
    .from(recipeIngredient)
    .where(and(eq(recipeIngredient.recipeId, id), eq(recipeIngredient.householdId, ctx.householdId), isUntouched))
    .orderBy(asc(recipeIngredient.position), asc(recipeIngredient.id));
  return new Map(rows.map((row) => [row.id, lineOf(row)]));
}

/** Fills in lines found with `findUntouchedLines`. Those that a person has answered or removed meanwhile stay as they are. */
export async function fillUntouchedLines(ctx: MemberCtx, recipeId: string, lines: Map<string, NewLine>): Promise<void> {
  await changeContents(ctx, async (tx) => {
    for (const [id, line] of lines) {
      const { originalLine: _kept, ...change } = columnsOf(line);
      await tx
        .update(recipeIngredient)
        .set({ ...change, version: sql`${recipeIngredient.version} + 1` })
        .where(and(ownLine(ctx, idInput.parse(recipeId), id), isUntouched));
    }
  });
}

const isUntouched = and(eq(recipeIngredient.status, "unresolved"), isNull(recipeIngredient.editedAt));

/** Without an amount, a weight is the amount. */
function withWeight(answer: Answer): Answer {
  const { quantity, grams } = answer;
  return quantity || !grams ? answer : { ...answer, quantity: { min: grams, max: grams }, unit: "g", grams: null };
}

type LineChange = Omit<NewLine, "note" | "foodWord">;
type SavedLine = { id: string; originalLine: string };

async function changeLine(
  tx: Transaction,
  ctx: MemberCtx,
  recipeId: string,
  { id, version }: { id: string; version: number },
  { originalLine, ...change }: LineChange,
): Promise<SavedLine> {
  const target = ownLine(ctx, recipeId, id);
  const [changed] = await tx
    .update(recipeIngredient)
    .set({ ...columnsOf(change), editedAt: new Date(), version: sql`${recipeIngredient.version} + 1` })
    .where(and(target, eq(recipeIngredient.version, version)))
    .returning();
  if (!changed) return refuseLine(tx, target);
  // What a website wrote stays for good. In a recipe of one's own, a typing error may go.
  const [own] = await tx
    .select({ id: recipe.id })
    .from(recipe)
    .where(and(eq(recipe.id, recipeId), isNull(recipe.sourceUrl)));
  if (!own || originalLine === changed.originalLine) return changed;
  await tx.update(recipeIngredient).set({ originalLine, foodWord: null, note: null }).where(target);
  return { id, originalLine };
}

async function addLine(
  tx: Transaction,
  ctx: MemberCtx,
  recipeId: string,
  line: NewLine,
  newId: string | undefined,
): Promise<SavedLine> {
  // Locked, so that two new lines cannot get the same place.
  const [found] = await tx.select({ id: recipe.id }).from(recipe).where(ownRecipe(ctx, recipeId)).for("no key update");
  if (!found) throw new NotFoundError();
  const next = sql`(select coalesce(max(position) + 1, 0) from ${recipeIngredient} where recipe_id = ${recipeId})`;
  const [added] = await tx
    .insert(recipeIngredient)
    .values({ id: newId, householdId: ctx.householdId, recipeId, position: next, ...columnsOf(line), editedAt: new Date() })
    .onConflictDoNothing({ target: recipeIngredient.id })
    .returning();
  if (added) return added;
  const [before] = await tx.select().from(recipeIngredient).where(ownLine(ctx, recipeId, newId!));
  if (!before) throw new NotFoundError();
  return before;
}

/** What one unit weighs, if the answer says something new about it. */
async function newPortion(ctx: MemberCtx, foodId: string, answer: Answer): Promise<Portion | null> {
  const { quantity, grams, isWeightSure } = answer;
  const unit = answer.unit ?? "stueck";
  if (!quantity || !grams || GRAMS[unit] !== undefined) return null;
  // A weight that the app has calculated itself comes back unchanged.
  const portions = await getPortions(ctx, foodId);
  const known = toGrams(quantity, unit, portions);
  if (known !== null && Math.abs(known - grams) < 0.001) return null;
  const portion = { unit, grams: grams / ((quantity.min + quantity.max) / 2) };
  if (!isWeightSure && isUnusualWeight(portion, portions)) throw new UnusualWeightError(unit, portion.grams);
  return portion;
}

type LineRow = typeof recipeIngredient.$inferSelect;

function lineOf(row: LineRow): NewLine {
  const { originalLine, unit, foodWord, foodId, note, status, uncertain } = row;
  return { originalLine, quantity: quantityOf(row), unit, foodWord, foodId, note, status, uncertain };
}

const quantityOf = ({ quantityMin: min, quantityMax: max }: LineRow): Quantity =>
  min === null || max === null ? null : { min, max };

const columnsOf = <T extends { quantity: Quantity }>({ quantity, ...line }: T) => ({
  ...line, quantityMin: quantity?.min ?? null, quantityMax: quantity?.max ?? null,
});

/** Everything is calculated from what is stored now, so new weights and foods count at once. */
async function loadRecipes(ctx: MemberCtx, where: SQL | undefined, reader: Reader = db): Promise<RecipeView[]> {
  const recipes = await reader
    .select({ recipe, texts: recipeTranslation.texts })
    .from(recipe)
    .leftJoin(recipeTranslation, translationFor(ctx))
    .where(and(eq(recipe.householdId, ctx.householdId), where))
    .orderBy(desc(recipe.createdAt), recipe.id);
  if (recipes.length === 0) return [];
  const rows = await reader
    .select()
    .from(recipeIngredient)
    .where(
      and(eq(recipeIngredient.householdId, ctx.householdId), inArray(recipeIngredient.recipeId, recipes.map(({ recipe }) => recipe.id))),
    )
    .orderBy(asc(recipeIngredient.position), asc(recipeIngredient.id));
  const foods = await getFoods(ctx, [...new Set(rows.flatMap(({ foodId }) => foodId ?? []))], reader);
  const rowsOf = Map.groupBy(rows, ({ recipeId }) => recipeId);
  return recipes.map(({ recipe: { householdId: _own, archivedAt, createdAt: _date, ...fields }, texts }) => {
    const lines = (rowsOf.get(fields.id) ?? []).map((row) => ({ row, food: foods.get(row.foodId ?? "") }));
    const nutrition = lines.map(({ row, food }) => nutritionOf(row, food));
    const total = sumLines(nutrition);
    const ingredients = lines.map(({ row, food }) => viewOf(row, food));
    return {
      ...fields,
      ...shownFor({ ...fields, ingredients }, ctx.language, texts),
      isArchived: archivedAt !== null,
      total,
      perServing: fields.servings ? scale(total, 1 / fields.servings) : null,
      measures: measuresOf(nutrition, fields.servings),
      uncertain: ingredients.filter(({ uncertain }) => uncertain).length,
    };
  });
}

function viewOf(row: LineRow, food: WeighedFood | undefined): Omit<IngredientView, "shownLine"> {
  const { id, version, originalLine, unit, foodId, note, status, uncertain } = row;
  const line = nutritionOf(row, food);
  return {
    id, version, originalLine, quantity: quantityOf(row), unit, foodId, note, status, uncertain,
    foodName: food?.name ?? null,
    storedFoodName: food?.storedName ?? null,
    grams: line.grams,
    isMissing: sumLines([line]).missing > 0,
    includesLiquid: uncertain && food !== undefined && isWithoutLiquid(row, food),
    isUnread: status === "unresolved" && row.editedAt === null && row.foodWord === null,
  };
}

/** Whether the amount is what is left of a can, while the line gives the weight with the liquid. */
function isWithoutLiquid(row: LineRow, food: WeighedFood): boolean {
  const written = weighWritten(readLine(row.originalLine), food);
  return written !== null && written.includesLiquid && isSameAmount(written, { quantity: quantityOf(row), unit: row.unit });
}

/** An unresolved line counts like one whose food is not known: it is missing. */
function nutritionOf(row: LineRow, food: WeighedFood | undefined): MeasuredLine {
  const grams = food ? toGrams(quantityOf(row), row.unit, food.portions) : null;
  if (row.status === "unresolved") return { status: "ok", grams: null, per100g: null, extras: null, isProduce: null };
  return { status: row.status, grams, per100g: food?.per100g ?? null, extras: food?.extras ?? null, isProduce: food?.isProduce ?? null };
}

const ownRecipe = (ctx: MemberCtx, id: string) => and(eq(recipe.id, id), eq(recipe.householdId, ctx.householdId));

const ownLine = (ctx: MemberCtx, recipeId: string, id: string) =>
  and(
    eq(recipeIngredient.id, id),
    eq(recipeIngredient.recipeId, recipeId),
    eq(recipeIngredient.householdId, ctx.householdId),
  );

async function refuseLine(executor: Pick<typeof db, "select">, target: SQL | undefined): Promise<never> {
  const found = await executor.select({ id: recipeIngredient.id }).from(recipeIngredient).where(target);
  throw found.length > 0 ? new ConflictError() : new NotFoundError();
}
