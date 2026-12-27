import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { savePersonAction } from "@/app/(app)/einstellungen/actions";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { createInvitation } from "@/server/access-tokens";
import { acceptInvitation } from "@/server/accounts";
import type { MemberCtx } from "@/server/ctx";
import { ForbiddenError, NotFoundError } from "@/server/errors";
import {
  getManagedGoals,
  listPeople,
  needsWelcome,
  removePerson,
  saveGoals,
  savePerson,
  setGoalVisibility,
} from "@/server/people";
import type { Goals } from "@/server/person-rows";
import { emptyDatabase, formOf, PASSWORD, setupAdmin, signIn, startDatabase, tokenOf } from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: () => {} }));

let database: Awaited<ReturnType<typeof startDatabase>>;
let annasBrowser: Browser;
let anna: MemberCtx;
let beat: MemberCtx;
let miaId: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  annasBrowser = new Browser();
  anna = await setupAdmin(annasBrowser);
  await acceptInvitation({
    token: tokenOf((await createInvitation(anna, {})).url),
    name: "Beat",
    email: "beat@example.ch",
    password: PASSWORD,
  });
  beat = await signIn("beat@example.ch");
  miaId = await savePerson(anna, { name: "Mia" });
});

const GOALS: Goals = { kcal: 2613, protein: 161, fat: 87, carbs: 287 };
const NO_GOALS: Goals = { kcal: null, protein: null, fat: null, carbs: null };
const seenBy = async (viewer: MemberCtx, id: string) => (await listPeople(viewer)).find((view) => view.id === id);

async function strangerInAnotherHousehold() {
  const [other] = await db.insert(household).values({ name: "Andere" }).returning();
  const [ida] = await db.insert(person).values({ householdId: other!.id, name: "Ida" }).returning();
  return ida!.id;
}

describe("people", () => {
  test("everyone sees the people of their own household, in the order they came", async () => {
    await strangerInAnotherHousehold();
    const expected = [
      { id: anna.personId, name: "Anna", hasLogin: true, goals: NO_GOALS, goalsHidden: false },
      { id: beat.personId, name: "Beat", hasLogin: true, goals: null, goalsHidden: true },
      { id: miaId, name: "Mia", hasLogin: false, goals: NO_GOALS, goalsHidden: false },
    ];
    expect(await listPeople(anna)).toEqual(expected);
    expect((await listPeople(beat)).map(({ name, goalsHidden }) => [name, goalsHidden])).toEqual([
      ["Anna", true],
      ["Beat", false],
      ["Mia", true],
    ]);
  });

  test("a person who is added again after a lost answer is there once, also at the same moment", async () => {
    const newId = crypto.randomUUID();
    const add = () => savePerson(anna, { name: "Nora", newId });
    expect(await Promise.all([add(), add()])).toEqual([newId, newId]);
    expect(await add()).toBe(newId);
    expect((await listPeople(anna)).filter(({ name }) => name === "Nora")).toHaveLength(1);
    await expect(savePerson(anna, { name: "Nora", newId: "1" })).rejects.toThrow(ZodError);
    await expect(savePerson(beat, { name: "Nora", newId })).rejects.toThrow(ForbiddenError);
    await removePerson(anna, newId);
    await expect(add()).rejects.toThrow(NotFoundError);
  });

  test("members rename only themselves, administrators everyone", async () => {
    expect(await savePerson(beat, { id: beat.personId, name: "  Beatus " })).toBe(beat.personId);
    expect((await seenBy(anna, beat.personId))!.name).toBe("Beatus");
    await expect(savePerson(beat, { id: miaId, name: "Mila" })).rejects.toThrow(ForbiddenError);
    await expect(savePerson(beat, { name: "Neu" })).rejects.toThrow(ForbiddenError);
    await savePerson(anna, { id: beat.personId, name: "Beat" });
    await savePerson(anna, { id: miaId, name: "Mila" });
    expect((await listPeople(anna)).map(({ name }) => name)).toEqual(["Anna", "Beat", "Mila"]);
  });

  test("a name is needed, and at most 100 characters long", async () => {
    for (const name of ["", "   ", "x".repeat(101)]) {
      await expect(savePerson(anna, { name })).rejects.toThrow(ZodError);
    }
  });
});

