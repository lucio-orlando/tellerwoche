import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt, lt, ne, or, sql } from "drizzle-orm";
import { errors, jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { db, type Transaction } from "@/db/client";
import { session } from "@/db/schema/auth";
import { deviceName } from "@/domain/device-name";
import { type Client, UNKNOWN_CLIENT } from "./client";
import { sha256 } from "./hash";
import { idInput } from "./ids";
import { keysFor } from "./keys";
import { lockUser } from "./locks";
import { recordEvent } from "./security-events";

const DAY_MS = 24 * 60 * 60 * 1000;
export const ACCESS_TOKEN_SEC = 15 * 60;
/** Between the right password and the code. */
export const CHALLENGE_SEC = 5 * 60;
/** Without use, a session ends after this time. */
const IDLE_MS = 30 * DAY_MS;
/** Even with use, a session ends after this time. */
const ABSOLUTE_MS = 90 * DAY_MS;
/** How long the replaced refresh token is still accepted from requests that were already under way. */
const GRACE_MS = 30 * 1000;

const JWT = { algorithm: "HS256", issuer: "tellerwoche", audience: "tellerwoche-app" } as const;

/**
 * What the browser gets. `refresh` is missing when only the access token was renewed, and `device` unless somebody
 * has just signed in, see known-devices.ts.
 */
export type Tokens = { access: string; refresh?: { token: string; expiresAt: Date }; device?: string };

const newVerifier = () => randomBytes(32).toString("base64url");

/** Starts a new session. The caller has checked the password, and the code if there is one. */
export async function createSession(tx: Transaction, userId: string, client: Client): Promise<Tokens> {
  const now = new Date();
  await tx.delete(session).where(and(eq(session.userId, userId), lt(session.expiresAt, now)));
  const verifier = newVerifier();
  const [created] = await tx
    .insert(session)
    .values({
      userId,
      verifierHash: sha256(verifier),
      rotatedAt: now,
      confirmedAt: now,
      expiresAt: new Date(now.getTime() + IDLE_MS),
      userAgent: client.userAgent,
      createdAt: now,
    })
    .returning();
  return {
    access: await signAccessToken(userId, created!.id),
    refresh: { token: refreshToken(created!.id, verifier), expiresAt: created!.expiresAt },
  };
}

/**
 * Trades a refresh token for new tokens. Every token is replaced on first use. If a replaced one
 * shows up again later, someone copied it, and the session ends for both holders.
 */
export async function refreshSession(token: string, client: Client = UNKNOWN_CLIENT): Promise<Tokens | null> {
  const presented = parseRefreshToken(token);
  if (!presented) return null;
  const { sessionId, verifierHash } = presented;
  const now = new Date();
  const verifier = newVerifier();

  const rotated = await rotate(presented, sha256(verifier), client, now);
  if (rotated) {
    return {
      access: await signAccessToken(rotated.userId, sessionId),
      refresh: { token: refreshToken(sessionId, verifier), expiresAt: rotated.expiresAt },
    };
  }

  const [known] = await db
    .select()
    .from(session)
    .where(and(eq(session.id, sessionId), gt(session.expiresAt, now)));
  if (!known) return null;
  if (known.previousVerifierHash === verifierHash && now.getTime() - known.rotatedAt.getTime() <= GRACE_MS) {
    return { access: await signAccessToken(known.userId, sessionId) };
  }
  // The token is genuine, or `parseRefreshToken` would have refused it. So it is an older one.
  await db.transaction(async (tx) => {
    await lockUser(tx, known.userId);
    // Of several requests at once, only one still finds it, and only that one tells of it.
    const ended = await tx.delete(session).where(eq(session.id, sessionId)).returning({ id: session.id });
    if (ended.length > 0) await recordEvent(tx, "refresh_reused", { userId: known.userId, ...client });
  });
  return null;
}

/**
 * Replaces the token, if it is still the current one. Of several simultaneous requests, only one finds it so. Whoever
 * uses a copied cookie of a device that lies in a drawer would otherwise look like that device for months.
 */
async function rotate({ sessionId, verifierHash }: PresentedToken, nextHash: string, client: Client, now: Date) {
  const isCurrent = and(eq(session.id, sessionId), eq(session.verifierHash, verifierHash), gt(session.expiresAt, now));
  const idleEnd = sql`${new Date(now.getTime() + IDLE_MS).toISOString()}::timestamptz`;
  return db.transaction(async (tx) => {
    const [before] = await tx.select({ userAgent: session.userAgent }).from(session).where(isCurrent);
    if (!before) return undefined;
    const [rotated] = await tx
      .update(session)
      .set({
        verifierHash: nextHash,
        previousVerifierHash: verifierHash,
        rotatedAt: now,
        expiresAt: sql`least(${idleEnd}, ${session.createdAt} + ${`${ABSOLUTE_MS} milliseconds`}::interval)`,
        userAgent: client.userAgent,
      })
      .where(isCurrent)
      .returning();
    // The name has no version in it, or every update of a browser would be news.
    if (rotated && deviceName(before.userAgent) !== deviceName(client.userAgent)) {
      await recordEvent(tx, "device_changed", { userId: rotated.userId, ...client });
    }
    return rotated;
  });
}

/** Ends the session a refresh token belongs to, for signing out. */
export async function endPresentedSession(token: string): Promise<void> {
  const presented = parseRefreshToken(token);
  if (!presented) return;
  const { sessionId, verifierHash } = presented;
  await db
    .delete(session)
    .where(
      and(
        eq(session.id, sessionId),
        or(eq(session.verifierHash, verifierHash), eq(session.previousVerifierHash, verifierHash)),
      ),
    );
}

/** Ends all sessions of a user, except the given one, and returns their number. The caller has locked the user. */
export async function endSessions(tx: Transaction, userId: string, exceptId?: string): Promise<number> {
  const ended = await tx
    .delete(session)
    .where(and(eq(session.userId, userId), exceptId ? ne(session.id, exceptId) : undefined))
    .returning({ id: session.id });
  return ended.length;
}

/**
 * The user and session an access token names, or null. This does not say that the session still
 * exists: `requireMember` checks that. A token about to expire can be refused with `validForSec`.
 */
export async function verifyAccessToken(token: string, { validForSec = 0 } = {}) {
  for (const key of keysFor("access-token")) {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: [JWT.algorithm],
        issuer: JWT.issuer,
        audience: JWT.audience,
        requiredClaims: ["exp"],
        currentDate: new Date(Date.now() + validForSec * 1000),
      });
      const claims = z.object({ sub: idInput, sid: idInput }).safeParse(payload);
      return claims.success ? { userId: claims.data.sub, sessionId: claims.data.sid } : null;
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) throw error;
    }
  }
  return null;
}

