import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { person } from "@/db/schema/people";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { todayInZurich } from "@/domain/dates";
import { divideLeftover } from "@/domain/dividing";
import { keepLeftovers, withLeftoverShare } from "@/domain/meal";
import { fitsRounded, keepServings, leftoverAvailable, type Portions, suggestShares, WHOLE } from "@/domain/portions";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import type { Meal, MealOf } from "./meal-input";
import { type Eater, isTaking, type ShareRow, updateShares } from "./meal-shares";
import type { EaterView, MealRow } from "./planned-meals";
import type { Transaction } from "./session";

// The rules for planning a dish and what is left of it. Callers have locked the dish.

/** Leftovers of this dish are planned. They can only go together with it. */
export class HasLeftoversError extends Error {
  constructor(readonly count: number) {
    super("Leftovers of this meal are planned");
  }
}

/** Of the dish, `leftoverShare` is left over, and `taken` is planned already. Both are basis points. */
export class NotEnoughLeftError extends Error {
  constructor(readonly leftoverShare: number, readonly taken: number) {
    super("Not enough is left over");
  }
}

/** Nothing is left of a dish before the day on which it is cooked. */
export class LeftoverTooEarlyError extends Error {
  constructor() {
    super("The leftover is planned before the dish");
  }
}

/** Somebody has just moved the leftover to another dish, which is not locked. The next try finds that one. */
export class LeftoverMovedError extends ConflictError {}

/** Nobody has said yet for how many people the recipe is. */
export class NoServingsError extends Error {
  constructor() {
    super("The recipe has no servings");
  }
}

export class RecipeArchivedError extends Error {
  constructor() {
    super("The recipe is archived");
  }
}

/** A meal before a change, with whoever eats it. */
export type StoredMeal = MealRow & { eaters: EaterView[] };

type EaterRow = Pick<typeof mealShare.$inferInsert, "personId" | "share" | "grams">;
/** What is stored of one type of meal: its own columns, and who eats what. */
export type Parts = {
  columns: Partial<typeof plannedMeal.$inferInsert>;
  eaters: EaterRow[];
  /** Of a dish of which another amount is cooked: what is planned or eaten of it, in as many servings as before. */
  leftoverShares?: ShareRow[];
};

export async function planLeftover(
  tx: Transaction,
  { date, sourceMealId, shares }: MealOf<"leftover">,
  source: MealRow,
  stored: StoredMeal | undefined,
): Promise<Parts> {
  if (date < source.date) throw new LeftoverTooEarlyError();
  const comesBack = stored?.status === "skipped" && stored.sourceMealId === sourceMealId;
  return { columns: { sourceMealId }, eaters: withShares(await sharesLeft(tx, shares, source, { exceptId: stored?.id, comesBack })) };
}

/**
 * Checks that so much of a locked dish is left over and not planned yet. A skipped leftover that comes back
 * takes what is there if only rounding is missing: since it was skipped, the dish was divided without it.
 */
async function sharesLeft(
  tx: Transaction,
  shares: Record<string, number>,
  source: MealRow,
  { exceptId, comesBack }: { exceptId: string | undefined; comesBack: boolean },
): Promise<Record<string, number>> {
  const leftoverShare = source.status === "skipped" ? 0 : source.leftoverShare!;
  const { taken, portions } = await leftoversOf(tx, source.id, exceptId);
  const available = leftoverAvailable(leftoverShare, [taken]);
  const wanted = Object.values(shares).reduce((sum, part) => sum + part, 0);
  if (wanted <= available) return shares;
  if (comesBack && available > 0) {
    const servings = source.servingsToCook!;
    const eaters = await tx.$count(mealShare, eq(mealShare.mealId, source.id));
    const planned = { points: taken + wanted, portions: portions + Object.keys(shares).length, servings };
    if (fitsRounded(planned, { points: leftoverShare, portions: eaters + Math.sign(source.guests!), servings })) {
      return divideLeftover(shares, available);
    }
  }
  throw new NotEnoughLeftError(leftoverShare, taken);
}

/** A locked leftover that was skipped takes its share of the locked dish again, if that is still there. */
export async function takeBack(tx: Transaction, leftover: MealRow, source: MealRow): Promise<void> {
  if (leftover.date < source.date) throw new LeftoverTooEarlyError();
  // Whoever was removed since only gets something of a meal of the past.
  const eaten = await tx
    .select({ personId: mealShare.personId, share: mealShare.share })
    .from(mealShare)
    .innerJoin(person, eq(person.id, mealShare.personId))
    .where(and(eq(mealShare.mealId, leftover.id), leftover.date < todayInZurich() ? undefined : isNull(person.removedAt)));
  const before = Object.fromEntries(eaten.map(({ personId, share }) => [personId, share!]));
  const shares = await sharesLeft(tx, before, source, { exceptId: leftover.id, comesBack: true });
  if (shares !== before) await updateShares(tx, Object.entries(shares).map(([personId, share]) => ({ mealId: leftover.id, personId, share })));
}

