import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { plannedMeal } from "@/db/schema/plan";
import { addDays } from "@/domain/dates";
import { createInvitation, createResetLink, InvalidTokenError, listInvitations } from "@/server/access-tokens";
import { acceptInvitation, resetPassword } from "@/server/accounts";
import { ConfirmationRequiredError } from "@/server/confirmation";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { createFood } from "@/server/foods";
import { listLogins, removeLogin, setRole } from "@/server/logins";
import { getManagedGoals, listPeople, removePerson, saveGoals, savePerson, setGoalVisibility } from "@/server/people";
import { getWeek, saveMeal } from "@/server/plan";
import { listSecurityEvents } from "@/server/security-events";
import { countRows, emptyDatabase, PASSWORD, redirectTo, setupAdmin, signIn, startDatabase, tokenOf, whileLocked } from "./auth-helpers";
import { Browser } from "./browser";
import { newList, readList } from "./list-helpers";
import { grams, mealOf, newDish, newPerson, outcome, plan, sharesOf } from "./plan-helpers";
import { storedMeal } from "./stock-helpers";

vi.mock("next/headers", () => import("./next-headers"));

const TODAY = "2026-12-30";
const [YESTERDAY, TOMORROW] = [addDays(TODAY, -1), addDays(TODAY, 1)];
const GOALS = { kcal: 3000, protein: 161, fat: 87, carbs: 287 };
const NO_GOALS = { kcal: null, protein: null, fat: null, carbs: null };

let database: Awaited<ReturnType<typeof startDatabase>>;
let anna: MemberCtx;
let beat: MemberCtx;
let beatsPhone: Browser;
let mia: string;
let dish: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  anna = await setupAdmin();
  beatsPhone = new Browser();
  beat = await join("Beat", beatsPhone);
  mia = await newPerson(anna, "Mia");
  const rice = await createFood(anna, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
  dish = await newDish(anna, [grams(400, rice)]);
  return () => void vi.useRealTimers();
});

const login = (name: string) => ({ name, email: `${name.toLowerCase()}@example.ch`, password: PASSWORD });
async function join(name: string, browser = new Browser()) {
  await acceptInvitation({ token: tokenOf((await createInvitation(anna, {})).url), ...login(name) });
  return signIn(login(name).email, PASSWORD, browser);
}
const names = async () => (await listPeople(anna)).map(({ name }) => name);
const everybody = () => [anna.personId, beat.personId, mia];
const totalsOn = async (date: string, viewer = anna) =>
  (await getWeek(viewer, date)).days.find((day) => day.date === date)!.totals;

