import { glob, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { hash } from "@node-rs/argon2";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { signOutAction } from "@/app/(app)/actions";
import { acceptInvitationAction, resetPasswordAction, setupAction } from "@/app/(public)/actions";
import { loginAction } from "@/app/(public)/login/actions";
import { db } from "@/db/client";
import { session, user } from "@/db/schema/auth";
import { household, person } from "@/db/schema/people";
import {
  createAdminResetLink,
  createInvitation,
  createResetLink,
  InvalidTokenError,
  isResetLinkOpen,
  listInvitations,
  openInvitation,
  revokeInvitation,
} from "@/server/access-tokens";
import {
  acceptInvitation,
  changePassword,
  EmailTakenError,
  isSetupOpen,
  resetPassword,
  SetupClosedError,
} from "@/server/accounts";
import { login, LoginFailedError } from "@/server/auth";
import { ConfirmationRequiredError, confirmIdentity } from "@/server/confirmation";
import { type MemberCtx, requireMember } from "@/server/ctx";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { knownDevice } from "@/server/known-devices";
import * as passwords from "@/server/password";
import { RateLimitedError } from "@/server/rate-limit";
import {
  admin,
  APP_URL,
  breakInserts,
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
  SETUP_TOKEN,
  setupAdmin,
  signIn,
  startDatabase,
  tokenOf,
  untilBlocked,
  whileLocked,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));
// Real functions, but the tests for overtaken logins can step in between.
vi.mock("@/server/password", { spy: true });

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(emptyDatabase);
afterEach(() => {
  vi.useRealTimers();
});

const DAY = 24 * 60 * 60 * 1000;
const guest = (token: string, overrides = {}) => ({
  token,
  name: "Beat",
  email: "beat@example.ch",
  password: PASSWORD,
  ...overrides,
});
const attempt = (email: string, password: string, address = "203.0.113.200") => login({ email, password }, from(address));

async function strangerInAnotherHousehold() {
  const [other] = await db.insert(household).values({ name: "Andere" }).returning();
  const [stranger] = await db.insert(user).values({ email: "eva@example.ch", passwordHash: "none" }).returning();
  const [withLogin] = await db
    .insert(person)
    .values({ householdId: other!.id, name: "Eva", userId: stranger!.id })
    .returning();
  const [withoutLogin] = await db.insert(person).values({ householdId: other!.id, name: "Ida" }).returning();
  return { userId: withLogin!.userId!, personId: withoutLogin!.id };
}

/** Someone else in the same household who is an administrator too, signed in. */
async function secondAdmin(ctx: MemberCtx) {
  await acceptInvitation(guest(tokenOf((await createInvitation(ctx, {})).url)));
  await db.update(person).set({ role: "admin" });
  return signIn("beat@example.ch");
}

describe("setup", () => {
  test("setup works once", async () => {
    expect(await isSetupOpen()).toBe(true);
    await expect(setup({ setupToken: "wrong".padEnd(32, "x") })).rejects.toThrow(InvalidTokenError);
    expect([await countRows("household"), await countRows("user"), await countRows("person")]).toEqual([0, 0, 0]);

    await setup();
    expect(await isSetupOpen()).toBe(false);
    await expect(setup({ email: "second@example.ch" })).rejects.toThrow(SetupClosedError);
    expect([await countRows("household"), await countRows("user"), await countRows("person")]).toEqual([1, 1, 1]);
  });

  test("the setup code may bring along what was copied with it", async () => {
    await setup({ setupToken: ` ${SETUP_TOKEN}\n` });
    expect(await countRows("household")).toBe(1);
  });

  test("without a setup code in the settings, nothing passes for one", async () => {
    vi.resetModules();
    vi.stubEnv("SETUP_TOKEN", "");
    const { completeSetup } = await import("@/server/accounts");
    for (const setupToken of ["", "undefined", SETUP_TOKEN]) {
      await expect(completeSetup({ setupToken, householdName: "Test", ...admin })).rejects.toThrow("Invalid token");
    }
    expect(await countRows("household")).toBe(0);
    vi.stubEnv("SETUP_TOKEN", SETUP_TOKEN);
  });

  test("two simultaneous setups create one household", async () => {
    const results = await Promise.allSettled([setup(), setup({ email: "second@example.ch" })]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((result) => result.status === "rejected")!.reason).toBeInstanceOf(SetupClosedError);
    expect([await countRows("household"), await countRows("user")]).toEqual([1, 1]);
  });

  test("a setup that fails part-way leaves nothing behind", async () => {
    const repair = await breakInserts("person");
    try {
      await expect(setup()).rejects.toThrow();
    } finally {
      await repair();
    }
    expect([await countRows("household"), await countRows("user")]).toEqual([0, 0]);
    await setup();
  });

  test("the person who sets up is the administrator", async () => {
    const browser = new Browser();
    const ctx = await setupAdmin(browser);
    const [home] = await db.select().from(household);
    expect(ctx).toMatchObject({ householdId: home!.id, role: "admin" });
    expect(await browser.run(requireMember)).toEqual(ctx);
  });
});

