import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import { type SECURITY_EVENTS, securityEvent } from "@/db/schema/security";
import type { MemberCtx } from "./ctx";

export type SecurityEventType = (typeof SECURITY_EVENTS)[number];

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

type Facts = {
  /** Whose login it is about: the user, or the person if the login is gone. */
  userId?: string;
  personId?: string;
  /** The person who did it, if it was somebody else. */
  actorId?: string;
  address?: string | null;
};

/**
 * Notes a security event for 90 days. It must never carry secrets. That includes the email of an
 * unknown login, because people sometimes type their password into that field.
 *
 * Pass the transaction of the change as its last step, so that neither exists without the other.
 */
export async function recordEvent(
  executor: Pick<typeof db, "select" | "insert" | "delete">,
  type: SecurityEventType,
  { userId, personId, actorId, address }: Facts = {},
): Promise<void> {
  const now = new Date();
  const old = executor
    .select({ id: securityEvent.id })
    .from(securityEvent)
    .where(lt(securityEvent.createdAt, new Date(now.getTime() - KEEP_MS)))
    // Someone else is deleting those already, and waiting for them could block both.
    .for("update", { skipLocked: true });
  await executor.delete(securityEvent).where(inArray(securityEvent.id, old));
  const subject = personId ? eq(person.id, personId) : userId && eq(person.userId, userId);
  const [found] = subject
    ? await executor.select({ id: person.id, householdId: person.householdId }).from(person).where(subject)
    : [];
  await executor.insert(securityEvent).values({
    type,
    personId: found?.id,
    householdId: found?.householdId,
    actorId,
    address,
    createdAt: now,
  });
}

export type SecurityEvent = {
  id: string;
  type: SecurityEventType;
  at: Date;
  address: string | null;
  /** The names of whose login it is about, and of who did it if that was somebody else. */
  person: string | null;
  actor: string | null;
};

const SHOWN = 30;

/** The latest events, newest first: for administrators of the household, for others their own. */
export async function listSecurityEvents(ctx: MemberCtx): Promise<SecurityEvent[]> {
  const actor = alias(person, "actor");
  return db
    .select({
      id: securityEvent.id,
      type: securityEvent.type,
      at: securityEvent.createdAt,
      address: securityEvent.address,
      person: person.name,
      actor: actor.name,
    })
    .from(securityEvent)
    .leftJoin(person, eq(person.id, securityEvent.personId))
    .leftJoin(actor, eq(actor.id, securityEvent.actorId))
    .where(
      and(
        eq(securityEvent.householdId, ctx.householdId),
        ctx.role === "admin" ? undefined : eq(securityEvent.personId, ctx.personId),
      ),
    )
    .orderBy(desc(securityEvent.createdAt))
    .limit(SHOWN);
}