describe("goals", () => {
  test("hidden goals are complete for their owner and missing for everyone else", async () => {
    await saveGoals(beat, beat.personId, GOALS);
    for (const hide of [async () => {}, () => setGoalVisibility(beat, beat.personId, false)]) {
      await hide();
      expect(await seenBy(beat, beat.personId)).toMatchObject({ goals: GOALS, goalsHidden: false });
      // Not even the administrator.
      expect(await seenBy(anna, beat.personId)).toMatchObject({ goals: null, goalsHidden: true });
    }
    await setGoalVisibility(beat, beat.personId, true);
    expect(await seenBy(anna, beat.personId)).toMatchObject({ goals: GOALS, goalsHidden: false });
  });

  test("the administrator manages the goals of a person without a login", async () => {
    await saveGoals(anna, miaId, GOALS);
    expect(await seenBy(anna, miaId)).toMatchObject({ goals: GOALS, goalsHidden: false });
    expect(await seenBy(beat, miaId)).toMatchObject({ goals: null, goalsHidden: true });
    await setGoalVisibility(anna, miaId, true);
    expect(await seenBy(beat, miaId)).toMatchObject({ goals: GOALS, goalsHidden: false });
  });

  test("can be loaded for editing only by those who may change them", async () => {
    await saveGoals(beat, beat.personId, GOALS);
    await setGoalVisibility(beat, beat.personId, true);
    expect(await getManagedGoals(beat, beat.personId)).toEqual({ goals: GOALS, isVisible: true });
    expect(await getManagedGoals(anna, miaId)).toEqual({ goals: NO_GOALS, isVisible: null });
    await expect(getManagedGoals(anna, beat.personId)).rejects.toThrow(ForbiddenError);
    await expect(getManagedGoals(beat, miaId)).rejects.toThrow(ForbiddenError);
    await expect(getManagedGoals(anna, await strangerInAnotherHousehold())).rejects.toThrow(NotFoundError);
  });

  test("nobody changes the goals or the visibility of someone with a login", async () => {
    await setGoalVisibility(beat, beat.personId, false);
    await expect(saveGoals(beat, anna.personId, GOALS)).rejects.toThrow(ForbiddenError);
    await expect(saveGoals(beat, miaId, GOALS)).rejects.toThrow(ForbiddenError);
    await expect(saveGoals(anna, beat.personId, GOALS)).rejects.toThrow(ForbiddenError);
    await expect(setGoalVisibility(beat, miaId, true)).rejects.toThrow(ForbiddenError);
    await expect(setGoalVisibility(anna, beat.personId, true)).rejects.toThrow(ForbiddenError);
    expect(await seenBy(anna, beat.personId)).toMatchObject({ goals: null, goalsHidden: true });
    expect(await seenBy(anna, anna.personId)).toMatchObject({ goals: NO_GOALS });
  });

  test("people of another household do not exist", async () => {
    const strangerId = await strangerInAnotherHousehold();
    await expect(savePerson(anna, { id: strangerId, name: "Neu" })).rejects.toThrow(NotFoundError);
    await expect(saveGoals(anna, strangerId, GOALS)).rejects.toThrow(NotFoundError);
    await expect(setGoalVisibility(anna, strangerId, true)).rejects.toThrow(NotFoundError);
    const [ida] = await db.select().from(person).where(eq(person.id, strangerId));
    expect(ida).toMatchObject({ name: "Ida", goalKcal: null, goalsVisible: null });
  });

  test("each goal can be left out, and must otherwise be a whole number from 0", async () => {
    const partly = { kcal: 0, protein: 120, fat: null, carbs: null };
    await saveGoals(anna, anna.personId, partly);
    expect((await seenBy(anna, anna.personId))!.goals).toEqual(partly);
    for (const wrong of [-1, 0.5, 20_001, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const key of ["kcal", "protein", "fat", "carbs"]) {
        await expect(saveGoals(anna, anna.personId, { ...NO_GOALS, [key]: wrong })).rejects.toThrow(ZodError);
      }
    }
    expect((await seenBy(anna, anna.personId))!.goals).toEqual(partly);
    await saveGoals(anna, anna.personId, NO_GOALS);
    expect((await seenBy(anna, anna.personId))!.goals).toEqual(NO_GOALS);
  });

  test("a failed save says nothing about the goals", async () => {
    await db.execute(sql`alter table person add constraint broken check (goal_kcal is null) not valid`);
    try {
      const failure = await saveGoals(anna, anna.personId, GOALS).catch((error: unknown) => error);
      expect(failure).toMatchObject({ name: "DatabaseError" });
      expect(JSON.stringify([String(failure), (failure as Error).stack, { ...(failure as object) }])).not.toMatch(/2613|161|287/);
    } finally {
      await db.execute(sql`alter table person drop constraint broken`);
    }
  });
});

