import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { addDays, timeInZurich } from "@/domain/dates";
import { SECTIONS } from "@/domain/food";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { createFood } from "@/server/foods";
import { getSections, saveSections, type ShopSection } from "@/server/sections";
import { startDatabase, whileLocked } from "./auth-helpers";
import { addItem, newList, readList, shown } from "./list-helpers";
import { grams, newDish, newHousehold, outcome, plan } from "./plan-helpers";

const TODAY = "2026-12-30";

let database: Awaited<ReturnType<typeof startDatabase>>;
let home: MemberCtx;
let neighbours: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: timeInZurich(TODAY, "12:00") });
  await db.delete(household);
  home = { ...(await newHousehold("Anna")), role: "admin" };
  neighbours = { ...(await newHousehold("Nora")), role: "admin" };
  return () => void vi.useRealTimers();
});

const usual: ShopSection[] = SECTIONS.map((section) => ({ section, label: null }));
const drinksFirst: ShopSection[] = [
  { section: "getraenke", label: "Getränkemarkt" },
  ...usual.filter(({ section }) => section !== "getraenke"),
];

test("the sections have the usual order and no names of their own at first", async () => {
  expect(await getSections(home)).toEqual(usual);
});

test("administrators rename and reorder them, for their household only", async () => {
  await saveSections(home, drinksFirst, usual);
  expect(await getSections(home)).toEqual(drinksFirst);
  expect(await getSections(neighbours)).toEqual(usual);
  await saveSections(home, usual, drinksFirst);
  expect(await getSections(home)).toEqual(usual);
});

test("a name is one tidy line, and an empty one is none", async () => {
  const [first, ...others] = usual as [ShopSection, ...ShopSection[]];
  await saveSections(home, [{ ...first, label: "  Obst \n & <b>Gemüse</b> " }, ...others], usual);
  expect((await getSections(home))[0]!.label).toBe("Obst & <b>Gemüse</b>");
  await saveSections(home, [{ ...first, label: "  " }, ...others], await getSections(home));
  expect(await getSections(home)).toEqual(usual);
});

test("members only read them", async () => {
  const beat: MemberCtx = { ...home, role: "member" };
  await expect(saveSections(beat, drinksFirst, usual)).rejects.toThrow(ForbiddenError);
  expect(await getSections(beat)).toEqual(usual);
});

test("each section has to be there once, with a name of at most 40 letters", async () => {
  const wrong: Record<string, ShopSection[]> = {
    "one missing": usual.slice(1),
    "one twice": [...usual.slice(1), usual[1]!],
    "one too many": [...usual, usual[0]!],
    unknown: [...usual.slice(1), { section: "garage" as never, label: null }],
    "too long": [{ ...usual[0]!, label: "x".repeat(41) }, ...usual.slice(1)],
  };
  for (const [name, sections] of Object.entries(wrong)) {
    await expect(saveSections(home, sections, usual), name).rejects.toThrow(ZodError);
  }
  expect(await getSections(home)).toEqual(usual);
});

test("whoever has not seen the last change does not overwrite it", async () => {
  await saveSections(home, drinksFirst, usual);
  await expect(saveSections(home, [...usual].reverse(), usual)).rejects.toThrow(ConflictError);
  expect(await getSections(home)).toEqual(drinksFirst);
});

test("saving again after a lost answer finds it done", async () => {
  await saveSections(home, drinksFirst, usual);
  await saveSections(home, drinksFirst, usual);
  expect(await getSections(home)).toEqual(drinksFirst);
});

test("of two first changes at the same moment, one wins and the other is told", async () => {
  let results: Promise<unknown>[] = [];
  await whileLocked(sql`select 1 from household where id = ${home.householdId} for update`, async (waiting) => {
    results = [drinksFirst, [...usual].reverse()].map((sections) => outcome(saveSections(home, sections, usual)));
    await waiting(2);
  });
  const ends = await Promise.all(results);
  expect(ends).toContain("done");
  expect(ends).toContainEqual(expect.any(ConflictError));
});

test("the shopping list follows the order", async () => {
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const rice = await createFood(home, { name: "Reis", section: "vorrat", per100g });
  const leek = await createFood(home, { name: "Lauch", section: "gemuese_fruechte", per100g });
  await plan(home, { date: addDays(TODAY, 1), recipeId: await newDish(home, [grams(300, rice), grams(200, leek)]), eaters: [home.personId], servingsToCook: 2 });
  await newList(home, addDays(TODAY, 3));
  await addItem(home, (await shown(home)).id, "Kerzen");
  expect(await readList(home)).toEqual(["Lauch 200", "Reis 300", "Kerzen"]);
  await saveSections(home, [...usual].reverse(), usual);
  expect(await readList(home)).toEqual(["Kerzen", "Reis 300", "Lauch 200"]);
});
