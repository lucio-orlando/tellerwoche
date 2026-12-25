import { eq, sql } from "drizzle-orm";
import { TOTP, URI } from "otpauth";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import {
  createInvitation,
  createResetLink,
  InvalidTokenError,
  listInvitations,
  revokeInvitation,
} from "@/server/access-tokens";
import { acceptInvitation, resetPassword } from "@/server/accounts";
import { ConfirmationRequiredError } from "@/server/confirmation";
import type { MemberCtx } from "@/server/ctx";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import { listLogins, removeLogin, setRole, turnOffTwoFactorFor } from "@/server/logins";
import { listPeople, saveGoals, setGoalVisibility } from "@/server/people";
import { listSecurityEvents } from "@/server/security-events";
import {
  confirmTwoFactor,
  dismissTwoFactorNotice,
  getTwoFactor,
  startTwoFactor,
  TwoFactorStateError,
} from "@/server/two-factor";
import {
  countRows,
  emptyDatabase,
  PASSWORD,
  redirectTo,
  setupAdmin,
  signIn,
  startDatabase,
  tokenOf,
  whileLocked,
} from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
let anna: MemberCtx;
let beat: MemberCtx;
let beatsPhone: Browser;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  anna = await setupAdmin();
  beat = await join("Beat");
  return () => void vi.useRealTimers();
});

const MINUTE = 60 * 1000;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);
const GOALS = { kcal: 2613, protein: 161, fat: 87, carbs: 287 };
const NO_GOALS = { kcal: null, protein: null, fat: null, carbs: null };
const guest = (name: string) => ({ name, email: `${name.toLowerCase()}@example.ch`, password: PASSWORD });

async function join(name: string, personId?: string): Promise<MemberCtx> {
  const token = tokenOf((await createInvitation(anna, { personId })).url);
  await acceptInvitation({ token, ...guest(name) });
  beatsPhone = new Browser();
  return signIn(guest(name).email, PASSWORD, beatsPhone);
}

const codeFor = (uri: string) => (URI.parse(uri) as TOTP).generate();
async function turnOnTwoFactor(ctx: MemberCtx) {
  const { uri } = await startTwoFactor(ctx);
  await confirmTwoFactor(ctx, { code: codeFor(uri) });
}

const loginOf = async ({ userId }: MemberCtx) => (await listLogins(anna)).find((login) => login.userId === userId);
const outcome = (work: Promise<unknown>) =>
  work.then(
    () => "done",
    (error: unknown) => error,
  );

const changes: [string, (ctx: MemberCtx, userId: string) => Promise<unknown>][] = [
  ["turnOffTwoFactorFor", turnOffTwoFactorFor],
  ["setRole", (ctx, userId) => setRole(ctx, userId, "admin")],
  ["removeLogin", removeLogin],
];

describe.each(changes)("%s", (_name, change) => {
  test("needs a fresh confirmation", async () => {
    pass(5 * MINUTE + 1000);
    await expect(change(anna, beat.userId)).rejects.toThrow(ConfirmationRequiredError);
  });

  test("is for administrators only", async () => {
    await expect(change(beat, anna.userId)).rejects.toThrow(ForbiddenError);
  });

  test("does not reach into another household", async () => {
    const [other] = await db.insert(household).values({ name: "Andere" }).returning();
    await db.update(person).set({ householdId: other!.id }).where(eq(person.id, beat.personId));
    await expect(change(anna, beat.userId)).rejects.toThrow(NotFoundError);
    expect(await countRows("user")).toBe(2);
  });

  test("cannot be used on oneself, so that one administrator always remains", async () => {
    await expect(change(anna, anna.userId)).rejects.toThrow(ForbiddenError);
  });
});

