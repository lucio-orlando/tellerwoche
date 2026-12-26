import { inspect } from "node:util";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { AiLimitError, AiUnavailableError } from "@/server/ai/errors";
import { getAi } from "@/server/ai/provider";
import { getAiUsage } from "@/server/ai/usage";
import type { MemberCtx } from "@/server/ctx";
import { answer, API_KEY, failure, stubApi } from "../claude-api";
import { emptyDatabase, setupAdmin, startDatabase } from "./auth-helpers";

vi.mock("next/headers", () => import("./next-headers"));

let database: Awaited<ReturnType<typeof startDatabase>>;
let anna: MemberCtx;

/** Has room for three requests like the ones below, and not for four. */
const LIMIT = 1_200_000;
beforeAll(async () => {
  // The dearest model, with the highest reservations.
  database = await startDatabase({
    ANTHROPIC_API_KEY: API_KEY,
    AI_MODEL: "claude-opus-5-6",
    AI_MONTHLY_LIMIT_USD: String(LIMIT / 1_000_000),
  });
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  anna = await setupAdmin();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PAGE = "Rahm\n1½ dl Rahm\nSchlagen.";
const CREAM = { quantity: { min: 1.5, max: 1.5 }, unit: "dl", foodName: "Rahm", note: null, kind: "food" };
const good = () =>
  answer({ recipe: { title: "Rahm", servings: null, ingredients: [{ line: "1½ dl Rahm", ...CREAM }], steps: [] } });
const used = async () => (await getAiUsage(anna)).usedMicroUsd;
const reasonsOf = (results: PromiseSettledResult<unknown>[]) =>
  results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));

test("a request costs what it used, for the model of the settings", async () => {
  const api = stubApi(good);
  expect((await getAi(anna)!.readRecipe(PAGE))?.lines).toEqual([{ index: 0, ...CREAM }]);
  expect(api.last().body.model).toBe("claude-opus-5-6");
  expect(await used()).toBe(1000 * 4 + 200 * 20);
});

test("of 20 requests at the same moment with room for three, exactly three are sent", async () => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const api = stubApi(() => released.then(good));
  const all = Promise.allSettled(Array.from({ length: 20 }, () => getAi(anna)!.readRecipe(PAGE)));
  await vi.waitUntil(() => api.count() === 3);
  const reserved = await used();
  expect(reserved).toBeLessThanOrEqual(LIMIT);
  expect((reserved / 3) * 4).toBeGreaterThan(LIMIT);
  // The first answer comes only after everybody else was refused.
  setTimeout(release, 300);
  const reasons = reasonsOf(await all);
  expect(reasons).toHaveLength(17);
  expect(reasons.every((reason) => reason instanceof AiLimitError && reason.limit === "month")).toBe(true);
  expect(api.count()).toBe(3);
  expect(await used()).toBe(3 * 8000);
});

test("without an answer, the highest cost stays counted, and the next request finds no room", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const api = stubApi(() => Promise.reject(new TypeError("fetch failed")));
  for (let i = 0; i < 3; i++) await expect(getAi(anna)!.readRecipe(PAGE)).rejects.toThrow(AiUnavailableError);
  expect(await used()).toBeGreaterThan((LIMIT / 4) * 3);
  await expect(getAi(anna)!.readRecipe(PAGE)).rejects.toThrow(AiLimitError);
  expect(api.count()).toBe(3);
});

test("a wrong key does not use up the money of the month", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  stubApi(() => failure(401, "authentication_error"));
  for (let i = 0; i < 5; i++) await expect(getAi(anna)!.readRecipe(PAGE)).rejects.toThrow(AiUnavailableError);
  expect(await used()).toBe(0);
});

test("without the database, nothing is sent", async () => {
  const api = stubApi(good);
  await db.execute(sql`alter table ai_usage rename to gone`);
  try {
    await expect(getAi(anna)!.readRecipe(PAGE)).rejects.toThrow(/ai_usage/);
  } finally {
    await db.execute(sql`alter table gone rename to ai_usage`);
  }
  expect(api.count()).toBe(0);
});

test("the database never learns what was asked or answered", async () => {
  stubApi(good);
  await getAi(anna)!.readRecipe(PAGE);
  const rows = [
    ...(await db.execute(sql`select * from ai_usage`)),
    ...(await db.execute(sql`select * from ai_requests`)),
  ];
  expect(rows).toHaveLength(2);
  expect(inspect(rows)).not.toMatch(/Rahm|sk-ant/);
});
