import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { INGREDIENT_STATUSES, recipe, recipeIngredient } from "@/db/schema/recipes";
import { MAX_WORDING_LENGTH, wordingOf } from "@/domain/food-words";
import { MAX_AMOUNT, readLine } from "@/domain/ingredient-line";
import { type Line, scale, sumLines, type Total } from "@/domain/nutrition";
import { GRAMS, type Portion, type Quantity, toGrams, type Unit, UNITS } from "@/domain/units";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { confirmFoodName, getFoods, getPortions, savePortion, visibleFood, type WeighedFood } from "./foods";
import { idInput } from "./ids";
import { tidyLines } from "./import/html";
import { INGREDIENTS, MAX_TITLE, STEPS } from "./import/json-ld";
import type { Transaction } from "./session";

export type IngredientStatus = (typeof INGREDIENT_STATUSES)[number];

/** One line of a recipe, with what the app or a person made of it. */
export type IngredientView = {
  id: string;
  /** Counts the changes of this line. Send it back with a change. */
  version: number;
  originalLine: string;
  quantity: Quantity;
  unit: Unit | null;
  foodId: string | null;
  foodName: string | null;
  /** Calculated from the amount and the weights of the food, so it can be null for a line that is fine. */
  grams: number | null;
  note: string | null;
  /** "ok" can still lack a weight, see `isMissing`. "unresolved" waits for a person. */
  status: IngredientStatus;
  /** Only suggested. A person has to accept it. */
  uncertain: boolean;
  /** Whether the total of the recipe is too low because of this line. */
  isMissing: boolean;
  /** Nobody has read this line yet, neither the AI nor a person. */
  isUnread: boolean;
};

export type RecipeView = {
  id: string;
  version: number;
  title: string;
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
  /** How many lines are only suggested. Their nutrition is part of the total. */
  uncertain: number;
};

export type RecipeSummary = Pick<RecipeView, "id" | "title" | "imageId" | "servings" | "perServing" | "uncertain">;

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

export type NewRecipe = Pick<RecipeView, "title" | "servings" | "servingsText" | "steps" | "sourceUrl" | "imageId">;

/** What people type is plain text in one line, whatever signs it contains. */
const oneLine = (max: number) =>
  z.string().transform((text) => tidyLines(text).join(" ")).pipe(z.string().min(1).max(max));

const servingsInput = z.int().min(1).max(999).nullable();
export const recipeInput = z.object({
  title: oneLine(MAX_TITLE),
  servings: servingsInput,
  steps: z
    .array(z.string().transform((step) => tidyLines(step).join(" ")).pipe(z.string().max(STEPS.length)))
    .transform((steps) => steps.filter(Boolean))
    .pipe(z.array(z.string()).max(STEPS.lines)),
});

/** A change has to say which version it is based on, or it could undo somebody else's. */
const versioned = z.union([
  z.object({ id: z.undefined().optional() }),
  z.object({ id: idInput, version: z.int().positive() }),
]);

