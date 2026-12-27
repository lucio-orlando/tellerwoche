import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { signOutAction } from "@/app/(app)/actions";
import { confirmTwoFactorAction, startTwoFactorAction } from "@/app/(app)/einstellungen/zwei-faktor/actions";
import { loginAction } from "@/app/(public)/login/actions";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { confirmIdentityAction } from "@/forms/confirmation-action";
import { setLocaleAction } from "@/i18n/actions";
import { createAdminResetLink } from "@/server/access-tokens";
import { resetPassword } from "@/server/accounts";
import { login } from "@/server/auth";
import { cookieName } from "@/server/cookies";
import { currentLogin, currentMember, memberOfPage, requireLogin, requireMember } from "@/server/ctx";
import { ForbiddenError } from "@/server/errors";
import { getI18n } from "@/server/i18n";
import { disableTwoFactor, getTwoFactor } from "@/server/two-factor";
import {
  admin, codeFor, countRows, emptyDatabase, formOf, from, NEW_PASSWORD, PASSWORD, redirectTo, setup, startDatabase, tokenOf,
} from "./auth-helpers";
import { Browser } from "./browser";
import { actions, outcomeOf, readRows, routes } from "./isolation-checks";

vi.mock("next/headers", () => import("./next-headers"));

const SETUP_PAGE = "/zweiter-schritt";

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  // What tells a server from the computer of a developer.
  database = await startDatabase({ APP_URL: "https://essen.example.ch" });
});
afterAll(async () => {
  vi.useRealTimers();
  await database.stop();
});
beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  await setup();
});

const personOf = async (browser: Browser) => (await browser.run(requireLogin)).ctx.personId;

/** Signs in with the password alone, as after the first setup or an invitation. */
async function withPassword(password = PASSWORD) {
  const browser = new Browser();
  const form = formOf({ email: admin.email, password });
  await expect(browser.run(() => loginAction({}, form))).rejects.toEqual(redirectTo("/"));
  return browser;
}

async function connectPhone(browser: Browser) {
  const person = await personOf(browser);
  const { uri } = await browser.run(() => startTwoFactorAction({}, formOf({ person })));
  const { recoveryCodes } = await browser.run(() => confirmTwoFactorAction({}, formOf({ person, code: codeFor(uri!) })));
  return { uri: uri!, recoveryCodes: recoveryCodes! };
}

describe("with the password alone", () => {
  test("every page leads to the setup, which strangers do not see", async () => {
    const browser = await withPassword();
    await expect(browser.member()).rejects.toEqual(redirectTo(SETUP_PAGE));
    expect(await browser.run(currentMember)).toBeUndefined();
    expect(await browser.run(() => currentLogin())).toMatchObject({ needsSecondStep: true, ctx: { role: "admin" } });
    const stranger = new Browser();
    await expect(stranger.run(requireMember)).rejects.toEqual(redirectTo("/login"));
    await expect(stranger.run(requireLogin)).rejects.toEqual(redirectTo("/login"));
  });

  test("no route gives anything out or changes anything", async () => {
    const browser = await withPassword();
    const person = await personOf(browser);
    expect(await browser.run(() => memberOfPage(person))).toBe("signedOut");
    const before = await readRows();
    const answers: Record<string, number> = {};
    for (const [name, route] of await routes()) {
      if (name === "app/api/health/route GET") continue;
      const method = name.split(" ")[1]!;
      const body = method === "GET" || method === "DELETE" ? undefined : "{}";
      const request = new Request("https://essen.example.ch/", { method, body, headers: { "x-person": person, "content-length": "2" } });
      const run = route as unknown as (request: Request, context: object) => Promise<Response>;
      answers[name] = (await browser.run(() => run(request, { params: Promise.resolve({ id: crypto.randomUUID() }) }))).status;
    }
    // Pictures do not exist for them.
    expect(new Set(Object.values(answers))).toEqual(new Set([401, 404]));
    expect(Object.entries(answers).filter(([, status]) => status === 404).map(([name]) => name)).toEqual(
      expect.arrayContaining(["app/bilder/[id]/klein/route GET", "app/bilder/[id]/route GET"]),
    );
    expect(await readRows()).toEqual(before);
  });

  test("no action does anything but those for the setup", async () => {
    const browser = await withPassword();
    const fields = { person: await personOf(browser), personId: await personOf(browser), name: "Changed", password: NEW_PASSWORD, email: "x@example.ch" };
    const before = await readRows();
    const setupActions = new Set<unknown>([startTwoFactorAction, confirmTwoFactorAction, confirmIdentityAction, setLocaleAction, signOutAction]);
    let tried = 0;
    for (const [name, action] of await actions()) {
      // Those before a login belong to whoever has a link or a password.
      if (setupActions.has(action) || name.includes("(public)")) continue;
      const args = [{}, formOf(fields)].slice(-Math.max(1, action.length)) as never[];
      const outcome = await browser.run(() => outcomeOf(async () => action(...args)));
      expect(outcome, name).toEqual(expect.toBeOneOf([redirectTo(SETUP_PAGE), expect.objectContaining({ error: "signedOut" })]));
      tried++;
    }
    expect(tried).toBeGreaterThan(30);
    expect(await readRows()).toEqual(before);
  });

  test("only these files ask for a login that may lack the second step", async () => {
    const files = (await readdir("src", { recursive: true })).filter((name) => /\.tsx?$/.test(name) && name !== "server/ctx.ts");
    const asking = await Promise.all(files.map(async (name) => /\b(currentLogin|requireLogin|loginOfPage)\b/.test(await readFile(join("src", name), "utf8"))));
    expect(files.filter((_, i) => asking[i]).sort()).toEqual([
      "app/(public)/zweiter-schritt/page.tsx",
      "forms/answer-for-page.ts",
      "forms/confirmation-action.ts",
      "i18n/actions.ts",
      "server/i18n.ts",
    ]);
  });
});

