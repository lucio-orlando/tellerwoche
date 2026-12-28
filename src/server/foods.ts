import { and, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, type Reader, type Transaction } from "@/db/client";
import { food, foodName, foodPortion, foodPref, foodTerm } from "@/db/schema/foods";
import { plannedMeal } from "@/db/schema/plan";
import { recipeIngredient } from "@/db/schema/recipes";
import { shoppingList } from "@/db/schema/shopping";
import { defaultTracking, MIXED_SECTIONS, type Section, SECTIONS, type Tracking } from "@/domain/food";
import {
  type Candidate, candidatesOf, cannedCandidatesOf, dishEndOf, inCan, mainWordsOf, MAX_WORDING_LENGTH, plainWords, saysRaw, searchWordsOf, termOf, withoutUmlauts, wordingOf,
} from "@/domain/food-words";
import { isTooHeavy } from "@/domain/label";
import type { Macros } from "@/domain/nutrition";
import { type Extras, NO_EXTRAS } from "@/domain/strengths";
import { MILLILITRES, type Portion, type Unit, UNITS } from "@/domain/units";
import type { Weighable } from "@/domain/written-weight";
import type { Locale } from "@/i18n/locale";
import { canContentOf } from "./can-content";
import { nameInput } from "./credentials";
import { changeContents } from "./change-contents";
import { isCookedFood } from "./cooked-foods";
import { withCounted } from "./counted-foods";
import type { MemberCtx } from "./ctx";
import { NotFoundError } from "./errors";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { assertListLocked } from "./locks";

/** A food as one household sees it, with its own name and settings. */
export type FoodView = {
  id: string;
  /** In the language of whoever reads it, unless the household has typed it in. */
  name: string;
  /** What to write down for others, who may read another language. */
  storedName: string;
  /** What the source calls it, for those who read German. Null for foods of our own or of the household. */
  sourceName: string | null;
  section: Section;
  tracking: Tracking;
  regular: boolean;
  per100g: Macros;
  extras: Extras;
  /** Counts as vegetables and fruit. Null if nobody knows. */
  isProduce: boolean | null;
  ownedByHousehold: boolean;
};

/** "confirmed" by the household, "exact" for the very same food, "fuzzy" for a person to check. */
export type Match = { foodId: string; confidence: "confirmed" | "exact" | "fuzzy" } | null;

/** The database, or the transaction that a change is part of. */
type Executor = Pick<typeof db, "select" | "insert">;

/** Below this, two spellings have too little in common. */
const MIN_SIMILARITY = 0.45;
/** A misspelling adds or loses a letter or two. More of them are another word: "Rehpfeffer" is no "Pfeffer". */
const MAX_LENGTH_DIFFERENCE = 2;

const foodNameInput = nameInput.refine((name) => plainWords(name).length > 0);
// More than 100 g in 100 g, or more energy than pure fat, is a typing error.
const grams = z.number().min(0).max(100);
const macrosInput = z
  .object({ kcal: z.number().min(0).max(900), protein: grams, fat: grams, carbs: grams })
  .refine((values) => !isTooHeavy(values));
const extrasInput = z.object({ fibre: grams.nullable(), saturatedFat: grams.nullable() }).default(NO_EXTRAS);
export const foodInput = z
  .object({ name: foodNameInput, section: z.enum(SECTIONS), per100g: macrosInput, extras: extrasInput, isProduce: z.boolean().nullable().default(null) })
  .refine(({ per100g, extras }) => (extras.saturatedFat ?? 0) <= per100g.fat, { path: ["extras", "saturatedFat"] });
const prefsInput = z.object({
  displayName: foodNameInput.optional(),
  section: z.enum(SECTIONS).optional(),
  regular: z.boolean().optional(),
});
const portionInput = z.object({
  unit: z.enum(UNITS).exclude(["g", "kg"]),
  grams: z.number().positive().max(100_000),
});
const limitInput = z.int().min(1).max(50);

