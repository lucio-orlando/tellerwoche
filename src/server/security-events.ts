import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import { type SECURITY_EVENTS, securityEvent } from "@/db/schema/security";
import type { MemberCtx } from "./ctx";
import { administrators, type MailKind, queueMail } from "./mail/queue";

export type SecurityEventType = (typeof SECURITY_EVENTS)[number];

const KEEP_MS = 90 * 24 * 60 * 60 * 1000;

/** What anyone can cause again and again without getting in. */
const FAILURES: SecurityEventType[] = ["login_failed", "second_factor_failed", "confirmation_failed", "limit_reached"];

/**
 * What somebody should know at once and not only when they look at the activity: whoever it is about, or the
 * administrators. Nothing that strangers can cause without a password.
 */
const MAILS: Partial<Record<SecurityEventType, { kind: MailKind; to: "person" | "admins" }>> = {
  login: { kind: "login", to: "person" },
  recovery_code_used: { kind: "recovery_code_used", to: "person" },
  refresh_reused: { kind: "refresh_reused", to: "person" },
  device_changed: { kind: "device_changed", to: "person" },
  password_changed: { kind: "password_changed", to: "person" },
  password_reset: { kind: "password_reset", to: "person" },
  reset_link_created: { kind: "reset_link_created", to: "person" },
  two_factor_enabled: { kind: "two_factor_enabled", to: "person" },
  two_factor_moved: { kind: "two_factor_moved", to: "person" },
  two_factor_disabled: { kind: "two_factor_disabled", to: "person" },
  two_factor_disabled_on_server: { kind: "two_factor_disabled", to: "person" },
  recovery_codes_renewed: { kind: "recovery_codes_renewed", to: "person" },
  invitation_used: { kind: "invitation_used", to: "admins" },
  admin_added: { kind: "admin_added", to: "admins" },
};

type Facts = {
  /** Whose login it is about: the user, or the person if the login is gone. */
  userId?: string;
  personId?: string;
  /** The person who did it, if it was somebody else. */
  actorId?: string;
  address?: string | null;
  /** Only for the mail about it. */
  userAgent?: string | null;
  /** For a login. In a browser that is known, it is no news. */
  isKnownDevice?: boolean;
};

/**
 * Notes a security event for 90 days. It must never carry secrets. That includes the email of an
 * unknown login, because people sometimes type their password into that field.
 *
 * Pass the transaction of the change as its last step, so that neither exists without the other. The same goes for the
 * mail about it, if there is one.
 */
export async function recordEvent(
  executor: Pick<typeof db, "select" | "insert" | "delete">,
  type: SecurityEventType,
  { userId, personId, actorId, address, userAgent, isKnownDevice }: Facts = {},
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
    ? await executor.select({ id: person.id, householdId: person.householdId, userId: person.userId }).from(person).where(subject)
    : [];
  await executor.insert(securityEvent).values({
    type,
    personId: found?.id,
    householdId: found?.householdId,
    actorId,
    address,
    createdAt: now,
  });
  const news = !isKnownDevice && MAILS[type];
  if (!news || !found) return;
  const own = found.userId ? [found.userId] : [];
  const to = news.to === "person" ? own : await administrators(executor, found.householdId);
  await queueMail(executor, news.kind, to, { at: now, userAgent });
}

export type SecurityEvent = {
  id: string;
  type: SecurityEventType;
  /** The last time, if it happened more than once. */
  at: Date;
  count: number;
  /** The latest address, and how many others there were. */
  address: string | null;
  otherAddresses: number;
  /** The names of whose login it is about, and of who did it if that was somebody else. */
  person: string | null;
  actor: string | null;
};

const PAGE_SIZE = 30;

/**
 * One page of events, newest first: for administrators of the household, for others their own.
 * The same failure of one login counts as one entry per day, or a stranger who keeps trying could
 * bury everything else. Every address stays stored.
 */
export async function listSecurityEvents(
  ctx: MemberCtx,
  page = 1,
): Promise<{ events: SecurityEvent[]; hasMore: boolean }> {
  const { id, type, createdAt, address, personId, actorId } = securityEvent;
  const actor = alias(person, "actor");
  const day = sql`(${createdAt} at time zone 'Europe/Zurich')::date`;
  const group = sql`case when ${inArray(type, FAILURES)} then ${day}::text else ${id}::text end`;
  const latest = sql`max(${createdAt})`;
  const events = await db
    .select({
      id: sql<string>`(array_agg(${id} order by ${createdAt} desc))[1]`,
      type,
      at: sql`${latest}`.mapWith(createdAt),
      count: sql<number>`count(*)::int`,
      address: sql<string | null>`
        (array_agg(${address} order by ${createdAt} desc) filter (where ${address} is not null))[1]`,
      otherAddresses: sql<number>`greatest(count(distinct ${address}) - 1, 0)::int`,
      person: person.name,
      actor: actor.name,
    })
    .from(securityEvent)
    .leftJoin(person, eq(person.id, personId))
    .leftJoin(actor, eq(actor.id, actorId))
    .where(
      and(
        eq(securityEvent.householdId, ctx.householdId),
        ctx.role === "admin" ? undefined : eq(personId, ctx.personId),
      ),
    )
    .groupBy(type, person.id, actor.id, group)
    .orderBy(desc(latest), sql`max(${id}::text)`)
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);
  return { events: events.slice(0, PAGE_SIZE), hasMore: events.length > PAGE_SIZE };
}
