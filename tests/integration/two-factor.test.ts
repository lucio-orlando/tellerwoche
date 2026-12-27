import { type SQL, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { codeAction, loginAction } from "@/app/(public)/login/actions";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { createAdminResetLink, createInvitation, createResetLink } from "@/server/access-tokens";
import { changePassword, resetPassword } from "@/server/accounts";
import { ChallengeEndedError, completeLogin, login, LoginFailedError } from "@/server/auth";
import { ConfirmationFailedError, ConfirmationRequiredError, confirmIdentity } from "@/server/confirmation";
import type { MemberCtx } from "@/server/ctx";
import { ForbiddenError, InvalidCodeError } from "@/server/errors";
import * as passwords from "@/server/password";
import { RateLimitedError } from "@/server/rate-limit";
import {
  confirmTwoFactor,
  disableTwoFactor,
  renewRecoveryCodes,
  startTwoFactor,
  TwoFactorStateError,
} from "@/server/two-factor";
import {
  admin,
  codeFor,
  countRows,
  emptyDatabase,
  eventTypes,
  formOf,
  from,
  LOCK_USERS,
  NEW_PASSWORD,
  PASSWORD,
  redirectTo,
  setup,
  setupAdmin,
  signIn,
  startDatabase,
  tokenOf,
  whileLocked,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));
// Real functions, but a test can step in between.
vi.mock("@/server/password", { spy: true });

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(async () => {
  vi.useRealTimers();
  await database.stop();
});

const STEP = 30 * 1000;
const MINUTE = 60 * 1000;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  await emptyDatabase();
  // The start of a step, so that no test crosses into the next one by accident.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Math.ceil(Date.now() / STEP) * STEP);
});

let uri: string;
const code = () => codeFor(uri);
const wrongCode = () => String((Number(code()) + 500_000) % 1_000_000).padStart(6, "0");

/** Sets up an administrator with two-factor login, and moves on to a fresh code. */
async function setupWithTwoFactor(browser = new Browser()) {
  const ctx = await setupAdmin(browser);
  uri = (await startTwoFactor(ctx)).uri;
  const { recoveryCodes } = await confirmTwoFactor(ctx, { code: code() });
  pass(STEP);
  return { ctx, recoveryCodes };
}

async function challenge(address = "203.0.113.200") {
  const result = await login({ email: admin.email, password: PASSWORD }, from(address));
  if (!("challenge" in result)) throw new Error("Expected a challenge");
  return result.challenge;
}

const complete = async (typed: string, address?: string) =>
  completeLogin({ challenge: await challenge(address), code: typed }, from(address ?? "203.0.113.200"));

describe("turning it on", () => {
  test("needs a first code, and ends the other sessions", async () => {
    const phone = new Browser();
    await setupAdmin(phone);
    const laptop = new Browser();
    const ctx = await signIn(admin.email, PASSWORD, laptop);
    const started = await startTwoFactor(ctx);
    uri = started.uri;
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain(started.secret);
    // Not on yet: logging in still works without a code.
    await signIn();

    await expect(confirmTwoFactor(ctx, { code: wrongCode() })).rejects.toThrow(InvalidCodeError);
    const { recoveryCodes } = await confirmTwoFactor(ctx, { code: ` ${code().slice(0, 3)} ${code().slice(3)} ` });
    expect(new Set(recoveryCodes).size).toBe(10);
    expect(recoveryCodes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(await laptop.member()).toEqual(ctx);
    await expect(phone.member()).rejects.toEqual(redirectTo("/login"));

    // As from a tab that was opened before. It must not replace the phone without a word.
    await expect(startTwoFactor(ctx)).rejects.toThrow(TwoFactorStateError);
    await expect(confirmTwoFactor(ctx, { code: code() })).rejects.toThrow(TwoFactorStateError);
  });

  test("codes that were not checked do not count as wrong ones", async () => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    pass(5 * MINUTE + 1000);
    for (let n = 1; n <= 10; n++) {
      await expect(confirmTwoFactor(ctx, { code: code() })).rejects.toThrow(ConfirmationRequiredError);
    }
    await confirmIdentity(ctx, { password: PASSWORD });
    for (let n = 1; n <= 9; n++) {
      await expect(confirmTwoFactor(ctx, { code: wrongCode() })).rejects.toThrow(InvalidCodeError);
    }
    await confirmTwoFactor(ctx, { code: code() });
  });

  test("ten wrong codes are the limit there as well", async () => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    for (let n = 1; n <= 10; n++) {
      await expect(confirmTwoFactor(ctx, { code: wrongCode() })).rejects.toThrow(InvalidCodeError);
    }
    await expect(confirmTwoFactor(ctx, { code: code() })).rejects.toThrow(RateLimitedError);
  });

  test("a started setup is void after 15 minutes", async () => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    pass(15 * MINUTE + 1000);
    await confirmIdentity(ctx, { password: PASSWORD });
    await expect(confirmTwoFactor(ctx, { code: code() })).rejects.toThrow(TwoFactorStateError);

    uri = (await startTwoFactor(ctx)).uri;
    pass(14 * MINUTE);
    await confirmIdentity(ctx, { password: PASSWORD });
    await confirmTwoFactor(ctx, { code: code() });
  });

  test("neither the secret nor the recovery codes are stored in clear", async () => {
    const { recoveryCodes } = await setupWithTwoFactor();
    const [row] = await db.execute<{ row: string }>(sql`select u::text as row from "user" u`);
    for (const secret of [new URL(uri).searchParams.get("secret")!, ...recoveryCodes]) {
      expect(row!.row).not.toContain(secret);
    }
  });
});

