import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { codeAction, loginAction } from "@/app/(public)/login/actions";
import { db } from "@/db/client";
import { createAdminResetLink } from "@/server/access-tokens";
import { changePassword, resetPassword } from "@/server/accounts";
import { confirmIdentity } from "@/server/confirmation";
import type { MemberCtx } from "@/server/ctx";
import { dismissPasswordNotice, getPasswordNotice } from "@/server/password-notice";
import { RateLimitedError } from "@/server/rate-limit";
import { confirmTwoFactor, disableTwoFactor, startTwoFactor } from "@/server/two-factor";
import {
  admin, codeFor, emptyDatabase, formOf, LOCK_USERS, NEW_PASSWORD, PASSWORD, redirectTo, setupAdmin, startDatabase, tokenOf, whileLocked,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());

const STEP = 30 * 1000;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

let uri: string;
const code = () => codeFor(uri);
const wrongCode = () => String((Number(code()) + 500_000) % 1_000_000).padStart(6, "0");
/** Signed in with two-factor login, in a browser that is known since. */
let owner: Browser;
let ctx: MemberCtx;
let recoveryCodes: string[];

beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Math.ceil(Date.now() / STEP) * STEP);
  owner = new Browser();
  ctx = await setupAdmin(owner);
  uri = (await startTwoFactor(ctx)).uri;
  ({ recoveryCodes } = await confirmTwoFactor(ctx, { code: code() }));
  pass(STEP);
  await enter(owner);
  expect(await enterCode(owner, code())).toBe("in");
  ctx = await owner.member();
  pass(STEP);
});
afterEach(() => {
  vi.useRealTimers();
});

async function enter(browser: Browser, password = PASSWORD) {
  const state = await browser.run(() => loginAction({}, formOf({ email: admin.email, password })));
  expect(state).toEqual({ step: "code" });
}

async function enterCode(browser: Browser, typed: string): Promise<string> {
  try {
    return (await browser.run(() => codeAction({ step: "code" }, formOf({ code: typed })))).error!;
  } catch (error) {
    expect(error).toEqual(redirectTo("/"));
    return "in";
  }
}

let addresses = 0;
/** Somebody who knows the password, from a new address each time. */
const stranger = () => new Browser(`198.51.100.${(addresses = (addresses % 250) + 1)}`);

/** Types codes one after the other, with a new login after every five. Answers with the outcomes. */
async function guess(count: number, browserOf: () => Browser = stranger, typed = wrongCode): Promise<string[]> {
  const outcomes: string[] = [];
  let browser: Browser;
  for (let n = 0; n < count; n++) {
    if (n % 5 === 0) await enter((browser = browserOf()));
    outcomes.push(await enterCode(browser!, typed()));
  }
  return outcomes;
}

const tally = (outcomes: string[]) => Object.fromEntries([...new Set(outcomes)].map((one) => [one, outcomes.filter((other) => other === one).length]));

/** Thirty wrong codes, as fast as the limit for 15 minutes lets them through. */
async function useUpTheDay(browserOf?: () => Browser) {
  for (let round = 1; round <= 3; round++) {
    expect(tally(await guess(10, browserOf))).toEqual({ invalidCode: 10 });
    pass(15 * MINUTE + 1000);
  }
}

/** With the right code, from a browser that is not known. */
async function signInElsewhere(password = PASSWORD) {
  const browser = stranger();
  await enter(browser, password);
  return enterCode(browser, code());
}

