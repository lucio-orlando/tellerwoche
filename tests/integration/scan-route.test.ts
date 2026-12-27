import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { DELETE, PUT } from "@/app/api/scan/[id]/route";
import { POST as ASK } from "@/app/api/scan/now/route";
import { POST } from "@/app/api/scan/route";
import { db } from "@/db/client";
import { product, productScan } from "@/db/schema/products";
import type { MemberCtx } from "@/server/ctx";
import { PERSON_HEADER } from "@/person-header";
import { createFood } from "@/server/foods";
import { lookupOpenFoodFacts } from "@/server/open-food-facts";
import { emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";
import { Browser } from "./browser";
import { newCode, newProduct } from "./scan-helpers";
import { gramsOf } from "./stock-helpers";

vi.mock("next/headers", () => import("./next-headers"));
vi.mock("@/server/open-food-facts", () => ({ lookupOpenFoodFacts: vi.fn() }));

let database: Awaited<ReturnType<typeof startDatabase>>;
let browser: Browser;
let anna: MemberCtx;
let rice: string;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  vi.mocked(lookupOpenFoodFacts).mockReset().mockResolvedValue({ product: null, answered: true });
  browser = new Browser();
  anna = await setupAdmin(browser);
  rice = await createFood(anna, { name: "Reis", section: "vorrat", per100g: { kcal: 350, protein: 7, fat: 1, carbs: 78 } });
});

const PATH = "/api/scan";
const send = async (body: string, { by = browser, person = anna.personId, headers = { "content-length": String(body.length) } as Record<string, string> } = {}) => {
  const request = new Request(`http://localhost:3000${PATH}`, { method: "POST", body, headers: { ...headers, [PERSON_HEADER]: person } });
  const response = await by.run(() => POST(request));
  return [response.status, await response.json()];
};
/** Says what the scan with this ID is. */
const put = async (id: string, said: unknown, { by = browser, person = anna.personId } = {}) => {
  const body = typeof said === "string" ? said : JSON.stringify(said);
  const headers = { "content-length": String(body.length), [PERSON_HEADER]: person };
  const request = new Request(`http://localhost:3000${PATH}/${id}`, { method: "PUT", body, headers });
  const response = await by.run(() => PUT(request, { params: Promise.resolve({ id }) }));
  return [response.status, await response.json()];
};
const remove = async (id: string, food?: string, { by = browser, person = anna.personId } = {}) => {
  const address = `http://localhost:3000${PATH}/${id}${food === undefined ? "" : `?food=${food}`}`;
  const request = new Request(address, { method: "DELETE", headers: { [PERSON_HEADER]: person } });
  const response = await by.run(() => DELETE(request, { params: Promise.resolve({ id }) }));
  return [response.status, await response.json()];
};
const ask = async (body: string, { by = browser, person = anna.personId } = {}) => {
  const headers = { "content-length": String(body.length), [PERSON_HEADER]: person };
  const response = await by.run(() => ASK(new Request(`http://localhost:3000${PATH}/now`, { method: "POST", body, headers })));
  return [response.status, await response.json()];
};
const scanOf = (barcode: string, opId: string = crypto.randomUUID()) => JSON.stringify({ opId, barcode });

test("a package is booked once per request, and answered with the stock that results", async () => {
  const opId = crypto.randomUUID();
  const body = scanOf(await newProduct(anna, rice, 500, "Basmati"), opId);
  const booked = {
    result: "booked", scanId: opId, product: { id: expect.any(String), name: "Basmati" }, food: { id: rice, name: "Reis" }, grams: 500, list: "none",
    stock: expect.objectContaining({ id: rice, tracking: "amount", grams: 500 }),
  };
  expect(await send(body)).toEqual([200, booked]);
  expect(await send(body)).toEqual([200, booked]);
  expect(await gramsOf(anna, rice)).toBe(500);
  const code = newCode();
  expect(await send(scanOf(code))).toEqual([200, { result: "unknown", code }]);
});

test("what is no scan or far too long is refused", async () => {
  const code = await newProduct(anna, rice, 500);
  for (const body of ["{", "null", "[]", "{}", scanOf("123"), scanOf(code, "1"), JSON.stringify({ barcode: code })]) {
    expect(await send(body), body).toMatchObject([400, { error: "invalidInput" }]);
  }
  expect(await send(scanOf("1".repeat(600)))).toEqual([413, { error: "invalidInput" }]);
  // Nobody knows how long it is.
  expect(await send(scanOf(code), { headers: {} })).toEqual([413, { error: "invalidInput" }]);
  expect(await db.$count(productScan)).toBe(0);
});

test("an unexpected error says nothing about itself", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(lookupOpenFoodFacts).mockRejectedValue(new Error("secret"));
  expect(await send(scanOf(newCode()))).toEqual([500, { error: "unavailable" }]);
  log.mockRestore();
});

test("nobody books or learns anything without being signed in", async () => {
  expect(await send(scanOf(await newProduct(anna, rice, 500)), { by: new Browser() })).toEqual([401, null]);
  expect(await send(scanOf(newCode()), { by: new Browser() })).toEqual([401, null]);
  expect(lookupOpenFoodFacts).not.toHaveBeenCalled();
  expect(await db.$count(productScan)).toBe(0);
});

