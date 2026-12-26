import { and, asc, eq, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import type { Macros } from "@/domain/nutrition";
import { nameInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { ForbiddenError, NotFoundError } from "./errors";
import { idInput } from "./ids";

/** What a person aims for each day. Every goal can be left out. */
export type Goals = { [K in keyof Macros]: number | null };

/** A person as one member may see them. `goals` is null if they are hidden from this member. */
export type PersonView = {
  id: string;
  name: string;
  hasLogin: boolean;
  goals: Goals | null;
  goalsHidden: boolean;
};

// The upper limit only keeps out typing errors and nonsense, and portions.ts relies on it. The app does not judge goals.
const goal = z.int().min(0).max(20_000).nullable();
const goalsInput = z.object({ kcal: goal, protein: goal, fat: goal, carbs: goal });

/**
 * Everyone in the household, in the order they were added. Hidden goals are left out here, so that
 * no page can pass them on by mistake. Without a choice, goals are hidden.
 */
export async function listPeople(ctx: MemberCtx): Promise<PersonView[]> {
  const people = await db
    .select()
    .from(person)
    .where(eq(person.householdId, ctx.householdId))
    .orderBy(asc(person.createdAt), asc(person.id));
  return people.map((row) => {
    const { id, name } = row;
    const hasLogin = row.userId !== null;
    const isManaged = id === ctx.personId || (ctx.role === "admin" && !hasLogin);
    const goalsHidden = !row.goalsVisible && !isManaged;
    return { id, name, hasLogin, goals: goalsHidden ? null : goalsOf(row), goalsHidden };
  });
}

/** Adds a person without a login, or renames one. Members can only rename themselves. */
export async function savePerson(ctx: MemberCtx, input: { id?: string; name: string }): Promise<string> {
  const { id, name } = z.object({ id: idInput.optional(), name: nameInput }).parse(input);
  if (ctx.role !== "admin" && id !== ctx.personId) throw new ForbiddenError();
  if (!id) {
    const [added] = await db
      .insert(person)
      .values({ householdId: ctx.householdId, name })
      .returning({ id: person.id });
    return added!.id;
  }
  const renamed = await db.update(person).set({ name }).where(inHousehold(ctx, id)).returning({ id: person.id });
  if (renamed.length === 0) throw new NotFoundError();
  return id;
}

/** The goals of the member, or of a person they manage, for editing. `isVisible` is null until chosen. */
export async function getManagedGoals(
  ctx: MemberCtx,
  personId: string,
): Promise<{ goals: Goals; isVisible: boolean | null }> {
  const target = inHousehold(ctx, idInput.parse(personId));
  const [found] = await db.select().from(person).where(and(target, isManagedBy(ctx)));
  if (!found) throw await refusal(target);
  return { goals: goalsOf(found), isVisible: found.goalsVisible };
}

export async function saveGoals(ctx: MemberCtx, personId: string, goals: Goals): Promise<void> {
  const { kcal, protein, fat, carbs } = goalsInput.parse(goals);
  await changeGoals(ctx, personId, { goalKcal: kcal, goalProtein: protein, goalFat: fat, goalCarbs: carbs });
}

/** Whether the household sees the goals and daily totals of this person. */
export async function setGoalVisibility(ctx: MemberCtx, personId: string, visible: boolean): Promise<void> {
  await changeGoals(ctx, personId, { goalsVisible: z.boolean().parse(visible) });
}

/** Whether the member has not yet chosen who sees their goals. */
export async function needsWelcome(ctx: MemberCtx): Promise<boolean> {
  return (await getManagedGoals(ctx, ctx.personId)).isVisible === null;
}

/** The update checks for itself who may do this, as someone may get a login at the same moment. */
async function changeGoals(ctx: MemberCtx, personId: string, change: Partial<typeof person.$inferInsert>) {
  const target = inHousehold(ctx, idInput.parse(personId));
  const changed = await db
    .update(person)
    .set(change)
    .where(and(target, isManagedBy(ctx)))
    .returning({ id: person.id });
  if (changed.length === 0) throw await refusal(target);
}

/** People decide about their own goals, and administrators about those of people without a login. */
const isManagedBy = (ctx: MemberCtx) =>
  or(
    // Without the login, whose removal may be under way, the person is no longer this member.
    and(eq(person.id, ctx.personId), eq(person.userId, ctx.userId)),
    ctx.role === "admin" ? isNull(person.userId) : undefined,
  );

async function refusal(target: SQL | undefined): Promise<Error> {
  const exists = (await db.select({ id: person.id }).from(person).where(target)).length > 0;
  return exists ? new ForbiddenError() : new NotFoundError();
}

const goalsOf = ({ goalKcal, goalProtein, goalFat, goalCarbs }: typeof person.$inferSelect): Goals => ({
  kcal: goalKcal,
  protein: goalProtein,
  fat: goalFat,
  carbs: goalCarbs,
});

const inHousehold = (ctx: MemberCtx, personId: string) =>
  and(eq(person.id, personId), eq(person.householdId, ctx.householdId));
