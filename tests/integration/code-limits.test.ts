import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { codeAction, loginAction } from "@/app/(public)/login/actions";
import { createAdminResetLink } from "@/server/access-tokens";
import { changePassword, resetPassword } from "@/server/accounts";
import { confirmIdentity } from "@/server/confirmation";
import type { MemberCtx } from "@/server/ctx";
import { RateLimitedError } from "@/server/rate-limit";
import { confirmTwoFactor, disableTwoFactor, startTwoFactor } from "@/server/two-factor";
import {
  admin, codeFor, emptyDatabase, formOf, NEW_PASSWORD, PASSWORD, redirectTo, setupAdmin, startDatabase, tokenOf,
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

  test("on a known device have limits of their own, which are the same", async () => {
    const known = () => owner;
    expect(tally(await guess(10, known))).toEqual({ invalidCode: 10 });
    pass(15 * MINUTE + 1000);
    // They did not count for the others.
    expect(tally(await guess(9))).toEqual({ invalidCode: 9 });
    for (let round = 2; round <= 3; round++) {
      expect(tally(await guess(10, known))).toEqual({ invalidCode: 10 });
      pass(15 * MINUTE + 1000);
    }
    await enter(owner);
    expect(await enterCode(owner, code())).toBe("tooManyCodes");
    expect(await signInElsewhere()).toBe("in");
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
