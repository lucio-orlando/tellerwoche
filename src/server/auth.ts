import { randomBytes } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/db/client";
import { loginChallenge, user } from "@/db/schema/auth";
import { mail } from "@/db/schema/mail";
import { isOnServer } from "@/env";
import type { Client } from "./client";
import { codeInput, emailInput, typedPasswordInput } from "./credentials";
import { describeError, InvalidCodeError } from "./errors";
import { sha256 } from "./hash";
import { knownDevice, rememberDevice } from "./known-devices";
import { type LockedUser, lockUser } from "./locks";
import { queueMail } from "./mail/queue";
import { hashPassword, needsRehash, verifyPassword } from "./password";
import { notePasswordKnown } from "./password-notice";
import { codeLimits, isReached, isWithinLimit, loginLimits, reserveSignIn, suspiciousCodes } from "./rate-limit";
import { spendSecondFactor } from "./second-factor";
import { recordEvent } from "./security-events";
import { CHALLENGE_SEC, createSession, type Tokens } from "./session";

const MAX_CODES_PER_CHALLENGE = 5;

/** The same for an unknown email and a wrong password. */
export class LoginFailedError extends Error {
  constructor() {
    super("Login failed");
  }
}

/** The second step took too long or had too many wrong codes. The login starts over. */
export class ChallengeEndedError extends Error {
  constructor() {
    super("Login challenge ended");
  }
}

const loginInput = z.object({ email: emailInput, password: typedPasswordInput });

/**
 * Checks email and password. With two-factor login on, the result is only a challenge for `completeLogin`.
 * `devices` is what the browser has kept from earlier logins, see known-devices.ts.
 */
export async function login(
  input: z.input<typeof loginInput>,
  client: Client,
  devices?: string,
): Promise<{ tokens: Tokens } | { challenge: string }> {
  const parsed = loginInput.safeParse(input);
  // No account can have such an email or password.
  if (!parsed.success) throw new LoginFailedError();
  const { email, password } = parsed.data;

  const [found] = await db
    .select({ id: user.id, passwordHash: user.passwordHash, totpEnabledAt: user.totpEnabledAt })
    .from(user)
    .where(eq(user.email, email));
  const device = knownDevice(devices, found);
  const who = { userId: found?.id, ...client, isKnownDevice: device !== null };
  const limitsOf = (deviceId: string | null) => loginLimits(sha256(email), client, deviceId);
  const { release } = await reserveSignIn(limitsOf, device, who);
  if (!(await verifyPassword(found?.passwordHash, password)) || !found) {
    await recordFailedLogin(found?.id, client);
    throw new LoginFailedError();
  }

  if (found.totpEnabledAt) {
    // The attempt stays counted, so that knowing the password does not allow endless challenges.
    const challenge = randomBytes(32).toString("base64url");
    await db.transaction(async (tx) => {
      await lockUnchanged(tx, found, password);
      const at = new Date();
      await tx.delete(loginChallenge).where(lt(loginChallenge.expiresAt, at));
      const expiresAt = new Date(at.getTime() + CHALLENGE_SEC * 1000);
      // Whoever has the password and not the phone gets no further. The owner has to know that there is somebody.
      const unfinished = { at, dueAt: expiresAt, userAgent: client.userAgent };
      const mailId = device ? undefined : await queueMail(tx, "login_unfinished", [found.id], unfinished);
      await tx.insert(loginChallenge).values({ tokenHash: sha256(challenge), userId: found.id, expiresAt, mailId });
    });
    return { challenge };
  }

  const { tokens, current } = await db.transaction(async (tx) => {
    const current = await lockUnchanged(tx, found, password);
    const tokens = await createSession(tx, found.id, client);
    // On a server, there is no phone only at the very beginning, or after an administrator has removed it. Then proofs
    // count again that somebody may have collected with the password alone.
    await recordEvent(tx, "login", { ...who, isKnownDevice: who.isKnownDevice && !isOnServer() });
    return { tokens, current };
  });
  await release();
  const passwordHash = needsRehash(current.passwordHash) ? await rehash(current, password) : current.passwordHash;
  return { tokens: { ...tokens, device: rememberDevice(devices, { ...current, passwordHash }) } };
}

