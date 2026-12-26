import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ZodError } from "zod";
import { db } from "@/db/client";
import { household, person } from "@/db/schema/people";
import { createInvitation } from "@/server/access-tokens";
import { acceptInvitation } from "@/server/accounts";
import type { MemberCtx } from "@/server/ctx";
import { ConflictError, ForbiddenError } from "@/server/errors";
import { listLogins, removeLogin, setRole } from "@/server/logins";
import { getManagedGoals, listEveryone, removePerson } from "@/server/people";
import { getWeek } from "@/server/plan";
import { listSecurityEvents } from "@/server/security-events";
import { deleteAllWeights, getWeights, setWeight } from "@/server/weights";
import { breakInserts, countRows, emptyDatabase, PASSWORD, setupAdmin, signIn, startDatabase, tokenOf, whileLocked } from "./auth-helpers";
import { Browser } from "./browser";
import { outcome } from "./plan-helpers";

vi.mock("next/headers", () => import("./next-headers"));

const TODAY = "2026-12-26";
const YESTERDAY = "2026-12-25";

let database: Awaited<ReturnType<typeof startDatabase>>;
let anna: MemberCtx;
let beat: MemberCtx;

beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database.stop());
beforeEach(async () => {
  await emptyDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T11:00:00Z`) });
  anna = await setupAdmin();
  beat = await join({});
  return () => void vi.useRealTimers();
});

/** Beat accepts an invitation, for a person that is there already or as a new one. */
async function join(invited: { personId?: string }) {
  const token = tokenOf((await createInvitation(anna, invited)).url);
  await acceptInvitation({ token, name: "Beat", email: "beat@example.ch", password: PASSWORD });
  return signIn("beat@example.ch", PASSWORD, new Browser());
}
/** From a screen that shows what is stored. */
async function weigh(ctx: MemberCtx, weight: number | null, day = TODAY) {
  const seen = (await getWeights(ctx)).find((one) => one.day === day)?.weight ?? null;
  return setWeight(ctx, { day, weight, seen });
}

describe("one weight per day", () => {
  test("is kept, replaced and deleted, and says what stood there before", async () => {
    expect(await getWeights(beat)).toEqual([]);
    expect(await weigh(beat, 72_400)).toBeNull();
    expect(await weigh(beat, 73_000, YESTERDAY)).toBeNull();
    expect(await weigh(beat, 72_600)).toBe(72_400);
    expect(await getWeights(beat)).toEqual([{ day: TODAY, weight: 72_600 }, { day: YESTERDAY, weight: 73_000 }]);
    expect(await weigh(beat, null)).toBe(72_600);
    expect(await weigh(beat, null)).toBeNull();
    expect(await getWeights(beat)).toEqual([{ day: YESTERDAY, weight: 73_000 }]);
  });

  test.each<[string, unknown]>([
    ["tomorrow", { day: "2026-12-27", weight: 72_000 }],
    ["a day that does not exist", { day: "2026-02-30", weight: 72_000 }],
    ["a day before all others", { day: "1999-12-31", weight: 72_000 }],
    ["a day with a time", { day: `${TODAY}T10:00`, weight: 72_000 }],
    ["too little", { day: TODAY, weight: 19_900 }],
    ["too much", { day: TODAY, weight: 400_100 }],
    ["more than one decimal", { day: TODAY, weight: 72_450 }],
    ["no number", { day: TODAY, weight: Number.NaN }],
    ["a text", { day: TODAY, weight: "72000" }],
    ["nothing said about the weight", { day: TODAY }],
    ["nothing said about what was on the screen", { day: TODAY, weight: 72_000, seen: undefined }],
  ])("%s is refused", async (_name, input) => {
    await expect(setWeight(beat, { seen: null, ...(input as object) } as Parameters<typeof setWeight>[1])).rejects.toThrow(ZodError);
    expect(await countRows("weight")).toBe(0);
  });

  test.each([
    ["in winter", "2026-12-26T22:59:59Z", "2026-12-26", "2026-12-27"],
    ["in summer", "2027-07-01T21:59:59Z", "2027-07-01", "2027-07-02"],
    ["the night in which the clocks go forward", "2027-03-27T22:59:59Z", "2027-03-27", "2027-03-28"],
    ["the day after that", "2027-03-28T21:59:59Z", "2027-03-28", "2027-03-29"],
    ["the night in which the clocks go back", "2027-10-30T21:59:59Z", "2027-10-30", "2027-10-31"],
    ["the day after that", "2027-10-31T22:59:59Z", "2027-10-31", "2027-11-01"],
    ["at the end of the year", "2026-12-31T22:59:59Z", "2026-12-31", "2027-01-01"],
  ])("a new day begins at midnight in Zurich, %s", async (_name, before, day, next) => {
    vi.setSystemTime(new Date(before));
    await weigh(beat, 72_000, day);
    await expect(weigh(beat, 72_500, next)).rejects.toThrow();
    vi.setSystemTime(new Date(Date.parse(before) + 1000));
    await weigh(beat, 72_500, next);
    expect(await getWeights(beat)).toEqual([{ day: next, weight: 72_500 }, { day, weight: 72_000 }]);
  });
});

describe("taking a change back", () => {
  test("brings the earlier weight back, or none", async () => {
    await weigh(beat, 72_400);
    await setWeight(beat, { day: TODAY, weight: null, seen: 72_400 });
    expect(await getWeights(beat)).toEqual([]);
    await setWeight(beat, { day: TODAY, weight: 72_400, seen: null });
    expect(await getWeights(beat)).toEqual([{ day: TODAY, weight: 72_400 }]);
  });

  test("leaves alone what the other phone has saved since", async () => {
    await weigh(beat, 72_400);
    await weigh(beat, 71_000);
    await expect(setWeight(beat, { day: TODAY, weight: null, seen: 72_400 })).rejects.toThrow(ConflictError);
    expect(await getWeights(beat)).toEqual([{ day: TODAY, weight: 71_000 }]);
  });

  test("works again if the first answer was lost", async () => {
    await weigh(beat, 72_400);
    for (const _ of ["first", "again"]) await setWeight(beat, { day: TODAY, weight: null, seen: 72_400 });
    expect(await getWeights(beat)).toEqual([]);
  });
});

test("two phones on the same day: the later one replaces nothing that it did not show", async () => {
  let results: Promise<unknown>[] = [];
  await whileLocked(sql`select 1 from "user" for update`, async (waiting) => {
    results = [outcome(weigh(beat, 72_000))];
    await waiting(1);
    results.push(outcome(setWeight(beat, { day: TODAY, weight: 72_500, seen: null })));
    await waiting(2);
  });
  expect(await Promise.all(results)).toEqual(["done", expect.any(ConflictError)]);
  expect(await getWeights(beat)).toEqual([{ day: TODAY, weight: 72_000 }]);
});

describe("nobody else", () => {
  test("sees or changes a weight, whether member, administrator or in another household", async () => {
    await weigh(beat, 72_400);
    await weigh(anna, 61_100);
    const [other] = await db.insert(household).values({ name: "Andere" }).returning();
    const stranger = { ...beat, householdId: other!.id };
    expect(await getWeights(anna)).toEqual([{ day: TODAY, weight: 61_100 }]);
    expect(await getWeights(stranger)).toEqual([]);
    // Nor with the login of one and the person of another.
    expect(await getWeights({ ...beat, personId: anna.personId })).toEqual([]);

    await weigh(anna, null);
    await deleteAllWeights(anna);
    await deleteAllWeights(stranger);
    expect(await getWeights(beat)).toEqual([{ day: TODAY, weight: 72_400 }]);
    await setRole(anna, beat.userId, "admin");
    expect(await getWeights(anna)).toEqual([]);
  });

  test("finds it in what the app says elsewhere", async () => {
    await weigh(beat, 72_400);
    await weigh(beat, 73_300, YESTERDAY);
    await deleteAllWeights(beat);
    await weigh(beat, 72_400);
    // As whole numbers, in grams or kilos: the digits alone also turn up in random IDs.
    const weights = /weight|\b7(2[.,]?4|3[.,]?3)(00)?\b/i;
    expect(JSON.stringify(await getWeights(beat))).toMatch(weights);
    for (const viewer of [anna, beat]) {
      const said = [
        await listEveryone(viewer), await getWeek(viewer, TODAY), await listSecurityEvents(viewer), await getManagedGoals(viewer, viewer.personId),
      ];
      expect(JSON.stringify(said)).not.toMatch(weights);
    }
    expect(JSON.stringify(await listLogins(anna))).not.toMatch(weights);
  });

  test("learns a weight from an error", async () => {
    await db.execute(sql`alter table weight add constraint broken check (grams < 0) not valid`);
    try {
      const error = await weigh(beat, 72_400).catch((error: unknown) => error);
      expect(error).toBeInstanceOf(Error);
      expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain("72400");
    } finally {
      await db.execute(sql`alter table weight drop constraint broken`);
    }
  });
});

test("somebody deletes all of their own at once", async () => {
  await weigh(beat, 72_400);
  await weigh(beat, 72_600, YESTERDAY);
  await weigh(anna, 61_100);
  await deleteAllWeights(beat);
  expect(await getWeights(beat)).toEqual([]);
  expect(await getWeights(anna)).toHaveLength(1);
});

describe("without the login", () => {
  test.each([
    ["the login", () => removeLogin(anna, beat.userId)],
    ["the person", () => removePerson(anna, beat.personId)],
  ])("removing %s deletes the weights, and only those", async (_name, remove) => {
    await weigh(beat, 72_400);
    await weigh(anna, 61_100);
    await remove();
    expect(await countRows("weight")).toBe(1);
    expect(await getWeights(beat)).toEqual([]);
    expect(await getWeights(anna)).toHaveLength(1);
  });

  test("a new login for the same person starts with nothing", async () => {
    await weigh(beat, 72_400);
    const before = beat;
    await removeLogin(anna, beat.userId);
    beat = await join({ personId: before.personId });
    expect(beat.personId).toBe(before.personId);
    expect(await getWeights(beat)).toEqual([]);
    await weigh(beat, 80_000);
    // Whoever still held the old login has no part in it.
    expect(await getWeights(before)).toEqual([]);
    await deleteAllWeights(before).catch(() => {});
    expect(await getWeights(beat)).toEqual([{ day: TODAY, weight: 80_000 }]);
  });

  test.each([
    ["the login", () => removeLogin(anna, beat.userId)],
    ["the person", () => removePerson(anna, beat.personId)],
  ])("a removal of %s that fails keeps the weights", async (_name, remove) => {
    await weigh(beat, 72_400);
    const repair = await breakInserts("security_event");
    try {
      await expect(remove()).rejects.toThrow();
    } finally {
      await repair();
    }
    expect(await getWeights(beat)).toHaveLength(1);
  });

  test.each(["the removal", "the weight"])("nothing stays of what is saved at the same moment, %s first", async (first) => {
    const work = [() => removeLogin(anna, beat.userId), () => weigh(beat, 72_400)];
    const order = first === "the removal" ? [0, 1] : [1, 0];
    const results: Promise<unknown>[] = [];
    // Only the row that both need: the removal also locks Anna, and would queue there if hers is the lower ID.
    await whileLocked(sql`select 1 from "user" where id = ${beat.userId} for update`, async (waiting) => {
      for (const [i, index] of order.entries()) {
        results[index] = outcome(work[index]!());
        await waiting(i + 1);
      }
    });
    expect(await Promise.all(results)).toEqual(["done", first === "the removal" ? expect.any(ForbiddenError) : "done"]);
    expect(await countRows("weight")).toBe(0);
  });

  test("there is no weight for somebody who has none", async () => {
    const [mia] = await db.insert(person).values({ householdId: anna.householdId, name: "Mia" }).returning();
    await expect(weigh({ ...anna, personId: mia!.id, userId: crypto.randomUUID() }, 30_000)).rejects.toThrow(ForbiddenError);
    expect(await countRows("weight")).toBe(0);
  });
});
