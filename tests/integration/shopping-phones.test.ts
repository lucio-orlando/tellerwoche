import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { rowsOf } from "@/app/(app)/einkauf/rows";
import { createShoppingStore, ServerProblem } from "@/app/(app)/einkauf/shopping-store";
import { db } from "@/db/client";
import { household } from "@/db/schema/people";
import { addDays, todayInZurich } from "@/domain/dates";
import type { MemberCtx } from "@/server/ctx";
import { createFood, savePortion } from "@/server/foods";
import { getActiveList } from "@/server/shopping";
import { applyItemOp } from "@/server/shopping-ops";
import { seeded } from "../unit/seeded";
import { startDatabase } from "./auth-helpers";
import { newList } from "./list-helpers";
import { grams, newDish, newHousehold, newPerson, plan } from "./plan-helpers";
import { ledgerOf } from "./stock-helpers";

let database: Awaited<ReturnType<typeof startDatabase>>;
beforeAll(async () => {
  database = await startDatabase();
  await db.execute(COUNTED_IDS);
});
afterAll(() => database.stop());
beforeEach(async () => {
  await db.delete(household);
  await db.execute(sql`alter sequence counted_ids restart`);
});

/** What is equal otherwise is in the order of the IDs, so a seed only means the same run if these are the same. */
const COUNTED_IDS = sql`
  create sequence counted_ids;
  do $$
  declare one record;
  begin
    for one in select table_name, column_name from information_schema.columns
      where table_schema = current_schema() and column_default = 'gen_random_uuid()'
    loop
      -- With the version and the variant of a real one.
      execute format(
        'alter table %I alter column %I set default overlay(overlay(md5(nextval(''counted_ids'')::text) placing ''4'' from 13) placing ''8'' from 17)::uuid',
        one.table_name, one.column_name
      );
    end loop;
  end $$;
`;

/** A phone with weak reception. What is under way arrives when the test says so, if it arrives at all. */
function phoneOf(ctx: MemberCtx, random: () => number) {
  const underWay: (() => Promise<void>)[] = [];
  const via = <T>(work: () => Promise<T>) =>
    new Promise<T>((answer, fail) =>
      underWay.push(async () => {
        const luck = random();
        if (luck < 0.1) return fail(new TypeError("The request is lost"));
        if (luck < 0.15) return fail(new ServerProblem("failed"));
        const done = await work();
        if (luck < 0.3) fail(new TypeError("The answer is lost"));
        else answer(done);
      }),
    );
  const store = createShoppingStore({
    read: () => via(() => getActiveList(ctx)),
    send: (op) => via(async () => ({ ...(await applyItemOp(ctx, op)), list: await getActiveList(ctx) })),
  });
  const deliver = async () => {
    await underWay.shift()?.();
    await new Promise(setImmediate);
    // Nobody waits for the pause after a failure.
    store.wake();
    await new Promise(setImmediate);
  };
  return { store, deliver };
}

const SEEDS = Array.from({ length: 6 }, (_, seed) => seed + 1);
const WAYS = SEEDS.flatMap((seed) => [{ seed, newLists: false }, { seed, newLists: true }]);

