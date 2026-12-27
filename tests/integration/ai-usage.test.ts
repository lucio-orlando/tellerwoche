import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { AiLimitError } from "@/server/ai/errors";
import { getAiUsage, reserve } from "@/server/ai/usage";
import type { MemberCtx } from "@/server/ctx";
import { ForbiddenError } from "@/server/errors";
import { API_KEY } from "../claude-api";
import { emptyDatabase, startDatabase } from "./auth-helpers";

/** Settings that a test changes, as if the app had been started again with them. */
const changed = vi.hoisted((): Record<string, number> => ({}));
vi.mock("@/env", async (importOriginal) => {
  const { env } = await importOriginal<typeof import("@/env")>();
  return { env: new Proxy(env, { get: (target, name) => changed[String(name)] ?? Reflect.get(target, name) }) };
});

let database: Awaited<ReturnType<typeof startDatabase>>;
let anna: MemberCtx;
let beat: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T12:00:00Z") });
  await emptyDatabase();
  const [home] = await db.insert(household).values({ name: "Zuhause" }).returning();
  const add = async (name: string, role: "admin" | "member"): Promise<MemberCtx> => {
    const [added] = await db.insert(person).values({ householdId: home!.id, name, role }).returning();
    return { userId: "", householdId: home!.id, personId: added!.id, role, sessionId: "", locale: null, language: "de-CH" };
  };
  anna = await add("Anna", "admin");
  beat = await add("Beat", "member");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const name of Object.keys(changed)) delete changed[name];
});

const MONTHLY = 2_000_000;
const used = async () => (await getAiUsage(anna)).usedMicroUsd;
const usedByMonth = async () => {
  const rows = await db.execute<{ month: string; used: number }>(
    sql`select month, micro_usd::int as used from ai_usage order by month`,
  );
  return Object.fromEntries(rows.map((row) => [row.month, row.used]));
};
const refusal = (limit: "month" | "day", until: string) =>
  expect.objectContaining({ constructor: AiLimitError, limit, until: new Date(until) });

describe("the limit of a month", () => {
  test("a reservation counts at once, and then the real cost", async () => {
    const settle = await reserve(anna, 13_000);
    expect(await used()).toBe(13_000);
    await settle(420);
    expect(await used()).toBe(420);
  });

  test("a second settlement changes nothing, not even at the same moment", async () => {
    await reserve(beat, 13_000);
    const settle = await reserve(anna, 13_000);
    await Promise.all([settle(420), settle(420), settle(0)]);
    await settle(1);
    expect(await used()).toBe(13_420);
  });

  test.each([-1, -1e9, NaN])("a cost of %s is none, and the reservation stays", async (cost) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await reserve(beat, 13_000);
    await (await reserve(anna, 13_000))(cost);
    expect(await used()).toBe(26_000);
    expect(log.mock.calls).toEqual([["An AI request stays counted with its highest cost:", "its real cost is unknown"]]);
  });

  test("a reservation that is never settled stays counted, as after a crash", async () => {
    await reserve(anna, 13_000);
    await (await reserve(anna, 13_000))(1);
    expect(await used()).toBe(13_001);
  });

  test("of simultaneous requests, only as many pass as there is room for", async () => {
    const people = [anna, beat];
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, index) => reserve(people[index % 2]!, 600_000)),
    );
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(3);
    expect(await used()).toBe(1_800_000);
    const refused = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    expect(refused).toEqual(Array(17).fill(refusal("month", "2026-12-31T23:00:00Z")));
  });

  test("it can be used up exactly, and not by one millionth more", async () => {
    await reserve(anna, MONTHLY - 1);
    await expect(reserve(anna, 2)).rejects.toEqual(refusal("month", "2026-12-31T23:00:00Z"));
    await reserve(anna, 1);
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
    expect(await used()).toBe(MONTHLY);
  });

  test("the first request of a month cannot exceed it either", async () => {
    await expect(reserve(anna, MONTHLY + 1)).rejects.toThrow(AiLimitError);
    expect(await used()).toBe(0);
  });

  test("a refused request counts for nobody", async () => {
    await reserve(anna, MONTHLY);
    for (let i = 0; i < 40; i++) await expect(reserve(beat, 1)).rejects.toEqual(refusal("month", "2026-12-31T23:00:00Z"));
    vi.setSystemTime(new Date("2027-01-01T12:00:00Z"));
    await reserve(beat, 1);
  });

  test("lowered in the middle of a month, it applies to what was spent before", async () => {
    await reserve(anna, 600_000);
    changed.AI_MONTHLY_LIMIT_USD = 0.5;
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
    expect(await getAiUsage(anna)).toMatchObject({ usedMicroUsd: 600_000, limitMicroUsd: 500_000 });
  });

  test("it starts again at midnight in Zurich on the first", async () => {
    vi.setSystemTime(new Date("2026-12-31T22:59:59Z"));
    await reserve(anna, MONTHLY);
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
    vi.setSystemTime(new Date("2026-12-31T23:00:00Z"));
    expect(await used()).toBe(0);
    await reserve(anna, 1);
    expect(await usedByMonth()).toEqual({ "2026-12": MONTHLY, "2027-01": 1 });
  });

  test("a request belongs to the month in which it began", async () => {
    vi.setSystemTime(new Date("2026-12-31T22:59:59Z"));
    const settle = await reserve(anna, 13_000);
    vi.setSystemTime(new Date("2026-12-31T23:00:30Z"));
    await reserve(beat, 50);
    await settle(420);
    expect(await usedByMonth()).toEqual({ "2026-12": 420, "2027-01": 50 });
  });

  test("a clock that is set back finds the month as it was", async () => {
    await reserve(anna, MONTHLY);
    vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
    await reserve(anna, 1);
    vi.setSystemTime(new Date("2026-12-26T11:00:00Z"));
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
  });

  test("deleting a person or the household does not give money back", async () => {
    await reserve(anna, MONTHLY);
    await db.delete(household);
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
  });

  test("what cost more than reserved counts in full, and is noted", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await (await reserve(anna, 100))(MONTHLY + 5);
    expect(await used()).toBe(MONTHLY + 5);
    expect(log.mock.calls).toEqual([["An AI request cost 2000005 millionths of a dollar, but only 100 were reserved"]]);
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
  });
});