describe("a lost phone", () => {
  test("two-factor login goes off, the sessions end, and the member is told", async () => {
    await turnOnTwoFactor(beat);
    expect(await loginOf(beat)).toMatchObject({ role: "member", hasTwoFactor: true, email: "beat@example.ch" });
    pass(1000);
    await turnOffTwoFactorFor(anna, beat.userId);
    await expect(beatsPhone.member()).rejects.toEqual(redirectTo("/login"));
    expect(await loginOf(beat)).toMatchObject({ hasTwoFactor: false });

    pass(1000);
    const back = await signIn("beat@example.ch");
    expect(await getTwoFactor(back)).toMatchObject({ isOn: false, wasRemoved: true });
    expect((await listSecurityEvents(back))[1]).toMatchObject({ type: "two_factor_disabled", person: "Beat", actor: "Anna" });
    await dismissTwoFactorNotice(back);
    expect(await getTwoFactor(back)).toMatchObject({ isOn: false, wasRemoved: false });
    expect(await getTwoFactor(anna)).toMatchObject({ isOn: false, wasRemoved: false });
  });

  test("the notice ends when two-factor login is on again", async () => {
    await turnOnTwoFactor(beat);
    await turnOffTwoFactorFor(anna, beat.userId);
    const back = await signIn("beat@example.ch");
    pass(MINUTE);
    await turnOnTwoFactor(back);
    expect(await getTwoFactor(back)).toEqual({ isOn: true, wasRemoved: false, recoveryCodesLeft: 10 });
  });

  test("links the account issued are void, links that help it stay", async () => {
    await setRole(anna, beat.userId, "admin");
    await turnOnTwoFactor(beat);
    const issued = tokenOf((await createResetLink(beat, anna.userId)).url);
    const help = tokenOf((await createResetLink(anna, beat.userId)).url);
    await turnOffTwoFactorFor(anna, beat.userId);
    await expect(resetPassword({ token: issued, password: PASSWORD })).rejects.toThrow(InvalidTokenError);
    await resetPassword({ token: help, password: "purple lantern orbit" });
  });

  test("there must be something to turn off", async () => {
    await expect(turnOffTwoFactorFor(anna, beat.userId)).rejects.toThrow(TwoFactorStateError);
    expect((await beatsPhone.member()).personId).toBe(beat.personId);
  });
});