/** What the people at the table decide about a dish. */
type Table = Pick<MealOf<"recipe">, "guests" | "servingsToCook" | "manualShares"> & { eaters: Eater[] };
/** Goals do not matter to whether a table is the same. */
type SameTable = Omit<Table, "eaters"> & { eaters: Pick<Eater, "personId">[] };

export async function planRecipe(
  tx: Transaction,
  ctx: MemberCtx,
  { date, recipeId, servingsToCook, guests, manualShares }: MealOf<"recipe">,
  eaters: Eater[],
  stored: StoredMeal | undefined,
): Promise<Parts> {
  const table = { eaters, guests, servingsToCook, manualShares };
  const isUnchanged = stored !== undefined && isSameTable(stored, table);
  await assertCookable(tx, ctx, recipeId, { stored, isUnchanged });
  const { firstDate, ...planned } = stored ? await leftoversOf(tx, stored.id) : NO_LEFTOVERS;
  if (firstDate && firstDate < date) throw new LeftoverTooEarlyError();
  const { rows: leftoverShares, taken = planned.taken } = stored ? await sharesInServings(tx, stored, servingsToCook) : {};

  const today = todayInZurich();
  const isPast = stored !== undefined && stored.date < today && date < today;
  const isStillCooked = stored?.status === "cooked" && date <= stored.date;
  const isEaten = isPast || (isStillCooked && isUnchanged);
  const portions = manualShares ?? (isEaten ? portionsEaten(stored!, table) : suggestShares(table));
  const lacking = taken - portions.leftoverShare;
  // How much there is of it is a fact. Whoever eats too shares what is not planned for another day.
  const isCooked = stored?.status === "cooked" && (isPast || isStillCooked) && stored.servingsToCook === servingsToCook;
  const isShared = isCooked && !manualShares && taken < WHOLE;
  // One point can always be lacking, as `taken` is rounded too.
  if (taken > WHOLE || (lacking > 1 && !isShared && !givesWay(planned, portions.leftoverShare, table, stored!))) {
    throw new NotEnoughLeftError(portions.leftoverShare, taken);
  }
  const { shares, guestShare, leftoverShare } = keepLeftovers(portions, taken);
  return {
    columns: { recipeId, servingsToCook, guests, guestShare, leftoverShare, sharesByHand: manualShares !== undefined },
    eaters: withShares(shares),
    leftoverShares,
  };
}

/**
 * What is planned of a dish, in as many servings as before. Nothing if as much is cooked, or if the meal was no
 * dish. `taken` is without the skipped ones, which only keep their servings in case they come back.
 */
async function sharesInServings(tx: Transaction, stored: StoredMeal, servingsToCook: number): Promise<{ rows?: ShareRow[]; taken?: number }> {
  if (stored.servingsToCook === null || stored.servingsToCook === servingsToCook) return {};
  const from = stored.servingsToCook;
  const all = await tx
    .select({ mealId: mealShare.mealId, personId: mealShare.personId, share: mealShare.share, status: plannedMeal.status })
    .from(mealShare)
    .innerJoin(plannedMeal, eq(plannedMeal.id, mealShare.mealId))
    .where(eq(plannedMeal.sourceMealId, stored.id))
    .orderBy(asc(mealShare.mealId), asc(mealShare.personId));
  if (all.length === 0) return {};
  const inServings = (some: typeof all): ShareRow[] => {
    const shares = keepServings(some.map(({ share }) => share!), from, servingsToCook);
    return some.map(({ mealId, personId }, i) => ({ mealId, personId, share: shares[i]! }));
  };
  const { skipped = [], counted = [] } = Object.groupBy(all, ({ status }) => (status === "skipped" ? "skipped" : "counted"));
  const planned = inServings(counted);
  // Nobody can eat more than the whole dish.
  const kept = inServings(skipped).map((row) => ({ ...row, share: Math.min(row.share, WHOLE) }));
  return { rows: [...planned, ...kept], taken: planned.reduce((sum, { share }) => sum + share, 0) };
}

/**
 * A recipe that was archived, or that has lost its servings, stays where it is planned. Without servings
 * nobody knows how much to cook, so the meal can then only be moved.
 */
async function assertCookable(
  tx: Transaction,
  ctx: MemberCtx,
  recipeId: string,
  { stored, isUnchanged }: { stored: StoredMeal | undefined; isUnchanged: boolean },
): Promise<void> {
  const [found] = await tx
    .select({ servings: recipe.servings, archivedAt: recipe.archivedAt })
    .from(recipe)
    .where(and(eq(recipe.id, recipeId), eq(recipe.householdId, ctx.householdId)));
  if (!found) throw new NotFoundError();
  const isPlanned = stored?.recipeId === recipeId;
  if (found.archivedAt && !isPlanned) throw new RecipeArchivedError();
  if (!found.servings && !(isPlanned && isUnchanged)) throw new NoServingsError();
}

