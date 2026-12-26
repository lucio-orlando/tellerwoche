import { sql } from "drizzle-orm";
import { SignJWT, UnsecuredJWT } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { person } from "@/db/schema/people";
import { messages } from "@/messages";
import { endDevice, endOtherDevices, listDevices } from "@/server/devices";
import { keysFor } from "@/server/keys";
import { endPresentedSession, refreshSession, verifyAccessToken } from "@/server/session";
import {
  admin,
  countRows,
  emptyDatabase,
  eventTypes,
  PASSWORD,
  redirectTo,
  setup,
  setupAdmin,
  signIn,
  startDatabase,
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
});
afterEach(() => {
  vi.useRealTimers();
});

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
const refreshToken = (browser: Browser) => browser.jar.get("refresh_token")!;

describe("access token", () => {
  test("only names user and session, and lasts 15 minutes", async () => {
    const browser = new Browser();
    const ctx = await setupAdmin(browser);
    const token = browser.jar.get("access_token")!;
    const claims = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString());
    expect(Object.keys(claims).sort()).toEqual(["aud", "exp", "iat", "iss", "sid", "sub"]);
    expect(claims.exp - claims.iat).toBe(15 * 60);
    expect(await verifyAccessToken(token)).toEqual({ userId: ctx.userId, sessionId: ctx.sessionId });
    pass(15 * MINUTE + SECOND);
    expect(await verifyAccessToken(token)).toBeNull();
  });

  test("forged tokens are refused", async () => {
    const { userId, sessionId } = await setupAdmin();
    const [key] = keysFor("access-token");
    const sign = (signingKey: Uint8Array, { alg = "HS256", iss = "tellerwoche", aud = "tellerwoche-app" } = {}) =>
      new SignJWT({ sid: sessionId })
        .setProtectedHeader({ alg })
        .setSubject(userId)
        .setIssuer(iss)
        .setAudience(aud)
        .setExpirationTime(Math.floor(Date.now() / 1000) + 60)
        .sign(signingKey);
    expect(await verifyAccessToken(await sign(key))).toEqual({ userId, sessionId });
    const forged = [
      await sign(Buffer.alloc(32, 1)),
      await sign(keysFor("totp-secret")[0]),
      await sign(key, { alg: "HS512" }),
      await sign(key, { iss: "other" }),
      await sign(key, { aud: "other" }),
      await new SignJWT({ sid: sessionId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId).sign(key),
      new UnsecuredJWT({ sid: sessionId, sub: userId }).setExpirationTime("1h").encode(),
      "nonsense",
    ];
    for (const token of forged) expect(await verifyAccessToken(token)).toBeNull();
  });

  test("role, household and removal come from the database at once", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    await db.update(person).set({ role: "member" });
    expect((await browser.member()).role).toBe("member");
    await db.delete(person);
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
  });
});

