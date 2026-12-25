import { and, asc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import type { Macros } from "@/domain/nutrition";
import { nameInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { ForbiddenError, NotFoundError } from "./errors";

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

// The upper limit only keeps out typing errors and nonsense. The app does not judge goals.
const goal = z.int().min(0).max(99_999).nullable();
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
  return people.map(({ id, name, userId, goalsVisible, goalKcal, goalProtein, goalFat, goalCarbs }) => {
    const hasLogin = userId !== null;
    const isManaged = id === ctx.personId || (ctx.role === "admin" && !hasLogin);
    const goalsHidden = !goalsVisible && !isManaged;
    const goals = { kcal: goalKcal, protein: goalProtein, fat: goalFat, carbs: goalCarbs };
    return { id, name, hasLogin, goals: goalsHidden ? null : goals, goalsHidden };
  });
}

/** Adds a person without a login, or renames one. Members can only rename themselves. */
export async function savePerson(ctx: MemberCtx, input: { id?: string; name: string }): Promise<string> {
  const { id, name } = z.object({ id: z.uuid().optional(), name: nameInput }).parse(input);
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
  const undecided = and(inHousehold(ctx, ctx.personId), isNull(person.goalsVisible));
  return (await db.select({ id: person.id }).from(person).where(undecided)).length > 0;
}

/**
 * People decide about their own goals, and administrators about those of people without a login. The
 * update checks this itself, as someone may get a login at the same moment.
 */
async function changeGoals(ctx: MemberCtx, personId: string, change: Partial<typeof person.$inferInsert>) {
  const target = inHousehold(ctx, z.uuid().parse(personId));
  const isManaged = or(eq(person.id, ctx.personId), ctx.role === "admin" ? isNull(person.userId) : undefined);
  const changed = await db.update(person).set(change).where(and(target, isManaged)).returning({ id: person.id });
  if (changed.length > 0) return;
  const exists = (await db.select({ id: person.id }).from(person).where(target)).length > 0;
  throw exists ? new ForbiddenError() : new NotFoundError();
}

const inHousehold = (ctx: MemberCtx, personId: string) =>
  and(eq(person.id, personId), eq(person.householdId, ctx.householdId));