test.each(WAYS)("two phones with weak reception book what was said last, or say so: $seed, new lists: $newLists", async ({ seed, newLists }) => {
  const random = seeded(seed);
  const upTo = (max: number) => Math.floor(random() * (max + 1));
  const pick = <T>(some: readonly T[]): T => some[upTo(some.length - 1)]!;
  const anna = await newHousehold("Anna");
  const beat = { ...anna, personId: await newPerson(anna, "Beat") };
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const names = new Map<string, string>();
  for (const name of ["Reis", "Mehl", "Zucker", "Linsen"]) names.set(await createFood(anna, { name, section: "vorrat", per100g }), name);
  const foods = [...names.keys()];
  await savePortion(anna, foods[0]!, "stueck", 130);
  /** So much that something is always missing, as what nobody needs any more cannot be ticked. */
  const meal = async () => {
    const recipeId = await newDish(anna, foods.map((id) => grams(20_000 + upTo(900), id)));
    await plan(anna, { date: addDays(todayInZurich(), 1 + upTo(3)), recipeId, eaters: [anna.personId], servingsToCook: 2 });
  };
  await meal();
  await newList(anna, addDays(todayInZurich(), 5));
  // Each shops for half of it, so that everybody has the last word on their own things.
  const phones = [
    { ...phoneOf(anna, random), own: foods.slice(0, 2) },
    { ...phoneOf(beat, random), own: foods.slice(2) },
  ];
  for (const { store } of phones) store.enter(await getActiveList(anna));

  const said = new Map(foods.map((id) => [id, [] as number[]]));
  const everSaid = new Set<string>();
  /** What an amount of a food was corrected to. */
  const corrected = new Map(foods.map((id) => [id, new Map<number, number>()]));
  /** A new list shows a purchase as it was until its correction has arrived, but whoever taps it means that purchase. */
  const purchaseOf = (foodId: string, shown: number): number => {
    const amounts = said.get(foodId)!;
    const seen = new Set<number>();
    for (let grams: number | undefined = shown; grams !== undefined && !seen.has(grams); grams = corrected.get(foodId)!.get(grams)) {
      if (amounts.includes(grams)) return amounts.indexOf(grams);
      seen.add(grams);
    }
    return -1;
  };
  const tap = ({ store, own }: (typeof phones)[number]) => {
    const rows = rowsOf(store.getState().list!.items).filter(({ foodId }) => own.includes(foodId!)).sort((a, b) => (a.id < b.id ? -1 : 1));
    if (rows.length === 0) return;
    const row = pick(rows);
    const amounts = said.get(row.foodId!)!;
    const buy = (state = row.state) => {
      // The same amount again counts once if the first tick has moved to the new list, as that is the same need.
      const isNew = (amount: number) => !newLists || state === "bought" || !amounts.includes(amount);
      const amount = pick([row.grams!, 1 + upTo(300), 1000 + upTo(1000)].filter(isNew));
      store.settle({ ...row, state }, "bought", { grams: amount });
      if (state === "bought") corrected.get(row.foodId!)!.set(row.grams!, amount);
      amounts.push(amount);
      everSaid.add(`${row.foodId} ${amount}`);
    };
    if (row.state === "needed") return buy();
    const place = purchaseOf(row.foodId!, row.grams!);
    // Unless it was taken back too late, on a list that is closed.
    if (!newLists) expect(place, "what the screen shows was said").not.toBe(-1);
    if (place >= 0) amounts.splice(place, 1);
    // Another amount takes the place of the first one, in one change, or once it is taken back.
    if (random() < 0.5) return buy();
    store.takeBack(row);
    if (random() < 0.5) buy("needed");
  };

  for (let step = 0; step < 60; step++) {
    const phone = pick(phones);
    if (random() < 0.05) await meal();
    else if (newLists && random() < 0.08) await newList(anna, addDays(todayInZurich(), 5));
    else if (random() < 0.5) for (let taps = upTo(3); taps >= 0; taps--) tap(phone);
    else await phone.deliver();
  }
  for (const { store, deliver } of phones) while (store.getState().unsaved > 0) await deliver();

  const booked = (await ledgerOf(anna)).filter(({ voidedAt }) => !voidedAt);
  const refusals = phones.flatMap(({ store }) => store.getState().refusals);
  for (const [foodId, amounts] of said) {
    const extra = booked.filter((row) => row.foodId === foodId).map((row) => row.grams!);
    for (const amount of extra) expect(everSaid).toContain(`${foodId} ${amount}`);
    const missing = amounts.filter((amount) => {
      const place = extra.indexOf(amount);
      if (place >= 0) extra.splice(place, 1);
      return place < 0;
    });
    const told = refusals.filter(({ text }) => text === names.get(foodId)).length;
    // A correction that is refused leaves the first amount in place of the other one.
    expect(Math.max(missing.length, extra.length), `missing ${missing}, too much ${extra}`).toBeLessThanOrEqual(told);
  }
  // On one list, only a server that fails again and again is a reason.
  if (!newLists) expect(refusals.filter(({ reason }) => reason !== "unavailable")).toEqual([]);
  for (const { store } of phones) expect(store.getState().trouble).toBeNull();
});

test("an amount that is ticked and corrected without reception counts once, although there is a new list by then", async () => {
  const anna = await newHousehold("Anna");
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const rice = await createFood(anna, { name: "Reis", section: "vorrat", per100g });
  await plan(anna, { date: addDays(todayInZurich(), 1), recipeId: await newDish(anna, [grams(600, rice)]), eaters: [anna.personId], servingsToCook: 2 });
  await newList(anna, addDays(todayInZurich(), 5));
  const { store, deliver } = phoneOf(anna, () => 0.9);
  store.enter(await getActiveList(anna));
  const row = () => rowsOf(store.getState().list!.items).find(({ state }) => state === "bought") ?? rowsOf(store.getState().list!.items)[0]!;
  store.settle(row(), "bought", { grams: 750 });
  store.settle(row(), "bought", { grams: 300 });
  await newList(anna, addDays(todayInZurich(), 5));
  while (store.getState().unsaved > 0) await deliver();
  expect(store.getState().refusals).toEqual([]);
  expect((await ledgerOf(anna)).filter(({ voidedAt }) => !voidedAt).map((change) => change.grams)).toEqual([300]);
  expect(row()).toMatchObject({ grams: 300 });
});
