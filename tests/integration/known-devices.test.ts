import { hash } from "@node-rs/argon2";
import { like, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { signOutAction } from "@/app/(app)/actions";
import { changePasswordAction } from "@/app/(app)/einstellungen/passwort/actions";
import { confirmTwoFactorAction, disableTwoFactorAction } from "@/app/(app)/einstellungen/zwei-faktor/actions";
import { codeAction, loginAction } from "@/app/(public)/login/actions";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { rateLimit } from "@/db/schema/security";
import type { FormAction, FormState } from "@/forms/form-state";
import { createAdminResetLink, createInvitation } from "@/server/access-tokens";
import { acceptInvitation, changePassword, resetPassword } from "@/server/accounts";
import { removeLogin } from "@/server/logins";
import { listSecurityEvents } from "@/server/security-events";
import { confirmTwoFactor, startTwoFactor } from "@/server/two-factor";
import {
  admin, codeFor, emptyDatabase, formOf, NEW_PASSWORD, PASSWORD, redirectTo, setup, startDatabase, tokenOf,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: () => {} }));

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());

const STEP = 30 * 1000;
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Math.ceil(Date.now() / STEP) * STEP);
});
afterEach(() => {
  vi.useRealTimers();
});

const COOKIE = "known_device";
const guest = { name: "Beat", email: "beat@example.ch", password: PASSWORD };

/** Sends the form of the login. Answers with the error, "code" if that is asked for next, or "in". */
async function enter(browser: Browser, password = PASSWORD, email = admin.email): Promise<string> {
  return outcomeOf(() => browser.run(() => loginAction({}, formOf({ email, password }))));
}
const enterCode = (browser: Browser, code: string) =>
  outcomeOf(() => browser.run(() => codeAction({ step: "code" }, formOf({ code }))));

async function outcomeOf(send: () => Promise<{ error?: string; step?: string }>): Promise<string> {
  try {
    const { error, step } = await send();
    return error ?? step!;
  } catch (error) {
    expect(error).toEqual(redirectTo("/"));
    return "in";
  }
}

/** Sends a form of the settings, whose page was made for whoever is signed in. */
async function act<S extends FormState>(browser: Browser, action: FormAction<S>, fields: Record<string, string>): Promise<S> {
  const { personId } = await browser.member();
  return browser.run(() => action({} as S, formOf({ person: personId, ...fields })));
}

/** The same outcome so many times. */
async function repeatedly(count: number, attempt: () => Promise<string>, outcome: string) {
  for (let n = 1; n <= count; n++) expect(await attempt(), `attempt ${n}`).toBe(outcome);
}

const tally = (outcomes: string[]) => Object.fromEntries([...new Set(outcomes)].map((one) => [one, outcomes.filter((other) => other === one).length]));

/** Another browser at another address, with nothing but the cookies that say which devices are known. */
function copyOf(browser: Browser, address = "198.51.100.66"): Browser {
  const copy = new Browser(address);
  if (browser.jar.has(COOKIE)) copy.jar.set(COOKIE, browser.jar.get(COOKIE)!);
  return copy;
}

/** As after a hundred wrong passwords from all over the world. */
const fillLimitOf = (email = admin.email) => db.execute(sql`
  insert into rate_limit (key, attempts, expires_at)
  select 'login:' || encode(sha256(${email}::bytea), 'hex'), array_agg(${new Date().toISOString()}::timestamptz), ${new Date(Date.now() + DAY).toISOString()}::timestamptz
  from generate_series(1, 100)
  on conflict (key) do update set attempts = excluded.attempts, expires_at = excluded.expires_at`);

/** Whether this browser gets in although the limit of the email is reached. */
async function isKnown(browser: Browser, { password = PASSWORD, email = admin.email } = {}): Promise<boolean> {
  await fillLimitOf(email);
  const outcome = await enter(browser, password, email);
  expect(["in", "code", "tooManyAttempts"]).toContain(outcome);
  return outcome !== "tooManyAttempts";
}

/** Anna's browser after a sign-in. */
async function annasBrowser() {
  await setup();
  const browser = new Browser();
  expect(await enter(browser)).toBe("in");
  return browser;
}