describe("login with a second factor", () => {
  test("asks for the code before it opens a session", async () => {
    await setupWithTwoFactor();
    await db.execute(sql`delete from session`);
    const browser = new Browser();
    const form = formOf({ email: admin.email, password: PASSWORD });
    expect(await browser.run(() => loginAction({}, form))).toEqual({ step: "code" });
    expect([...browser.jar.keys()]).toEqual(["login_challenge"]);
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
    // The pending step is of no use as a session.
    const pending = browser.jar.get("login_challenge")!;
    for (const name of ["access_token", "refresh_token"]) {
      const thief = new Browser();
      thief.jar.set(name, pending);
      await thief.request();
      await expect(thief.member()).rejects.toEqual(redirectTo("/login"));
    }

    const enter = (typed: string) => browser.run(() => codeAction({ step: "code" }, formOf({ code: typed })));
    expect(await enter(wrongCode())).toEqual({ step: "code", error: "invalidCode" });
    expect(await countRows("session")).toBe(0);
    await expect(enter(code())).rejects.toEqual(redirectTo("/"));
    expect((await browser.member()).role).toBe("admin");
    expect([...browser.jar.keys()].sort()).toEqual(["access_token", "known_device", "refresh_token"]);
  });

  test("a code works once, also for simultaneous logins", async () => {
    await setupWithTwoFactor();
    const challenges = [await challenge(), await challenge()];
    const results = await Promise.allSettled(
      challenges.map((token) => completeLogin({ challenge: token, code: code() }, from("203.0.113.1"))),
    );
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(complete(code())).rejects.toThrow(InvalidCodeError);
    // An older code is not accepted either, although it is still within the tolerance.
    const older = code();
    pass(STEP);
    await complete(code());
    await expect(complete(older)).rejects.toThrow(InvalidCodeError);
  });

  test("a recovery code works once, however it is typed", async () => {
    const { recoveryCodes } = await setupWithTwoFactor();
    const token = await challenge();
    const other = await challenge();
    const typed = ` ${recoveryCodes[0]!.toUpperCase().replace("-", " ")} `;
    const results = await Promise.allSettled([
      completeLogin({ challenge: token, code: typed }, from("203.0.113.1")),
      completeLogin({ challenge: other, code: typed }, from("203.0.113.1")),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(complete(typed)).rejects.toThrow(InvalidCodeError);
    await complete(recoveryCodes[1]!);
    expect((await db.select().from(user))[0]!.recoveryCodes).toHaveLength(8);
    expect(await eventTypes()).toContain("recovery_code_used");
  });

  test("the pending step allows 5 wrong codes", async () => {
    await setupWithTwoFactor();
    const token = await challenge();
    const guesses = await Promise.allSettled(
      Array.from({ length: 8 }, () => completeLogin({ challenge: token, code: wrongCode() }, from("203.0.113.1"))),
    );
    const reasons = guesses.map((guess) => (guess as PromiseRejectedResult).reason);
    expect(reasons.filter((reason) => reason instanceof InvalidCodeError)).toHaveLength(5);
    expect(reasons.filter((reason) => reason instanceof ChallengeEndedError)).toHaveLength(3);
    await expect(completeLogin({ challenge: token, code: code() }, from("203.0.113.1"))).rejects.toThrow(
      ChallengeEndedError,
    );
  });

  test("the pending step lasts 5 minutes and works once", async () => {
    await setupWithTwoFactor();
    const late = await challenge();
    pass(5 * MINUTE + 1000);
    await expect(completeLogin({ challenge: late, code: code() }, from("203.0.113.1"))).rejects.toThrow(
      ChallengeEndedError,
    );
    const token = await challenge();
    await completeLogin({ challenge: token, code: code() }, from("203.0.113.1"));
    pass(STEP);
    await expect(completeLogin({ challenge: token, code: code() }, from("203.0.113.1"))).rejects.toThrow(
      ChallengeEndedError,
    );
  });

  test("new challenges do not allow endless guessing", async () => {
    await setupWithTwoFactor();
    for (let n = 1; n <= 10; n++) {
      await expect(complete(wrongCode(), `203.0.113.${n}`)).rejects.toThrow(InvalidCodeError);
    }
    await expect(complete(code(), "203.0.113.50")).rejects.toThrow(RateLimitedError);
    pass(15 * MINUTE + 1000);
    await complete(code(), "203.0.113.50");
  });
});

describe("a new phone", () => {
  test("replaces the old one with its first code, and not before", async () => {
    const browser = new Browser();
    const { ctx, recoveryCodes } = await setupWithTwoFactor(browser);
    const other = new Browser();
    other.signIn(await complete(code()));
    pass(STEP);
    const old = uri;
    const next = (await startTwoFactor(ctx, { isNewPhone: true })).uri;
    expect(next).not.toBe(old);
    // Nothing has changed yet, whatever becomes of the new phone.
    await expect(complete(codeFor(next))).rejects.toThrow(InvalidCodeError);
    await complete(codeFor(old));
    await expect(confirmTwoFactor(ctx, { code: codeFor(old) })).rejects.toThrow(InvalidCodeError);
    expect((await other.member()).userId).toBe(ctx.userId);

    const moved = await confirmTwoFactor(ctx, { code: codeFor(next) });
    pass(STEP);
    await expect(complete(codeFor(old))).rejects.toThrow(InvalidCodeError);
    await expect(complete(recoveryCodes[0]!)).rejects.toThrow(InvalidCodeError);
    await complete(codeFor(next));
    await complete(moved.recoveryCodes[0]!);
    // Whoever has the old phone may be signed in on it.
    expect((await browser.member()).userId).toBe(ctx.userId);
    await expect(other.member()).rejects.toEqual(redirectTo("/login"));
    expect((await eventTypes()).filter((type) => type.startsWith("two_factor"))).toEqual(["two_factor_enabled", "two_factor_moved"]);
  });

  test("its first code does not work a second time for a login", async () => {
    const { ctx } = await setupWithTwoFactor();
    uri = (await startTwoFactor(ctx, { isNewPhone: true })).uri;
    await confirmTwoFactor(ctx, { code: code() });
    await expect(complete(code())).rejects.toThrow(InvalidCodeError);
  });

  test("a started one is void after a new password, and the old one stays", async () => {
    const { ctx } = await setupWithTwoFactor();
    const next = (await startTwoFactor(ctx, { isNewPhone: true })).uri;
    await changePassword(ctx, { password: NEW_PASSWORD });
    await expect(confirmTwoFactor(ctx, { code: codeFor(next) })).rejects.toThrow(TwoFactorStateError);
    expect(await login({ email: admin.email, password: NEW_PASSWORD }, from("203.0.113.1"))).toHaveProperty("challenge");
    expect((await db.select().from(user))[0]).toMatchObject({ totpNextSecret: null, totpStartedAt: null });
  });
});

describe("a password change", () => {
  test("ends a login that waits for its code, and leaves two-factor login on", async () => {
    await setupWithTwoFactor();
    const token = await challenge();
    await resetPassword({ token: tokenOf((await createAdminResetLink(admin.email)).url), password: NEW_PASSWORD });
    await expect(completeLogin({ challenge: token, code: code() }, from("203.0.113.1"))).rejects.toThrow(
      ChallengeEndedError,
    );
    expect(await countRows("session")).toBe(0);
    expect(await login({ email: admin.email, password: NEW_PASSWORD }, from("203.0.113.1"))).toHaveProperty("challenge");
  });

  test("refuses the second step if it finishes between the password check and that step", async () => {
    await setupWithTwoFactor();
    const token = tokenOf((await createAdminResetLink(admin.email)).url);
    const { verifyPassword } = passwords;
    vi.spyOn(passwords, "verifyPassword").mockImplementationOnce(async (...args) => {
      const matches = await verifyPassword(...args);
      expect(matches).toBe(true);
      await resetPassword({ token, password: NEW_PASSWORD });
      return matches;
    });
    await expect(challenge()).rejects.toThrow(LoginFailedError);
    expect(await countRows("login_challenge")).toBe(0);
  });

  test("voids a two-factor setup that was started but not confirmed", async () => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    await changePassword(ctx, { password: NEW_PASSWORD });
    await expect(confirmTwoFactor(ctx, { code: code() })).rejects.toThrow(TwoFactorStateError);
  });

  test("also by the person, while another login waits for its code", async () => {
    const { ctx } = await setupWithTwoFactor();
    const token = await challenge();
    await changePassword(ctx, { password: NEW_PASSWORD });
    await expect(completeLogin({ challenge: token, code: code() }, from("203.0.113.1"))).rejects.toThrow(
      ChallengeEndedError,
    );
  });

  test("the server command turns two-factor login off only when asked", async () => {
    const browser = new Browser();
    await setupWithTwoFactor(browser);
    await createAdminResetLink(admin.email);
    expect((await browser.member()).role).toBe("admin");
    await challenge();
    await createAdminResetLink(admin.email, { disableTwoFactor: true });
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
    await signIn();
    // Not the same as turning it off oneself, so that the activity can say so.
    expect(await eventTypes()).toContain("two_factor_disabled_on_server");
  });
});

describe("fresh confirmation", () => {
  const guarded: [string, (ctx: MemberCtx) => Promise<unknown>][] = [
    ["createInvitation", (ctx) => createInvitation(ctx, {})],
    ["createResetLink", (ctx) => createResetLink(ctx, ctx.userId)],
    ["changePassword", (ctx) => changePassword(ctx, { password: NEW_PASSWORD })],
    ["startTwoFactor", (ctx) => startTwoFactor(ctx)],
    ["confirmTwoFactor", (ctx) => confirmTwoFactor(ctx, { code: code() })],
    ["disableTwoFactor", (ctx) => disableTwoFactor(ctx)],
    ["renewRecoveryCodes", (ctx) => renewRecoveryCodes(ctx)],
  ];

  test.each(guarded)("%s needs one from the last 5 minutes", async (_name, action) => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    pass(5 * MINUTE + 1000);
    await expect(action(ctx)).rejects.toThrow(ConfirmationRequiredError);
  });

  /** Lets `change` finish while the action waits for its user's lock, and returns how the action ended. */
  async function overtaken(action: () => Promise<unknown>, change: SQL) {
    let ended: Promise<unknown> | undefined;
    await whileLocked(LOCK_USERS, async (waiting, tx) => {
      ended = action().then(
        () => "went through",
        (error: unknown) => error,
      );
      await waiting(1);
      await tx.execute(change);
    });
    return ended;
  }

  test.each(guarded)("%s is refused if a password reset ends the session first", async (_name, action) => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    // A reset holds this lock while it runs, and ends the sessions before it lets go.
    expect(await overtaken(() => action(ctx), sql`delete from session`)).toBeInstanceOf(ConfirmationRequiredError);
  });

  test.each(guarded)("%s is refused if the person is removed first", async (_name, action) => {
    const ctx = await setupAdmin();
    uri = (await startTwoFactor(ctx)).uri;
    expect(await overtaken(() => action(ctx), sql`delete from person`)).toBeInstanceOf(ForbiddenError);
  });

  test.each(guarded.slice(0, 2))("%s is refused if the administrator is demoted first", async (_name, action) => {
    const ctx = await setupAdmin();
    expect(await overtaken(() => action(ctx), sql`update person set role = 'member'`)).toBeInstanceOf(ForbiddenError);
  });

  test("needs the password, and lasts 5 minutes in this session only", async () => {
    await setup();
    const ctx = await signIn();
    const elsewhere = await signIn();
    pass(5 * MINUTE + 1000);
    await expect(confirmIdentity(ctx, { password: "wrong password" })).rejects.toThrow(ConfirmationFailedError);
    await expect(createInvitation(ctx, {})).rejects.toThrow(ConfirmationRequiredError);
    await confirmIdentity(ctx, { password: PASSWORD });
    await createInvitation(ctx, {});
    await expect(createInvitation(elsewhere, {})).rejects.toThrow(ConfirmationRequiredError);
    pass(5 * MINUTE + 1000);
    await expect(createInvitation(ctx, {})).rejects.toThrow(ConfirmationRequiredError);
  });

  test("needs a code as well when two-factor login is on", async () => {
    const { ctx } = await setupWithTwoFactor();
    pass(5 * MINUTE);
    await expect(confirmIdentity(ctx, { password: PASSWORD })).rejects.toThrow(ConfirmationFailedError);
    await expect(confirmIdentity(ctx, { password: PASSWORD, code: wrongCode() })).rejects.toThrow(
      ConfirmationFailedError,
    );
    await expect(disableTwoFactor(ctx)).rejects.toThrow(ConfirmationRequiredError);
    await confirmIdentity(ctx, { password: PASSWORD, code: code() });
    await disableTwoFactor(ctx);
    await signIn();
  });

  test("guessing is limited", async () => {
    const ctx = await setupAdmin();
    for (let n = 1; n <= 10; n++) {
      await expect(confirmIdentity(ctx, { password: "wrong password" })).rejects.toThrow(ConfirmationFailedError);
    }
    await expect(confirmIdentity(ctx, { password: PASSWORD })).rejects.toThrow(RateLimitedError);
  });
});

