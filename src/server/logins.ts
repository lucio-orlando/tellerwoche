import { and, asc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { person } from "@/db/schema/people";
import { lockLinks, voidLinks } from "./access-tokens";
import { whenConfirmed } from "./confirmation";
import type { MemberCtx } from "./ctx";
import { ForbiddenError, NotFoundError } from "./errors";
import { idInput } from "./ids";
import { splitAgain } from "./meal-shares";
import { recordEvent } from "./security-events";
import { endSessions, type Transaction } from "./session";
import { TWO_FACTOR_OFF, TwoFactorStateError } from "./two-factor";
import { type LockedPerson, lockPerson } from "./user-lock";

// What administrators do with the logins of others. For their own there are accounts.ts and two-factor.ts.

export type Role = MemberCtx["role"];
export type Login = { userId: string; personId: string; email: string; role: Role; hasTwoFactor: boolean };

export async function listLogins(ctx: MemberCtx): Promise<Login[]> {
  if (ctx.role !== "admin") throw new ForbiddenError();
  const logins = await db
    .select({
      userId: user.id,
      personId: person.id,
      email: user.email,
      role: person.role,
      totpEnabledAt: user.totpEnabledAt,
    })
    .from(person)
    .innerJoin(user, eq(user.id, person.userId))
    .where(eq(person.householdId, ctx.householdId))
    .orderBy(asc(person.createdAt), asc(person.id));
  return logins.map(({ totpEnabledAt, ...login }) => ({ ...login, hasTwoFactor: totpEnabledAt !== null }));
}

/** For a lost phone. The person is signed out everywhere, and told about it after their next login. */
export async function turnOffTwoFactorFor(ctx: MemberCtx, userId: string): Promise<void> {
  await changeLogin(ctx, userId, async (tx, { id, userId, links }) => {
    const changed = await tx
      .update(user)
      .set({ ...TWO_FACTOR_OFF, totpRemovedAt: new Date() })
      .where(and(eq(user.id, userId), isNotNull(user.totpEnabledAt)))
      .returning({ id: user.id });
    if (changed.length === 0) throw new TwoFactorStateError();
    await endSessions(tx, userId);
    // Whoever has the phone may have created some.
    await voidLinks(tx, links.issued);
    await recordEvent(tx, "two_factor_disabled", { personId: id, actorId: ctx.personId });
  });
}

export async function setRole(ctx: MemberCtx, userId: string, role: Role): Promise<void> {
  const newRole = z.enum(["admin", "member"]).parse(role);
  await changeLogin(ctx, userId, async (tx, { id, links }) => {
    await tx.update(person).set({ role: newRole }).where(eq(person.id, id));
    if (newRole === "member") await voidLinks(tx, links.issued);
    const type = newRole === "admin" ? "admin_added" : "admin_removed";
    await recordEvent(tx, type, { personId: id, actorId: ctx.personId });
  });
}

/**
 * Deletes the login and keeps the person, with their name and their place in the plans. Goals that
 * the household could not see are deleted: administrators manage people without a login, and would
 * otherwise find them there.
 */
export async function removeLogin(ctx: MemberCtx, userId: string): Promise<void> {
  await changeLogin(ctx, userId, async (tx, { id, userId, goalsVisible, links }) => {
    const noGoals = { goalKcal: null, goalProtein: null, goalFat: null, goalCarbs: null };
    await tx
      .update(person)
      .set({ role: "member", ...(!goalsVisible && noGoals) })
      .where(eq(person.id, id));
    // An invitation from before would bring the login back.
    await voidLinks(tx, links.all);
    // Sessions go with it. The link to the person becomes empty.
    await tx.delete(user).where(eq(user.id, userId));
    // The shares would still tell what the goals were.
    if (!goalsVisible) await splitAgain(tx, ctx.householdId, id);
    await recordEvent(tx, "login_removed", { personId: id, actorId: ctx.personId });
  });
}

type Link = { id: string };
type Target = LockedPerson & {
  userId: string;
  /** Open ones: those the login issued, and with them those that are for the login or the person. */
  links: { issued: Link[]; all: Link[] };
};

/** Runs a protected change to the login of someone else in the household. Nobody can use it on themselves. */
async function changeLogin(
  ctx: MemberCtx,
  userId: string,
  change: (tx: Transaction, target: Target) => Promise<void>,
): Promise<void> {
  const targetId = idInput.parse(userId);
  const changeTarget = async (tx: Transaction) => {
    const target = await lockPerson(tx, and(eq(person.userId, targetId), eq(person.householdId, ctx.householdId)));
    if (!target) throw new NotFoundError();
    if (target.id === ctx.personId) throw new ForbiddenError();
    const all = await lockLinks(tx, { userId: targetId, personId: target.id });
    const issued = all.filter(({ issuedBy }) => issuedBy === targetId);
    await change(tx, { ...target, userId: targetId, links: { issued, all } });
    await assertAdminLeft(tx, ctx.householdId);
  };
  await whenConfirmed(ctx, changeTarget, { adminOnly: true, alsoLock: targetId });
}

/**
 * Undoes a change that takes the last administrator away. Whoever makes the change is one, so this
 * only catches mistakes. Nobody could repair a household without one.
 */
export async function assertAdminLeft(tx: Transaction, householdId: string): Promise<void> {
  const [admin] = await tx
    .select({ id: person.id })
    .from(person)
    .where(and(eq(person.householdId, householdId), eq(person.role, "admin"), isNotNull(person.userId)))
    .limit(1);
  if (!admin) throw new ForbiddenError();
}