/** For typing: finds parts of words and other spellings, and puts the plainest food first. */
export async function searchFoods(ctx: MemberCtx, query: string, limit = 20): Promise<FoodView[]> {
  const max = limitInput.parse(limit);
  const words = searchWordsOf(query);
  if (words.length === 0) return [];
  const { term, use } = foodTerm;
  const texts = [...new Set([0, -1].map((spelling) => words.map((word) => word.at(spelling)).join(" ")))];
  const names = textArray(candidatesOf(query).filter(({ whole }) => whole).map((candidate) => candidate.term));
  const rank = sql<number>`case
    when ${term} = any(${names}) then 0
    when ${or(...texts.map((text) => sql`starts_with(${term}, ${text})`))} then 1
    when ${and(...words.map((word) => or(...word.map(startsWord))))} then 2
    when ${containsAll(words)} then 3
    else 4 end`;
  const hit = db
    .selectDistinctOn([foodTerm.foodId], {
      foodId: foodTerm.foodId,
      rank: rank.as("rank"),
      use: sql<number>`array_position(array['same', 'suggest', 'name', 'search'], ${use})`.as("use_rank"),
      length: sql<number>`length(${term})`.as("term_length"),
    })
    .from(foodTerm)
    .where(
      and(
        visibleTo(ctx, foodTerm.householdId),
        or(sql`${term} = any(${names})`, containsAll(words), ...texts.map(isSimilar)),
      ),
    )
    .orderBy(foodTerm.foodId, sql`rank`, sql`use_rank`, sql`term_length`)
    .as("hit");
  return foodViews(ctx)
    .innerJoin(hit, eq(hit.foodId, food.id))
    .orderBy(hit.rank, hit.use, hit.length, nameFor(ctx), food.id)
    .limit(max);
}

/** The food that a name in a recipe means. The name comes from outside and may be anything. */
export async function matchFood(ctx: MemberCtx, name: string, { isCanned = false } = {}): Promise<Match> {
  const confirmed = await confirmedMatch(ctx, isCanned ? inCan(name) : name);
  if (confirmed) return confirmed;
  const known = await knownMatch(ctx, isCanned ? cannedCandidatesOf(name) : candidatesOf(name));
  if (known === undefined) return similarMatch(ctx, name);
  // Of some foods we only have the cooked one, whose values are wrong for a raw one.
  const isOther = known?.confidence === "exact" && saysRaw(name) && (await isCookedFood(known.foodId));
  return isOther ? { ...known, confidence: "fuzzy" } : known;
}

async function confirmedMatch(ctx: MemberCtx, name: string): Promise<Match> {
  const foodId = (await findConfirmedNames(ctx, [name])).get(name);
  return foodId ? { foodId, confidence: "confirmed" } : null;
}

/** What the household has confirmed for these names, by name. */
export async function findConfirmedNames(ctx: MemberCtx, names: string[]): Promise<Map<string, string>> {
  const wordings = new Map(names.filter((name) => name.length <= MAX_WORDING_LENGTH).map((name) => [name, wordingOf(name)]));
  if (wordings.size === 0) return new Map();
  const rows = await db
    .select()
    .from(foodName)
    .where(and(eq(foodName.householdId, ctx.householdId), inArray(foodName.wording, [...wordings.values()])));
  const foodOf = new Map(rows.map(({ wording, foodId }) => [wording, foodId]));
  return new Map([...wordings].flatMap(([name, wording]) => (foodOf.has(wording) ? [[name, foodOf.get(wording)!]] : [])));
}

