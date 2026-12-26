import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { rateLimit } from "@/db/schema/security";
import { type Client, networkAround } from "./client";
import { describeError } from "./errors";
import { recordEvent } from "./security-events";

export class RateLimitedError extends Error {
  /** After `windowSec` at the latest, there are attempts again. */
  constructor(readonly windowSec: number) {
    super("Too many attempts");
  }
}

type Executor = Pick<typeof db, "execute">;
export type Limit = { key: string; max: number; windowSec: number };

const timestamp = (at: Date) => sql`${at.toISOString()}::timestamptz`;

/**
 * Counts one attempt unless `max` were already made within the window, and reports whether it was
 * allowed. A single statement, so simultaneous attempts cannot slip past. Refused attempts do not
 * count, so waiting always helps.
 */
async function recordAttempt(executor: Executor, { key, max, windowSec }: Limit, now: Date): Promise<boolean> {
  const windowStart = timestamp(new Date(now.getTime() - windowSec * 1000));
  const windowEnd = timestamp(new Date(now.getTime() + windowSec * 1000));
  const recent = sql`array(select a from unnest(${rateLimit.attempts}) a where a > ${windowStart})`;
  const allowed = await executor.execute(sql`
    insert into ${rateLimit} (key, attempts, expires_at)
    values (${key}, array[${timestamp(now)}], ${windowEnd})
    on conflict (key) do update
      set attempts = ${recent} || ${timestamp(now)}, expires_at = excluded.expires_at
      where cardinality(${recent}) < ${max}
    returning 1`);
  return allowed.length > 0;
}

export async function enforceRateLimit(key: string, max: number, windowSec: number): Promise<void> {
  await reserveAttempt([{ key, max, windowSec }]);
}

/** Counts something that is only skipped, not refused, once the limit is reached. */
export const isWithinLimit = (limit: Limit): Promise<boolean> => recordAttempt(db, limit, new Date());

/**
 * Counts an attempt against all limits, or against none and throws if one is reached. Call it before
 * the check it protects, so that parallel requests cannot all pass. The returned function takes the
 * attempt back, for limits that only count failures.
 */
export async function reserveAttempt(
  limits: Limit[],
  who: { userId?: string; address?: string | null } = {},
): Promise<() => Promise<void>> {
  const now = new Date();
  await db.execute(sql`
    delete from ${rateLimit} where key in (
      select key from ${rateLimit} where expires_at < ${timestamp(now)} for update skip locked
    )`);
  const reached = await recordAgainstAll(limits, now);
  if (reached) {
    // Once per limit, login and window, or a flood of attempts would become a flood of events.
    const { key, windowSec } = reached;
    const event = { key: `event:${key}:${who.userId ?? "nobody"}`, max: 1, windowSec };
    if (await isWithinLimit(event)) await recordEvent(db, "limit_reached", who);
    throw new RateLimitedError(windowSec);
  }

  return () => takeAttemptBack(limits, now);
}

/** An attempt that counts and can be taken back, or how long to wait for the next one. */
export type Permit = { release: () => Promise<void> } | { retryAfterSec: number };

/** Like `reserveAttempt`, for something that people may well do too often: it is no reason for an error or an event. */
export async function tryAttempt(limits: Limit[]): Promise<Permit> {
  const now = new Date();
  if (!(await recordAgainstAll(limits, now))) return { release: () => takeAttemptBack(limits, now) };
  const rows = await db.select().from(rateLimit).where(inArray(rateLimit.key, limits.map(({ key }) => key)));
  const waits = limits.map(({ key, max, windowSec }) => {
    const ends = (rows.find((row) => row.key === key)?.attempts ?? []).map((at) => at.getTime() + windowSec * 1000);
    return (ends.at(-max) ?? 0) - now.getTime();
  });
  return { retryAfterSec: Math.max(1, Math.ceil(Math.max(...waits) / 1000)) };
}

/**
 * An attempt to sign in. A browser that is known, see known-devices.ts, first has a count of its own, so that no
 * stranger can keep its owner out. Once that is used up, for example by somebody with a copy of its cookie, it is like
 * any other browser. The attempt counts in one of the two. `countedFor` is the device, or null for the ordinary limits.
 */
export async function reserveSignIn(
  limitsOf: (deviceId: string | null) => Limit[],
  deviceId: string | null,
  who: { userId?: string; address?: string | null },
): Promise<{ release: () => Promise<void>; countedFor: string | null }> {
  let own: RateLimitedError | undefined;
  if (deviceId) {
    try {
      return { release: await reserveAttempt(limitsOf(deviceId), who), countedFor: deviceId };
    } catch (error) {
      if (!(error instanceof RateLimitedError)) throw error;
      own = error;
    }
  }
  try {
    return { release: await reserveAttempt(limitsOf(null), who), countedFor: null };
  } catch (error) {
    // Whichever has attempts again first.
    throw own && error instanceof RateLimitedError && own.windowSec < error.windowSec ? own : error;
  }
}