describe("a name and goals that are saved together", () => {
  const TYPED = { name: "Mia-Sophie", kcal: "2000", protein: "100", fat: "", carbs: "" };
  const save = (personId: string, typed = {}) =>
    annasBrowser.run(() => savePersonAction({}, formOf({ personId, ...TYPED, ...typed })));
  const stored = async (id: string) => {
    const [row] = await db.select().from(person).where(eq(person.id, id));
    return { name: row!.name, kcal: row!.goalKcal, protein: row!.goalProtein };
  };

  test("are both stored", async () => {
    expect(await save(miaId)).toEqual({ success: "saved", values: TYPED });
    expect(await stored(miaId)).toEqual({ name: "Mia-Sophie", kcal: 2000, protein: 100 });
  });

  test.each([
    ["a goal that is no number", { kcal: "a lot" }, { error: "invalidGoals", fields: ["kcal"] }],
    ["an empty name", { name: "" }, { error: "invalidInput" }],
  ])("%s changes neither of them, and what was typed comes back", async (_, typed, answer) => {
    expect(await save(miaId, typed)).toEqual({ ...answer, values: { ...TYPED, ...typed } });
    expect(await stored(miaId)).toEqual({ name: "Mia", kcal: null, protein: null });
  });

  test("stay as they are for somebody who has got a login by now", async () => {
    expect(await save(beat.personId)).toMatchObject({ error: expect.any(String) });
    expect(await stored(beat.personId)).toEqual({ name: "Beat", kcal: null, protein: null });
  });
});

describe("the choice of who sees one's goals", () => {
  test("is asked once", async () => {
    expect(await needsWelcome(beat)).toBe(true);
    await setGoalVisibility(beat, beat.personId, false);
    expect(await needsWelcome(beat)).toBe(false);
    expect(await needsWelcome(anna)).toBe(true);
  });

  test("belongs to the person as soon as they get a login", async () => {
    await saveGoals(anna, miaId, GOALS);
    await setGoalVisibility(anna, miaId, true);
    const { url } = await createInvitation(anna, { personId: miaId });
    await acceptInvitation({ token: tokenOf(url), name: "Mia", email: "mia@example.ch", password: PASSWORD });
    const mia = await signIn("mia@example.ch");
    expect(mia.personId).toBe(miaId);
    expect(await needsWelcome(mia)).toBe(true);
    expect(await seenBy(mia, miaId)).toMatchObject({ goals: GOALS });
    expect(await seenBy(anna, miaId)).toMatchObject({ hasLogin: true, goals: null, goalsHidden: true });
    await expect(saveGoals(anna, miaId, NO_GOALS)).rejects.toThrow(ForbiddenError);
  });
});
