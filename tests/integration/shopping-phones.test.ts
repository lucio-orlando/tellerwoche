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
});
afterAll(() => database.stop());
beforeEach(() => db.delete(household));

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

test.each(Array.from({ length: 6 }, (_, seed) => seed + 1))("two phones with weak reception book what was said last, seed %i", async (seed) => {
  const random = seeded(seed);
  const upTo = (max: number) => Math.floor(random() * (max + 1));
  const pick = <T>(some: readonly T[]): T => some[upTo(some.length - 1)]!;
  const anna = await newHousehold("Anna");
  const beat = { ...anna, personId: await newPerson(anna, "Beat") };
  const per100g = { kcal: 350, protein: 7, fat: 1, carbs: 78 };
  const foods = await Promise.all(["Reis", "Mehl", "Zucker", "Linsen"].map((name) => createFood(anna, { name, section: "vorrat", per100g })));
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
  const tap = ({ store, own }: (typeof phones)[number]) => {
    const rows = rowsOf(store.getState().list!.items).filter(({ foodId }) => own.includes(foodId!));
    if (rows.length === 0) return;
    const row = pick(rows);
    const amounts = said.get(row.foodId!)!;
    const buy = () => {
      const amount = pick([row.grams!, 1 + upTo(300), 1000 + upTo(1000)]);
      store.setState(row, "bought", amount);
      amounts.push(amount);
    };
    if (row.state === "needed") return buy();
    expect(amounts, "what the screen shows was said").toContain(row.grams);
    amounts.splice(amounts.indexOf(row.grams!), 1);
    store.setState(row, "needed", null);
    // Another amount takes the place of the first one.
    if (random() < 0.7) buy();
  };

  for (let step = 0; step < 60; step++) {
    const phone = pick(phones);
    if (random() < 0.05) await meal();
    else if (random() < 0.5) for (let taps = upTo(3); taps >= 0; taps--) tap(phone);
    else await phone.deliver();
  }
  for (const { store, deliver } of phones) while (store.getState().unsaved > 0) await deliver();

  const inOrder = (amounts: number[]) => amounts.toSorted((a, b) => a - b);
  const booked = (await ledgerOf(anna)).filter(({ voidedAt }) => !voidedAt);
  for (const [foodId, amounts] of said) {
    expect(inOrder(booked.filter((row) => row.foodId === foodId).map((row) => row.grams!))).toEqual(inOrder(amounts));
  }
  for (const { store } of phones) expect(store.getState()).toMatchObject({ refusals: [], trouble: null });
});
