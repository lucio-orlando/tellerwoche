import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { POST } from "@/app/api/scan/route";
import { db } from "@/db/client";
import { productScan } from "@/db/schema/products";
import type { MemberCtx } from "@/server/ctx";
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
const send = async (body: string, { by = browser, headers = { "content-length": String(body.length) } as Record<string, string> } = {}) => {
  const request = new Request(`http://localhost:3000${PATH}`, { method: "POST", body, headers });
  const response = await by.run(() => POST(request));
  return [response.status, await response.json()];
};
const scanOf = (barcode: string, opId: string = crypto.randomUUID()) => JSON.stringify({ opId, barcode });

test("a package is booked once per request, and answered with no more than the screen shows", async () => {
  const opId = crypto.randomUUID();
  const body = scanOf(await newProduct(anna, rice, 500, "Basmati"), opId);
  const booked = {
    result: "booked", scanId: opId, product: { id: expect.any(String), name: "Basmati" }, food: { id: rice, name: "Reis" }, grams: 500, list: "none",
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
    expect(await send(body), body).toEqual([400, { error: "invalidInput" }]);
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

test("another website cannot scan in the name of somebody who is signed in", async () => {
  const headers = { origin: "https://evil.example", "sec-fetch-site": "cross-site" };
  const { response } = await browser.request(PATH, { method: "POST", headers });
  expect(response.status).toBe(403);
});
