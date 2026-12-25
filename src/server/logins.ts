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
import { recordEvent } from "./security-events";
import { endSessions, type Transaction } from "./session";
import { TWO_FACTOR_OFF, TwoFactorStateError } from "./two-factor";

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
  await changeLogin(ctx, userId, async (tx, { voidIssuedLinks }) => {
    const changed = await tx
      .update(user)
      .set({ ...TWO_FACTOR_OFF, totpRemovedAt: new Date() })
      .where(and(eq(user.id, userId), isNotNull(user.totpEnabledAt)))
      .returning({ id: user.id });
    if (changed.length === 0) throw new TwoFactorStateError();
    await endSessions(tx, userId);
    // Whoever has the phone may have created some.
    await voidIssuedLinks();
  });
  await recordEvent(db, "two_factor_disabled", { userId, actorId: ctx.personId });
}

export async function setRole(ctx: MemberCtx, userId: string, role: Role): Promise<void> {
  const newRole = z.enum(["admin", "member"]).parse(role);
  await changeLogin(ctx, userId, async (tx, { personId, voidIssuedLinks }) => {
    await tx.update(person).set({ role: newRole }).where(eq(person.id, personId));
    if (newRole === "member") await voidIssuedLinks();
  });
  await recordEvent(db, newRole === "admin" ? "admin_added" : "admin_removed", { userId, actorId: ctx.personId });
}

/**
 * Deletes the login and keeps the person, with their name and their place in the plans. Goals that
 * the household could not see are deleted: administrators manage people without a login, and would
 * otherwise find them there.
 */
export async function removeLogin(ctx: MemberCtx, userId: string): Promise<void> {
  const personId = await changeLogin(ctx, userId, async (tx, { personId, goalsVisible }) => {
    const noGoals = { goalKcal: null, goalProtein: null, goalFat: null, goalCarbs: null };
    await tx
      .update(person)
      .set({ role: "member", ...(!goalsVisible && noGoals) })
      .where(eq(person.id, personId));
    // Sessions and links go with it. The link to the person becomes empty.
    await tx.delete(user).where(eq(user.id, userId));
    return personId;
  });
  await recordEvent(db, "login_removed", { personId, actorId: ctx.personId });
}

type Target = { personId: string; goalsVisible: boolean | null; voidIssuedLinks: () => Promise<void> };

/**
 * Runs a protected change to the login of someone else in the household. Nobody can use it on
 * themselves, so there is always an administrator left: the one who makes the change.
 */
async function changeLogin<T>(
  ctx: MemberCtx,
  userId: string,
  change: (tx: Transaction, target: Target) => Promise<T>,
): Promise<T> {
  const targetId = idInput.parse(userId);
  if (targetId === ctx.userId) throw new ForbiddenError();
  const changeTarget = async (tx: Transaction) => {
    const [target] = await tx
      .select({ personId: person.id, goalsVisible: person.goalsVisible })
      .from(person)
      .where(and(eq(person.userId, targetId), eq(person.householdId, ctx.householdId)));
    if (!target) throw new NotFoundError();
    const links = await lockLinks(tx, targetId);
    const issued = links.filter(({ issuedBy }) => issuedBy === targetId);
    return change(tx, { ...target, voidIssuedLinks: () => voidLinks(tx, issued) });
  };
  return whenConfirmed(ctx, changeTarget, { adminOnly: true, alsoLock: targetId });
}
