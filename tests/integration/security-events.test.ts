import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createAdminResetLink, createInvitation, createResetLink } from "@/server/access-tokens";
import { acceptInvitation, completeSetup } from "@/server/accounts";
import { login, LoginFailedError } from "@/server/auth";
import { endDevice, endOtherDevices } from "@/server/devices";
import { listSecurityEvents } from "@/server/security-events";
import {
  admin,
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
  return { anna, beat: await signIn("beat@example.ch") };
}

describe("what is recorded", () => {
  test("the setup, with its address", async () => {
    await completeSetup({ setupToken: SETUP_TOKEN, householdName: "Test", ...admin }, from("203.0.113.9"));
    pass(1000);
    expect(await listSecurityEvents(await signIn())).toMatchObject([
      { type: "login" },
      { type: "household_set_up", person: "Anna", address: "203.0.113.9" },
    ]);
  });

  test("who created a reset link", async () => {
    const { anna, beat } = await adminAndMember();
    pass(1000);
    await createResetLink(anna, beat.userId);
    expect((await listSecurityEvents(beat))[0]).toMatchObject({ type: "reset_link_created", person: "Beat", actor: "Anna" });
    pass(1000);
    await createAdminResetLink(admin.email);
    expect((await listSecurityEvents(anna))[0]).toMatchObject({ type: "reset_link_created", person: "Anna", actor: null });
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
    expect((await listSecurityEvents(await signIn())).find(({ type }) => type === "refresh_reused")).toMatchObject({
      person: "Anna",
      address: "203.0.113.66",
    });
  });

  test("ended devices, but only if there was one to end", async () => {
    const other = await setupAdmin();
    const ctx = await signIn();
    await endDevice(ctx, crypto.randomUUID());
    await endOtherDevices({ ...ctx, sessionId: other.sessionId });
    const events = await eventTypes();
    expect(events).not.toContain("device_ended");
    expect(events.at(-1)).toBe("other_devices_ended");
    await endDevice(ctx, other.sessionId);
    expect(await eventTypes()).toContain("device_ended");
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

describe("who sees what", () => {
  test("administrators see the household, members only themselves, newest first", async () => {
    const { anna, beat } = await adminAndMember();
    const seenByAnna = await listSecurityEvents(anna);
    expect(new Set(seenByAnna.map(({ person }) => person))).toEqual(new Set(["Anna", "Beat"]));
    const times = seenByAnna.map(({ at }) => at.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));

    const seenByBeat = await listSecurityEvents(beat);
    expect(seenByBeat.map(({ type }) => type).sort()).toEqual(["invitation_used", "login"]);
    expect(seenByBeat.every(({ person }) => person === "Beat")).toBe(true);
  });

  test("another household sees nothing", async () => {
    const { anna } = await adminAndMember();
    expect(await listSecurityEvents({ ...anna, householdId: crypto.randomUUID() })).toEqual([]);
  });
});