/** Null if the word is known to mean no food that we have, and undefined if nobody knows it. */
async function knownMatch(ctx: MemberCtx, candidates: Candidate[]): Promise<Match | undefined> {
  if (candidates.length === 0) return undefined;
  const hits = await db
    .select()
    .from(foodTerm)
    .where(
      and(
        sql`${foodTerm.term} = any(${textArray(candidates.map(({ term }) => term))})`,
        visibleTo(ctx, foodTerm.householdId),
      ),
    );
  for (const { term, whole } of candidates) {
    const known = hits.filter((hit) => hit.term === term);
    const all = known.filter(({ use }) => use !== "search");
    if (whole && known.length > 0 && all.length === 0) return null;
    const own = all.filter(({ householdId }) => householdId !== null);
    const [first, ...others] = own.length > 0 ? own : all;
    if (first) {
      const isCertain = whole && first.use === "same" && others.length === 0;
      return { foodId: first.foodId, confidence: isCertain ? "exact" : "fuzzy" };
    }
  }
  return undefined;
}

async function similarMatch(ctx: MemberCtx, name: string): Promise<Match> {
  const text = mainWordsOf(name);
  if (text === "") return null;
  const { term } = foodTerm;
  const dish = dishEndOf(name);
  const [found] = await db
    .select({ foodId: foodTerm.foodId })
    .from(foodTerm)
    .where(
      and(
        isSimilar(text),
        dish ? sql`${term} like ${`%${dish}%`}` : undefined,
        sql`abs(length(${term}) - ${text.length}::int) <= ${MAX_LENGTH_DIFFERENCE}::int`,
        visibleTo(ctx, foodTerm.householdId),
        isOffered,
      ),
    )
    .orderBy(sql`similarity(${term}, ${text}) desc`, term, foodTerm.foodId)
    .limit(1);
  return found ? { ...found, confidence: "fuzzy" } : null;
}

/** Remembers what a wording in recipes means to this household. */
export async function confirmFoodName(
  ctx: MemberCtx,
  wording: string,
  foodId: string,
  executor: Executor = db,
): Promise<void> {
  const known = z.string().max(MAX_WORDING_LENGTH).transform(wordingOf).pipe(z.string().min(1)).parse(wording);
  const id = await visibleFood(ctx, foodId, executor);
  await executor
    .insert(foodName)
    .values({ householdId: ctx.householdId, wording: known, foodId: id })
    .onConflictDoUpdate({ target: [foodName.householdId, foodName.wording], set: { foodId: id } });
}

/** As if nobody had said what these wordings mean. */
export async function forgetFoodNames(ctx: MemberCtx, names: string[], executor: Pick<typeof db, "delete">): Promise<void> {
  await executor
    .delete(foodName)
    .where(and(eq(foodName.householdId, ctx.householdId), inArray(foodName.wording, names.map(wordingOf))));
}

export type NewFood = {
  name: string;
  section: Section;
  per100g: Macros;
  /** Without them, they are not known. */
  extras?: Extras;
  /** Whether it counts as vegetables and fruit. Without an answer, the section can tell. */
  isProduce?: boolean | null;
};

/** Refuses values that are missing or impossible with a `ZodError`. */
export const readNewFood = (input: unknown): NewFood => foodInput.parse(input);

/**
 * An own food of the household. `newId` comes from the browser, so that trying again after a lost answer adds
 * nothing twice. As part of a larger change, pass its transaction.
 */
export async function createFood(ctx: MemberCtx, input: NewFood & { newId?: string }, tx?: Transaction): Promise<string> {
  if (!tx) return db.transaction((own) => createFood(ctx, input, own));
  const { name, section, per100g, extras, isProduce } = readNewFood(input);
  const newId = idInput.optional().parse(input.newId);
  const [added] = await tx
    .insert(food)
    .values({ id: newId, householdId: ctx.householdId, name, section, tracking: defaultTracking(section), ...per100g, ...extras, isProduce })
    .onConflictDoNothing({ target: food.id })
    .returning({ id: food.id });
  if (added) {
    await tx.insert(foodTerm).values(ownTerms(ctx, added.id, [name]));
    return added.id;
  }
  const isOwn = and(eq(food.id, newId!), eq(food.householdId, ctx.householdId));
  const [before] = await tx.select({ id: food.id }).from(food).where(isOwn);
  if (!before) throw new NotFoundError();
  return before.id;
}