function signAccessToken(userId: string, sessionId: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: JWT.algorithm })
    .setSubject(userId)
    .setIssuer(JWT.issuer)
    .setAudience(JWT.audience)
    .setIssuedAt(now)
    .setExpirationTime(now + ACCESS_TOKEN_SEC)
    .sign(keysFor("access-token")[0]);
}

/** `session:verifier:signature`. Only the hash of the verifier is stored. */
const refreshToken = (sessionId: string, verifier: string) =>
  `${sessionId}:${verifier}:${signatureOf(sessionId, verifier, keysFor("refresh-token")[0])}`;

const signatureOf = (sessionId: string, verifier: string, key: Buffer) =>
  createHmac("sha256", key).update(`${sessionId}:${verifier}`).digest("base64url");

type PresentedToken = { sessionId: string; verifierHash: string };

/** Null for tokens this app never issued. Knowing a session's ID is thus not enough to end it. */
function parseRefreshToken(token: string): PresentedToken | null {
  const [, sessionId, verifier, signature] = /^([0-9a-f-]{36}):([\w-]{43}):([\w-]{43})$/.exec(token) ?? [];
  if (!sessionId || !verifier || !signature) return null;
  const genuine = keysFor("refresh-token").some((key) =>
    timingSafeEqual(Buffer.from(signature), Buffer.from(signatureOf(sessionId, verifier, key))),
  );
  return genuine ? { sessionId, verifierHash: sha256(verifier) } : null;
}
