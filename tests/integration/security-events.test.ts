import { TOTP, URI } from "otpauth";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createAdminResetLink, createInvitation, createResetLink } from "@/server/access-tokens";
import { acceptInvitation, completeSetup } from "@/server/accounts";
import { login, LoginFailedError } from "@/server/auth";
import { confirmIdentity } from "@/server/confirmation";
import type { MemberCtx } from "@/server/ctx";
import { endDevice, endOtherDevices } from "@/server/devices";
import { RateLimitedError } from "@/server/rate-limit";
import { listSecurityEvents } from "@/server/security-events";
import { confirmTwoFactor, getTwoFactor, renewRecoveryCodes, startTwoFactor } from "@/server/two-factor";
import {
  admin,
  breakInserts,
  countRows,
  emptyDatabase,
  eventTypes,
  from,
  PASSWORD,
  SETUP_TOKEN,
  setupAdmin,
  signIn,
  startDatabase,
  tokenOf,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  return () => void vi.useRealTimers();
});

const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
const fail = (email: string, address = "203.0.113.1") =>
  expect(login({ email, password: "wrong password" }, from(address))).rejects.toThrow(LoginFailedError);

async function adminAndMember() {
  const anna = await setupAdmin();
  const { url } = await createInvitation(anna, {});
  await acceptInvitation({ token: tokenOf(url), name: "Beat", email: "beat@example.ch", password: PASSWORD });
  // Events of the same moment have no order.
  pass(1000);
  return { anna, beat: await signIn("beat@example.ch") };
}

describe("what is recorded", () => {
  test("the setup, with its address", async () => {
    await completeSetup({ setupToken: SETUP_TOKEN, householdName: "Test", ...admin }, from("203.0.113.9"));
    pass(1000);
    expect((await listSecurityEvents(await signIn())).events).toMatchObject([
      { type: "login" },
      { type: "household_set_up", person: "Anna", address: "203.0.113.9" },
    ]);
  });

  test("who created a reset link", async () => {
    const { anna, beat } = await adminAndMember();
    pass(1000);
    await createResetLink(anna, beat.userId);
    expect((await listSecurityEvents(beat)).events[0]).toMatchObject({ type: "reset_link_created", person: "Beat", actor: "Anna" });
    pass(1000);
    await createAdminResetLink(admin.email);
    expect((await listSecurityEvents(anna)).events[0]).toMatchObject({ type: "reset_link_created", person: "Anna", actor: null });
  });

  test("the address from which an old refresh token came", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    const thief = new Browser("203.0.113.66");
    thief.jar.set("refresh_token", browser.jar.get("refresh_token")!);
    browser.loseAccessToken();
    await browser.request();
    pass(31_000);
    await thief.request("/", { headers: { "x-forwarded-for": thief.address } });
    expect((await listSecurityEvents(await signIn())).events.find(({ type }) => type === "refresh_reused")).toMatchObject({
      person: "Anna",
      address: "203.0.113.66",
    });
  });

  test("ended devices, but only if there was one to end", async () => {
    const other = await setupAdmin();
    const ctx = await signIn();
    await endDevice(ctx, crypto.randomUUID());
    expect(await eventTypes()).not.toContain("device_ended");
    await endDevice(ctx, other.sessionId);
    await endOtherDevices(ctx);
    expect(await eventTypes()).toContain("device_ended");
    expect(await eventTypes()).not.toContain("other_devices_ended");
    await signIn();
    for (let n = 1; n <= 3; n++) await endOtherDevices(ctx);
    expect((await eventTypes()).filter((type) => type === "other_devices_ended")).toHaveLength(1);
  });

  test("twenty failed logins an hour from one address, and an account's own on top", async () => {
    await setupAdmin();
    for (let n = 1; n <= 25; n++) await fail(`x${n}@example.ch`);
    const failed = async () => (await eventTypes()).filter((type) => type === "login_failed").length;
    expect(await failed()).toBe(20);
    await fail("x26@example.ch", "203.0.113.2");
    expect(await failed()).toBe(21);
    // Noise does not hide attempts on a real account.
    await fail(admin.email);
    expect(await failed()).toBe(22);
    pass(60 * 60 * 1000 + 1000);
    await fail("x27@example.ch");
    expect(await failed()).toBe(23);
  });
});