/** Changes only what is given, and only for this household. The way of tracking is `setTracking`, as it concerns the stock. */
export async function updateFoodPrefs(
  ctx: MemberCtx,
  foodId: string,
  input: { displayName?: string; section?: Section; regular?: boolean },
): Promise<void> {
  const change = prefsInput.parse(input);
  const id = await visibleFood(ctx, foodId);
  if (Object.values(change).every((value) => value === undefined)) return;
  await changeList(ctx, async (tx) => {
    await lockFoods(tx, ctx, [id]);
    await tx
      .insert(foodPref)
      .values({ householdId: ctx.householdId, foodId: id, ...change })
      .onConflictDoUpdate({ target: [foodPref.householdId, foodPref.foodId], set: change });
    if (change.displayName === undefined) return;
    await tx.delete(foodTerm).where(and(eq(foodTerm.foodId, id), eq(foodTerm.householdId, ctx.householdId)));
    // Recipes may still call an own food by its first name. Shared foods have shared words for that.
    const own = await tx.select({ name: food.name }).from(food).where(and(eq(food.id, id), isNotNull(food.householdId)));
    await tx.insert(foodTerm).values(ownTerms(ctx, id, [change.displayName, ...own.map(({ name }) => name)]));
  });
}

/** What the units of a food weigh. The household's own weights replace the shared ones. */
export async function getPortions(ctx: MemberCtx, foodId: string): Promise<Portion[]> {
  const id = await visibleFood(ctx, foodId);
  return (await portionsOf(ctx, [id])).get(id) ?? [];
}

/** A food with what is needed to weigh it, and whether anybody ever buys it. */
export type WeighedFood = FoodView & Weighable & { isTapWater: boolean };

/** The foods with these IDs that the household can see, by ID. */
export async function getFoods(ctx: MemberCtx, ids: string[], reader: Reader = db): Promise<Map<string, WeighedFood>> {
  if (ids.length === 0) return new Map();
  const [foods, portions] = await Promise.all([
    reader
      .select({ ...viewFor(ctx), sourceId: food.sourceId, isTapWater: food.isTapWater })
      .from(food)
      .leftJoin(foodPref, prefsOf(ctx))
      .where(and(inArray(food.id, ids), visibleTo(ctx, food.householdId))),
    portionsOf(ctx, ids, reader),
  ]);
  return new Map(
    foods.map(({ sourceId, ...view }) => [
      view.id,
      { ...view, portions: withCounted(sourceId, portions.get(view.id) ?? []), canContent: canContentOf(sourceId) },
    ]),
  );
}

/**
 * Makes everything that writes to the stock of these foods, or switches how they are tracked, wait for each
 * other, and says how the household tracks them now. The lock is the row of the preferences, which is added
 * if need be. The foods of the shopping list are locked and returned as well, as the transaction ends with
 * its calculation, and must not lock more foods then, see locks.ts.
 */
export async function lockFoods(tx: Transaction, ctx: MemberCtx, foodIds: string[]): Promise<Map<string, FoodView>> {
  assertListLocked(tx);
  const ids = [...new Set([...foodIds, ...(await listedFoods(tx, ctx))])];
  if (ids.length === 0) return new Map();
  const isAmong = and(sql`${food.id} = any(${sql.param(ids)}::uuid[])`, visibleTo(ctx, food.householdId));
  await tx.execute(sql`
    insert into ${foodPref} (household_id, food_id)
    select ${ctx.householdId}::uuid, ${food.id} from ${food} where ${isAmong} order by ${food.id}
    on conflict do nothing`);
  const locked = await tx
    .select(viewFor(ctx))
    .from(food)
    .innerJoin(foodPref, prefsOf(ctx))
    .where(isAmong)
    .orderBy(food.id)
    .for("no key update", { of: foodPref });
  if (locked.length < ids.length) throw new NotFoundError();
  return new Map(locked.map((view) => [view.id, view]));
}