describe("who may remove whom", () => {
  test("an administrator, after a fresh confirmation", async () => {
    await expect(removePerson(beat, mia)).rejects.toThrow(ForbiddenError);
    vi.setSystemTime(Date.now() + 5 * 60_000 + 1000);
    await expect(removePerson(anna, mia)).rejects.toThrow(ConfirmationRequiredError);
    expect(await names()).toEqual(["Anna", "Beat", "Mia"]);
  });

  test("nobody themselves, not even beside another administrator", async () => {
    await setRole(anna, beat.userId, "admin");
    for (const own of [anna.personId, anna.personId.toUpperCase()]) await expect(removePerson(anna, own)).rejects.toThrow(ForbiddenError);
    expect(await countRows("user")).toBe(2);
    expect(await names()).toHaveLength(3);
  });

  test("two administrators removing each other: one of them stays", async () => {
    await setRole(anna, beat.userId, "admin");
    beat = await beatsPhone.member();
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from "user" for update`, async (waiting) => {
      results = [outcome(removePerson(anna, beat.personId)), outcome(removePerson(beat, anna.personId))];
      await waiting(2);
    });
    const ended = await Promise.all(results);
    expect(ended.filter((result) => result === "done")).toHaveLength(1);
    expect(await db.select().from(person).where(eq(person.role, "admin"))).toHaveLength(1);
  });

  test("nobody in another household, and nobody twice", async () => {
    const [other] = await db.insert(household).values({ name: "Andere" }).returning();
    const stranger = await newPerson({ ...anna, householdId: other!.id }, "Ida");
    await expect(removePerson(anna, stranger)).rejects.toThrow(NotFoundError);
    await removePerson(anna, mia.toUpperCase());
    await expect(removePerson(anna, mia)).rejects.toThrow(NotFoundError);
    expect(await db.select().from(person).where(eq(person.id, stranger))).toMatchObject([{ name: "Ida", removedAt: null }]);
  });
});

describe("a removed person", () => {
  test("is signed out, has no login, and no link brings them back", async () => {
    await setRole(anna, beat.userId, "admin");
    beat = await beatsPhone.member();
    const issued = tokenOf((await createInvitation(beat, {})).url);
    const reset = tokenOf((await createResetLink(anna, beat.userId)).url);
    await removePerson(anna, beat.personId);
    await expect(beatsPhone.member()).rejects.toEqual(redirectTo("/login"));
    await expect(signIn("beat@example.ch")).rejects.toThrow();
    await expect(resetPassword({ token: reset, password: PASSWORD })).rejects.toThrow(InvalidTokenError);
    await expect(acceptInvitation({ token: issued, ...login("Cleo") })).rejects.toThrow(InvalidTokenError);
    expect(await listLogins(anna)).toHaveLength(1);
    // The address is free again.
    expect((await join("Beat")).personId).not.toBe(beat.personId);
  });

  test("without a login cannot use an invitation from before", async () => {
    const token = tokenOf((await createInvitation(anna, { personId: mia })).url);
    await removePerson(anna, mia);
    await expect(acceptInvitation({ token, ...login("Mia") })).rejects.toThrow(InvalidTokenError);
    expect(await listInvitations(anna)).toEqual([]);
  });

  test("can no longer be found, changed, invited or planned for", async () => {
    await removePerson(anna, mia);
    expect(await names()).toEqual(["Anna", "Beat"]);
    const attempts = [
      () => savePerson(anna, { id: mia, name: "Mila" }),
      () => getManagedGoals(anna, mia),
      () => saveGoals(anna, mia, GOALS),
      () => setGoalVisibility(anna, mia, true),
      () => createInvitation(anna, { personId: mia }),
      () => plan(anna, { date: TODAY, recipeId: dish, eaters: [anna.personId, mia] }),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(NotFoundError);
  });

  test("leaves no goals behind, and still has a name in the activities", async () => {
    await saveGoals(beat, beat.personId, GOALS);
    await removePerson(anna, beat.personId);
    expect(await db.select().from(person).where(eq(person.id, beat.personId))).toMatchObject([
      { name: "Beat", role: "member", userId: null, goalKcal: null, goalProtein: null, goalFat: null, goalCarbs: null },
    ]);
    expect((await listSecurityEvents(anna)).events).toContainEqual(expect.objectContaining({ type: "person_removed", person: "Beat", actor: "Anna" }));
  });

  test("is in the activities also without a login, and not as a login that was removed", async () => {
    await removePerson(anna, mia);
    await removePerson(anna, beat.personId);
    const removals = (await listSecurityEvents(anna)).events.filter(({ type }) => type.endsWith("_removed"));
    expect(removals.map(({ type, person: name, actor }) => [type, name, actor]).sort()).toEqual([
      ["person_removed", "Beat", "Anna"], ["person_removed", "Mia", "Anna"],
    ]);
  });

  test("a failure undoes everything", async () => {
    await db.execute(sql`alter table security_event add constraint broken check (type <> 'person_removed') not valid`);
    try {
      await expect(removePerson(anna, beat.personId)).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table security_event drop constraint broken`);
    }
    expect((await beatsPhone.member()).personId).toBe(beat.personId);
    expect(await names()).toHaveLength(3);
  });

  test.each(["the removal", "the acceptance"])("who accepts an invitation at the same moment, %s first", async (first) => {
    const token = tokenOf((await createInvitation(anna, { personId: mia })).url);
    const work = [() => removePerson(anna, mia), () => acceptInvitation({ token, ...login("Mia") })];
    const order = first === "the removal" ? [0, 1] : [1, 0];
    const results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from person where id = ${mia} for update`, async (waiting) => {
      for (const [i, index] of order.entries()) {
        results[index] = outcome(work[index]!());
        await waiting(i + 1);
      }
    });
    const expected = first === "the removal" ? ["done", expect.any(InvalidTokenError)] : [expect.any(ConflictError), "done"];
    expect(await Promise.all(results)).toEqual(expected);
  });
});

describe("the plan without them", () => {
  test("past meals keep their figures and the name, coming ones are split again", async () => {
    await setGoalVisibility(anna, mia, true);
    const at = (date: string) => plan(anna, { date, recipeId: dish, eaters: everybody(), servingsToCook: 4 });
    const [past, today, later] = [await at(YESTERDAY), await at(TODAY), await at(TOMORROW)];
    const [shares, before] = [await sharesOf(past), await totalsOn(YESTERDAY)];
    await removePerson(anna, mia);
    expect(await sharesOf(past)).toEqual(shares);
    expect(await totalsOn(YESTERDAY)).toEqual(before);
    expect(before.map(({ personId }) => personId)).toEqual([anna.personId, mia]);
    expect((await getWeek(anna, YESTERDAY)).people).toContainEqual(expect.objectContaining({ id: mia, name: "Mia", isRemoved: true, goals: NO_GOALS }));
    // Still cooked for four, so another serving is left over.
    for (const [id, date] of [[today, TODAY], [later, TOMORROW]] as const) {
      expect(await sharesOf(id)).toEqual({ [anna.personId]: 2500, [beat.personId]: 2500 });
      expect(await mealOf(anna, id, date)).toMatchObject({ leftoverShare: 5000, version: 2, sharesByHand: false });
      expect((await totalsOn(date)).map(({ personId }) => personId)).toEqual([anna.personId]);
    }
  });

  test.each<[string, string, boolean | null, string[]]>([
    ["a child without any choice", "Mia", null, ["Mia"]],
    ["a child whose totals the household does not see", "Mia", false, ["Mia"]],
    ["a child whose totals everybody sees", "Mia", true, ["Mia", "Cleo"]],
    ["a member without any choice", "Beat", null, []],
    ["a member who hides them", "Beat", false, []],
    ["a member who shows them", "Beat", true, ["Beat", "Cleo"]],
  ])("whoever could see past totals still can, and nobody else: %s", async (_name, who, goalsVisible, seenBy) => {
    const cleo = await join("Cleo");
    const id = who === "Mia" ? mia : beat.personId;
    await db.update(person).set({ goalsVisible }).where(eq(person.id, id));
    await plan(anna, { date: YESTERDAY, recipeId: dish, eaters: [id] });
    const visible = async () => {
      const [admin, member] = await Promise.all([anna, cleo].map((viewer) => totalsOn(YESTERDAY, viewer)));
      return [admin!, member!].map((totals) => totals.find(({ personId }) => personId === id));
    };
    const before = await visible();
    expect(before.map(Boolean)).toEqual([seenBy.length > 0, seenBy.includes("Cleo")]);
    await removePerson(anna, id);
    expect(await visible()).toEqual(before);
  });

  test("one serving for everybody stays one for everybody, and the list follows", async () => {
    await newList(anna, addDays(TODAY, 5));
    const at = (date: string, more = {}) => plan(anna, { date, recipeId: dish, eaters: everybody(), ...more });
    const ids = [await at(TODAY), await at(TOMORROW, { guests: 1, servingsToCook: 4 }), await at(addDays(TODAY, 2), { servingsToCook: 5 })];
    expect(await readList(anna)).toEqual(["Reis 2400"]);
    await removePerson(anna, mia);
    const cooked = async () => Promise.all(ids.map(async (id) => (await storedMeal(id))!.servingsToCook));
    // Whoever has said how much is cooked keeps that.
    expect(await cooked()).toEqual([2, 3, 5]);
    expect(await sharesOf(ids[0]!)).toEqual({ [anna.personId]: 5000, [beat.personId]: 5000 });
    expect(await storedMeal(ids[0]!)).toMatchObject({ leftoverShare: 0, version: 2 });
    expect(await readList(anna)).toEqual(["Reis 2000"]);
  });

  test("less is cooked, but what is planned of it for others stays as many servings, and theirs is not needed", async () => {
    const id = await plan(anna, { date: TODAY, recipeId: dish, eaters: everybody(), servingsToCook: 5 });
    const rest = await saveMeal(anna, {
      type: "leftover", date: TOMORROW, slot: "snack", sourceMealId: id, shares: { [beat.personId]: 2000, [mia]: 2000 },
    });
    await removePerson(anna, mia);
    expect(await storedMeal(id)).toMatchObject({ servingsToCook: 3, leftoverShare: 3333 });
    expect(await sharesOf(rest)).toEqual({ [beat.personId]: 3333 });
    expect(await storedMeal(rest)).toMatchObject({ version: 2 });
  });

  test("what they ate today stays theirs, and nobody else gets another share of it", async () => {
    await saveGoals(anna, anna.personId, { ...NO_GOALS, kcal: 1000 });
    await saveGoals(beat, beat.personId, { ...NO_GOALS, kcal: 2500 });
    await saveGoals(anna, mia, { ...NO_GOALS, kcal: 4000 });
    const id = await plan(anna, { date: TODAY, slot: "fruehstueck", recipeId: dish, eaters: everybody() });
    const rest = await plan(anna, { date: TODAY, recipeId: dish, eaters: everybody() });
    const shares = await sharesOf(id);
    expect(shares[anna.personId]).toBeLessThan(1400);
    // It is over, but still planned: a meal only counts as cooked once the day is.
    await saveGoals(anna, anna.personId, { ...NO_GOALS, kcal: 2500 });
    await removePerson(anna, mia);
    expect(await sharesOf(id)).toEqual(shares);
    expect(await storedMeal(id)).toMatchObject({ status: "cooked", servingsToCook: 3, leftoverShare: 0 });
    // Dinner is still to come.
    expect(await sharesOf(rest)).toEqual({ [anna.personId]: 5000, [beat.personId]: 5000 });
    expect((await mealOf(anna, id, TODAY)).eaters.map(({ personId }) => personId).sort()).toEqual(everybody().sort());
  });

  test("meals split by hand are split automatically again", async () => {
    const id = await plan(anna, {
      date: TOMORROW, recipeId: dish, eaters: everybody(), servingsToCook: 2,
      manualShares: { shares: { [anna.personId]: 1000, [beat.personId]: 2000, [mia]: 7000 }, guestShare: 0, leftoverShare: 0 },
    });
    await removePerson(anna, mia);
    expect(await sharesOf(id)).toEqual({ [anna.personId]: 5000, [beat.personId]: 5000 });
    expect(await mealOf(anna, id, TOMORROW)).toMatchObject({ sharesByHand: false });
  });

  test("their part of leftovers, foods and notes is free, and meals only for them go", async () => {
    const day = { date: TOMORROW, slot: "snack" as const };
    const source = await plan(anna, { date: TODAY, recipeId: dish, eaters: [mia], servingsToCook: 2 });
    const kept = [
      source,
      await saveMeal(anna, { ...day, type: "leftover", sourceMealId: source, shares: { [mia]: 2000, [anna.personId]: 1000 } }),
      await saveMeal(anna, { ...day, type: "note", text: "Kino", eaters: [mia, anna.personId] }),
      await plan(anna, { date: TOMORROW, recipeId: dish, eaters: [mia], guests: 1, servingsToCook: 2 }),
    ];
    await saveMeal(anna, { ...day, type: "leftover", sourceMealId: source, shares: { [mia]: 500 } });
    await saveMeal(anna, { ...day, type: "note", text: "Hort", eaters: [mia] });
    await plan(anna, { date: TOMORROW, recipeId: dish, eaters: [mia] });
    const reminder = await saveMeal(anna, { ...day, type: "note", text: "Fleisch auftauen", eaters: [] });
    await removePerson(anna, mia);
    const left = (await db.select({ id: plannedMeal.id }).from(plannedMeal)).map(({ id }) => id);
    expect(left.sort()).toEqual([...kept, reminder].sort());
    expect(await mealOf(anna, source, TODAY)).toMatchObject({ eaters: [], servingsToCook: 1, leftoverShare: 10_000, leftoverTaken: 2000 });
  });

  test("leftovers that are planned stay, even if the automatic split would leave less", async () => {
    const id = await plan(anna, {
      date: TODAY, recipeId: dish, eaters: [anna.personId, mia], servingsToCook: 2,
      manualShares: { shares: { [anna.personId]: 1000, [mia]: 1000 }, guestShare: 0, leftoverShare: 8000 },
    });
    await saveMeal(anna, { type: "leftover", date: TOMORROW, slot: "snack", sourceMealId: id, shares: { [beat.personId]: 8000 } });
    await removePerson(anna, mia);
    const meal = await mealOf(anna, id, TODAY);
    expect(meal).toMatchObject({ leftoverShare: 8000, leftoverTaken: 8000, eaters: [{ share: 2000 }] });
    // Moving it to another slot is still possible.
    await plan(anna, { id, version: meal.version, date: TODAY, slot: "mittagessen", recipeId: dish, eaters: [anna.personId], servingsToCook: 2 });
    expect(await mealOf(anna, id, TODAY)).toMatchObject({ slot: "mittagessen", leftoverShare: 8000 });
  });

  test("a goal that changes while a dish is split anew counts", async () => {
    await saveGoals(anna, anna.personId, { ...NO_GOALS, kcal: 3000 });
    const id = await plan(anna, {
      date: TODAY, recipeId: dish, eaters: everybody(),
      manualShares: { shares: { [anna.personId]: 1000, [beat.personId]: 2000, [mia]: 7000 }, guestShare: 0, leftoverShare: 0 },
    });
    let results: Promise<unknown>[] = [];
    // The removal stops at its last step, when the dish is split but nobody else can see that.
    await whileLocked(sql`lock table security_event in exclusive mode`, async (waiting) => {
      results = [outcome(removePerson(anna, beat.personId))];
      await waiting(1);
      results.push(outcome(saveGoals(anna, mia, { ...NO_GOALS, kcal: 1000 })));
      await Promise.race([results[1], waiting(2)]);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await sharesOf(id)).toEqual({ [anna.personId]: 7500, [mia]: 2500 });
  });

  test("a meal that somebody has just taken them out of stays", async () => {
    const outing = { type: "note" as const, date: TODAY, slot: "snack" as const, text: "Kino" };
    const id = await saveMeal(anna, { ...outing, eaters: [mia] });
    let results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from planned_meal where id = ${id} for update`, async (waiting) => {
      results = [outcome(saveMeal(anna, { ...outing, id, version: 1, eaters: [] }))];
      await waiting(1);
      results.push(outcome(removePerson(anna, mia)));
      await waiting(2);
    });
    expect(await Promise.all(results)).toEqual(["done", "done"]);
    expect(await mealOf(anna, id, TODAY)).toMatchObject({ title: "Kino", version: 2 });
  });

  test("their part of a leftover goes back to a dish that they do not eat", async () => {
    const id = await plan(anna, {
      date: TODAY, recipeId: dish, eaters: [anna.personId, beat.personId], servingsToCook: 2,
      manualShares: { shares: { [anna.personId]: 1000, [beat.personId]: 1000 }, guestShare: 0, leftoverShare: 8000 },
    });
    await saveMeal(anna, { type: "leftover", date: TOMORROW, slot: "snack", sourceMealId: id, shares: { [mia]: 8000 } });
    await removePerson(anna, beat.personId);
    expect(await sharesOf(id)).toEqual({ [anna.personId]: 2000 });
    await removePerson(anna, mia);
    expect(await sharesOf(id)).toEqual({ [anna.personId]: 5000 });
    expect(await mealOf(anna, id, TODAY)).toMatchObject({ leftoverShare: 5000, leftoverTaken: 0, leftovers: [] });
  });

  test("a past meal can still be changed with them, but nobody removed can be added", async () => {
    const day = { date: YESTERDAY, slot: "snack" as const };
    await saveGoals(anna, mia, { ...NO_GOALS, kcal: 1000 });
    const id = await plan(anna, { date: YESTERDAY, recipeId: dish, eaters: [anna.personId, mia], servingsToCook: 4 });
    const other = await plan(anna, { date: YESTERDAY, recipeId: dish, eaters: [anna.personId] });
    const rest = await saveMeal(anna, { ...day, type: "leftover", sourceMealId: id, shares: { [mia]: 1000 } });
    const shares = await sharesOf(id);
    await removePerson(anna, mia);
    const change = { id, date: YESTERDAY, recipeId: dish, eaters: [anna.personId, mia], servingsToCook: 4 };
    await plan(anna, { ...change, version: 1, slot: "mittagessen" });
    // Her goal is gone, but what she ate is not.
    expect(await sharesOf(id)).toEqual(shares);
    await plan(anna, { ...change, version: 2, date: addDays(YESTERDAY, -1) });
    await plan(anna, { ...change, version: 3, date: addDays(YESTERDAY, -1), servingsToCook: 5 });
    await saveMeal(anna, { ...day, type: "leftover", id: rest, version: 2, sourceMealId: id, shares: { [mia]: 500 } });
    await expect(plan(anna, { ...change, id: other, version: 1 })).rejects.toThrow(NotFoundError);
    await expect(saveMeal(anna, { ...day, type: "note", text: "Kino", eaters: [mia] })).rejects.toThrow(NotFoundError);
  });

  test("somebody who has the meal open is told that it changed", async () => {
    const id = await plan(anna, { date: TODAY, recipeId: dish, eaters: everybody() });
    await removePerson(anna, mia);
    await expect(plan(anna, { id, version: 1, date: TODAY, recipeId: dish, eaters: everybody() })).rejects.toThrow(ConflictError);
  });

  test.each(["the removal", "the meal"])("a meal that is saved at the same moment, %s first", async (first) => {
    const work = [
      () => removePerson(anna, mia),
      () => plan(anna, { date: TODAY, recipeId: dish, eaters: [anna.personId, mia] }),
    ];
    const order = first === "the removal" ? [0, 1] : [1, 0];
    const results: Promise<unknown>[] = [];
    await whileLocked(sql`select 1 from person where id = ${mia} for update`, async (waiting) => {
      for (const [i, index] of order.entries()) {
        results[index] = outcome(work[index]!());
        await waiting(i + 1);
      }
    });
    expect(await Promise.all(results)).toEqual(["done", first === "the removal" ? expect.any(NotFoundError) : "done"]);
    const meals = (await getWeek(anna, TODAY)).days.flatMap((day) => day.meals);
    expect(meals.map(({ eaters }) => eaters.map(({ personId }) => personId))).toEqual(first === "the removal" ? [] : [[anna.personId]]);
  });
});

test("removing only the login deletes hidden goals, and the shares that would tell them", async () => {
  await saveGoals(anna, anna.personId, { ...NO_GOALS, kcal: 1000 });
  await saveGoals(beat, beat.personId, GOALS);
  const id = await plan(anna, { date: TOMORROW, recipeId: dish, eaters: [anna.personId, beat.personId] });
  expect(await sharesOf(id)).toEqual({ [anna.personId]: 2500, [beat.personId]: 7500 });
  await removeLogin(anna, beat.userId);
  expect(await sharesOf(id)).toEqual({ [anna.personId]: 5000, [beat.personId]: 5000 });
});
