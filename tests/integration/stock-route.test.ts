import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET, PUT } from "@/app/(app)/vorrat/[id]/route";
import { setRegularAction, setTrackingAction, undoAction } from "@/app/(app)/vorrat/actions";
import { PERSON_HEADER } from "@/person-header";
import type { MemberCtx } from "@/server/ctx";
import { createFood } from "@/server/foods";
import { getPantryFood } from "@/server/pantry";
import { recordChange } from "@/server/stock";
import { emptyDatabase, formOf, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("next/cache", () => ({ refresh: () => {} }));

let database: Awaited<ReturnType<typeof startDatabase>>;
let browser: Browser;
let anna: MemberCtx;
let milk: string;
let rice: string;
const somebodyElse = crypto.randomUUID();

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  browser = new Browser();
  anna = await setupAdmin(browser);
  const per100g = { kcal: 64, protein: 3, fat: 3, carbs: 5 };
  milk = await createFood(anna, { name: "Milch", section: "milch_eier", per100g });
  rice = await createFood(anna, { name: "Reis", section: "vorrat", per100g });
});

const answerOf = async (response: Response) => [response.status, await response.json()];
const at = (food: string) => ({ params: Promise.resolve({ id: food }) });
const read = (food: string, person = anna.personId, by = browser) =>
  by.run(() => GET(new Request("http://localhost:3000/vorrat", { headers: { [PERSON_HEADER]: person } }), at(food))).then(answerOf);
const say = (food: string, said: unknown, person = anna.personId, by = browser) => {
  const body = JSON.stringify(said);
  const headers = { "content-length": String(body.length), [PERSON_HEADER]: person };
  return by.run(() => PUT(new Request("http://localhost:3000/vorrat", { method: "PUT", body, headers }), at(food))).then(answerOf);
};

test("a food can be read and entered by the person of the page", async () => {
  expect(await say(milk, { state: "low", seenAt: null })).toMatchObject([200, { details: { state: "low" } }]);
  expect(await read(milk)).toMatchObject([200, { details: { state: "low", changes: [{ state: "low" }] } }]);
  expect(await say(rice, { grams: 500, seen: 0, seenAt: null })).toMatchObject([200, { details: { grams: 500 } }]);
  expect(await say(rice, { grams: 300, seen: 0, seenAt: null })).toMatchObject([409, { error: "stockChanged", details: { grams: 500 } }]);
  expect(await read(crypto.randomUUID())).toEqual([404, { error: "notFound" }]);
});

test("nothing is saved under the name of whoever has signed in since", async () => {
  expect(await say(milk, { state: "low", seenAt: null }, somebodyElse)).toEqual([409, { error: "otherPerson" }]);
  expect(await read(milk, somebodyElse)).toEqual([409, { error: "otherPerson" }]);
  expect(await say(milk, { state: "low", seenAt: null }, "")).toEqual([409, { error: "otherPerson" }]);
  expect(await say(milk, { state: "low", seenAt: null }, anna.personId, new Browser())).toEqual([401, { error: "signedOut" }]);
  const change = await recordChange(anna, { reason: "check", foodId: milk, state: "low" });
  const before = await getPantryFood(anna, milk);
  for (const [action, fields] of [
    [undoAction, { change }], [setTrackingAction, { tracking: "amount" }], [setRegularAction, { regular: "yes" }],
  ] as const) {
    const act = (person: string) => browser.run(() => action({}, formOf({ food: milk, person, ...fields })));
    expect(await act(somebodyElse)).toEqual({ error: "otherPerson" });
    expect(await act("")).toEqual({ error: "otherPerson" });
    expect(await getPantryFood(anna, milk)).toMatchObject({ state: "low", tracking: "simple", regular: false, changes: before.changes });
  }
  expect(await browser.run(() => undoAction({}, formOf({ food: milk, person: anna.personId, change })))).toMatchObject({ details: { state: null } });
});
