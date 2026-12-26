import { beforeEach, describe, expect, test } from "vitest";
import { createStockStore, type Said, type StockAnswer, type StockStore } from "@/app/(app)/vorrat/stock-store";
import type { PantryDetails } from "@/server/pantry";

const milk = { id: "milk", name: "Milch" };
const bread = { id: "bread", name: "Brot" };
const details = (id: string, state: PantryDetails["state"]) => ({ id, state }) as PantryDetails;

let store: StockStore;
/** What has reached the server, each with a way to answer it. */
let requests: { food: string; said: Said; answer: (answer: StockAnswer) => Promise<void> }[];
beforeEach(() => {
  requests = [];
  store = createStockStore(
    (food, said) =>
      new Promise((resolve) => {
        const answer = async (given: StockAnswer) => {
          resolve(given);
          // Until the store has dealt with it.
          await new Promise((done) => setTimeout(done));
        };
        requests.push({ food, said, answer });
      }),
  );
});
const tapped = () => [...store.getNews().taps].map(([id, { state }]) => `${id} ${state}`);
const failed = () => store.getNews().failures.map(({ food, state, error }) => `${food.name} ${state}: ${error}`);

describe("a tap", () => {
  test("counts until the answer, and then the answer does", async () => {
    store.tap(milk, "out");
    expect(tapped()).toEqual(["milk out"]);
    await requests[0]!.answer({ details: details("milk", "out") });
    expect([tapped(), failed()]).toEqual([[], []]);
    expect(store.getNews().answers.get("milk")).toMatchObject({ state: "out" });
  });

  test("waits for the one before on the same food, and only the last is sent", async () => {
    store.tap(milk, "out");
    store.tap(milk, "low");
    store.tap(milk, "have");
    store.tap(bread, "low");
    expect(requests.map(({ food, said }) => ({ food, ...said }))).toEqual([{ food: "milk", state: "out" }, { food: "bread", state: "low" }]);
    await requests[0]!.answer({ details: details("milk", "out") });
    expect(tapped()).toEqual(["milk have", "bread low"]);
    expect(requests[2]).toMatchObject({ food: "milk", said: { state: "have" } });
    await requests[2]!.answer({ details: details("milk", "have") });
    expect([tapped(), requests.length]).toEqual([["bread low"], 3]);
  });

  test("that fails is no longer shown, but kept with its reason until somebody deals with it", async () => {
    store.tap(milk, "out");
    store.tap(bread, "low");
    await requests[0]!.answer({ error: "noConnection" });
    await requests[1]!.answer({ error: "trackingChanged", details: details("bread", null) });
    expect(tapped()).toEqual([]);
    expect(failed()).toEqual(["Milch out: noConnection", "Brot low: trackingChanged"]);
    // Only what can work the next time.
    store.retry();
    expect(requests.slice(2)).toMatchObject([{ food: "milk", said: { state: "out" } }]);
    expect(failed()).toEqual(["Brot low: trackingChanged"]);
    store.dismiss();
    expect(failed()).toEqual([]);
  });

  test("replaces the failure of the one before, and a failure does not matter if somebody has tapped again", async () => {
    store.tap(milk, "out");
    store.tap(milk, "low");
    await requests[0]!.answer({ error: "noConnection" });
    expect(failed()).toEqual([]);
    await requests[1]!.answer({ error: "unavailable" });
    expect(failed()).toEqual(["Milch low: unavailable"]);
    store.tap(milk, "have");
    expect(failed()).toEqual([]);
  });
});

test("an amount is answered to whoever has said it, and tells the page", async () => {
  let calls = 0;
  const stop = store.subscribe(() => calls++);
  const saving = store.save("rice", { grams: 200, seen: 500 });
  await requests[0]!.answer({ error: "stockChanged", details: details("rice", null) });
  expect(await saving).toMatchObject({ error: "stockChanged" });
  expect(store.getNews().answers.has("rice")).toBe(true);
  expect(calls).toBe(1);
  stop();
  store.dismiss();
  expect(calls).toBe(1);
});
