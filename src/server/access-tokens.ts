import { randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { accessToken, person } from "@/db/schema/people";
import { env } from "@/env";
import { whenConfirmed } from "./confirmation";
import { emailInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { ForbiddenError, NotFoundError } from "./errors";
import { sha256 } from "./hash";
import { idInput } from "./ids";
import { recordEvent } from "./security-events";
import { endSessions, type Transaction } from "./session";
import { TWO_FACTOR_OFF } from "./two-factor";
import { lockPerson, lockUser } from "./user-lock";

/** The token is unknown, expired, already used or meant for something else. */
export class InvalidTokenError extends Error {
  constructor() {
    super("Invalid token");
  }
}

const HOUR = 60 * 60 * 1000;
const LINKS = {
  invite: { path: "einladung", lifetime: 7 * 24 * HOUR },
  reset: { path: "passwort", lifetime: 24 * HOUR },
};

/** Invites a new person, or gives an existing person without a login the chance to create one. */
export async function createInvitation(ctx: MemberCtx, input: { personId?: string }): Promise<{ url: string }> {
  const { personId } = z.object({ personId: idInput.optional() }).parse(input);
  const invite = async (tx: Transaction) => {
    if (personId) {
      const isPresent = and(eq(person.householdId, ctx.householdId), isNull(person.removedAt));
      const target = await lockPerson(tx, and(eq(person.id, personId), isPresent));
      if (!target || target.userId) throw new NotFoundError();
    }
    const link = await issueLink(tx, { kind: "invite", householdId: ctx.householdId, personId, issuedBy: ctx.userId });
    await recordEvent(tx, "invitation_created", { userId: ctx.userId });
    return link;
  };
  return whenConfirmed(ctx, invite, { adminOnly: true });
}

export type Invitation = {
  id: string;
  /** The existing person it is for, or null if it adds a new one. */
  personId: string | null;
  name: string | null;
  expiresAt: Date;
};

/** The invitations that can still be used, newest first. Their links cannot be shown again. */
export async function listInvitations(ctx: MemberCtx): Promise<Invitation[]> {
  if (ctx.role !== "admin") throw new ForbiddenError();
  return db
    .select({ id: accessToken.id, personId: person.id, name: person.name, expiresAt: accessToken.expiresAt })
    .from(accessToken)
    .leftJoin(person, eq(person.id, accessToken.personId))
    .where(and(eq(accessToken.householdId, ctx.householdId), isOpenInvitation()))
    .orderBy(desc(accessToken.createdAt));
}

/**
 * An invitation that can still be used, with the name of the existing person whom it is for. Whoever has the link may
 * know that. Of any other link this only says that it does not work, and not why.
 */
export async function openInvitation(token: string): Promise<{ name: string | null } | null> {
  const [invited] = await db
    .select({ name: person.name })
    .from(accessToken)
    .leftJoin(person, eq(person.id, accessToken.personId))
    .where(and(eq(accessToken.tokenHash, sha256(token)), isOpenInvitation()));
  return invited ?? null;
}

/** Whether a link for a new password can still be used. It says no more than that. */
export async function isResetLinkOpen(token: string): Promise<boolean> {
  return (await db.$count(accessToken, and(eq(accessToken.tokenHash, sha256(token)), isOpen("reset")))) > 0;
}

const isOpen = (kind: "invite" | "reset") =>
  and(eq(accessToken.kind, kind), isNull(accessToken.usedAt), gt(accessToken.expiresAt, new Date()));

/** For queries that join the person. Someone with a login cannot use another invitation. */
const isOpenInvitation = () => and(isOpen("invite"), isNull(person.userId));

/** Needs no fresh confirmation, as it lets nobody in. */
export async function revokeInvitation(ctx: MemberCtx, id: string): Promise<void> {
  if (ctx.role !== "admin") throw new ForbiddenError();
  const linkId = idInput.parse(id);
  await db.transaction(async (tx) => {
    await lockUser(tx, ctx.userId);
    const revoked = await tx
      .delete(accessToken)
      .where(
        and(
          eq(accessToken.id, linkId),
          eq(accessToken.householdId, ctx.householdId),
          eq(accessToken.kind, "invite"),
          isNull(accessToken.usedAt),
        ),
      )
      .returning({ id: accessToken.id });
    if (revoked.length === 0) throw new NotFoundError();
    await recordEvent(tx, "invitation_revoked", { userId: ctx.userId });
  });
}

export async function createResetLink(ctx: MemberCtx, userId: string): Promise<{ url: string }> {
  const targetId = idInput.parse(userId);
  const issue = async (tx: Transaction) => {
    const [target] = await tx
      .select({ id: user.id })
      .from(user)
      .innerJoin(person, eq(person.userId, user.id))
      .where(and(eq(user.id, targetId), eq(person.householdId, ctx.householdId)));
    if (!target) throw new NotFoundError();
    const link = await issueLink(tx, {
      kind: "reset",
      householdId: ctx.householdId,
      userId: targetId,
      issuedBy: ctx.userId,
    });
    await recordEvent(tx, "reset_link_created", { userId: targetId, actorId: ctx.personId });
    return link;
  };
  // If the login is being removed right now, this waits and then finds nothing.
  return whenConfirmed(ctx, issue, { adminOnly: true, alsoLock: targetId });
}

/**
 * For scripts/reset-admin.ts, whose user already controls the server. Not for use in requests.
 * Two-factor login only goes off if asked for, which is meant for a lost phone. All other open links
 * of the account are void then as well.
 */
export async function createAdminResetLink(
  email: string,
  { disableTwoFactor = false } = {},
): Promise<{ url: string }> {
  const [target] = await db
    .select({ householdId: person.householdId, userId: user.id })
    .from(user)
    .innerJoin(person, eq(person.userId, user.id))
    .where(and(eq(user.email, emailInput.parse(email)), eq(person.role, "admin")));
  if (!target) throw new NotFoundError();
  return db.transaction(async (tx) => {
    if (disableTwoFactor) {
      // The phone may be in the wrong hands, so nothing that was created on it stays valid.
      await lockUser(tx, target.userId);
      await voidLinks(tx, await lockLinks(tx, { userId: target.userId }));
      await tx.update(user).set(TWO_FACTOR_OFF).where(eq(user.id, target.userId));
      await endSessions(tx, target.userId);
    }
    const link = await issueLink(tx, { kind: "reset", ...target });
    if (disableTwoFactor) await recordEvent(tx, "two_factor_disabled", { userId: target.userId });
    await recordEvent(tx, "reset_link_created", { userId: target.userId });
    return link;
  });
}

type LinkTarget = Pick<typeof accessToken.$inferInsert, "householdId" | "kind" | "personId" | "userId" | "issuedBy">;

/** The token exists in clear only in the returned address. */
async function issueLink(tx: Transaction, target: LinkTarget): Promise<{ url: string }> {
  const token = randomBytes(32).toString("base64url");
  const { path, lifetime } = LINKS[target.kind];
  await tx
    .insert(accessToken)
    .values({ ...target, tokenHash: sha256(token), expiresAt: new Date(Date.now() + lifetime) });
  return { url: new URL(`/${path}/${token}`, env.APP_URL).href };
}

/** Whose password a reset link is for. It does not say whether the link still works. */
export async function resetLinkUser(tx: Transaction, token: string): Promise<string> {
  const [link] = await tx
    .select({ userId: accessToken.userId })
    .from(accessToken)
    .where(and(eq(accessToken.tokenHash, sha256(token)), eq(accessToken.kind, "reset")));
  if (!link?.userId) throw new InvalidTokenError();
  return link.userId;
}

/** The existing person whom an invitation is for, or null. It does not say whether it still works. */
export async function invitedPerson(tx: Transaction, token: string): Promise<string | null> {
  const [link] = await tx
    .select({ personId: accessToken.personId })
    .from(accessToken)
    .where(and(eq(accessToken.tokenHash, sha256(token)), eq(accessToken.kind, "invite")));
  if (!link) throw new InvalidTokenError();
  return link.personId;
}

/**
 * Locks the open links that a locked user issued or can use, the open invitations for a locked
 * person, or both, and returns them. Two administrators may reset at once with links from each
 * other, so the order has to be the same for everyone.
 *
 * To void links, pass only these to `voidLinks`. Another administrator can create one meanwhile, and
 * waiting for that one out of order would block both.
 */
export function lockLinks(
  tx: Transaction,
  { userId, personId }: { userId: string; personId?: string } | { userId?: undefined; personId: string },
): Promise<{ id: string; issuedBy: string | null }[]> {
  const concerned = or(
    userId ? or(eq(accessToken.userId, userId), eq(accessToken.issuedBy, userId)) : undefined,
    personId ? eq(accessToken.personId, personId) : undefined,
  );
  return tx
    .select({ id: accessToken.id, issuedBy: accessToken.issuedBy })
    .from(accessToken)
    .where(and(concerned, isNull(accessToken.usedAt)))
    .orderBy(accessToken.id)
    .for("update");
}

export async function voidLinks(tx: Transaction, links: { id: string }[]): Promise<void> {
  const ids = links.map(({ id }) => id);
  await tx.delete(accessToken).where(inArray(accessToken.id, ids));
}

/** Marks the token as used. If the transaction fails later, the token stays usable. */
export async function claimToken(tx: Transaction, kind: "invite" | "reset", token: string) {
  const [claimed] = await tx
    .update(accessToken)
    .set({ usedAt: new Date() })
    .where(and(eq(accessToken.tokenHash, sha256(token)), isOpen(kind)))
    .returning();
  if (!claimed) throw new InvalidTokenError();
  return claimed;
}