describe("when an event cannot be recorded", () => {
  test("nothing has changed, so nobody misses codes or a link", async () => {
    const { anna, beat } = await adminAndMember();
    const { uri } = await startTwoFactor(anna);
    const { url } = await createInvitation(anna, {});
    const links = await countRows("access_token");
    const code = (URI.parse(uri) as TOTP).generate();
    const repair = await breakInserts("security_event");
    try {
      await expect(confirmTwoFactor(anna, { code })).rejects.toThrow();
      await expect(createInvitation(anna, {})).rejects.toThrow();
      await expect(createResetLink(anna, beat.userId)).rejects.toThrow();
      await expect(createAdminResetLink(admin.email)).rejects.toThrow();
      await expect(acceptInvitation({ token: tokenOf(url), ...admin, email: "c@example.ch" })).rejects.toThrow();
    } finally {
      await repair();
    }
    expect(await getTwoFactor(anna)).toMatchObject({ isOn: false });
    expect(await countRows("access_token")).toBe(links);
    expect(await countRows("user")).toBe(2);
    const { recoveryCodes } = await confirmTwoFactor(anna, { code });

    const again = await breakInserts("security_event");
    await expect(renewRecoveryCodes(anna)).rejects.toThrow();
    await again();
    pass(1000);
    await confirmIdentity(anna, { password: PASSWORD, code: recoveryCodes[0]! });
  });
});

describe("how much is shown", () => {
  const all = async (ctx: MemberCtx) => {
    const events = [];
    for (let page = 1; ; page++) {
      const { events: shown, hasMore } = await listSecurityEvents(ctx, page);
      events.push(...shown);
      if (!hasMore) return events;
    }
  };

  test("repeated failures of one day are one entry with their number, last time and addresses", async () => {
    vi.setSystemTime("2026-03-02T08:00:00Z");
    const { anna, beat } = await adminAndMember();
    for (let n = 0; n < 36; n++) {
      pass(1000);
      await fail("beat@example.ch", `203.0.113.${1 + (n % 4)}`);
    }
    const last = new Date();
    const failed = (await all(anna)).filter(({ type }) => type === "login_failed");
    expect(failed).toEqual([
      { id: expect.any(String), type: "login_failed", at: last, count: 36, address: "203.0.113.4", otherAddresses: 3, person: "Beat", actor: null },
    ]);
    expect((await all(beat)).map(({ type }) => type)).toEqual(["login_failed", "login", "invitation_used"]);

    vi.setSystemTime("2026-03-02T23:30:00Z"); // The next day in Zurich.
    await fail("beat@example.ch");
    expect((await all(beat)).filter(({ type }) => type === "login_failed").map(({ count }) => count)).toEqual([1, 36]);
  });

  test("every other event of the last 90 days can be reached, page by page", async () => {
    const anna = await setupAdmin();
    for (let n = 0; n < 35; n++) {
      pass(1000);
      await createInvitation(anna, {});
    }
    const first = await listSecurityEvents(anna);
    expect(first.events).toHaveLength(30);
    expect(first.hasMore).toBe(true);
    const events = await all(anna);
    expect(events).toHaveLength(37);
    expect(new Set(events.map(({ id }) => id)).size).toBe(37);
    expect(events.map(({ type }) => type)).toContain("household_set_up");
    expect(events.every(({ count }) => count === 1)).toBe(true);
    expect(await listSecurityEvents(anna, 99)).toEqual({ events: [], hasMore: false });
  });

  test("a reached login limit names the account it concerns", async () => {
    const { anna } = await adminAndMember();
    for (let n = 1; n <= 10; n++) await fail("beat@example.ch");
    await expect(login({ email: "beat@example.ch", password: PASSWORD }, from("203.0.113.1"))).rejects.toThrow(RateLimitedError);
    expect((await all(anna)).find(({ type }) => type === "limit_reached")).toMatchObject({
      person: "Beat",
      address: "203.0.113.1",
    });
  });
});

describe("who sees what", () => {
  test("administrators see the household, members only themselves, newest first", async () => {
    const { anna, beat } = await adminAndMember();
    const { events: seenByAnna } = await listSecurityEvents(anna);
    expect(new Set(seenByAnna.map(({ person }) => person))).toEqual(new Set(["Anna", "Beat"]));
    const times = seenByAnna.map(({ at }) => at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));

    const { events: seenByBeat } = await listSecurityEvents(beat);
    expect(seenByBeat.map(({ type }) => type).sort()).toEqual(["invitation_used", "login"]);
    expect(seenByBeat.every(({ person }) => person === "Beat")).toBe(true);
  });

  test("another household sees nothing", async () => {
    const { anna } = await adminAndMember();
    expect(await listSecurityEvents({ ...anna, householdId: crypto.randomUUID() })).toEqual({ events: [], hasMore: false });
  });
});