describe("wrong codes", () => {
  test("are limited to 30 in 24 hours over all addresses", async () => {
    await useUpTheDay();
    expect(await signInElsewhere()).toBe("tooManyCodes");
    pass(23 * HOUR);
    expect(await signInElsewhere()).toBe("tooManyCodes");
    // The first ten are a day old now.
    pass(20 * MINUTE);
    expect(await signInElsewhere()).toBe("in");
  });

  test("ask for a shorter wait after ten in 15 minutes", async () => {
    await guess(10);
    expect(await signInElsewhere()).toBe("tooManyAttempts");
    pass(15 * MINUTE + 1000);
    expect(await signInElsewhere()).toBe("in");
  });

  test("cannot slip past the limit of the day at the same time", async () => {
    for (let round = 1; round <= 2; round++) {
      await guess(10);
      pass(15 * MINUTE + 1000);
    }
    await guess(5);
    pass(15 * MINUTE + 1000);
    const browsers = [stranger(), stranger(), stranger(), stranger()];
    for (const browser of browsers) await enter(browser);
    const outcomes = await Promise.all(browsers.flatMap((browser) => Array.from({ length: 5 }, () => enterCode(browser, wrongCode()))));
    expect(tally(outcomes)).toEqual({ invalidCode: 5, tooManyCodes: 15 });
  });

  test("count the same if they look like recovery codes, and refuse a right one as well", async () => {
    await useUpTheDay();
    expect(tally(await guess(1, stranger, () => recoveryCodes[0]!))).toEqual({ tooManyCodes: 1 });
    pass(24 * HOUR);
    expect(tally(await guess(10, stranger, () => "aaaaa-bbbbb"))).toEqual({ invalidCode: 10 });
    expect(tally(await guess(1, stranger, () => recoveryCodes[0]!))).toEqual({ tooManyAttempts: 1 });
  });

  test("of a stranger who knows the password do not keep a known device out", async () => {
    await useUpTheDay();
    await guess(10);
    await enter(owner);
    expect(await enterCode(owner, code())).toBe("in");
  });

  test("on a known device have limits of their own, which are the same, and then those of all others", async () => {
    const known = () => owner;
    expect(tally(await guess(10, known))).toEqual({ invalidCode: 10 });
    pass(15 * MINUTE + 1000);
    // They did not count for the others.
    expect(tally(await guess(9))).toEqual({ invalidCode: 9 });
    for (let round = 2; round <= 3; round++) {
      expect(tally(await guess(10, known))).toEqual({ invalidCode: 10 });
      pass(15 * MINUTE + 1000);
    }
    // Nine of ten are used up here, and thirty of its own.
    expect(tally(await guess(2, known))).toEqual({ invalidCode: 2 });
    expect(await signInElsewhere()).toBe("in");
    pass(STEP);
    await enter(owner);
    expect(await enterCode(owner, code())).toBe("in");
  });

  test("of somebody with a copied cookie do not keep the owner out", async () => {
    const thief = new Browser("198.51.100.251");
    thief.jar.set("known_device", owner.jar.get("known_device")!);
    expect(tally(await guess(11, () => thief))).toEqual({ invalidCode: 11 });
    await enter(owner);
    expect(await enterCode(owner, code())).toBe("in");
  });

  test("ask for the shorter of two waits", async () => {
    await useUpTheDay();
    await guess(10, () => owner);
    await enter(owner);
    // Its own tries come back first.
    expect(await enterCode(owner, code())).toBe("tooManyAttempts");
    pass(15 * MINUTE + 1000);
    await enter(owner);
    expect(await enterCode(owner, code())).toBe("in");
  });

  test.each([
    ["changed", () => changePassword(ctx, { password: NEW_PASSWORD })],
    [
      "reset",
      async () => resetPassword({ token: tokenOf((await createAdminResetLink(admin.email)).url), password: NEW_PASSWORD }),
    ],
  ])("count anew once the password was %s", async (_how, setNew) => {
    await useUpTheDay();
    await confirmIdentity(ctx, { password: PASSWORD, code: code() });
    pass(STEP);
    await setNew();
    expect(await signInElsewhere(NEW_PASSWORD)).toBe("in");
  });

  test("of a stranger do not keep the owner from setting it up again", async () => {
    await useUpTheDay();
    await confirmIdentity(ctx, { password: PASSWORD, code: code() });
    await disableTwoFactor(ctx);
    uri = (await startTwoFactor(ctx)).uri;
    await confirmTwoFactor(ctx, { code: code() });
  });
});

describe("wrong confirmations", () => {
  const confirm = (typed: string) => confirmIdentity(ctx, { password: PASSWORD, code: typed });

  test("are limited to 30 in 24 hours as well, as they also take codes", async () => {
    for (let round = 1; round <= 3; round++) {
      for (let n = 1; n <= 10; n++) await expect(confirm(wrongCode())).rejects.toThrow("Wrong password or code");
      pass(15 * MINUTE + 1000);
    }
    await expect(confirm(code())).rejects.toThrow(RateLimitedError);
    // A new sign-in counts as a confirmation.
    await enter(owner);
    expect(await enterCode(owner, code())).toBe("in");
    await changePassword(await owner.member(), { password: NEW_PASSWORD });
  });
});