test("a new package is linked and booked, and a used request keeps its first answer", async () => {
  const [opId, code] = [crypto.randomUUID(), newCode()];
  const said = { barcode: code, name: "Basmati", grams: 1000, food: { id: rice } };
  const booked = { result: "booked", scanId: opId, product: { name: "Basmati" }, food: { id: rice }, grams: 1000, stock: { grams: 1000 } };
  expect(await put(opId, said)).toMatchObject([200, booked]);
  expect(await put(opId, { ...said, name: "Anders" })).toMatchObject([200, booked]);
  expect(await db.$count(productScan)).toBe(1);
  expect(await put(opId, { ...said, barcode: newCode() })).toMatchObject([400, { error: "conflict" }]);
});

test("what is missing for a new package is named by its field", async () => {
  const code = newCode();
  const own = { name: "Hummus", section: "sonstiges", per100g: { kcal: 250, protein: 8, fat: null, carbs: 10 } };
  const link = (more: object) => put(crypto.randomUUID(), { barcode: code, name: null, grams: 200, ...more });
  expect(await link({ food: own })).toEqual([400, { error: "invalidNutrients", fields: ["fat"] }]);
  expect(await link({ food: { ...own, name: " " } })).toMatchObject([400, { fields: ["name", "fat"] }]);
  expect(await link({ food: { id: rice }, grams: 0 })).toMatchObject([400, { error: "invalidWeight", fields: ["grams"] }]);
  const zeros = { ...own, per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 } };
  expect(await link({ food: zeros })).toEqual([200, { result: "no_values" }]);
  const fatter = { ...own, per100g: { ...own.per100g, fat: 20 }, extras: { fibre: null, saturatedFat: 20.5 } };
  expect(await link({ food: fatter })).toEqual([400, { error: "invalidExtras", fields: ["saturatedFat"] }]);
  const heavy = { ...own, per100g: { kcal: 250, protein: 8, fat: 60, carbs: 40 } };
  expect(await link({ food: heavy })).toEqual([400, { error: "heavyNutrients", fields: [] }]);
  expect(await db.$count(product)).toBe(0);
  expect(await link({ food: { id: rice }, grams: null })).toMatchObject([200, { result: "needs_weight" }]);
});

test("a package is taken back, and again without harm", async () => {
  const opId = crypto.randomUUID();
  await send(scanOf(await newProduct(anna, rice, 500), opId));
  expect(await remove(opId, rice)).toMatchObject([200, { stock: { id: rice, grams: 0 }, openFoods: [] }]);
  expect(await remove(opId)).toEqual([200, {}]);
  expect(await remove(crypto.randomUUID())).toEqual([404, { error: "notFound" }]);
  expect(await remove("1")).toMatchObject([400, { error: "invalidInput" }]);
  expect(await remove(opId, "1")).toMatchObject([400, { error: "invalidInput" }]);
  expect(await gramsOf(anna, rice)).toBe(0);
});

test("one question tells which packages still count, only to the person of the page", async () => {
  const [kept, gone] = [crypto.randomUUID(), crypto.randomUUID()];
  const code = await newProduct(anna, rice, 500);
  await send(scanOf(code, kept));
  await send(scanOf(code, gone));
  await remove(gone);
  const question = JSON.stringify({ opIds: [kept, gone], foodIds: [rice] });
  expect(await ask(question)).toEqual([200, { counting: [kept], openFoods: [], stocks: [expect.objectContaining({ id: rice, grams: 500 })] }]);
  expect(await ask(question, { by: new Browser() })).toEqual([401, null]);
  expect(await ask(question, { person: crypto.randomUUID() })).toEqual([409, null]);
  for (const body of ["{", "null", "[]", "{}", JSON.stringify({ opIds: ["1"], foodIds: [] })]) {
    expect(await ask(body), body).toMatchObject([400, { error: "invalidInput" }]);
  }
  expect(await ask("x".repeat(100_000))).toEqual([413, { error: "invalidInput" }]);
});

test("nothing happens for whoever is not signed in, or under the name of somebody else", async () => {
  const code = await newProduct(anna, rice, 500);
  const opId = crypto.randomUUID();
  await send(scanOf(code, opId));
  const said = { barcode: newCode(), name: null, grams: 1, food: { id: rice } };
  const nobody = { by: new Browser() };
  expect([await put(crypto.randomUUID(), said, nobody), await remove(opId, rice, nobody)]).toEqual([[401, null], [401, null]]);
  const other = { person: crypto.randomUUID() };
  expect([await send(scanOf(code), other), await put(crypto.randomUUID(), said, other), await remove(opId, rice, other)]).toEqual([
    [409, null], [409, null], [409, null],
  ]);
  expect(await put(opId, "x".repeat(5000))).toEqual([413, { error: "invalidInput" }]);
  expect(await gramsOf(anna, rice)).toBe(500);
});

test("another website cannot scan in the name of somebody who is signed in", async () => {
  const headers = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };
  const { response } = await browser.request(PATH, { method: "POST", headers });
  expect(response.status).toBe(403);
});