/**
 * Whether a split that leaves over too little gives way to leftovers that are planned already. Rounding must
 * not keep anybody from saving. A suggested split can also be further off since a person was removed, and that
 * must not keep anybody from changing the day, as long as the same amount is cooked for as many people.
 */
function givesWay(
  { taken, portions }: Pick<Leftovers, "taken" | "portions">,
  leftoverShare: number,
  { eaters, guests, servingsToCook, manualShares }: Table,
  stored: StoredMeal,
): boolean {
  const planned = { points: taken, portions, servings: stored.servingsToCook! };
  const leftOver = { points: leftoverShare, portions: eaters.length + Math.sign(guests), servings: servingsToCook };
  if (fitsRounded(planned, leftOver)) return true;
  if (manualShares || stored.sharesByHand !== false || stored.servingsToCook !== servingsToCook) return false;
  return stored.eaters.length + stored.guests! === eaters.length + guests;
}

/**
 * Of a past dish. Goals may have changed since, but not who ate how much of it relative to the others, as
 * long as the same people were at the table.
 */
function portionsEaten(stored: StoredMeal, table: Table): Portions<Record<string, number>> {
  const suggested = suggestShares(table);
  const before = portionsOf(stored);
  if (stored.sharesByHand !== false || !isSameCompany(stored, table) || before.leftoverShare === WHOLE) return suggested;
  return stored.servingsToCook === table.servingsToCook ? before : withLeftoverShare(before, suggested.leftoverShare);
}

function isSameCompany(stored: StoredMeal, { eaters, guests }: SameTable): boolean {
  const before = new Set(stored.eaters.map(({ personId }) => personId));
  return stored.guests === guests && before.size === eaters.length && eaters.every(({ personId }) => before.has(personId));
}

/** Whether the same people eat the same of the same thing, on whatever day. */
export function isSameMeal(stored: StoredMeal, meal: Meal): boolean {
  switch (meal.type) {
    case "recipe":
      return meal.recipeId === stored.recipeId && isSameTable(stored, { ...meal, eaters: meal.eaters.map((personId) => ({ personId })) });
    case "food":
      return meal.foodId === stored.foodId && isSameSplit(stored.eaters.map(({ personId, grams }) => [personId, grams]), meal.gramsByPerson);
    case "leftover":
      return meal.sourceMealId === stored.sourceMealId && isSameSplit(stored.eaters.map(({ personId, share }) => [personId, share]), meal.shares);
    case "note":
      return stored.type === "note";
  }
}

const isSameSplit = (before: [string, number | null][], now: Record<string, number>) =>
  before.length === Object.keys(now).length && before.every(([personId, amount]) => now[personId] === amount);

/** Whether the same people eat as much of the same amount as before. */
function isSameTable(stored: StoredMeal, table: SameTable): boolean {
  const { eaters, servingsToCook, manualShares } = table;
  const before = portionsOf(stored);
  return (
    isSameCompany(stored, table) &&
    stored.servingsToCook === servingsToCook &&
    stored.sharesByHand === (manualShares !== undefined) &&
    // What is left for the guests then follows from the rest.
    (!manualShares ||
      (manualShares.leftoverShare === before.leftoverShare &&
        eaters.every(({ personId }) => manualShares.shares[personId] === before.shares[personId])))
  );
}

const portionsOf = ({ eaters, guestShare, leftoverShare }: StoredMeal): Portions<Record<string, number>> => ({
  shares: Object.fromEntries(eaters.map(({ personId, share }) => [personId, share!])),
  guestShare: guestShare!,
  leftoverShare: leftoverShare!,
});

/**
 * `count` is about all of them. The rest is without those that were skipped, as they give their share back:
 * `portions` counts what each person eats of each of them.
 */
type Leftovers = { count: number; portions: number; taken: number; firstDate: string | null };
const NO_LEFTOVERS: Leftovers = { count: 0, portions: 0, taken: 0, firstDate: null };

/** What is planned of the leftovers of a dish, without one that is being changed. */
export async function leftoversOf(tx: Transaction, sourceId: string, exceptId?: string): Promise<Leftovers> {
  const [found] = await tx
    .select({
      count: sql<number>`count(distinct ${plannedMeal.id})::int`,
      portions: sql<number>`count(${mealShare.personId}) filter (where ${isTaking})::int`,
      taken: sql<number>`coalesce(sum(${mealShare.share}) filter (where ${isTaking}), 0)::int`,
      firstDate: sql<string | null>`min(${plannedMeal.date}) filter (where ${isTaking})::text`,
    })
    .from(plannedMeal)
    .leftJoin(mealShare, eq(mealShare.mealId, plannedMeal.id))
    .where(and(eq(plannedMeal.sourceMealId, sourceId), exceptId ? ne(plannedMeal.id, exceptId) : undefined));
  return found!;
}

const withShares = (shares: Record<string, number>): EaterRow[] =>
  Object.entries(shares).map(([personId, part]) => ({ personId, share: part }));