describe("renewal", () => {
  test("happens in the proxy, for the same request and the next ones", async () => {
    const browser = new Browser();
    const ctx = await setupAdmin(browser);
    expect((await browser.request()).set).toEqual([]);

    const before = refreshToken(browser);
    browser.loseAccessToken();
    const { set, forwarded, response } = await browser.request();
    expect(set.sort()).toEqual(["access_token", "refresh_token"]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await verifyAccessToken(forwarded.get("access_token")!.value)).toMatchObject({ sessionId: ctx.sessionId });
    expect(refreshToken(browser)).not.toBe(before);
    expect(await browser.member()).toEqual(ctx);
  });

  test("also replaces a token that is about to expire", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    pass(15 * MINUTE - 5 * SECOND);
    expect((await browser.request()).set).toContain("access_token");
  });

  test("ten simultaneous refreshes rotate once and keep the session", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    const token = refreshToken(browser);
    const results = await Promise.all(Array.from({ length: 10 }, () => refreshSession(token)));
    expect(results.every((tokens) => tokens?.access)).toBe(true);
    expect(results.filter((tokens) => tokens?.refresh)).toHaveLength(1);
    const next = results.find((tokens) => tokens?.refresh)!.refresh!.token;
    expect((await refreshSession(next))?.refresh).toBeDefined();
  });

  test("a replaced token gives access for 30 seconds, and ends the session after that", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    const old = refreshToken(browser);
    browser.loseAccessToken();
    await browser.request();

    pass(30 * SECOND);
    expect(await refreshSession(old)).toEqual({ access: expect.any(String) });
    expect((await browser.member()).role).toBe("admin");
    pass(SECOND);
    expect(await refreshSession(old)).toBeNull();
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
    expect(await refreshSession(refreshToken(browser))).toBeNull();
    expect(await eventTypes()).toEqual(["household_set_up", "login", "refresh_reused"]);
  });

  test("every older token ends the session, not only the last one", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    const oldest = refreshToken(browser);
    for (let n = 0; n < 2; n++) {
      browser.loseAccessToken();
      await browser.request();
    }
    expect(await refreshSession(oldest)).toBeNull();
    expect(await countRows("session")).toBe(0);
    expect(await eventTypes()).toEqual(["household_set_up", "login", "refresh_reused"]);
  });

  test("an invented token is ignored without asking the database", async () => {
    const browser = new Browser();
    const { sessionId } = await setupAdmin(browser);
    const [, verifier, mac] = refreshToken(browser).split(":");
    const invented = [
      "",
      "x",
      sessionId,
      `${sessionId}:short`,
      `${sessionId}:${"x".repeat(43)}`,
      `${sessionId}:${"x".repeat(43)}:${"x".repeat(43)}`,
      `${sessionId}:${"x".repeat(43)}:${mac}`,
      `${crypto.randomUUID()}:${verifier}:${mac}`,
    ];
    await db.execute(sql`alter table session rename to session_gone`);
    try {
      for (const token of invented) {
        expect(await refreshSession(token)).toBeNull();
        await endPresentedSession(token);
      }
    } finally {
      await db.execute(sql`alter table session_gone rename to session`);
    }
    expect((await browser.member()).sessionId).toBe(sessionId);
    expect(await eventTypes()).toEqual(["household_set_up", "login"]);
  });

  test("dead cookies are removed", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    await db.execute(sql`delete from session`);
    browser.loseAccessToken();
    const { forwarded } = await browser.request();
    expect([...browser.jar.keys()]).toEqual(["known_device"]);
    expect(forwarded.get("refresh_token")?.value).toBe("");
  });

  test("dead cookies stay while a form is sent, as Next.js would draw the login over it", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    await db.execute(sql`delete from session`);
    browser.loseAccessToken();
    const headers = { origin: "http://localhost:3000", "next-action": "1" };
    expect((await browser.request("/", { method: "POST", headers })).set).toEqual([]);
    // Only a form can be lost. Everybody else could send the header for nothing.
    expect((await browser.request("/", { headers })).set).toContain("refresh_token");
  });

  test("login pages neither renew nor remove anything", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    browser.loseAccessToken();
    for (const path of ["/login", "/setup", "/einladung/token", "/passwort/token"]) {
      expect((await browser.request(path, { method: "POST", headers: { origin: "http://localhost:3000" } })).set).toEqual([]);
    }
  });

  test("a session ends after 30 days without use", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    pass(30 * DAY - MINUTE);
    browser.loseAccessToken();
    await browser.request();
    expect((await browser.member()).role).toBe("admin");
    pass(30 * DAY + MINUTE);
    browser.loseAccessToken();
    await browser.request();
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
  });

  test("a session ends after 90 days even with use", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    for (let day = 0; day < 89; day++) {
      pass(DAY);
      browser.loseAccessToken();
      await browser.request();
    }
    pass(DAY - 5 * MINUTE);
    browser.loseAccessToken();
    await browser.request();
    expect((await browser.member()).role).toBe("admin");
    pass(6 * MINUTE);
    // The last access token would still be valid, but does not outlive the session.
    expect(await verifyAccessToken(browser.jar.get("access_token")!)).not.toBeNull();
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
    browser.loseAccessToken();
    await browser.request();
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
  });

  test("a failing database is reported without the token", async () => {
    const browser = new Browser();
    await setupAdmin(browser);
    const verifier = refreshToken(browser).split(":")[1]!;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await db.execute(sql`alter table session rename to session_gone`);
    const failure = await browser.member().catch((error: Error) => error);
    browser.loseAccessToken();
    const { response } = await browser.request();
    await db.execute(sql`alter table session_gone rename to session`);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe(messages["de-CH"].errors.unavailable);
    // Nothing was lost: the next request works again.
    await browser.request();
    expect((await browser.member()).role).toBe("admin");
    expect(String(failure)).toMatch(/relation "session" does not exist/);
    expect(JSON.stringify(log.mock.calls)).not.toContain(verifier);
    log.mockRestore();
  });
});

describe("foreign websites", () => {
  test.each([
    [{ origin: "https://evil.example" }, 403],
    [{ origin: "http://localhost:4000" }, 403],
    [{ origin: "null" }, 403],
    [{ "sec-fetch-site": "cross-site" }, 403],
    [{ "sec-fetch-site": "same-site" }, 403],
    [{ "sec-fetch-site": "same-origin" }, 200],
    [{ origin: "http://localhost:3000", "sec-fetch-site": "same-origin" }, 200],
    [{}, 200],
  ])("a change with %j is answered with %i", async (headers, status) => {
    for (const path of ["/", "/login", "/api/anything"]) {
      expect((await new Browser().request(path, { method: "POST", headers })).response.status).toBe(status);
    }
  });

  test("links from other websites still work", async () => {
    const { response } = await new Browser().request("/", { headers: { "sec-fetch-site": "cross-site" } });
    expect(response.status).toBe(200);
  });
});

describe("devices", () => {
  test("a person sees and ends their own sessions", async () => {
    await setup();
    const phone = new Browser(undefined, "Phone");
    const laptop = new Browser(undefined, "Laptop");
    const tablet = new Browser(undefined, "Tablet");
    const onPhone = await signIn(admin.email, PASSWORD, phone);
    pass(MINUTE);
    const onLaptop = await signIn(admin.email, PASSWORD, laptop);
    pass(MINUTE);
    await signIn(admin.email, PASSWORD, tablet);

    const devices = await listDevices(onLaptop);
    expect(devices.map(({ current }) => current)).toEqual([false, true, false]);
    expect(Object.keys(devices[0]!).sort()).toEqual(["current", "id", "lastSeenAt", "signedInAt", "userAgent"]);

    await endDevice(onLaptop, onPhone.sessionId);
    await expect(phone.member()).rejects.toEqual(redirectTo("/login"));
    expect(await listDevices(onLaptop)).toHaveLength(2);
    await endOtherDevices(onLaptop);
    await expect(tablet.member()).rejects.toEqual(redirectTo("/login"));
    expect(await laptop.member()).toEqual(onLaptop);
  });

  test("nobody can end another person's session", async () => {
    const browser = new Browser();
    const ctx = await setupAdmin(browser);
    await endDevice({ ...ctx, userId: crypto.randomUUID() }, ctx.sessionId);
    expect(await browser.member()).toEqual(ctx);
  });
});