const amount = z.number().positive().max(MAX_AMOUNT);
const ingredientInput = z.object({
  originalLine: oneLine(INGREDIENTS.length),
  quantity: z.object({ min: amount, max: amount }).refine(({ min, max }) => min <= max).nullable(),
  unit: z.enum(UNITS).nullable(),
  foodId: idInput.nullable(),
  grams: amount.nullish(),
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

/** The recipes on offer, newest first. Every word of the search has to be in the title. */
export async function listRecipes(ctx: MemberCtx, search = ""): Promise<RecipeSummary[]> {
  const words = search.slice(0, MAX_TITLE).toLowerCase().split(/\s+/).filter(Boolean);
  const isFound = words.map((word) => sql`strpos(lower(${recipe.title}), ${word}) > 0`);
  const recipes = await loadRecipes(ctx, and(isNull(recipe.archivedAt), ...isFound));
  return recipes.map(({ id, title, imageId, servings, perServing, uncertain }) => ({
    id, title, imageId, servings, perServing, uncertain,
  }));
}

/** Writes a new recipe without ingredients, or changes everything but the ingredients of one. */
export async function saveRecipe(
  ctx: MemberCtx,
  input: { id?: string; title: string; servings: number | null; steps: string[]; version?: number },
): Promise<string> {
  const change = recipeInput.parse(input);
  const based = versioned.parse(input);
  if (!based.id) return createRecipe(ctx, { ...change, servingsText: null, sourceUrl: null, imageId: null }, []);
  const changed = await db
    .update(recipe)
    .set({ ...change, version: sql`${recipe.version} + 1` })
    .where(and(ownRecipe(ctx, based.id), eq(recipe.version, based.version)))
    .returning({ id: recipe.id });
  if (changed.length === 0) await refuseRecipe(ctx, based.id);
  return based.id;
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
 * the household remembers it: the food for the word in the line, and `grams`, the weight of the whole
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
  return db.transaction(async (tx) => {
    const line = { quantity, unit, foodId, status, uncertain: false };
    const saved = based.id
      ? await changeLine(tx, ctx, ownId, based, { ...line, originalLine })
      : await addLine(tx, ctx, ownId, { ...line, originalLine, foodWord: nameIn(originalLine), note: null });
    const word = saved.foodWord?.slice(0, MAX_WORDING_LENGTH) ?? "";
    if (foodId && wordingOf(word)) await confirmFoodName(ctx, word, foodId, tx);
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
  const removed = await db
    .delete(recipeIngredient)
    .where(and(target, eq(recipeIngredient.version, based.version)))
    .returning({ id: recipeIngredient.id });
  if (removed.length === 0) await refuseLine(db, target);
}

/** What people of this household have answered before, by the wording of the line. The last answer counts. */
export async function findAnswers(ctx: MemberCtx, originalLines: string[]): Promise<Map<string, NewLine>> {
  if (originalLines.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([recipeIngredient.originalLine])
    .from(recipeIngredient)
    .where(
      and(
        eq(recipeIngredient.householdId, ctx.householdId),
        inArray(recipeIngredient.originalLine, originalLines),
        isNotNull(recipeIngredient.editedAt),
        ne(recipeIngredient.status, "unresolved"),
      ),
    )
    .orderBy(recipeIngredient.originalLine, desc(recipeIngredient.editedAt), recipeIngredient.id);
  return new Map(rows.map((row) => [row.originalLine, lineOf(row)]));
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
  await db.transaction(async (tx) => {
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
type SavedLine = { id: string; foodWord: string | null };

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
  const foodWord = changed.foodWord ?? nameIn(changed.originalLine);
  // What a website wrote stays for good. In a recipe of one's own, a typing error may go.
  const [own] = await tx
    .select({ id: recipe.id })
    .from(recipe)
    .where(and(eq(recipe.id, recipeId), isNull(recipe.sourceUrl)));
  if (!own || originalLine === changed.originalLine) return { id, foodWord };
  const renamed = { originalLine, foodWord: nameIn(originalLine) };
  await tx.update(recipeIngredient).set(renamed).where(target);
  return { id, foodWord: renamed.foodWord };
}

async function addLine(tx: Transaction, ctx: MemberCtx, recipeId: string, line: NewLine): Promise<SavedLine> {
  // Locked, so that two new lines cannot get the same place.
  const [found] = await tx.select({ id: recipe.id }).from(recipe).where(ownRecipe(ctx, recipeId)).for("no key update");
  if (!found) throw new NotFoundError();
  const next = sql`(select coalesce(max(position) + 1, 0) from ${recipeIngredient} where recipe_id = ${recipeId})`;
  const [added] = await tx
    .insert(recipeIngredient)
    .values({ householdId: ctx.householdId, recipeId, position: next, ...columnsOf(line), editedAt: new Date() })
    .returning({ id: recipeIngredient.id });
  return { id: added!.id, foodWord: line.foodWord };
}

/** What one unit weighs, if the answer says something new about it. */
async function newPortion(ctx: MemberCtx, foodId: string, answer: Answer): Promise<Portion | null> {
  const { quantity, grams } = answer;
  const unit = answer.unit ?? "stueck";
  if (!quantity || !grams || GRAMS[unit] !== undefined) return null;
  // A weight that the app has calculated itself comes back unchanged.
  const known = toGrams(quantity, unit, await getPortions(ctx, foodId));
  if (known !== null && Math.abs(known - grams) < 0.001) return null;
  return { unit, grams: grams / ((quantity.min + quantity.max) / 2) };
}

const nameIn = (line: string) => readLine(line).name || null;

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
async function loadRecipes(ctx: MemberCtx, where: SQL | undefined): Promise<RecipeView[]> {
  const recipes = await db
    .select()
    .from(recipe)
    .where(and(eq(recipe.householdId, ctx.householdId), where))
    .orderBy(desc(recipe.createdAt), recipe.id);
  if (recipes.length === 0) return [];
  const rows = await db
    .select()
    .from(recipeIngredient)
    .where(
      and(eq(recipeIngredient.householdId, ctx.householdId), inArray(recipeIngredient.recipeId, recipes.map(({ id }) => id))),
    )
    .orderBy(asc(recipeIngredient.position), asc(recipeIngredient.id));
  const foods = await getFoods(ctx, [...new Set(rows.flatMap(({ foodId }) => foodId ?? []))]);
  const rowsOf = Map.groupBy(rows, ({ recipeId }) => recipeId);
  return recipes.map(({ householdId: _own, archivedAt, createdAt: _date, ...fields }) => {
    const lines = (rowsOf.get(fields.id) ?? []).map((row) => ({ row, food: foods.get(row.foodId ?? "") }));
    const total = sumLines(lines.map(({ row, food }) => nutritionOf(row, food)));
    const ingredients = lines.map(({ row, food }) => viewOf(row, food));
    return {
      ...fields,
      isArchived: archivedAt !== null,
      ingredients,
      total,
      perServing: fields.servings ? scale(total, 1 / fields.servings) : null,
      uncertain: ingredients.filter(({ uncertain }) => uncertain).length,
    };
  });
}

function viewOf(row: LineRow, food: WeighedFood | undefined): IngredientView {
  const { id, version, originalLine, unit, foodId, note, status, uncertain } = row;
  const line = nutritionOf(row, food);
  return {
    id, version, originalLine, quantity: quantityOf(row), unit, foodId, note, status, uncertain,
    foodName: food?.name ?? null,
    grams: line.grams,
    isMissing: sumLines([line]).missing > 0,
    isUnread: status === "unresolved" && row.editedAt === null && row.foodWord === null,
  };
}

/** An unresolved line counts like one whose food is not known: it is missing. */
function nutritionOf(row: LineRow, food: WeighedFood | undefined): Line {
  const grams = food ? toGrams(quantityOf(row), row.unit, food.portions) : null;
  if (row.status === "unresolved") return { status: "ok", grams: null, per100g: null };
  return { status: row.status, grams, per100g: food?.per100g ?? null };
}

const ownRecipe = (ctx: MemberCtx, id: string) => and(eq(recipe.id, id), eq(recipe.householdId, ctx.householdId));

const ownLine = (ctx: MemberCtx, recipeId: string, id: string) =>
  and(
    eq(recipeIngredient.id, id),
    eq(recipeIngredient.recipeId, recipeId),
    eq(recipeIngredient.householdId, ctx.householdId),
  );

async function refuseRecipe(ctx: MemberCtx, id: string): Promise<never> {
  const found = await db.select({ id: recipe.id }).from(recipe).where(ownRecipe(ctx, id));
  throw found.length > 0 ? new ConflictError() : new NotFoundError();
}

async function refuseLine(executor: Pick<typeof db, "select">, target: SQL | undefined): Promise<never> {
  const found = await executor.select({ id: recipeIngredient.id }).from(recipeIngredient).where(target);
  throw found.length > 0 ? new ConflictError() : new NotFoundError();
}