let uri: string;
/** Turns two-factor login on in a browser that is signed in, and moves on to a fresh code. */
async function turnOnTwoFactor(browser: Browser) {
  const ctx = await browser.member();
  uri = (await startTwoFactor(ctx)).uri;
  const { recoveryCodes } = await confirmTwoFactor(ctx, { code: codeFor(uri) });
  pass(STEP);
  return recoveryCodes;
}

describe("a stranger with nothing but the email", () => {
  test("cannot keep anybody away from a browser that has signed in before", async () => {
    const owner = await annasBrowser();
    await owner.run(signOutAction).catch(() => {});
    for (let address = 1; address <= 10; address++) {
      const stranger = new Browser(`198.51.100.${address}`);
      await repeatedly(10, () => enter(stranger, "wrong password"), "loginFailed");
    }
    expect(await enter(new Browser("203.0.113.9"))).toBe("tooManyAttempts");
    expect(await enter(owner)).toBe("in");
  });

  test("is not helped by sharing the address with it", async () => {
    const owner = await annasBrowser();
    const neighbour = new Browser(owner.address);
    await repeatedly(10, () => enter(neighbour, "wrong password"), "loginFailed");
    expect(await enter(neighbour)).toBe("tooManyAttempts");
    expect(await enter(owner)).toBe("in");
  });
});

describe("a known device", () => {
  test("has ten tries in 15 minutes that count nowhere else, and then those of any other browser", async () => {
    const owner = await annasBrowser();
    await repeatedly(10, () => enter(owner, "wrong password"), "loginFailed");
    const other = new Browser(owner.address);
    await repeatedly(9, () => enter(other, "wrong password"), "loginFailed");
    // Both share the last one.
    expect(await enter(owner, "wrong password")).toBe("loginFailed");
    expect(await enter(other)).toBe("tooManyAttempts");
    expect(await enter(owner)).toBe("tooManyAttempts");
    pass(15 * MINUTE + 1000);
    expect(await enter(owner)).toBe("in");
  });

  test("gets no more with many requests at once, nor with copies", async () => {
    const owner = await annasBrowser();
    const copies = [owner, copyOf(owner, owner.address), copyOf(owner, owner.address)];
    const outcomes = await Promise.all(Array.from({ length: 21 }, (_, n) => enter(copies[n % 3]!, "wrong password")));
    outcomes.push(...(await Promise.all(Array.from({ length: 12 }, (_, n) => enter(copies[n % 3]!, "wrong password")))));
    // Ten of its own, and the ten that anybody has at this address.
    expect(tally(outcomes)).toEqual({ loginFailed: 20, tooManyAttempts: 13 });
  });

  test("still gets in if a copy uses up its tries, and the activity shows that once", async () => {
    const owner = await annasBrowser();
    const ctx = await owner.member();
    const thief = copyOf(owner);
    await repeatedly(20, () => enter(thief, "wrong password"), "loginFailed");
    const blocked = async () => (await listSecurityEvents(ctx)).events.filter(({ type }) => type === "limit_reached");
    expect(await blocked()).toMatchObject([{ person: "Anna", address: thief.address }]);
    expect(await enter(owner)).toBe("in");
  });

  test("gets an attempt back where it was counted", async () => {
    const owner = await annasBrowser();
    await repeatedly(10, () => enter(owner, "wrong password"), "loginFailed");
    expect(await enter(owner)).toBe("in");
    const rows = await db.select().from(rateLimit).where(like(rateLimit.key, "login:%"));
    const counted = rows.map(({ key, attempts }) => [key.startsWith("login:device:"), attempts.length]).filter(([, count]) => count);
    expect(counted).toEqual([[true, 10]]);
  });

  test("starts anew after a sign-in, so that an old copy cannot use up its tries", async () => {
    const owner = await annasBrowser();
    const thief = copyOf(owner);
    expect(await enter(owner)).toBe("in");
    await repeatedly(20, () => enter(thief, "wrong password"), "loginFailed");
    expect(await enter(thief)).toBe("tooManyAttempts");
    expect(await isKnown(owner)).toBe(true);
  });

  test("stays known after signing out, and for a year", async () => {
    const owner = await annasBrowser();
    await owner.run(signOutAction).catch(() => {});
    expect([...owner.jar.keys()]).toEqual([COOKIE]);
    pass(364 * DAY);
    const copy = copyOf(owner);
    expect(await isKnown(owner)).toBe(true);
    pass(2 * DAY);
    // The browser forgets it by itself. A copy would not.
    expect(await isKnown(copy)).toBe(false);
    expect(await isKnown(owner)).toBe(true);
  });

  test("lets nobody in, and says nothing about the person", async () => {
    const owner = await annasBrowser();
    const { userId, personId } = await owner.member();
    const value = owner.jar.get(COOKIE)!;
    expect(value).toMatch(/^[\w-]+$/);
    const texts = [value, Buffer.from(value, "base64url").toString("latin1")];
    for (const secret of [userId, personId, admin.email, admin.name]) {
      for (const text of texts) expect(text).not.toContain(secret);
    }
    const thief = copyOf(owner);
    for (const name of [COOKIE, "access_token", "refresh_token", "login_challenge"]) thief.jar.set(name, value);
    await expect(thief.member()).rejects.toEqual(redirectTo("/login"));
    await thief.request();
    await expect(thief.member()).rejects.toEqual(redirectTo("/login"));
    expect(await enter(copyOf(owner), "wrong password")).toBe("loginFailed");
  });

  test("is one also after its password was moved to a stronger hash", async () => {
    await setup();
    await db.update(user).set({ passwordHash: await hash(PASSWORD, { memoryCost: 19456, timeCost: 2 }) });
    const owner = new Browser();
    expect(await enter(owner)).toBe("in");
    expect(await isKnown(owner)).toBe(true);
  });

  test("still needs the second factor", async () => {
    const owner = await annasBrowser();
    await turnOnTwoFactor(owner);
    expect(await enter(owner)).toBe("code");
    // Knowing the password is not a complete sign-in.
    const half = new Browser("198.51.100.7");
    expect(await enter(half)).toBe("code");
    expect(half.jar.has(COOKIE)).toBe(false);
    expect(await enterCode(owner, codeFor(uri))).toBe("in");
    await owner.run(signOutAction).catch(() => {});
    expect(await enter(owner)).toBe("code");
    await expect(owner.member()).rejects.toEqual(redirectTo("/login"));
    expect(await isKnown(owner)).toBe(true);
  });
});