/**
 * At most 20 an hour from one address, so that strangers cannot fill the table. Each account counts
 * separately, or noise about invented ones could hide attempts on a real one.
 */
async function recordFailedLogin(userId: string | undefined, { address }: Client) {
  const key = `event:login_failed:${address ?? "unknown"}:${userId ?? "nobody"}`;
  if (await isWithinLimit({ key, max: 20, windowSec: 60 * 60 })) {
    await recordEvent(db, "login_failed", { userId, address });
  }
}

/** Moves a password to the current hash settings, and returns its hash. The person is signed in already, so it may fail. */
async function rehash({ id, passwordHash }: Pick<Checked, "id" | "passwordHash">, password: string): Promise<string> {
  try {
    const newHash = await hashPassword(password);
    await db
      .update(user)
      .set({ passwordHash: newHash })
      .where(and(eq(user.id, id), eq(user.passwordHash, passwordHash)));
    return newHash;
  } catch (error) {
    console.error("A password keeps its old hash until the next login:", describeError(error));
    return passwordHash;
  }
}

/** The second step: a code from the authenticator app or a recovery code. */
export async function completeLogin(
  input: { challenge: string; code: string },
  client: Client,
  devices?: string,
): Promise<Tokens> {
  const code = codeInput.safeParse(input.code);
  if (!code.success) throw new InvalidCodeError();
  const tokenHash = sha256(input.challenge);

  // Counted before the check, so that parallel guesses cannot exceed the limit.
  const [challenge] = await db
    .update(loginChallenge)
    .set({ attempts: sql`${loginChallenge.attempts} + 1` })
    .where(
      and(
        eq(loginChallenge.tokenHash, tokenHash),
        gt(loginChallenge.expiresAt, new Date()),
        lt(loginChallenge.attempts, MAX_CODES_PER_CHALLENGE),
      ),
    )
    .returning();
  if (!challenge) throw new ChallengeEndedError();
  const { userId } = challenge;
  const [found] = await db
    .select({ id: user.id, passwordHash: user.passwordHash, totpEnabledAt: user.totpEnabledAt })
    .from(user)
    .where(eq(user.id, userId));
  // Removed at this very moment.
  if (!found) throw new ChallengeEndedError();
  const device = knownDevice(devices, found);
  const event = { userId, ...client, isKnownDevice: device !== null };
  // Someone with the password could otherwise go on guessing with new challenges.
  const limitsOf = (deviceId: string | null) => codeLimits(userId, deviceId);
  const { release, countedFor } = await reserveSignIn(limitsOf, device, event);

  const tokens = await db.transaction(async (tx) => {
    // This also locks the user's row, so a password reset comes either before or after this login.
    const factor = await spendSecondFactor(tx, userId, code.data);
    if (!factor) return null;
    const ended = await tx.delete(loginChallenge).where(eq(loginChallenge.tokenHash, tokenHash)).returning();
    if (ended.length === 0) throw new ChallengeEndedError();
    if (challenge.mailId) await tx.delete(mail).where(eq(mail.id, challenge.mailId));
    const created = await createSession(tx, userId, client);
    // Also news on a known device, as there is one code less.
    if (factor === "recovery") await recordEvent(tx, "recovery_code_used", { userId, ...client });
    await recordEvent(tx, "login", event);
    return created;
  });
  if (!tokens) {
    await recordEvent(db, "second_factor_failed", event);
    if (await isReached(suspiciousCodes(userId, countedFor))) await notePasswordKnown(userId, tokenHash);
    throw new InvalidCodeError();
  }
  await release();
  return { ...tokens, device: rememberDevice(devices, found) };
}

type Checked = { id: string; passwordHash: string; totpEnabledAt: Date | null };

/**
 * Stops if the password or two-factor login changed while the password was being checked. Otherwise
 * the old password, or the password alone, could still open a session. A new hash alone proves no
 * change, as another login at the same moment may have hashed the same password again.
 */
async function lockUnchanged(tx: Transaction, checked: Checked, password: string): Promise<LockedUser> {
  const current = await lockUser(tx, checked.id);
  const unchanged =
    current &&
    !current.totpEnabledAt === !checked.totpEnabledAt &&
    (current.passwordHash === checked.passwordHash || (await verifyPassword(current.passwordHash, password)));
  if (!unchanged) throw new LoginFailedError();
  return current;
}
