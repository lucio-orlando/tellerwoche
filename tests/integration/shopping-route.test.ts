import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GET, POST } from "@/app/api/shopping/route";
import { PERSON_HEADER } from "@/app/api/shopping/person-header";
import { addDays, todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createList } from "@/server/shopping";
import type { ItemOp } from "@/server/shopping-ops";
import { emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
let browser: Browser;
let anna: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  browser = new Browser();
  anna = await setupAdmin(browser);
});

const answerOf = async (response: Response) => [response.status, await response.json()];
const URL = "http://localhost:3000/api/shopping";
/** `person` is for whom the page was made. */
const read = (by = browser, person = anna.personId) =>
  by.run(() => GET(new Request(URL, { headers: { [PERSON_HEADER]: person } }))).then(answerOf);
const send = (
  body: string,
  { by = browser, person = anna.personId, headers = { "content-length": String(body.length) } as Record<string, string> } = {},
) => by.run(() => POST(new Request(URL, { method: "POST", body, headers: { ...headers, [PERSON_HEADER]: person } }))).then(answerOf);
const start = () => createList(anna, { endDate: addDays(todayInZurich(), 3), carryOver: true, replaces: null });
const adding = (listId: string, text = "Kerzen"): ItemOp => ({
  kind: "add_manual", opId: crypto.randomUUID(), itemId: crypto.randomUUID(), at: new Date().toISOString(), listId, text,
});

test("the list can be read, also if there is none", async () => {
  expect(await read()).toEqual([200, null]);
  const id = await start();
  expect(await read()).toMatchObject([200, { id, items: [] }]);
});

test("a change is answered with the list as it is then", async () => {
  const op = adding(await start());
  expect(await send(JSON.stringify(op))).toMatchObject([200, { result: "applied", list: { items: [{ text: "Kerzen" }] } }]);
  expect(await send(JSON.stringify(op))).toMatchObject([200, { result: "duplicate", list: { items: [{ text: "Kerzen" }] } }]);
  const gone = { kind: "set_state", opId: crypto.randomUUID(), at: op.at, itemIds: [crypto.randomUUID()], state: "bought", grams: null };
  expect(await send(JSON.stringify(gone))).toMatchObject([200, { result: "rejected", reason: "gone", list: { items: [{ text: "Kerzen" }] } }]);
});

test("what cannot be read or is far too long is refused", async () => {
  const listId = await start();
  expect(await send("{")).toEqual([400, { error: "invalidInput" }]);
  expect(await send(JSON.stringify({ kind: "nonsense" }))).toEqual([400, { error: "invalidInput" }]);
  expect(await send(JSON.stringify(adding(listId, "x".repeat(201))))).toEqual([400, { error: "invalidText" }]);
  expect(await send(JSON.stringify(adding(listId, "x".repeat(60_000))))).toEqual([413, { error: "invalidInput" }]);
  // Nobody knows how long it is.
  expect(await send(JSON.stringify(adding(listId)), { headers: {} })).toEqual([413, { error: "invalidInput" }]);
  expect(await read()).toMatchObject([200, { items: [] }]);
});

test("nobody gets anything without being signed in", async () => {
  const op = adding(await start());
  expect(await read(new Browser())).toEqual([401, null]);
  expect(await send(JSON.stringify(op), { by: new Browser() })).toEqual([401, null]);
  expect(await read()).toMatchObject([200, { items: [] }]);
});

test("what somebody has ticked is not booked under the name of whoever signs in after them", async () => {
  const op = JSON.stringify(adding(await start()));
  const beat = { person: crypto.randomUUID() };
  expect(await send(op, beat)).toEqual([409, null]);
  expect(await read(browser, beat.person)).toEqual([409, null]);
  expect(await send(op, { person: "" })).toEqual([409, null]);
  expect(await read()).toMatchObject([200, { items: [] }]);
  // The same request counts once the right person is back.
  expect(await send(op)).toMatchObject([200, { result: "applied" }]);
});