describe("a cookie that proves nothing", () => {
  test("invented or changed", async () => {
    const owner = await annasBrowser();
    const value = owner.jar.get(COOKIE)!;
    const flipped = (at: number) => `${value.slice(0, at)}${value[at] === "A" ? "B" : "A"}${value.slice(at + 1)}`;
    const others = [
      "", "x", ".", "....", "a".repeat(82), "A".repeat(20_000), `${value.slice(0, 40)}.${value.slice(40)}`, value.slice(1),
      value.slice(0, -4), flipped(3), flipped(30), flipped(value.length - 8), `${value}%00`, `"${value}"`,
    ];
    for (const other of others) {
      const forger = new Browser();
      forger.jar.set(COOKIE, other);
      expect(await isKnown(forger), other.slice(0, 100)).toBe(false);
    }
    expect(await isKnown(owner)).toBe(true);
  });

  test("of another login", async () => {
    const owner = await annasBrowser();
    await acceptInvitation({ token: tokenOf((await createInvitation(await owner.member(), {})).url), ...guest });
    const beat = new Browser("198.51.100.5");
    expect(await enter(beat, PASSWORD, guest.email)).toBe("in");
    expect(await isKnown(copyOf(beat))).toBe(false);
    expect(await isKnown(copyOf(beat), guest)).toBe(true);
  });

  test("from before a new password, and from before a reset", async () => {
    const owner = await annasBrowser();
    const old = copyOf(owner);
    await changePassword(await owner.member(), { password: NEW_PASSWORD });
    expect(await isKnown(old, { password: NEW_PASSWORD })).toBe(false);
    await db.execute(sql`truncate rate_limit`);
    expect(await enter(owner, NEW_PASSWORD)).toBe("in");
    const newer = copyOf(owner);
    await resetPassword({ token: tokenOf((await createAdminResetLink(admin.email)).url), password: "third sentence here" });
    expect(await isKnown(newer, { password: "third sentence here" })).toBe(false);
  });

  test("even if the new password is the old one", async () => {
    const owner = await annasBrowser();
    const old = copyOf(owner);
    await changePassword(await owner.member(), { password: PASSWORD });
    expect(await isKnown(old)).toBe(false);
  });

  // Or somebody with the password could collect any number of them beforehand, each with codes of its own to guess.
  test("from before two-factor login was turned on", async () => {
    const owner = await annasBrowser();
    const thief = new Browser("198.51.100.66");
    expect(await enter(thief)).toBe("in");
    await turnOnTwoFactor(owner);
    expect(await isKnown(copyOf(thief))).toBe(false);
  });

  test("of somebody who was removed and invited again", async () => {
    const owner = await annasBrowser();
    const ctx = await owner.member();
    const invite = async () =>
      acceptInvitation({ token: tokenOf((await createInvitation(ctx, {})).url), ...guest });
    await invite();
    const beat = new Browser("198.51.100.5");
    expect(await enter(beat, PASSWORD, guest.email)).toBe("in");
    const { userId } = await beat.member();
    await removeLogin(ctx, userId);
    expect(await enter(copyOf(beat), PASSWORD, guest.email)).toBe("loginFailed");
    await invite();
    expect(await isKnown(copyOf(beat), guest)).toBe(false);
  });
});