describe("the notice that somebody seems to know the password", () => {
  test("appears with the tenth wrong code in 15 minutes, not before, and not for wrong passwords", async () => {
    const guesser = stranger();
    for (let n = 1; n <= 9; n++) await guesser.run(() => loginAction({}, formOf({ email: admin.email, password: "wrong password" })));
    await guess(9);
    expect(await getPasswordNotice(ctx)).toBe(false);
    await guess(1);
    expect(await getPasswordNotice(ctx)).toBe(true);
    pass(80 * 24 * HOUR);
    expect(await getPasswordNotice(ctx)).toBe(true);
  });

  test("appears with the tenth in a day, for whoever stays below ten in 15 minutes", async () => {
    for (const count of [5, 4]) {
      expect(tally(await guess(count))).toEqual({ invalidCode: count });
      pass(HOUR);
    }
    expect(await getPasswordNotice(ctx)).toBe(false);
    await guess(1);
    expect(await getPasswordNotice(ctx)).toBe(true);
  });

  test("follows the count that was used, once a known device has used up its own", async () => {
    await guess(19, () => owner);
    expect(await getPasswordNotice(ctx)).toBe(false);
    await guess(1, () => owner);
    expect(await getPasswordNotice(ctx)).toBe(true);
  });

  test("does not appear for mistakes of one's own", async () => {
    const elsewhere = stranger();
    await enter(elsewhere);
    for (let n = 1; n <= 4; n++) await enterCode(elsewhere, wrongCode());
    expect(await enterCode(elsewhere, code())).toBe("in");
    // On a known device, even ten are more likely a clock that is wrong.
    await guess(10, () => owner);
    expect(await getPasswordNotice(ctx)).toBe(false);
    pass(15 * MINUTE + 1000);
    await guess(10, () => owner);
    pass(15 * MINUTE + 1000);
    // Thirty are not.
    await guess(10, () => owner);
    expect(await getPasswordNotice(ctx)).toBe(true);
  });

  test("goes when it is put away, and comes back if it goes on", async () => {
    await guess(10);
    await dismissPasswordNotice(ctx);
    expect(await getPasswordNotice(ctx)).toBe(false);
    // Refused, so it says nothing new.
    await guess(1);
    expect(await getPasswordNotice(ctx)).toBe(false);
    pass(15 * MINUTE + 1000);
    await guess(1);
    expect(await getPasswordNotice(ctx)).toBe(true);
  });

  test("goes with a new password", async () => {
    await guess(10);
    await changePassword(ctx, { password: NEW_PASSWORD });
    expect(await getPasswordNotice(ctx)).toBe(false);
  });

  test("goes with a reset, but not with turning two-factor login off, which makes it worse", async () => {
    await guess(10);
    await disableTwoFactor(ctx);
    expect(await getPasswordNotice(ctx)).toBe(true);
    await resetPassword({ token: tokenOf((await createAdminResetLink(admin.email)).url), password: NEW_PASSWORD });
    expect(await getPasswordNotice(ctx)).toBe(false);
  });

  test("does not come from a guess that a new password has overtaken", async () => {
    await guess(9);
    const guesser = stranger();
    await enter(guesser);
    let last: Promise<string>;
    // As a change of the password does it: it holds the lock, and voids the login that waits for its code.
    await whileLocked(LOCK_USERS, async (waiting, tx) => {
      last = enterCode(guesser, "aaaaa-bbbbb");
      await waiting(1);
      await tx.execute(sql`delete from login_challenge`);
    });
    expect(await last!).toBe("invalidCode");
    expect(await getPasswordNotice(ctx)).toBe(false);
  });

  test("is only for the login it is about", async () => {
    await guess(10);
    expect(await getPasswordNotice({ ...ctx, userId: crypto.randomUUID() })).toBe(false);
    await dismissPasswordNotice({ ...ctx, userId: crypto.randomUUID() });
    expect(await getPasswordNotice(ctx)).toBe(true);
  });
});
