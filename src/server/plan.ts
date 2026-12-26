import { and, asc, eq, ne, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { mealShare, plannedMeal } from "@/db/schema/plan";
import { recipe } from "@/db/schema/recipes";
import { addDays, daysOf, mondayOf } from "@/domain/dates";
import { dayTotalOf, keepLeftovers } from "@/domain/meal";
import type { Total } from "@/domain/nutrition";
import type { PlannedLine } from "@/domain/planned";
import { leftoverAvailable, suggestShares } from "@/domain/portions";
import type { MemberCtx } from "./ctx";
import { ConflictError, NotFoundError } from "./errors";
import { visibleFood } from "./foods";
import { idInput } from "./ids";
import { dayWithin, type Meal, type MealInput, mealInput, type MealOf } from "./meal-input";
import { type Eater, lockEaters } from "./meal-shares";
import { listEveryone, type PersonView } from "./people";
import { figuresOf, linesOf, loadMeals, type MealRow, type MealView, viewOf } from "./planned-meals";
import { versioned } from "./recipes";
import type { Transaction } from "./session";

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

/** The meal is cooked or skipped, so it is no plan any more. */
export class MealSettledError extends Error {
  constructor() {
    super("The meal is settled");
  }
}

type EaterRow = Pick<typeof mealShare.$inferInsert, "personId" | "share" | "grams">;
/** What is stored of one type of meal: its own columns, and who eats what. */
type Parts = { columns: Partial<typeof plannedMeal.$inferInsert>; eaters: EaterRow[] };

/** Plans a meal, or changes one. Any member may do that for everybody. */
export async function saveMeal(ctx: MemberCtx, input: MealInput): Promise<string> {
  const meal = mealInput.parse(input);
  const based = versioned.parse(input);
  const personIds = eatersOf(meal);
  // The order of the locks is that of user-lock.ts.
  return db.transaction(async (tx) => {
    const people = await lockEaters(tx, ctx.householdId, personIds);
    const source = meal.type === "leftover" ? await lockDish(tx, ctx, meal.sourceMealId) : undefined;
    const stored = based.id ? await lockStored(tx, ctx, based, meal.type === "leftover") : undefined;
    if (people.length < personIds.length) throw new NotFoundError();
    const parts =
      meal.type === "leftover"
        ? await planLeftover(tx, meal, source!, stored)
        : await planOther(tx, ctx, meal, people, stored);
    return writeMeal(tx, ctx, meal, parts, stored);
  });
}

function eatersOf(meal: Meal): string[] {
  if (meal.type === "food") return Object.keys(meal.gramsByPerson);
  return meal.type === "leftover" ? Object.keys(meal.shares) : meal.eaters;
}

/** Removes a meal for good, with the leftovers of it if that is wanted. */
export async function deleteMeal(ctx: MemberCtx, id: string, options: { withLeftovers: boolean }): Promise<void> {
  const { withLeftovers } = z.object({ withLeftovers: z.boolean() }).parse(options);
  const mealId = idInput.parse(id);
  await db.transaction(async (tx) => {
    // Whoever plans a leftover holds the same lock, so none can be added from here on.
    if (!(await lockMeal(tx, ownMeal(ctx, mealId)))) throw new NotFoundError();
    const isLeftover = eq(plannedMeal.sourceMealId, mealId);
    const leftovers = await tx
      .select({ id: plannedMeal.id })
      .from(plannedMeal)
      .where(isLeftover)
      .orderBy(asc(plannedMeal.id))
      .for("no key update");
    if (leftovers.length > 0 && !withLeftovers) throw new HasLeftoversError(leftovers.length);
    await tx.delete(plannedMeal).where(isLeftover);
    await tx.delete(plannedMeal).where(eq(plannedMeal.id, mealId));
  });
}

const ownMeal = (ctx: MemberCtx, id: string) => and(eq(plannedMeal.id, id), eq(plannedMeal.householdId, ctx.householdId));

/** Makes changes to a meal, and to what is left of it, wait for each other. */
async function lockMeal(tx: Transaction, where: SQL | undefined): Promise<MealRow | undefined> {
  const [locked] = await tx.select().from(plannedMeal).where(where).for("no key update");
  return locked;
}

async function lockDish(tx: Transaction, ctx: MemberCtx, id: string): Promise<MealRow> {
  const dish = await lockMeal(tx, and(ownMeal(ctx, id), eq(plannedMeal.type, "recipe")));
  if (!dish) throw new NotFoundError();
  return dish;
}

/**
 * The meal that is to be changed. A leftover stays one and nothing else becomes one: the order in which
 * meals are locked depends on it.
 */
async function lockStored(
  tx: Transaction,
  ctx: MemberCtx,
  { id, version }: { id: string; version: number },
  isLeftover: boolean,
): Promise<MealRow> {
  const isSameKind = (isLeftover ? eq : ne)(plannedMeal.type, "leftover");
  const stored = await lockMeal(tx, and(ownMeal(ctx, id), isSameKind));
  if (!stored) throw new NotFoundError();
  if (stored.version !== version) throw new ConflictError();
  if (stored.status !== "planned") throw new MealSettledError();
  return stored;
}

async function planLeftover(
  tx: Transaction,
  { date, sourceMealId, shares }: MealOf<"leftover">,
  source: MealRow,
  stored: MealRow | undefined,
): Promise<Parts> {
  const leftoverShare = source.status === "skipped" ? 0 : source.leftoverShare!;
  if (date < source.date) throw new LeftoverTooEarlyError();
  const { taken } = await leftoversOf(tx, sourceMealId, stored?.id);
  const wanted = Object.values(shares).reduce((sum, part) => sum + part, 0);
  if (wanted > leftoverAvailable(leftoverShare, [taken])) throw new NotEnoughLeftError(leftoverShare, taken);
  return { columns: { sourceMealId }, eaters: withShares(shares) };
}

async function planOther(
  tx: Transaction,
  ctx: MemberCtx,
  meal: Exclude<Meal, MealOf<"leftover">>,
  people: Eater[],
  stored: MealRow | undefined,
): Promise<Parts> {
  const leftovers = stored ? await leftoversOf(tx, stored.id) : { count: 0, taken: 0, firstDate: null };
  if (meal.type === "recipe") return planRecipe(tx, ctx, meal, people, stored, leftovers);
  if (leftovers.count > 0) throw new HasLeftoversError(leftovers.count);
  if (meal.type === "note") {
    return { columns: { note: meal.text }, eaters: meal.eaters.map((personId) => ({ personId })) };
  }
  return {
    columns: { foodId: await visibleFood(ctx, meal.foodId, tx) },
    eaters: Object.entries(meal.gramsByPerson).map(([personId, grams]) => ({ personId, grams })),
  };
}

type Leftovers = { count: number; taken: number; firstDate: string | null };

async function planRecipe(
  tx: Transaction,
  ctx: MemberCtx,
  { date, recipeId, servingsToCook, guests, manualShares }: MealOf<"recipe">,
  eaters: Eater[],
  stored: MealRow | undefined,
  { taken, firstDate }: Leftovers,
): Promise<Parts> {
  const [found] = await tx
    .select({ servings: recipe.servings, archivedAt: recipe.archivedAt })
    .from(recipe)
    .where(and(eq(recipe.id, recipeId), eq(recipe.householdId, ctx.householdId)));
  if (!found) throw new NotFoundError();
  if (found.archivedAt && stored?.recipeId !== recipeId) throw new RecipeArchivedError();
  if (!found.servings) throw new NoServingsError();
  if (firstDate && firstDate < date) throw new LeftoverTooEarlyError();

  const portions = manualShares ?? suggestShares({ eaters, guests, servingsToCook });
  const lacking = taken - portions.leftoverShare;
  // A suggestion can be a point short because it is rounded. It can also be further off if a person was
  // removed, and that must not keep anybody from changing the day.
  const isAcceptable = async () =>
    !manualShares && (lacking === 1 || (stored && isSameTable(tx, stored, { eaters, guests, servingsToCook })));
  if (lacking > 0 && !(await isAcceptable())) throw new NotEnoughLeftError(portions.leftoverShare, taken);
  const { shares, guestShare, leftoverShare } = keepLeftovers(portions, taken);
  return {
    columns: { recipeId, servingsToCook, guests, guestShare, leftoverShare, sharesByHand: manualShares !== undefined },
    eaters: withShares(shares),
  };
}

/** Whether a dish that is split automatically is still cooked in the same amount for as many people. */
async function isSameTable(
  tx: Transaction,
  stored: MealRow,
  { eaters, guests, servingsToCook }: { eaters: unknown[]; guests: number; servingsToCook: number },
): Promise<boolean> {
  if (stored.sharesByHand !== false || stored.servingsToCook !== servingsToCook) return false;
  const before = await tx.$count(mealShare, eq(mealShare.mealId, stored.id));
  return before + stored.guests! === eaters.length + guests;
}

/** What is planned of the leftovers of a dish, without one that is being changed. */
async function leftoversOf(tx: Transaction, sourceId: string, exceptId?: string): Promise<Leftovers> {
  const [found] = await tx
    .select({
      count: sql<number>`count(distinct ${plannedMeal.id})::int`,
      taken: sql<number>`coalesce(sum(${mealShare.share}), 0)::int`,
      firstDate: sql<string | null>`min(${plannedMeal.date})::text`,
    })
    .from(plannedMeal)
    .leftJoin(mealShare, eq(mealShare.mealId, plannedMeal.id))
    .where(and(eq(plannedMeal.sourceMealId, sourceId), exceptId ? ne(plannedMeal.id, exceptId) : undefined));
  return found!;
}

const withShares = (shares: Record<string, number>): EaterRow[] =>
  Object.entries(shares).map(([personId, part]) => ({ personId, share: part }));

const EMPTY = {
  recipeId: null, servingsToCook: null, guests: null, guestShare: null, leftoverShare: null, sharesByHand: null,
  foodId: null, sourceMealId: null, note: null,
};

async function writeMeal(
  tx: Transaction,
  { householdId }: MemberCtx,
  { type, date, slot }: Meal,
  { columns, eaters }: Parts,
  stored: MealRow | undefined,
): Promise<string> {
  const row = { householdId, type, date, slot, ...EMPTY, ...columns };
  const [saved] = stored
    ? await tx
        .update(plannedMeal)
        .set({ ...row, version: stored.version + 1 })
        .where(eq(plannedMeal.id, stored.id))
        .returning({ id: plannedMeal.id })
    : await tx.insert(plannedMeal).values(row).returning({ id: plannedMeal.id });
  const mealId = saved!.id;
  if (stored) await tx.delete(mealShare).where(eq(mealShare.mealId, mealId));
  if (eaters.length > 0) await tx.insert(mealShare).values(eaters.map((eater) => ({ householdId, mealId, ...eater })));
  return mealId;
}

/** `uncounted` meals have no known values, so with one the total is not complete. */
export type DayTotal = { personId: string; total: Total; uncounted: number };

export type WeekView = {
  /** Also those who were removed, as past meals can still name them. */
  people: (PersonView & { isRemoved: boolean })[];
  /**
   * Monday to Sunday. `totals` has nobody whose goals are hidden from the viewer, and removed people only
   * on days on which they eat.
   */
  days: { date: string; meals: MealView[]; totals: DayTotal[] }[];
};

/** Older weeks stay readable. */
const SHOWN_DAYS = 20 * 366;

/** The week that a day belongs to. */
export async function getWeek(ctx: MemberCtx, monday: string): Promise<WeekView> {
  const from = mondayOf(dayWithin(SHOWN_DAYS).parse(monday));
  const to = addDays(from, 6);
  const meals = await loadMeals(ctx, { from, to });
  // Afterwards, so that whoever eats is among them.
  const people = await listEveryone(ctx);
  const order = new Map(people.map(({ id }, i) => [id, i]));
  const byDay = Map.groupBy(meals, ({ row }) => row.date);
  const days = daysOf(from, to).map((date) => {
    const ofDay = byDay.get(date) ?? [];
    const counted = ofDay.map((meal) => ({ status: meal.row.status, eaters: meal.eaters, figures: figuresOf(meal) }));
    const isShown = ({ id, isRemoved, goalsHidden }: WeekView["people"][number]) =>
      !goalsHidden && (!isRemoved || counted.some(({ eaters }) => eaters.some(({ personId }) => personId === id)));
    return {
      date,
      meals: ofDay.map((meal) => {
        const eaters = meal.eaters.toSorted((a, b) => order.get(a.personId)! - order.get(b.personId)!);
        return viewOf({ ...meal, eaters });
      }),
      totals: people.filter(isShown).map(({ id }) => ({ personId: id, ...dayTotalOf(counted, id) })),
    };
  });
  return { people, days };
}

/**
 * The food for all meals that are still planned on these days, for the shopping list and the stock. Both
 * ends count, and one that is left out is open. Leftovers and notes need no food.
 */
export async function getPlannedLines(ctx: MemberCtx, range: { from?: string; to?: string }): Promise<PlannedLine[]> {
  const meals = await loadMeals(ctx, range, eq(plannedMeal.status, "planned"));
  return meals.flatMap(linesOf);
}