/** What the active list is calculated from: regular foods, and those of planned meals. None without a list. */
async function listedFoods(tx: Transaction, { householdId }: MemberCtx): Promise<string[]> {
  const isPlanned = sql`${plannedMeal.householdId} = ${householdId} and ${plannedMeal.status} = 'planned'`;
  const rows = await tx.execute<{ id: string }>(sql`
    select id from (
      select ${foodPref.foodId} as id from ${foodPref} where ${foodPref.householdId} = ${householdId} and ${foodPref.regular}
      union select ${plannedMeal.foodId} from ${plannedMeal} where ${isPlanned}
      union select ${recipeIngredient.foodId} from ${plannedMeal}
        join ${recipeIngredient} on ${recipeIngredient.recipeId} = ${plannedMeal.recipeId} where ${isPlanned}
    ) as listed
    where id is not null and exists (
      select 1 from ${shoppingList} where ${shoppingList.householdId} = ${householdId} and ${shoppingList.closedAt} is null
    )`);
  return rows.map(({ id }) => id);
}

async function portionsOf(ctx: MemberCtx, foodIds: string[], reader: Reader = db): Promise<Map<string, Portion[]>> {
  const rows = await reader
    .select({ foodId: foodPortion.foodId, unit: foodPortion.unit, grams: foodPortion.grams })
    .from(foodPortion)
    .where(and(inArray(foodPortion.foodId, foodIds), visibleTo(ctx, foodPortion.householdId)))
    .orderBy(sql`${foodPortion.householdId} nulls first`, foodPortion.unit);
  const byFood = new Map<string, Map<Unit, Portion>>();
  for (const { foodId, ...portion } of rows) {
    byFood.set(foodId, (byFood.get(foodId) ?? new Map()).set(portion.unit, portion));
  }
  return new Map([...byFood].map(([id, portions]) => [id, [...portions.values()]]));
}

/** Changes what this unit weighs in all recipes. As part of a larger change, pass the transaction of `changeContents`. */
export async function savePortion(
  ctx: MemberCtx,
  foodId: string,
  unit: Unit,
  grams: number,
  tx?: Transaction,
): Promise<void> {
  if (!tx) return changeContents(ctx, (own) => savePortion(ctx, foodId, unit, grams, own));
  const portion = perMillilitre(portionInput.parse({ unit, grams }));
  const id = await visibleFood(ctx, foodId, tx);
  await tx
    .insert(foodPortion)
    .values({ householdId: ctx.householdId, foodId: id, ...portion })
    .onConflictDoUpdate({
      target: [foodPortion.foodId, foodPortion.householdId, foodPortion.unit],
      set: { grams: portion.grams },
    });
}

/** A decilitre or litre tells the weight of every other volume too. Spoons do not, as they may be heaped. */
function perMillilitre({ unit, grams }: Portion): Portion {
  return unit === "dl" || unit === "l" ? { unit: "ml", grams: grams / MILLILITRES[unit]! } : { unit, grams };
}

/** The ID, if the household can see this food. */
export async function visibleFood(ctx: MemberCtx, foodId: string, executor: Executor = db): Promise<string> {
  const id = idInput.parse(foodId);
  const [found] = await executor
    .select({ id: food.id })
    .from(food)
    .where(and(eq(food.id, id), visibleTo(ctx, food.householdId)));
  if (!found) throw new NotFoundError();
  return id;
}