test("turning it off ends the other sessions and voids all codes", async () => {
  const { ctx } = await setupWithTwoFactor();
  const other = new Browser();
  await other.signIn(await complete(code()));
  await disableTwoFactor(ctx);
  await expect(other.member()).rejects.toEqual(redirectTo("/login"));
  const [row] = await db.select().from(user);
  expect(row).toMatchObject({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] });
});

test("renewed recovery codes replace the old ones", async () => {
  const { ctx, recoveryCodes } = await setupWithTwoFactor();
  const renewed = await renewRecoveryCodes(ctx);
  await expect(complete(recoveryCodes[0]!)).rejects.toThrow(InvalidCodeError);
  await complete(renewed.recoveryCodes[0]!);
});

describe("replacing AUTH_SECRET", () => {
  /** Loads the app anew with other secrets, as a restart would. */
  async function restart(secret: string, previous: string) {
    vi.resetModules();
    vi.stubEnv("AUTH_SECRET", secret);
    vi.stubEnv("AUTH_SECRET_PREVIOUS", previous);
    const auth = await import("@/server/auth");
    return async (typed: string) => {
      const result = await auth.login({ email: admin.email, password: PASSWORD }, from("203.0.113.1"));
      if (!("challenge" in result)) throw new Error("Expected a challenge");
      return auth.completeLogin({ challenge: result.challenge, code: typed }, from("203.0.113.1"));
    };
  }
  const [first, second, third] = ["a", "b", "c"].map((letter) => letter.repeat(32)) as [string, string, string];

  test("keeps sessions, authenticator apps and recovery codes working", async () => {
    const browser = new Browser();
    const { recoveryCodes } = await setupWithTwoFactor(browser);
    const accessToken = browser.jar.get("access_token")!;

    const refreshToken = browser.jar.get("refresh_token")!;

    let signInWith = await restart(second, first);
    const renewed = await (await import("@/server/session")).refreshSession(refreshToken);
    expect(await (await import("@/server/session")).verifyAccessToken(accessToken)).not.toBeNull();
    await signInWith(recoveryCodes[0]!);
    await signInWith(code());
    pass(STEP);

    // The app's secret moved to the new key at that login, so the first key is not needed any more.
    signInWith = await restart(third, second);
    // Neither is it for a refresh token that was renewed since.
    expect(await (await import("@/server/session")).refreshSession(renewed!.refresh!.token)).not.toBeNull();
    expect(await (await import("@/server/session")).verifyAccessToken(accessToken)).toBeNull();
    await signInWith(code());
    await expect(signInWith(recoveryCodes[1]!)).rejects.toThrow("Invalid code");
  });

  test("without the previous secret, codes fail and the log says why", async () => {
    vi.stubEnv("AUTH_SECRET", first);
    vi.stubEnv("AUTH_SECRET_PREVIOUS", "");
    await setupWithTwoFactor();
    const signInWith = await restart(second, "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(signInWith(code())).rejects.toThrow("Invalid code");
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("AUTH_SECRET_PREVIOUS"));
    log.mockRestore();
  });
});
