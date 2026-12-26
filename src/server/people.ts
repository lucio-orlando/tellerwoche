import { and, asc, eq, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { person } from "@/db/schema/people";
import type { Macros } from "@/domain/nutrition";
import { lockLinks, voidLinks } from "./access-tokens";
import { whenConfirmed } from "./confirmation";
import { nameInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { ConflictError, ForbiddenError, NotFoundError } from "./errors";
import { idInput } from "./ids";
import { changeList } from "./list-change";
import { assertAdminLeft } from "./logins";
import { leaveMeals, splitAgain } from "./meal-shares";
import { recordEvent } from "./security-events";
import type { Transaction } from "./session";
import { lockPerson } from "./user-lock";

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
  const people = await listEveryone(ctx);
  return people.filter(({ isRemoved }) => !isRemoved).map(({ isRemoved: _no, ...view }) => view);
}

/**
 * Also those who were removed, as past meals still name them. Whoever could see their totals still can,
 * see `visibilityAfterwards`.
 */
export async function listEveryone(ctx: MemberCtx): Promise<(PersonView & { isRemoved: boolean })[]> {
  const people = await db
    .select()
    .from(person)
    .where(eq(person.householdId, ctx.householdId))
    .orderBy(asc(person.createdAt), asc(person.id));
  return people.map((row) => {
    const { id, name } = row;
    const hasLogin = row.userId !== null;
    const isRemoved = row.removedAt !== null;
    const wasManaged = isRemoved ? row.goalsVisible === null : !hasLogin;
    const isManaged = id === ctx.personId || (ctx.role === "admin" && wasManaged);
    const goalsHidden = !row.goalsVisible && !isManaged;
    return { id, name, hasLogin, isRemoved, goals: goalsHidden ? null : goalsOf(row), goalsHidden };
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

/**
 * Takes a person out of the household, together with their login, open links and goals. They no longer eat
 * from today on. Past meals and security events keep them, or their figures would change afterwards.
 */
export async function removePerson(ctx: MemberCtx, personId: string): Promise<void> {
  const target = inHousehold(ctx, idInput.parse(personId));
  const [known] = await db.select({ userId: person.userId }).from(person).where(target);
  const remove = async (tx: Transaction) => {
    const locked = await lockPerson(tx, target);
    if (!locked) throw new NotFoundError();
    const { id, userId, goalsVisible } = locked;
    if (id === ctx.personId) throw new ForbiddenError();
    // They have just accepted an invitation, or lost their login. Only the login from before is locked.
    if (userId !== known?.userId) throw new ConflictError();
    // An invitation from before would bring the person back.
    await voidLinks(tx, await lockLinks(tx, userId ? { userId, personId: id } : { personId: id }));
    await tx
      .update(person)
      .set({
        userId: null, role: "member", ...columnsOf(NO_GOALS), removedAt: new Date(),
        goalsVisible: visibilityAfterwards({ goalsVisible, hadLogin: userId !== null }),
      })
      .where(eq(person.id, id));
    // Sessions go with it.
    if (userId) await tx.delete(user).where(eq(user.id, userId));
    await assertAdminLeft(tx, ctx.householdId);
    await changeList(ctx, () => leaveMeals(tx, ctx.householdId, id), tx);
    if (userId) await recordEvent(tx, "login_removed", { personId: id, actorId: ctx.personId });
  };
  await whenConfirmed(ctx, remove, { adminOnly: true, alsoLock: known?.userId ?? undefined });
}

/**
 * Who sees the past totals of a removed person: true is everybody, null administrators, and false nobody.
 * Later nobody can tell any more whether there was a login that kept them from administrators.
 */
function visibilityAfterwards({ goalsVisible, hadLogin }: { goalsVisible: boolean | null; hadLogin: boolean }): boolean | null {
  if (goalsVisible) return true;
  return hadLogin ? false : null;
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

/** Dishes from today on that are split automatically follow the new goals. */
export async function saveGoals(ctx: MemberCtx, personId: string, goals: Goals): Promise<void> {
  const change = columnsOf(goalsInput.parse(goals));
  await db.transaction(async (tx) => {
    const id = await changeGoals(tx, ctx, personId, change);
    await splitAgain(tx, ctx.householdId, id);
  });
}

/** Whether the household sees the goals and daily totals of this person. */
export async function setGoalVisibility(ctx: MemberCtx, personId: string, visible: boolean): Promise<void> {
  await changeGoals(db, ctx, personId, { goalsVisible: z.boolean().parse(visible) });
}

/** Whether the member has not yet chosen who sees their goals. */
export async function needsWelcome(ctx: MemberCtx): Promise<boolean> {
  return (await getManagedGoals(ctx, ctx.personId)).isVisible === null;
}

type Executor = Pick<typeof db, "select" | "update">;

/** The update checks for itself who may do this, as someone may get a login at the same moment. */
async function changeGoals(
  executor: Executor,
  ctx: MemberCtx,
  personId: string,
  change: Partial<typeof person.$inferInsert>,
): Promise<string> {
  const target = inHousehold(ctx, idInput.parse(personId));
  const [changed] = await executor
    .update(person)
    .set(change)
    .where(and(target, isManagedBy(ctx)))
    .returning({ id: person.id });
  if (!changed) throw await refusal(target, executor);
  return changed.id;
}

/** People decide about their own goals, and administrators about those of people without a login. */
const isManagedBy = (ctx: MemberCtx) =>
  or(
    // Without the login, whose removal may be under way, the person is no longer this member.
    and(eq(person.id, ctx.personId), eq(person.userId, ctx.userId)),
    ctx.role === "admin" ? isNull(person.userId) : undefined,
  );

async function refusal(target: SQL | undefined, executor: Pick<Executor, "select"> = db): Promise<Error> {
  const exists = (await executor.select({ id: person.id }).from(person).where(target)).length > 0;
  return exists ? new ForbiddenError() : new NotFoundError();
}

const goalsOf = ({ goalKcal, goalProtein, goalFat, goalCarbs }: typeof person.$inferSelect): Goals => ({
  kcal: goalKcal,
  protein: goalProtein,
  fat: goalFat,
  carbs: goalCarbs,
});

const NO_GOALS: Goals = { kcal: null, protein: null, fat: null, carbs: null };
const columnsOf = ({ kcal, protein, fat, carbs }: Goals) => ({
  goalKcal: kcal,
  goalProtein: protein,
  goalFat: fat,
  goalCarbs: carbs,
});

const inHousehold = (ctx: MemberCtx, personId: string) =>
  and(eq(person.id, personId), eq(person.householdId, ctx.householdId), isNull(person.removedAt));