/** Every file that a browser can call into. */
async function* serverActionFiles() {
  for await (const file of glob("src/**/*.{ts,tsx}")) {
    if ((await readFile(file, "utf8")).startsWith('"use server"')) yield file;
  }
}

describe("public sign-up is closed", () => {
  const newcomer = { name: "Eve", email: "eve@example.ch", password: PASSWORD, householdName: "Eve" };

  test("the forms need a setup token or an invitation", async () => {
    await setup();
    const browser = new Browser();
    for (const [action, error] of [
      [setupAction, "invalidSetupToken"],
      [acceptInvitationAction, "invalidLink"],
    ] as const) {
      for (const token of ["", "x".repeat(43)]) {
        const state = await browser.run(() => action({}, formOf({ ...newcomer, token, setupToken: token })));
        expect(state.error).toBe(error);
      }
    }
    const state = await browser.run(() => setupAction({}, formOf({ ...newcomer, setupToken: SETUP_TOKEN })));
    expect(state.error).toBe("setupClosed");
    expect(await countRows("user")).toBe(1);
  });

  test("no server action creates a user for a stranger", async () => {
    let called = 0;
    for await (const file of serverActionFiles()) {
      const actions: Record<string, (...args: unknown[]) => Promise<unknown>> = await import(resolve(file));
      for (const action of Object.values(actions)) {
        const form = formOf({ ...newcomer, token: "x".repeat(43), setupToken: "x".repeat(43) });
        // Being refused or sent to the login is fine.
        for (const args of [[{}, form], [form]]) await new Browser().run(() => action(...args)).catch(() => {});
        called++;
      }
    }
    expect(called).toBeGreaterThan(20);
    expect(await countRows("user")).toBe(0);
  });

  test("the actions of the app send a stranger to the login or hand the form back, whatever it holds", async () => {
    const open = ["signOutAction", "setLocaleAction"];
    // What was typed there took long, so the form stays. It says how to sign in.
    const handsBack = ["importLinkAction", "importTextAction", "writeRecipeAction", "saveRecipeAction"];
    // These screens hold what was typed themselves, and only need to know.
    const saysSo = [
      "undoAction", "setTrackingAction", "setRegularAction", "saveSectionsAction", "changeProductAction", "changeOwnFoodAction", "removeOwnFoodAction", "setWeightAction", "deleteAllWeightsAction",
      "saveMealAction", "deleteMealAction", "markMealAction",
    ];
    const returned: string[] = [];
    for await (const file of serverActionFiles()) {
      if (file.includes("(public)")) continue;
      const actions: Record<string, (...args: unknown[]) => Promise<unknown>> = await import(resolve(file));
      for (const [name, action] of Object.entries(actions)) {
        if (open.includes(name)) continue;
        const args = name === "confirmIdentityAction" ? [formOf(newcomer)] : [{}, formOf(newcomer)];
        if (handsBack.includes(name) || saysSo.includes(name)) {
          const state = await new Browser().run(() => action(...args));
          // Nothing but the error and the fields of the form.
          expect(state, name).toEqual({ error: "signedOut", ...(handsBack.includes(name) && { values: expect.any(Object) }) });
          returned.push(name);
          continue;
        }
        await expect(new Browser().run(() => action(...args)), name).rejects.toMatchObject({
          digest: expect.stringContaining("/login"),
        });
      }
    }
    expect(returned.sort()).toEqual([...handsBack, ...saysSo].sort());
    expect(await countRows("recipe")).toBe(0);
  });

  test.each([
    "/api/auth/sign-up/email",
    "/api/auth/sign-up",
    "/api/auth/signup",
    "/api/auth/register",
    "/api/auth/callback/credentials",
    "/api/sign-up",
    "/api/signup",
    "/api/register",
    "/api/users",
    "/sign-up",
    "/signup",
    "/register",
  ])("a request to %s creates no user", async (path) => {
    const url = `${APP_URL}${path}`;
    for await (const file of glob("src/app/**/route.ts")) {
      if (!answers(file, path)) continue;
      const { POST, PUT }: Record<string, (request: Request, context: unknown) => Promise<Response>> = await import(
        resolve(file)
      );
      const body = JSON.stringify(newcomer);
      const context = { params: Promise.resolve({ all: path.split("/").slice(3) }) };
      await POST?.(new Request(url, { method: "POST", body }), context).catch(() => {});
      await PUT?.(new Request(url, { method: "PUT", body }), context).catch(() => {});
    }
    expect(await countRows("user")).toBe(0);
  });

  /** Whether Next.js would let the route handler in this file answer the path. */
  function answers(file: string, path: string) {
    const pattern = file
      .replace(/^src\/app|\/route\.ts$|\/\([^/]+\)/g, "")
      .replace(/\/\[\[\.{3}\w+\]\]/g, "(/.*)?")
      .replace(/\[\.{3}\w+\]/g, ".+")
      .replace(/\[\w+\]/g, "[^/]+");
    return new RegExp(`^${pattern}$`).test(path);
  }
});