describe("the administrator role", () => {
  test("applies at once, and all links the person issued are void when it ends", async () => {
    await setRole(anna, beat.userId, "admin");
    expect((await beatsPhone.member()).role).toBe("admin");
    const promoted = await beatsPhone.member();
    const invitation = tokenOf((await createInvitation(promoted, {})).url);
    const reset = tokenOf((await createResetLink(promoted, anna.userId)).url);
    const fromAnna = tokenOf((await createResetLink(anna, beat.userId)).url);

    await setRole(anna, beat.userId, "member");
    expect((await beatsPhone.member()).role).toBe("member");
    await expect(acceptInvitation({ token: invitation, ...guest("Cleo") })).rejects.toThrow(InvalidTokenError);
    await expect(resetPassword({ token: reset, password: PASSWORD })).rejects.toThrow(InvalidTokenError);
    await resetPassword({ token: fromAnna, password: PASSWORD });
    const types = (await listSecurityEvents(anna)).map(({ type }) => type);
    expect(types).toEqual(expect.arrayContaining(["admin_added", "admin_removed"]));
  });

  test("two administrators demoting each other: one of them stays", async () => {
    await setRole(anna, beat.userId, "admin");
    beat = await beatsPhone.member();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from "user" for update`, async (waiting) => {
      results = [setRole(anna, beat.userId, "member"), setRole(beat, anna.userId, "member")].map(outcome);
      await waiting(2);
    });
    const ended = await Promise.all(results);
    expect(ended.filter((result) => result === "done")).toHaveLength(1);
    expect(ended.find((result) => result !== "done")).toBeInstanceOf(ForbiddenError);
    const admins = await db.select().from(person).where(eq(person.role, "admin"));
    expect(admins).toHaveLength(1);
  });

  test("is not shown to members", async () => {
    await expect(listLogins(beat)).rejects.toThrow(ForbiddenError);
  });
});

describe("removing a login", () => {
  test("ends the sessions and keeps the person, who can be invited again as a member", async () => {
    await setRole(anna, beat.userId, "admin");
    const issued = tokenOf((await createInvitation(await beatsPhone.member(), {})).url);
    await removeLogin(anna, beat.userId);
    await expect(beatsPhone.member()).rejects.toEqual(redirectTo("/login"));
    await expect(acceptInvitation({ token: issued, ...guest("Cleo") })).rejects.toThrow(InvalidTokenError);
    expect((await listPeople(anna)).at(-1)).toMatchObject({ id: beat.personId, name: "Beat", hasLogin: false });
    expect(await listLogins(anna)).toHaveLength(1);
    expect((await listSecurityEvents(anna)).map(({ type, person: name }) => [type, name])).toContainEqual([
      "login_removed",
      "Beat",
    ]);
    expect((await join("Beat", beat.personId)).role).toBe("member");
  });

  test("does not reveal hidden goals to the administrator", async () => {
    await saveGoals(beat, beat.personId, GOALS);
    await removeLogin(anna, beat.userId);
    expect((await listPeople(anna)).at(-1)).toMatchObject({ hasLogin: false, goals: NO_GOALS });
  });

  test("keeps goals that the household could see anyway", async () => {
    await saveGoals(beat, beat.personId, GOALS);
    await setGoalVisibility(beat, beat.personId, true);
    await removeLogin(anna, beat.userId);
    expect((await listPeople(anna)).at(-1)).toMatchObject({ hasLogin: false, goals: GOALS });
  });

  test("lets nobody create links for this login meanwhile", async () => {
    await setRole(anna, beat.userId, "admin");
    beat = await beatsPhone.member();
    const cleo = await join("Cleo");
    let results: Promise<unknown>[] = [];
    // The removal stops here, after it has locked the login and its links.
    await whileLocked(sql`select 1 from person where id = ${cleo.personId} for update`, async (waiting) => {
      results = [outcome(removeLogin(anna, cleo.userId))];
      await waiting(1);
      results.push(outcome(createResetLink(beat, cleo.userId)));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", expect.any(NotFoundError)]);
  });
});

describe("open invitations", () => {
  test("are listed with whom they are for, and can be withdrawn", async () => {
    const [mia] = await db.insert(person).values({ householdId: anna.householdId, name: "Mia" }).returning();
    await createInvitation(anna, { personId: mia!.id });
    pass(1000);
    const { url } = await createInvitation(anna, {});
    const open = await listInvitations(anna);
    expect(open).toEqual([
      { id: expect.any(String), personId: null, name: null, expiresAt: new Date(Date.now() + 7 * 24 * 60 * MINUTE) },
      { id: expect.any(String), personId: mia!.id, name: "Mia", expiresAt: expect.any(Date) },
    ]);

    await revokeInvitation(anna, open[0]!.id);
    await expect(acceptInvitation({ token: tokenOf(url), ...guest("Cleo") })).rejects.toThrow(InvalidTokenError);
    expect((await listInvitations(anna)).map(({ name }) => name)).toEqual(["Mia"]);
    await expect(revokeInvitation(anna, open[0]!.id)).rejects.toThrow(NotFoundError);
    pass(7 * 24 * 60 * MINUTE);
    expect(await listInvitations(anna)).toEqual([]);
  });

  test("belong to the administrators of the household", async () => {
    await createInvitation(anna, {});
    const { id } = (await listInvitations(anna))[0]!;
    await expect(listInvitations(beat)).rejects.toThrow(ForbiddenError);
    await expect(revokeInvitation(beat, id)).rejects.toThrow(ForbiddenError);
    const elsewhere = { ...anna, householdId: crypto.randomUUID() };
    expect(await listInvitations(elsewhere)).toEqual([]);
    await expect(revokeInvitation(elsewhere, id)).rejects.toThrow(NotFoundError);
  });
});