/** The household can have its own. */
const SECTION = sql<Section>`coalesce(${foodPref.section}, ${food.section})`;
const STORED_NAME = sql<string>`coalesce(${foodPref.displayName}, ${food.name})`;
const NAMES = {
  "de-CH": STORED_NAME,
  en: sql<string>`coalesce(${foodPref.displayName}, ${food.nameEn}, ${food.name})`,
  es: sql<string>`coalesce(${foodPref.displayName}, ${food.nameEs}, ${food.name})`,
  fr: sql<string>`coalesce(${foodPref.displayName}, ${food.nameFr}, ${food.name})`,
  it: sql<string>`coalesce(${foodPref.displayName}, ${food.nameIt}, ${food.name})`,
} satisfies Record<Locale, SQL<string>>;
/** For a query with the food and the preferences of the household. */
export const nameFor = ({ language }: MemberCtx): SQL<string> => NAMES[language];
const viewFor = (ctx: MemberCtx) => ({ ...FOOD_VIEW, name: nameFor(ctx), sourceName: ctx.language === "de-CH" ? SOURCE_NAME : NO_NAME });
// Below 0, it is the name of the food that ours takes its values from.
const SOURCE_NAME = sql<string | null>`case when ${food.sourceId} > 0 then ${food.sourceName} end`;
const NO_NAME = sql<string | null>`null::text`;
const FOOD_VIEW = {
  id: food.id,
  storedName: STORED_NAME,
  section: SECTION,
  tracking: sql<Tracking>`coalesce(${foodPref.tracking}, ${food.tracking})`,
  regular: sql<boolean>`coalesce(${foodPref.regular}, false)`,
  per100g: { kcal: food.kcal, protein: food.protein, fat: food.fat, carbs: food.carbs },
  extras: { fibre: food.fibre, saturatedFat: food.saturatedFat },
  // Without an answer, the section tells, except where there is a bit of everything.
  isProduce: sql<boolean | null>`coalesce(${food.isProduce}, case when ${inArray(SECTION, MIXED_SECTIONS)} then null else ${SECTION} = 'gemuese_fruechte' end)`,
  ownedByHousehold: sql<boolean>`${food.householdId} is not null`,
};

const prefsOf = (ctx: MemberCtx) => and(eq(foodPref.foodId, food.id), eq(foodPref.householdId, ctx.householdId));

const foodViews = (ctx: MemberCtx, reader: Reader = db) => reader.select(viewFor(ctx)).from(food).leftJoin(foodPref, prefsOf(ctx));

/** The words that find an own food, or a shared one by the name that the household has given it. */
export function ownTerms(ctx: MemberCtx, foodId: string, names: string[]): (typeof foodTerm.$inferInsert)[] {
  // A name made only of words such as "roh" has no term, but can still be typed.
  const terms = names.map((name) => termOf(name) || wordingOf(name));
  return [...new Set([...terms, ...terms.map(withoutUmlauts)])].map((term) => ({
    foodId, householdId: ctx.householdId, term, use: "same",
  }));
}

/** Shared rows have no household. */
const visibleTo = (ctx: MemberCtx, householdId: PgColumn) =>
  or(isNull(householdId), eq(householdId, ctx.householdId));

/** A word with a typing error is one of the language that people cook in. */
const isOffered = sql`${foodTerm.use} in ('same', 'suggest')`;

/** The operator uses the index, but its limit is a setting of the server, so the second part decides. */
const isSimilar = (text: string) =>
  sql`(${foodTerm.term} % ${text} and similarity(${foodTerm.term}, ${text}) >= ${MIN_SIMILARITY}::float8)`;

// The words consist of letters and digits only, so they hold no signs of a pattern.
const startsWord = (word: string): SQL =>
  sql`(${foodTerm.term} like ${`${word}%`} or ${foodTerm.term} like ${`% ${word}%`})`;
const endsWord = (word: string): SQL =>
  sql`(${foodTerm.term} like ${`%${word}`} or ${foodTerm.term} like ${`%${word} %`})`;
/** In the middle of a word, one or two letters say nothing. Two can be a whole end, as in "Olivenöl". */
function contains(word: string): SQL | undefined {
  if (word.length === 1) return startsWord(word);
  return word.length === 2 ? or(startsWord(word), endsWord(word)) : sql`${foodTerm.term} like ${`%${word}%`}`;
}
const containsAll = (words: string[][]) => and(...words.map((word) => or(...word.map(contains))));

const textArray = (texts: string[]) => sql`${sql.param(texts)}::text[]`;
