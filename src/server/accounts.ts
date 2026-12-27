import { timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/db/client";
import { loginChallenge, user } from "@/db/schema/auth";
import { household, person } from "@/db/schema/people";
import { env } from "@/env";
import { claimToken, InvalidTokenError, invitedPerson, lockLinks, resetLinkUser, voidLinks } from "./access-tokens";
import { type Client, UNKNOWN_CLIENT } from "./client";
import { whenConfirmed } from "./confirmation";
import { emailInput, nameInput, passwordInput } from "./credentials";
import type { MemberCtx } from "./ctx";
import { sha256 } from "./hash";
import { rememberDevice } from "./known-devices";
import { type LockedUser, lockPerson, lockUser } from "./locks";
import { forgetPasswordMails } from "./mail/queue";
import { assertStrongPassword, hashPassword } from "./password";
import { forgetPasswordNotice } from "./password-notice";
import { forgetGuesses } from "./rate-limit";
import { recordEvent } from "./security-events";
import { endSessions } from "./session";
import { NO_NEXT_APP, TWO_FACTOR_OFF } from "./two-factor";

export class SetupClosedError extends Error {
  constructor() {
    super("The household is already set up");
  }
}

export class EmailTakenError extends Error {
  constructor() {
    super("The email address already has a login");
  }
}

const loginInput = z.object({ name: nameInput, email: emailInput, password: passwordInput });
const setupInput = loginInput.extend({ setupToken: z.string().trim(), householdName: nameInput });
const acceptInput = loginInput.extend({ token: z.string() });
const resetInput = z.object({ token: z.string(), password: passwordInput });

export async function isSetupOpen(): Promise<boolean> {
  return (await db.select({ id: household.id }).from(household).limit(1)).length === 0;
}

/** Without SETUP_TOKEN, which can be taken away after the setup, nothing is the right one. */
function isSetupToken(typed: string): boolean {
  // Hashing first gives both sides the same length, which the comparison needs.
  return !!env.SETUP_TOKEN && timingSafeEqual(Buffer.from(sha256(typed)), Buffer.from(sha256(env.SETUP_TOKEN)));
}

/** Creates the household and its administrator. Possible once per installation. */
export async function completeSetup(input: z.input<typeof setupInput>, client: Client = UNKNOWN_CLIENT): Promise<void> {
  const { setupToken, householdName, ...login } = setupInput.parse(input);
  if (!isSetupToken(setupToken)) throw new InvalidTokenError();

  await db.transaction(async (tx) => {
    // A simultaneous setup waits here and then finds the household.
    await tx.execute(sql`lock table ${household} in exclusive mode`);
    if ((await tx.select({ id: household.id }).from(household).limit(1)).length > 0) throw new SetupClosedError();

    const [created] = await tx.insert(household).values({ name: householdName }).returning({ id: household.id });
    const userId = await createUser(tx, login);
    await tx.insert(person).values({ householdId: created!.id, userId, name: login.name, role: "admin" });
    await recordEvent(tx, "household_set_up", { userId, address: client.address });
  });
}

/**
 * Creates a login, for the person the invitation names or a new one. Other open invitations for the
 * same person become void, or they would work again once this login is removed.
 */
export async function acceptInvitation(input: z.input<typeof acceptInput>, client: Client = UNKNOWN_CLIENT): Promise<void> {
  const { token, ...login } = acceptInput.parse(input);

  await db.transaction(async (tx) => {
    const personId = await invitedPerson(tx, token);
    const invited = personId ? await lockPerson(tx, eq(person.id, personId)) : undefined;
    const links = personId ? await lockLinks(tx, { personId }) : [];
    const { id, householdId } = await claimToken(tx, "invite", token);
    if (invited?.userId) throw new InvalidTokenError();
    const userId = await createUser(tx, login);
    if (invited) {
      // From now on, they decide themselves who sees their goals.
      await tx.update(person).set({ userId, name: login.name, goalsVisible: null }).where(eq(person.id, invited.id));
      await voidLinks(tx, links.filter((link) => link.id !== id));
    } else {
      await tx.insert(person).values({ householdId, userId, name: login.name });
    }
    await recordEvent(tx, "invitation_used", { userId, address: client.address });
  });
}

/**
 * Sets a new password and signs the user out everywhere. Two-factor login stays on. All other open
 * links that this account issued or could use are void.
 */
export async function resetPassword(input: z.input<typeof resetInput>, client: Client = UNKNOWN_CLIENT): Promise<void> {
  const { token, password } = resetInput.parse(input);
  await db.transaction(async (tx) => {
    const locked = await lockUser(tx, await resetLinkUser(tx, token));
    if (!locked) throw new InvalidTokenError();
    const links = await lockLinks(tx, { userId: locked.id });
    const claimed = await claimToken(tx, "reset", token);
    await setPassword(tx, locked, password);
    if (claimed.issuedBy !== locked.id) await noteReset(tx, locked.id, claimed);
    await voidLinks(tx, links.filter(({ id }) => id !== claimed.id));
    await endSessions(tx, locked.id);
    await recordEvent(tx, "password_reset", { userId: locked.id, ...client });
  });
}

type ResetLink = { issuedBy: string | null; createdAt: Date };

/** Whoever creates a link could also use it, so the owner of the login is told, see `getResetNotice`. */
async function noteReset(tx: Transaction, userId: string, { issuedBy, createdAt }: ResetLink): Promise<void> {
  const [issuer] = issuedBy
    ? await tx.select({ name: person.name }).from(person).where(eq(person.userId, issuedBy))
    : [];
  await tx
    .update(user)
    .set({ resetLinkBy: issuer?.name ?? null, resetLinkAt: createdAt })
    .where(eq(user.id, userId));
}

/** `createdBy` is null if the link came from the command on the server. */
export type ResetNotice = { createdBy: string | null; createdAt: Date };

/** Tells of a password that was set with somebody else's link, until the person has seen that. */
export async function getResetNotice(ctx: MemberCtx): Promise<ResetNotice | null> {
  const [found] = await db
    .select({ createdBy: user.resetLinkBy, createdAt: user.resetLinkAt })
    .from(user)
    .where(eq(user.id, ctx.userId));
  return found?.createdAt ? { createdBy: found.createdBy, createdAt: found.createdAt } : null;
}

export async function dismissResetNotice(ctx: MemberCtx): Promise<void> {
  await db.update(user).set({ resetLinkBy: null, resetLinkAt: null }).where(eq(user.id, ctx.userId));
}

/**
 * Changes the member's own password, signs out their other devices and voids the links they issued.
 * Reset links from others keep working: if someone made this change on a stolen device, they are how
 * the owner gets back in. Returns the cookie with which this browser stays known, see known-devices.ts.
 */
export async function changePassword(ctx: MemberCtx, input: { password: string }, devices?: string): Promise<string> {
  const password = passwordInput.parse(input.password);
  return whenConfirmed(ctx, async (tx, locked) => {
    const links = await lockLinks(tx, { userId: locked.id });
    const passwordHash = await setPassword(tx, locked, password);
    await voidLinks(tx, links.filter(({ issuedBy }) => issuedBy === locked.id));
    await endSessions(tx, ctx.userId, ctx.sessionId);
    await recordEvent(tx, "password_changed", { userId: ctx.userId });
    return rememberDevice(devices, { ...locked, passwordHash });
  });
}

/**
 * Also voids what may come from someone who knew the old password: logins that wait for a code, and an
 * authenticator app that was not confirmed yet. Their wrong codes, the notice and the mails about them are forgotten.
 * The callers void open links. Returns the new hash.
 */
async function setPassword(tx: Transaction, { id, email, totpEnabledAt }: LockedUser, password: string): Promise<string> {
  assertStrongPassword(password, email);
  const passwordHash = await hashPassword(password);
  await tx
    .update(user)
    .set({
      passwordHash,
      resetLinkBy: null,
      resetLinkAt: null,
      ...(totpEnabledAt ? NO_NEXT_APP : TWO_FACTOR_OFF),
    })
    .where(eq(user.id, id));
  await tx.delete(loginChallenge).where(eq(loginChallenge.userId, id));
  await forgetGuesses(tx, id);
  await forgetPasswordNotice(tx, id);
  await forgetPasswordMails(tx, id);
  return passwordHash;
}

async function createUser(tx: Transaction, { email, password }: { email: string; password: string }): Promise<string> {
  assertStrongPassword(password, email);
  const [created] = await tx
    .insert(user)
    .values({ email, passwordHash: await hashPassword(password) })
    .onConflictDoNothing({ target: user.email })
    .returning({ id: user.id });
  if (!created) throw new EmailTakenError();
  return created.id;
}