describe("login", () => {
  test("a session lasts until sign-out", async () => {
    await setup();
    const browser = new Browser();
    const form = formOf({ email: ` ${admin.email.toUpperCase()} `, password: PASSWORD });
    await expect(browser.run(() => loginAction({}, form))).rejects.toEqual(redirectTo("/"));
    expect((await browser.member()).role).toBe("admin");

    const stolen = new Browser();
    stolen.jar = new Map(browser.jar);
    await expect(browser.run(signOutAction)).rejects.toEqual(redirectTo("/login"));
    // Only for the limits of the next login, see known-devices.test.ts.
    expect([...browser.jar.keys()]).toEqual(["known_device"]);
    // Copied cookies stop working at once as well.
    await expect(stolen.member()).rejects.toEqual(redirectTo("/login"));
    expect(await countRows("session")).toBe(0);
  });

  test("a new login in the same browser gets a new session and ends the old one", async () => {
    const browser = new Browser();
    const first = await setupAdmin(browser);
    const form = formOf({ email: admin.email, password: PASSWORD });
    await expect(browser.run(() => loginAction({}, form))).rejects.toEqual(redirectTo("/"));
    expect((await browser.member()).sessionId).not.toBe(first.sessionId);
    expect(await countRows("session")).toBe(1);
  });

  test("errors do not reveal whether an email exists", async () => {
    await setup();
    const browser = new Browser();
    const errors = [];
    for (const email of [admin.email, "nobody@example.ch", "not an email"]) {
      const state = await browser.run(() => loginAction({}, formOf({ email, password: "wrong password" })));
      errors.push(state.error);
      expect(state).toEqual({ error: "loginFailed", values: { email } });
    }
    expect(browser.jar.size).toBe(0);
  });

  test("a password stored with weaker settings is hashed again", async () => {
    await setup();
    const weaker = await hash(PASSWORD, { memoryCost: 19456, timeCost: 2 });
    await db.update(user).set({ passwordHash: weaker });
    await signIn();
    const [stored] = await db.select().from(user);
    expect(stored!.passwordHash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    await signIn();
  });

  test("a password that cannot be hashed again right now still signs in", async () => {
    await setup();
    const weaker = await hash(PASSWORD, { memoryCost: 19456, timeCost: 2 });
    await db.update(user).set({ passwordHash: weaker });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(passwords, "hashPassword").mockRejectedValueOnce(new passwords.BusyError());
    await signIn();
    expect((await db.select().from(user))[0]!.passwordHash).toBe(weaker);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  describe("overtaken by another change", () => {
    /** Lets `change` finish after the password was found right, but before the login goes on. */
    function afterPasswordCheck(change: () => Promise<unknown>) {
      const { verifyPassword } = passwords;
      vi.spyOn(passwords, "verifyPassword").mockImplementationOnce(async (...args) => {
        const matches = await verifyPassword(...args);
        expect(matches).toBe(true);
        await change();
        return matches;
      });
    }

    test("a session is refused once a reset has finished", async () => {
      const ctx = await setupAdmin();
      const token = tokenOf((await createResetLink(ctx, ctx.userId)).url);
      afterPasswordCheck(() => resetPassword({ token, password: NEW_PASSWORD }));
      await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(LoginFailedError);
      expect(await countRows("session")).toBe(0);
      await signIn(admin.email, NEW_PASSWORD);
    });

    test("a session is refused once the password was changed", async () => {
      const ctx = await setupAdmin();
      afterPasswordCheck(() => changePassword(ctx, { password: NEW_PASSWORD }));
      await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(LoginFailedError);
      expect(await countRows("session")).toBe(1);
    });

    test("a session is refused once the user was removed", async () => {
      await setup();
      afterPasswordCheck(() => db.delete(user));
      await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(LoginFailedError);
      expect(await countRows("session")).toBe(0);
    });

    test("a session without a code is refused once two-factor login was turned on", async () => {
      await setup();
      afterPasswordCheck(() => db.update(user).set({ totpEnabledAt: new Date() }));
      await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(LoginFailedError);
      expect(await countRows("session")).toBe(0);
    });

    test("a session is opened if another login only hashed the password again", async () => {
      await setup();
      await db.update(user).set({ passwordHash: await hash(PASSWORD, { memoryCost: 19456, timeCost: 2 }) });
      afterPasswordCheck(() => signIn());
      const result = await attempt(admin.email, PASSWORD);
      expect(await countRows("session")).toBe(2);
      // Bound to the hash that is stored now, so that the browser stays known.
      const [stored] = await db.select().from(user);
      expect(knownDevice("tokens" in result ? result.tokens.device : undefined, stored)).not.toBeNull();
    });

    test("hashing again does not overwrite a password changed meanwhile", async () => {
      const ctx = await setupAdmin();
      await db.update(user).set({ passwordHash: await hash(PASSWORD, { memoryCost: 19456, timeCost: 2 }) });
      const { hashPassword } = passwords;
      vi.spyOn(passwords, "hashPassword").mockImplementationOnce(async (password) => {
        expect(password).toBe(PASSWORD);
        const rehashed = await hashPassword(password);
        await changePassword(ctx, { password: NEW_PASSWORD });
        return rehashed;
      });
      await attempt(admin.email, PASSWORD);
      await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(LoginFailedError);
      await signIn(admin.email, NEW_PASSWORD);
    });
  });
});

describe("login limits", () => {
  const failures = async (count: number, attemptOf: (n: number) => Promise<unknown>) => {
    for (let n = 1; n <= count; n++) await expect(attemptOf(n)).rejects.toThrow(LoginFailedError);
  };

  test("eleventh login attempt in 15 minutes is limited", async () => {
    await setup();
    await failures(10, () => attempt(admin.email, "wrong password", "203.0.113.1"));
    await expect(attempt(admin.email, PASSWORD, "203.0.113.1")).rejects.toThrow(RateLimitedError);
    await expect(attempt(admin.email.toUpperCase(), PASSWORD, "203.0.113.1")).rejects.toThrow(RateLimitedError);
    // The owner is not locked out by a stranger, and the stranger not of other accounts.
    expect(await attempt(admin.email, PASSWORD, "203.0.113.2")).toHaveProperty("tokens");
    await failures(1, () => attempt("other@example.ch", PASSWORD, "203.0.113.1"));
    expect((await eventTypes()).filter((type) => type === "limit_reached")).toHaveLength(1);
  });

  test("an address is limited across accounts", async () => {
    await failures(30, (n) => attempt(`x${n}@example.ch`, PASSWORD, "203.0.113.1"));
    await expect(attempt("x31@example.ch", PASSWORD, "203.0.113.1")).rejects.toThrow(RateLimitedError);
    await failures(1, () => attempt("x31@example.ch", PASSWORD, "203.0.113.2"));
  });

  test("an account is limited across addresses", async () => {
    await setup();
    await failures(100, (n) => attempt(admin.email, "wrong password", `203.0.113.${n}`));
    await expect(attempt(admin.email, PASSWORD, "203.0.113.200")).rejects.toThrow(RateLimitedError);
  }, 30_000);

  test("successful logins do not count, and the limit ends after 15 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await setup();
    for (let n = 1; n <= 12; n++) await attempt(admin.email, PASSWORD);
    await failures(10, () => attempt(admin.email, "wrong password"));
    await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(RateLimitedError);
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1000);
    expect(await attempt(admin.email, PASSWORD)).toHaveProperty("tokens");
  });

  test("simultaneous attempts cannot exceed the limit", async () => {
    await setup();
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => attempt(admin.email, "wrong password")));
    const reasons = results.map((result) => (result as PromiseRejectedResult).reason);
    expect(reasons.filter((reason) => reason instanceof LoginFailedError)).toHaveLength(10);
    expect(reasons.filter((reason) => reason instanceof RateLimitedError)).toHaveLength(10);
  });

  test.each([
    [setupAction, "invalidSetupToken"],
    [acceptInvitationAction, "invalidLink"],
    [resetPasswordAction, "invalidLink"],
  ])("setup, invitations and resets are limited by address", async (action, error) => {
    const form = formOf({ ...admin, householdName: "Test", token: "wrong", setupToken: "wrong" });
    const browser = new Browser("203.0.113.1");
    for (let n = 1; n <= 10; n++) expect((await browser.run(() => action({}, form))).error).toBe(error);
    expect((await browser.run(() => action({}, form))).error).toBe("tooManyAttempts");
    expect((await new Browser("203.0.113.2").run(() => action({}, form))).error).toBe(error);
  });
});

