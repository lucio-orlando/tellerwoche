import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { loginChallenge, user } from "@/db/schema/auth";
import type { Client } from "./client";
import { codeInput, emailInput, typedPasswordInput } from "./credentials";
import { InvalidCodeError } from "./errors";
import { hashPassword, needsRehash, verifyPassword } from "./password";
import { loginLimits, reserveAttempt, reserveUserAttempt } from "./rate-limit";
import { useSecondFactor } from "./second-factor";
import { recordEvent } from "./security-events";
import { CHALLENGE_SEC, createSession, type Tokens, type Transaction } from "./session";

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

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const loginInput = z.object({ email: emailInput, password: typedPasswordInput });

/** Checks email and password. With two-factor login on, the result is only a challenge for `completeLogin`. */
export async function login(
  input: z.input<typeof loginInput>,
  client: Client,
): Promise<{ tokens: Tokens } | { challenge: string }> {
  const parsed = loginInput.safeParse(input);
  // No account can have such an email or password.
  if (!parsed.success) throw new LoginFailedError();
  const { email, password } = parsed.data;

  const release = await reserveAttempt(loginLimits(sha256(email), client), client);
  const [found] = await db
    .select({ id: user.id, passwordHash: user.passwordHash, totpEnabledAt: user.totpEnabledAt })
    .from(user)
    .where(eq(user.email, email));
  if (!(await verifyPassword(found?.passwordHash, password)) || !found) {
    await recordEvent("login_failed", { userId: found?.id, address: client.address });
    throw new LoginFailedError();
  }

  if (found.totpEnabledAt) {
    // The attempt stays counted, so that knowing the password does not allow endless challenges.
    const challenge = randomBytes(32).toString("base64url");
    await db.transaction(async (tx) => {
      await lockUnchanged(tx, found);
      await tx.delete(loginChallenge).where(lt(loginChallenge.expiresAt, new Date()));
      await tx.insert(loginChallenge).values({
        tokenHash: sha256(challenge),
        userId: found.id,
        expiresAt: new Date(Date.now() + CHALLENGE_SEC * 1000),
      });
    });
    return { challenge };
  }

  const tokens = await db.transaction(async (tx) => {
    await lockUnchanged(tx, found);
    return createSession(tx, found.id, client);
  });
  await release();
  await recordEvent("login", { userId: found.id, address: client.address });
  if (needsRehash(found.passwordHash)) {
    await db
      .update(user)
      .set({ passwordHash: await hashPassword(password) })
      .where(and(eq(user.id, found.id), eq(user.passwordHash, found.passwordHash)));
  }
  return { tokens };
}

/** The second step: a code from the authenticator app or a recovery code. */
export async function completeLogin(input: { challenge: string; code: string }, client: Client): Promise<Tokens> {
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
  // Someone with the password could otherwise go on guessing with new challenges.
  const release = await reserveUserAttempt("code", userId, client.address);

  const passed = await db.transaction(async (tx) => {
    // This also locks the user's row, so a password reset comes either before or after this login.
    const factor = await useSecondFactor(tx, userId, code.data);
    if (!factor) return null;
    const ended = await tx.delete(loginChallenge).where(eq(loginChallenge.tokenHash, tokenHash)).returning();
    if (ended.length === 0) throw new ChallengeEndedError();
    return { factor, tokens: await createSession(tx, userId, client) };
  });
  const event = { userId, address: client.address };
  if (!passed) {
    await recordEvent("second_factor_failed", event);
    throw new InvalidCodeError();
  }
  await release();
  if (passed.factor === "recovery") await recordEvent("recovery_code_used", event);
  await recordEvent("login", event);
  return passed.tokens;
}

type Checked = { id: string; passwordHash: string; totpEnabledAt: Date | null };

/**
 * Stops if the password or two-factor login changed while the password was being checked. Otherwise
 * the old password, or the password alone, could still open a session.
 */
async function lockUnchanged(tx: Transaction, { id, passwordHash, totpEnabledAt }: Checked) {
  const unchanged = await tx
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.id, id),
        eq(user.passwordHash, passwordHash),
        totpEnabledAt ? isNotNull(user.totpEnabledAt) : isNull(user.totpEnabledAt),
      ),
    )
    .for("share");
  if (unchanged.length === 0) throw new LoginFailedError();
}