describe("a browser in which the login changes", () => {
  test("is known at once after a new password, and all others are not", async () => {
    const owner = await annasBrowser();
    const old = copyOf(owner);
    expect(await act(owner, changePasswordAction, { password: NEW_PASSWORD })).toEqual({ success: "passwordChanged" });
    expect(await isKnown(copyOf(owner), { password: NEW_PASSWORD })).toBe(true);
    expect(await isKnown(old, { password: NEW_PASSWORD })).toBe(false);
  });

  test("is known at once after two-factor login was turned on, and off again", async () => {
    const owner = await annasBrowser();
    uri = (await startTwoFactor(await owner.member())).uri;
    const wrong = await act(owner, confirmTwoFactorAction, { code: "aaaaa" });
    expect(wrong.error).toBe("invalidCode");
    const old = copyOf(owner);
    const { recoveryCodes, ...rest } = await act(owner, confirmTwoFactorAction, { code: codeFor(uri) });
    expect(recoveryCodes).toHaveLength(10);
    // The proof is only in the cookie, which no script can read.
    expect(rest).toEqual({});
    expect(await isKnown(copyOf(owner))).toBe(true);
    expect(await isKnown(old)).toBe(false);
    await expect(act(owner, disableTwoFactorAction, {})).rejects.toEqual(redirectTo("/einstellungen\\?done=twoFactorOff"));
    expect(await isKnown(copyOf(owner))).toBe(true);
  });

  test("stays known to others who use it", async () => {
    const owner = await annasBrowser();
    await acceptInvitation({ token: tokenOf((await createInvitation(await owner.member(), {})).url), ...guest });
    expect(await enter(owner, PASSWORD, guest.email)).toBe("in");
    await act(owner, changePasswordAction, { password: NEW_PASSWORD });
    expect(await isKnown(copyOf(owner))).toBe(true);
    expect(await isKnown(copyOf(owner), { ...guest, password: NEW_PASSWORD })).toBe(true);
  });
});

describe("two people who share a browser", () => {
  async function sharedTablet() {
    const tablet = await annasBrowser();
    await acceptInvitation({ token: tokenOf((await createInvitation(await tablet.member(), {})).url), ...guest });
    expect(await enter(tablet, PASSWORD, guest.email)).toBe("in");
    return tablet;
  }

  test("are both known there, each with tries of their own", async () => {
    const tablet = await sharedTablet();
    await repeatedly(10, () => enter(tablet, "wrong password"), "loginFailed");
    expect(await isKnown(tablet)).toBe(false);
    expect(await isKnown(tablet, guest)).toBe(true);
    pass(15 * MINUTE + 1000);
    expect(await isKnown(tablet)).toBe(true);
    expect(await isKnown(tablet, guest)).toBe(true);
  });

  test("do not make the cookie grow without end", async () => {
    const tablet = await sharedTablet();
    for (let n = 1; n <= 12; n++) {
      const password = `another sentence ${n}`;
      await db.execute(sql`truncate rate_limit`);
      expect(await enter(tablet, n === 1 ? PASSWORD : `another sentence ${n - 1}`)).toBe("in");
      await changePassword(await tablet.member(), { password });
    }
    expect(tablet.jar.get(COOKIE)!.length).toBeLessThan(1000);
  });
});