describe("invitations", () => {
  test("invitation works once", async () => {
    const ctx = await setupAdmin();
    const { url } = await createInvitation(ctx, {});
    expect(url).toMatch(new RegExp(`^${APP_URL}/einladung/[\\w-]{43}$`));

    await acceptInvitation(guest(tokenOf(url)));
    const member = await signIn("beat@example.ch");
    expect(member).toMatchObject({ householdId: ctx.householdId, role: "member" });
    expect(member.personId).not.toBe(ctx.personId);

    await expect(acceptInvitation(guest(tokenOf(url), { email: "c@example.ch" }))).rejects.toThrow(InvalidTokenError);
    expect(await countRows("user")).toBe(2);
  });

  test("invitation expires after 7 days", async () => {
    const ctx = await setupAdmin();
    const token = tokenOf((await createInvitation(ctx, {})).url);
    const created = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(created + 7 * DAY + 1000);
    await expect(acceptInvitation(guest(token))).rejects.toThrow(InvalidTokenError);
    vi.setSystemTime(created + 7 * DAY - 1000);
    await acceptInvitation(guest(token));
  });

  test("two simultaneous uses of one invitation create one user", async () => {
    const ctx = await setupAdmin();
    const token = tokenOf((await createInvitation(ctx, {})).url);
    const results = await Promise.allSettled([
      acceptInvitation(guest(token)),
      acceptInvitation(guest(token, { email: "c@example.ch" })),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((result) => result.status === "rejected")!.reason).toBeInstanceOf(InvalidTokenError);
    expect([await countRows("user"), await countRows("person")]).toEqual([2, 2]);
  });

  test("an acceptance that fails part-way leaves nothing behind and the token usable", async () => {
    const ctx = await setupAdmin();
    const token = tokenOf((await createInvitation(ctx, {})).url);
    await expect(acceptInvitation(guest(token, { email: admin.email }))).rejects.toThrow(EmailTakenError);
    for (const table of ["user", "person"] as const) {
      const repair = await breakInserts(table);
      try {
        await expect(acceptInvitation(guest(token))).rejects.toThrow();
      } finally {
        await repair();
      }
    }
    expect([await countRows("user"), await countRows("person")]).toEqual([1, 1]);
    await acceptInvitation(guest(token));
  });

  test("an invitation can give an existing person their login", async () => {
    const ctx = await setupAdmin();
    const [child] = await db.insert(person).values({ householdId: ctx.householdId, name: "Mia" }).returning();
    const first = tokenOf((await createInvitation(ctx, { personId: child!.id })).url);
    const second = tokenOf((await createInvitation(ctx, { personId: child!.id })).url);

    await acceptInvitation(guest(first));
    expect((await signIn("beat@example.ch")).personId).toBe(child!.id);
    // The person has a login now, so neither another invitation nor a new one applies.
    await expect(acceptInvitation(guest(second, { email: "c@example.ch" }))).rejects.toThrow(InvalidTokenError);
    await expect(createInvitation(ctx, { personId: child!.id })).rejects.toThrow(NotFoundError);
    expect([await countRows("user"), await countRows("person")]).toEqual([2, 2]);
  });

  test("whoever opens an invitation learns whom it is for, or that it does not work any more", async () => {
    const ctx = await setupAdmin();
    const [child] = await db.insert(person).values({ householdId: ctx.householdId, name: "Mia" }).returning();
    const [first, second, reset, open] = [
      await createInvitation(ctx, { personId: child!.id }),
      await createInvitation(ctx, { personId: child!.id }),
      await createResetLink(ctx, ctx.userId),
      await createInvitation(ctx, {}),
    ].map(({ url }) => tokenOf(url));
    expect(await openInvitation(first!)).toEqual({ name: "Mia" });
    expect(await openInvitation(open!)).toEqual({ name: null });
    for (const token of [reset!, "x".repeat(43), ""]) expect(await openInvitation(token)).toBeNull();

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 7 * DAY + 1000 });
    for (const token of [first!, open!]) expect(await openInvitation(token)).toBeNull();
    vi.useRealTimers();

    await acceptInvitation(guest(first!, { name: "Mia" }));
    for (const token of [first!, second!]) expect(await openInvitation(token)).toBeNull();
    for (const { id } of await listInvitations(ctx)) await revokeInvitation(ctx, id);
    expect(await openInvitation(open!)).toBeNull();
  });

  test("an invitation cannot target a person of another household", async () => {
    const ctx = await setupAdmin();
    const { personId } = await strangerInAnotherHousehold();
    await expect(createInvitation(ctx, { personId })).rejects.toThrow(NotFoundError);
    expect(await countRows("access_token")).toBe(0);
  });

  test("member cannot create invitations", async () => {
    const ctx = await setupAdmin();
    await acceptInvitation(guest(tokenOf((await createInvitation(ctx, {})).url)));
    const member = await signIn("beat@example.ch", PASSWORD);
    await expect(createInvitation(member, {})).rejects.toThrow(ForbiddenError);
    await expect(createResetLink(member, ctx.userId)).rejects.toThrow(ForbiddenError);
  });
});