describe("the setup", () => {
  test("lets them in, and the next sign-in asks for a code", async () => {
    const elsewhere = await withPassword();
    const browser = await withPassword();
    const { recoveryCodes } = await connectPhone(browser);
    expect(recoveryCodes).toHaveLength(10);
    expect((await browser.member()).role).toBe("admin");
    expect(await browser.run(() => currentLogin())).toMatchObject({ needsSecondStep: false });
    // Whoever has only the password is out.
    await expect(elsewhere.member()).rejects.toEqual(redirectTo("/login"));
    expect(await login({ email: admin.email, password: PASSWORD }, from("203.0.113.1"))).toHaveProperty("challenge");
  });

  test("asks for the password again if the sign-in was too long ago", async () => {
    const browser = await withPassword();
    const person = await personOf(browser);
    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    const start = () => browser.run(() => startTwoFactorAction({}, formOf({ person })));
    expect(await start()).toEqual({ error: "confirmPassword" });
    expect(await browser.run(() => confirmIdentityAction(formOf({ password: "wrong password" })))).toEqual({ error: "wrongPassword" });
    expect(await browser.run(() => confirmIdentityAction(formOf({ password: PASSWORD })))).toEqual({});
    expect(await start()).toHaveProperty("uri");
  });

  test("does nothing for whoever signed in meanwhile in another tab, and nothing for strangers", async () => {
    const browser = await withPassword();
    const other = { person: crypto.randomUUID() };
    expect(await browser.run(() => startTwoFactorAction({}, formOf(other)))).toEqual({ error: "otherPerson" });
    await expect(new Browser().run(() => startTwoFactorAction({}, formOf(other)))).rejects.toEqual(redirectTo("/login"));
  });

  test("is in the language of the login, which can be changed there", async () => {
    const browser = await withPassword();
    await db.update(user).set({ locale: "es" });
    expect((await browser.run(getI18n)).locale).toBe("es");
    await browser.run(() => setLocaleAction(formOf({ locale: "en" })));
    expect((await db.select().from(user))[0]!.locale).toBe("en");
  });

  test("can be left by signing out", async () => {
    const browser = await withPassword();
    await expect(browser.run(signOutAction)).rejects.toEqual(redirectTo("/login"));
    expect(await countRows("session")).toBe(0);
    expect(browser.jar.has(cookieName("access_token"))).toBe(false);
  });
});

describe("once the second step is there", () => {
  test("nobody can turn it off for themselves", async () => {
    const browser = await withPassword();
    await connectPhone(browser);
    const ctx = await browser.member();
    await expect(disableTwoFactor(ctx)).rejects.toThrow(ForbiddenError);
    expect((await getTwoFactor(ctx)).isOn).toBe(true);
  });

  test("a session that is open does not outlast it", async () => {
    const browser = await withPassword();
    await connectPhone(browser);
    const { userId } = await browser.member();
    // As with a login from before the update, or a database that somebody has changed.
    await db.update(user).set({ totpEnabledAt: null }).where(eq(user.id, userId));
    await expect(browser.member()).rejects.toEqual(redirectTo(SETUP_PAGE));
  });

  test("after the command on the server, the next sign-in leads to the setup", async () => {
    await connectPhone(await withPassword());
    const { url } = await createAdminResetLink(admin.email, { disableTwoFactor: true });
    await resetPassword({ token: tokenOf(url), password: NEW_PASSWORD });
    const browser = await withPassword(NEW_PASSWORD);
    await expect(browser.member()).rejects.toEqual(redirectTo(SETUP_PAGE));
    await connectPhone(browser);
    expect((await browser.member()).role).toBe("admin");
  });
});