/** Whether so many attempts were made within the window. */
export async function isReached({ key, max, windowSec }: Limit): Promise<boolean> {
  const since = Date.now() - windowSec * 1000;
  const [row] = await db.select().from(rateLimit).where(eq(rateLimit.key, key));
  return (row?.attempts ?? []).filter((at) => at.getTime() > since).length >= max;
}

/** Counts against all limits, or against none and returns the one that is reached. */
async function recordAgainstAll(limits: Limit[], now: Date): Promise<Limit | undefined> {
  try {
    await db.transaction(async (tx) => {
      for (const limit of limits) if (!(await recordAttempt(tx, limit, now))) throw new ReachedLimit(limit);
    });
  } catch (error) {
    if (error instanceof ReachedLimit) return error.limit;
    throw error;
  }
}

async function takeAttemptBack(limits: Limit[], now: Date): Promise<void> {
  const position = sql`array_position(attempts, ${timestamp(now)})`;
  try {
    for (const { key } of limits) {
      await db.execute(sql`
        update ${rateLimit} set attempts = attempts[:${position} - 1] || attempts[${position} + 1:]
        where key = ${key} and ${position} is not null`);
    }
  } catch (error) {
    // What the attempt was for has worked already, and its answer must not get lost.
    console.error("An attempt stays counted:", describeError(error));
  }
}

class ReachedLimit extends Error {
  constructor(readonly limit: Limit) {
    super("Limit reached");
  }
}

export const WINDOW_SEC = 15 * 60;
const DAY_SEC = 24 * 60 * 60;

/**
 * Login attempts that do not end in a session: those of a known device, or the ordinary ones, see `reserveSignIn`. The
 * email has a high limit, as a low one would make it too easy to keep somebody out. Clients without a known address
 * share one high count.
 */
export function loginLimits(emailKey: string, { address }: Client, deviceId: string | null): Limit[] {
  const limit = (key: string, max: number) => ({ key: `login:${key}`, max, windowSec: WINDOW_SEC });
  if (deviceId) return [limit(`device:${deviceId}`, 10)];
  if (!address) return [limit("unknown", 300), limit(emailKey, 100)];
  const network = networkAround(address);
  return [
    limit(address, 30),
    limit(`${emailKey}:${address}`, 10),
    // Twice as much for a whole line, on which a family may well use several networks.
    ...(network ? [limit(network, 60), limit(`${emailKey}:${network}`, 20)] : []),
    limit(emailKey, 100),
  ];
}

/** Limits a public form by client address. */
export async function limitClient(action: string, { address }: Client): Promise<void> {
  const limit = { key: `${action}:${address ?? "unknown"}`, max: address ? 10 : 100, windowSec: WINDOW_SEC };
  await reserveAttempt([limit], { address });
}

/**
 * For guesses about one login, wherever they come from. Ten in 15 minutes alone would be almost a thousand codes a
 * day, and enough to find the right one within months. The day comes first, as it is the longer wait.
 */
const guesses = (key: string): [perDay: Limit, inAWhile: Limit] => [
  { key: `${key}:day`, max: 30, windowSec: DAY_SEC },
  { key, max: 10, windowSec: WINDOW_SEC },
];

/** Wrong codes after the right password, of a known device or the ordinary ones, see `reserveSignIn`. */
export const codeLimits = (userId: string, deviceId: string | null) =>
  guesses(deviceId ? `code:device:${deviceId}` : `code:${userId}`);

/**
 * So many wrong codes in a day mean that somebody else seems to know the password. That is far below the limit, or
 * whoever stays just below it would never be noticed. On a known device, a clock that is wrong is more likely.
 */
export function suspiciousCodes(userId: string, deviceId: string | null): Limit {
  const [perDay] = codeLimits(userId, deviceId);
  return deviceId ? perDay : { ...perDay, max: 10 };
}

/** Wrong passwords or codes of somebody who is signed in. */
export const confirmationLimits = (userId: string) => guesses(`confirmation:${userId}`);

/** The first codes of an authenticator app. Wrong ones at the login must not keep anybody from setting it up. */
export const setupLimits = (userId: string): Limit[] => [{ key: `setup-code:${userId}`, max: 10, windowSec: WINDOW_SEC }];

/** After a new password: whoever was guessing does not know it. The counts of known devices end with their cookies. */
export async function forgetGuesses(tx: Pick<typeof db, "delete">, userId: string): Promise<void> {
  // One by one, in the order in which attempts lock them, or both could wait for each other.
  for (const { key } of [...codeLimits(userId, null), ...confirmationLimits(userId)]) {
    await tx.delete(rateLimit).where(eq(rateLimit.key, key));
  }
}