describe("passwords", () => {
  test("reset ends existing sessions", async () => {
    const browser = new Browser();
    const ctx = await setupAdmin(browser);
    const { url } = await createResetLink(ctx, ctx.userId);
    expect(url).toMatch(new RegExp(`^${APP_URL}/passwort/[\\w-]{43}$`));

    await resetPassword({ token: tokenOf(url), password: NEW_PASSWORD });
    await expect(browser.member()).rejects.toEqual(redirectTo("/login"));
    await expect(attempt(admin.email, PASSWORD)).rejects.toThrow(LoginFailedError);
    await signIn(admin.email, NEW_PASSWORD);
  });

  test("a reset link works once, for 24 hours, and voids older ones", async () => {
    const ctx = await setupAdmin();
    const older = tokenOf((await createResetLink(ctx, ctx.userId)).url);
    const token = tokenOf((await createResetLink(ctx, ctx.userId)).url);
    const invitation = tokenOf((await createInvitation(ctx, {})).url);
    const isOpen = () => Promise.all([token, older, invitation, "x".repeat(43), ""].map(isResetLinkOpen));
    expect(await isOpen()).toEqual([true, true, false, false, false]);
    const created = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(created + DAY + 1000);
    expect(await isOpen()).toEqual(Array(5).fill(false));
    await expect(resetPassword({ token, password: NEW_PASSWORD })).rejects.toThrow(InvalidTokenError);
    vi.setSystemTime(created + DAY - 1000);
    await resetPassword({ token, password: NEW_PASSWORD });
    await expect(resetPassword({ token, password: PASSWORD })).rejects.toThrow(InvalidTokenError);
    await expect(resetPassword({ token: older, password: PASSWORD })).rejects.toThrow(InvalidTokenError);
    expect(await isOpen()).toEqual(Array(5).fill(false));
  });

  test("a reset that fails part-way keeps the token and the old password", async () => {
    const ctx = await setupAdmin();
    const token = tokenOf((await createResetLink(ctx, ctx.userId)).url);
    await db.execute(sql`alter table session rename to session_gone`);
    try {
      await expect(resetPassword({ token, password: NEW_PASSWORD })).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table session_gone rename to session`);
    }
    await signIn();
    await resetPassword({ token, password: NEW_PASSWORD });
  });

  test("reset link cannot target another household's user", async () => {
    const ctx = await setupAdmin();
    const { userId } = await strangerInAnotherHousehold();
    await expect(createResetLink(ctx, userId)).rejects.toThrow(NotFoundError);
    expect(await countRows("access_token")).toBe(0);
  });

  test("the server command only serves administrators", async () => {
    const ctx = await setupAdmin();
    await acceptInvitation(guest(tokenOf((await createInvitation(ctx, {})).url)));
    await expect(createAdminResetLink("beat@example.ch")).rejects.toThrow(NotFoundError);
    const { url } = await createAdminResetLink(" Anna@Example.ch ");
    await resetPassword({ token: tokenOf(url), password: NEW_PASSWORD });
    await signIn(admin.email, NEW_PASSWORD);
  });

  test("changing the password ends the other sessions only", async () => {
    const phone = new Browser();
    await setupAdmin(phone);
    const laptop = new Browser();
    const ctx = await signIn(admin.email, PASSWORD, laptop);
    await changePassword(ctx, { password: NEW_PASSWORD });
    expect(await laptop.member()).toEqual(ctx);
    await expect(phone.member()).rejects.toEqual(redirectTo("/login"));
    await signIn(admin.email, NEW_PASSWORD);
  });

  describe("open links of an account", () => {
    const refused = (work: Promise<unknown>) => expect(work).rejects.toThrow(InvalidTokenError);

    async function linksOfEveryKind() {
      const anna = await setupAdmin();
      const beat = await secondAdmin(anna);
      const token = async (link: Promise<{ url: string }>) => tokenOf((await link).url);
      return {
        anna,
        own: await token(createResetLink(anna, anna.userId)),
        forBeat: await token(createResetLink(anna, beat.userId)),
        invitation: await token(createInvitation(anna, {})),
        fromBeat: await token(createResetLink(beat, anna.userId)),
        fromServer: await token(createAdminResetLink(admin.email)),
        beatsInvitation: await token(createInvitation(beat, {})),
      };
    }

    test("a password change voids those it issued, and keeps the others", async () => {
      const links = await linksOfEveryKind();
      await changePassword(links.anna, { password: NEW_PASSWORD });
      await refused(resetPassword({ token: links.own, password: PASSWORD }));
      await refused(resetPassword({ token: links.forBeat, password: PASSWORD }));
      await refused(acceptInvitation(guest(links.invitation, { email: "c@example.ch" })));
      await acceptInvitation(guest(links.beatsInvitation, { email: "c@example.ch" }));
      await resetPassword({ token: links.fromBeat, password: PASSWORD });
    });

    test("a link from the server command survives a password change", async () => {
      const links = await linksOfEveryKind();
      await changePassword(links.anna, { password: NEW_PASSWORD });
      await resetPassword({ token: links.fromServer, password: PASSWORD });
    });

    test("a reset voids those it issued and every other reset link for it", async () => {
      const links = await linksOfEveryKind();
      await resetPassword({ token: links.fromServer, password: NEW_PASSWORD });
      for (const token of [links.own, links.fromBeat, links.forBeat]) {
        await refused(resetPassword({ token, password: PASSWORD }));
      }
      await refused(acceptInvitation(guest(links.invitation, { email: "c@example.ch" })));
      await acceptInvitation(guest(links.beatsInvitation, { email: "c@example.ch" }));
    });

    test("the server command voids all of them if it turns off two-factor login for a lost phone", async () => {
      const links = await linksOfEveryKind();
      const { url } = await createAdminResetLink(admin.email, { disableTwoFactor: true });
      for (const token of [links.own, links.fromBeat, links.forBeat, links.fromServer]) {
        await refused(resetPassword({ token, password: PASSWORD }));
      }
      await refused(acceptInvitation(guest(links.invitation, { email: "c@example.ch" })));
      await acceptInvitation(guest(links.beatsInvitation, { email: "c@example.ch" }));
      await resetPassword({ token: tokenOf(url), password: NEW_PASSWORD });
    });

    test("links are void once their issuer is removed", async () => {
      const links = await linksOfEveryKind();
      await db.delete(user).where(eq(user.id, links.anna.userId));
      await refused(resetPassword({ token: links.forBeat, password: PASSWORD }));
      await refused(acceptInvitation(guest(links.invitation, { email: "c@example.ch" })));
      await acceptInvitation(guest(links.beatsInvitation, { email: "c@example.ch" }));
    });
  });

  describe("simultaneous changes", () => {
    const OWNERS = "violet harbour cactus";
    const outcome = (work: Promise<unknown>) =>
      work.then(
        () => "done",
        (error: unknown) => error,
      );

    async function isSignedIn({ sessionId }: MemberCtx) {
      return (await db.select().from(session).where(eq(session.id, sessionId))).length > 0;
    }

    test("two reset links used at once: one works", async () => {
      const ctx = await setupAdmin();
      const links = [await createResetLink(ctx, ctx.userId), await createResetLink(ctx, ctx.userId)];
      let results: Promise<unknown>[] = [];
      await whileLocked(LOCK_USERS, async (waiting) => {
        results = links.map(({ url }) => outcome(resetPassword({ token: tokenOf(url), password: OWNERS })));
        await waiting(2);
      });
      const [first, second] = await Promise.all(results);
      expect([first, second].filter((result) => result === "done")).toHaveLength(1);
      expect(first === "done" ? second : first).toBeInstanceOf(InvalidTokenError);
      expect(await countRows("session")).toBe(0);
      await signIn(admin.email, OWNERS);
    });

    test.each([
      ["the server command", "reset"],
      ["the server command", "change"],
      ["another administrator", "reset"],
      ["another administrator", "change"],
    ])("a reset with a link from %s wins over a stolen session's change, %s first", async (issuer, first) => {
      const stolen = await setupAdmin();
      const { url } =
        issuer === "the server command"
          ? await createAdminResetLink(admin.email)
          : await createResetLink(await secondAdmin(stolen), stolen.userId);
      const reset = () => outcome(resetPassword({ token: tokenOf(url), password: OWNERS }));
      const change = () => outcome(changePassword(stolen, { password: NEW_PASSWORD }));
      const results: Promise<unknown>[] = [];
      await whileLocked(LOCK_USERS, async (waiting) => {
        for (const start of first === "reset" ? [reset, change] : [change, reset]) {
          results.push(start());
          await waiting(results.length);
        }
      });
      const ended = await Promise.all(results);
      if (first === "reset") expect(ended).toEqual(["done", expect.any(ConfirmationRequiredError)]);
      else expect(ended).toEqual(["done", "done"]);
      await expect(attempt(admin.email, NEW_PASSWORD)).rejects.toThrow(LoginFailedError);
      expect(await isSignedIn(stolen)).toBe(false);
      await signIn(admin.email, OWNERS);
    });

    test("two administrators resetting with links from each other do not block each other", async () => {
      const anna = await setupAdmin();
      const beat = await secondAdmin(anna);
      const links = [await createResetLink(beat, anna.userId), await createResetLink(anna, beat.userId)];
      let results: Promise<unknown>[] = [];
      // Both have locked their own user when they stop here.
      await whileLocked(sql`lock table access_token in share mode`, async (waiting) => {
        results = links.map(({ url }) => outcome(resetPassword({ token: tokenOf(url), password: OWNERS })));
        await waiting(2);
      });
      const [first, second] = await Promise.all(results);
      // The first reset voids what its account issued, which includes the other link.
      expect([first, second].filter((result) => result === "done")).toHaveLength(1);
      expect(first === "done" ? second : first).toBeInstanceOf(InvalidTokenError);
    });

    test("a link that another administrator creates meanwhile waits for the reset and then works", async () => {
      const anna = await setupAdmin();
      const beat = await secondAdmin(anna);
      const token = tokenOf((await createAdminResetLink(admin.email)).url);
      const { hashPassword } = passwords;
      let created: Promise<{ url: string }> | undefined;
      vi.spyOn(passwords, "hashPassword").mockImplementationOnce(async (password) => {
        created = createResetLink(beat, anna.userId);
        await untilBlocked();
        return hashPassword(password);
      });
      await resetPassword({ token, password: OWNERS });
      await resetPassword({ token: tokenOf((await created!).url), password: PASSWORD });
      await signIn();
    });

    test("two administrators can create reset links for each other", async () => {
      const anna = await setupAdmin();
      const beat = await secondAdmin(anna);
      let results: Promise<unknown>[] = [];
      // The first has locked both users when it stops here, and the second waits for it.
      await whileLocked(sql`lock table access_token in share mode`, async (waiting) => {
        results = [createResetLink(anna, beat.userId), createResetLink(beat, anna.userId)].map(outcome);
        await waiting(2);
      });
      expect(await Promise.all(results)).toEqual(["done", "done"]);
    });
  });

  test("a password works however the keyboard writes its umlauts", async () => {
    const composed = "vier Kühe tanzen für dich".normalize("NFC");
    const decomposed = composed.normalize("NFD");
    expect(decomposed).not.toBe(composed);

    await setup({ password: decomposed });
    const ctx = await signIn(admin.email, composed);
    await confirmIdentity(ctx, { password: decomposed });
    await changePassword(ctx, { password: `${decomposed}!` });
    await signIn(admin.email, `${composed}!`);
    await acceptInvitation(guest(tokenOf((await createInvitation(ctx, {})).url), { password: decomposed }));
    await signIn("beat@example.ch", composed);
    await resetPassword({ token: tokenOf((await createResetLink(ctx, ctx.userId)).url), password: decomposed });
    await signIn(admin.email, composed);
  });

  test("invitation and reset tokens are not interchangeable", async () => {
    const ctx = await setupAdmin();
    const invitation = tokenOf((await createInvitation(ctx, {})).url);
    const reset = tokenOf((await createResetLink(ctx, ctx.userId)).url);
    await expect(resetPassword({ token: invitation, password: PASSWORD })).rejects.toThrow(InvalidTokenError);
    await expect(acceptInvitation(guest(reset))).rejects.toThrow(InvalidTokenError);
  });

  test("password needs 12 characters", async () => {
    const short = { password: "kettle-abla" };
    const enough = { password: "kettle-ablaz" };
    await expect(setup(short)).rejects.toThrow(/password/);
    await setup(enough);
    const ctx = await signIn(admin.email, enough.password);

    const invitation = tokenOf((await createInvitation(ctx, {})).url);
    await expect(acceptInvitation(guest(invitation, short))).rejects.toThrow(/password/);
    await acceptInvitation(guest(invitation, enough));

    const reset = tokenOf((await createResetLink(ctx, ctx.userId)).url);
    await expect(resetPassword({ token: reset, ...short })).rejects.toThrow(/password/);
    await expect(changePassword(ctx, short)).rejects.toThrow();
    await resetPassword({ token: reset, ...enough });
  });

  test("weak passwords are refused everywhere", async () => {
    const weak = { password: "Password1234" };
    await expect(setup(weak)).rejects.toThrow(passwords.WeakPasswordError);
    const ctx = await setupAdmin();
    const invitation = tokenOf((await createInvitation(ctx, {})).url);
    await expect(acceptInvitation(guest(invitation, weak))).rejects.toThrow(passwords.WeakPasswordError);
    const reset = tokenOf((await createResetLink(ctx, ctx.userId)).url);
    await expect(resetPassword({ token: reset, password: "anna likes soup" })).rejects.toThrow(passwords.WeakPasswordError);
    await expect(changePassword(ctx, weak)).rejects.toThrow(passwords.WeakPasswordError);
  });
});

describe("secrets", () => {
  test("the raw token is not stored", async () => {
    const browser = new Browser();
    const ctx = await setupAdmin(browser);
    const links = [await createInvitation(ctx, {}), await createResetLink(ctx, ctx.userId)];
    const refreshParts = browser.jar.get("refresh_token")!.split(":").slice(1);
    const secrets = [...links.map(({ url }) => tokenOf(url)), ...refreshParts, PASSWORD, SETUP_TOKEN];
    const tables = await db.execute<{ name: string }>(
      sql`select table_name as name from information_schema.tables where table_schema = ${database.schema}`,
    );
    expect(tables.map(({ name }) => name)).toEqual(expect.arrayContaining(["access_token", "session"]));
    for (const { name } of tables) {
      const rows = await db.execute<{ row: string }>(sql`select t::text as row from ${sql.identifier(name)} t`);
      const content = rows.map(({ row }) => row).join("\n");
      for (const secret of secrets) expect(content).not.toContain(secret);
    }
  });

  test("a database failure does not log what the form contained", async () => {
    await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const repair = await breakInserts("person");
    const ctx = await signIn();
    const token = tokenOf((await createInvitation(ctx, {})).url);
    const state = await new Browser().run(() => acceptInvitationAction({}, formOf(guest(token))));
    await repair();
    expect(state).toEqual({ error: "unavailable", values: { name: "Beat", email: "beat@example.ch" } });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]).toEqual(["Form failed:", expect.stringContaining("broken")]);
    log.mockRestore();
  });

  test("attempts on passwords that were made useless after a break-in are noted as well", async () => {
    await setup();
    await db.update(user).set({ passwordHash: "none" });
    await expect(attempt(admin.email, PASSWORD)).rejects.toThrow("Login failed");
    expect(await eventTypes()).toEqual(["household_set_up", "login_failed"]);
  });

  test("events are noted without secrets and kept for 90 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await setup();
    await expect(attempt("typed-password-by-mistake@example.ch", "wrong password")).rejects.toThrow();
    await expect(attempt(admin.email, "wrong password")).rejects.toThrow();
    await signIn();
    expect(await eventTypes()).toEqual(["household_set_up", "login_failed", "login_failed", "login"]);
    const [known] = await db.select().from(person);
    const events = await db.execute(sql`select person_id, household_id is not null as known, address from security_event`);
    expect([...events].slice(1)).toEqual([
      { person_id: null, known: false, address: "203.0.113.200" },
      { person_id: known!.id, known: true, address: "203.0.113.200" },
      { person_id: known!.id, known: true, address: "203.0.113.200" },
    ]);
    vi.setSystemTime(Date.now() + 91 * DAY);
    await signIn();
    expect(await eventTypes()).toEqual(["login"]);
  });
});