describe("the limit of a day", () => {
  test("each person has 30 requests, whatever they cost", async () => {
    for (let i = 0; i < 30; i++) await (await reserve(anna, 100))(0);
    await expect(reserve(anna, 100)).rejects.toEqual(refusal("day", "2026-12-26T23:00:00Z"));
    expect(await used()).toBe(0);
    await reserve(beat, 100);
  });

  test("simultaneous requests cannot exceed it, and the refused ones cost nothing", async () => {
    changed.AI_DAILY_REQUESTS = 3;
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => reserve(anna, 100)));
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(3);
    expect(await used()).toBe(300);
  });

  test("lowered on the same day, it applies to the requests made before", async () => {
    for (let i = 0; i < 3; i++) await reserve(anna, 1);
    changed.AI_DAILY_REQUESTS = 2;
    await expect(reserve(anna, 1)).rejects.toThrow(AiLimitError);
  });

  test.each([
    ["in winter", "2026-12-26T22:59:59Z", "2026-12-26T23:00:00Z"],
    ["on the day the clocks go forward", "2027-03-28T21:59:59Z", "2027-03-28T22:00:00Z"],
    ["on the day the clocks go back", "2026-10-25T22:59:59Z", "2026-10-25T23:00:00Z"],
  ])("it starts again at midnight in Zurich, %s", async (_name, before, midnight) => {
    changed.AI_DAILY_REQUESTS = 1;
    vi.setSystemTime(new Date(before));
    await reserve(anna, 1);
    await expect(reserve(anna, 1)).rejects.toEqual(refusal("day", midnight));
    vi.setSystemTime(new Date(midnight));
    await reserve(anna, 1);
  });

  test("if the month is used up as well, that is the reason, as it lasts longer", async () => {
    changed.AI_DAILY_REQUESTS = 1;
    await reserve(anna, MONTHLY);
    await expect(reserve(anna, 1)).rejects.toMatchObject({ limit: "month" });
  });
});

describe("catching up, which an administrator has started for all recipes", () => {
  test("does not count for the day, and passes when it is used up", async () => {
    changed.AI_DAILY_REQUESTS = 1;
    for (let i = 0; i < 5; i++) await reserve(anna, 100, { isCatchUp: true });
    await reserve(anna, 100);
    await expect(reserve(anna, 100)).rejects.toMatchObject({ limit: "day" });
    await reserve(anna, 100, { isCatchUp: true });
    expect(await used()).toBe(700);
  });

  test("never passes the limit of the month", async () => {
    await reserve(anna, MONTHLY - 1, { isCatchUp: true });
    await expect(reserve(anna, 2, { isCatchUp: true })).rejects.toEqual(refusal("month", "2026-12-31T23:00:00Z"));
    await expect(reserve(anna, 2)).rejects.toMatchObject({ limit: "month" });
    expect(await used()).toBe(MONTHLY - 1);
  });
});

describe("the use of this month", () => {
  test("tells whether there is a key, and not the key", async () => {
    Object.assign(changed, { ANTHROPIC_API_KEY: API_KEY });
    expect(await getAiUsage(anna)).toMatchObject({ isOn: true });
    expect(JSON.stringify(await getAiUsage(anna))).not.toContain(API_KEY);
  });

  test("is for administrators", async () => {
    await expect(getAiUsage(beat)).rejects.toThrow(ForbiddenError);
  });

  test("tells what is used, the limits and when it starts again", async () => {
    await reserve(beat, 1234);
    expect(await getAiUsage(anna)).toEqual({
      isOn: false,
      requestsPerDay: 30,
      usedMicroUsd: 1234,
      limitMicroUsd: MONTHLY,
      until: new Date("2026-12-31T23:00:00Z"),
    });
  });
});

test("without a database, there is no reservation", async () => {
  await db.execute(sql`alter table ai_usage rename to gone`);
  try {
    await expect(reserve(anna, 1)).rejects.toThrow(/ai_usage/);
  } finally {
    await db.execute(sql`alter table gone rename to ai_usage`);
  }
});

test("a settlement that cannot be written keeps the reservation, and does not lose the answer", async () => {
  const settle = await reserve(anna, 13_000);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.execute(sql`alter table ai_usage rename to gone`);
  try {
    await settle(1);
  } finally {
    await db.execute(sql`alter table gone rename to ai_usage`);
  }
  expect(await used()).toBe(13_000);
  expect(log.mock.calls).toEqual([["An AI request stays counted with its highest cost:", expect.any(String)]]);
});