describe("replacing AUTH_SECRET", () => {
  /** Loads the app anew with other secrets, as a restart would. */
  async function restart(secret: string, previous: string) {
    vi.resetModules();
    vi.stubEnv("AUTH_SECRET", secret);
    vi.stubEnv("AUTH_SECRET_PREVIOUS", previous);
    const { loginAction: action } = await import("@/app/(public)/login/actions");
    return async (browser: Browser) => {
      await fillLimitOf();
      return outcomeOf(() => browser.run(() => action({}, formOf({ email: admin.email, password: PASSWORD }))));
    };
  }

  test("a device stays known as long as the previous one counts, and moves to the new one with a sign-in", async () => {
    const [first, second, third] = ["a", "b", "c"].map((letter) => letter.repeat(32)) as [string, string, string];
    const owner = await annasBrowser();
    const [staying, away] = [copyOf(owner), copyOf(owner)];
    expect(await (await restart(second, first))(staying)).toBe("in");
    const signInWith = await restart(third, second);
    expect(await signInWith(staying)).toBe("in");
    expect(await signInWith(away)).toBe("tooManyAttempts");
    // After a break-in, nothing from before counts.
    expect(await (await restart(first.toUpperCase(), ""))(staying)).toBe("tooManyAttempts");
    vi.stubEnv("AUTH_SECRET", first);
    vi.stubEnv("AUTH_SECRET_PREVIOUS", "");
  });
});

describe("what a stranger learns", () => {
  test("the answers are the same for a known device, an unknown one and an email that nobody has", async () => {
    const owner = await annasBrowser();
    const invented = new Browser("198.51.100.8");
    invented.jar.set(COOKIE, "a".repeat(82));
    for (const [browser, email] of [
      [owner, admin.email], [new Browser("198.51.100.9"), admin.email], [invented, "nobody@example.ch"], [copyOf(owner), "nobody@example.ch"],
    ] as const) {
      const before = new Map(browser.jar);
      // Only whoever has a genuine cookie gets more, and thus learns nothing new.
      await repeatedly(browser === owner ? 20 : 10, () => enter(browser, "wrong password", email), "loginFailed");
      expect(await enter(browser, "wrong password", email)).toBe("tooManyAttempts");
      // No cookie tells a difference either.
      expect(browser.jar).toEqual(before);
    }
  });
});

describe("IPv6", () => {
  test("one line cannot use its 65536 networks against an email", async () => {
    await setup();
    const outcomes: string[] = [];
    for (let network = 1; network <= 40; network++) {
      outcomes.push(await enter(new Browser(`2001:db8:1:${network.toString(16)}::1`), "wrong password"));
    }
    expect(tally(outcomes)).toEqual({ loginFailed: 20, tooManyAttempts: 20 });
    // Another line is not affected, nor another person on the same one.
    expect(await enter(new Browser("2001:db8:2:1::1"), "wrong password")).toBe("loginFailed");
    expect(await enter(new Browser("2001:db8:1:1::1"), "wrong password", "other@example.ch")).toBe("loginFailed");
    expect(await enter(new Browser("2001:db8:1:1::1"))).toBe("tooManyAttempts");
  });

  test("nor against many", async () => {
    const outcomes: string[] = [];
    for (let n = 1; n <= 70; n++) {
      outcomes.push(await enter(new Browser(`2001:db8:1:${n.toString(16)}::1`), "wrong password", `x${n}@example.ch`));
    }
    expect(tally(outcomes)).toEqual({ loginFailed: 60, tooManyAttempts: 10 });
  });
});
