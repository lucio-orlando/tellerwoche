import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { StockState } from "@/domain/stock";
import { countUnsaved, countWaiting, createStockStore, type Said, type StockAnswer, type StockStore } from "@/app/(app)/vorrat/stock-store";
import type { PantryDetails } from "@/server/pantry";

const milk = { id: "milk", name: "Milch", confirmedAt: "monday" };
const bread = { id: "bread", name: "Brot", confirmedAt: null };
const rice = { id: "rice", name: "Reis" };

let clock: number;
/** Each is read later than the one before. */
const food = (id: string, now: { state?: StockState; grams?: number; confirmedAt?: string | null }) =>
  ({ id, tracking: now.grams === undefined ? "simple" : "amount", state: null, confirmedAt: null, ...now, readAt: `${clock++}` }) as PantryDetails;

type Request = { food: string; said?: Said; answer: (answer: StockAnswer) => Promise<void> };
let store: StockStore;
/** What has reached the server, each with a way to answer it. Without `said`, it asks for the food. */
let requests: Request[];
beforeEach(() => {
  vi.useFakeTimers();
  clock = 100;
  requests = [];
  const request = (food: string, said?: Said) =>
    new Promise<StockAnswer>((resolve) => {
      const answer = async (given: StockAnswer) => {
        resolve(given);
        // Until the store has dealt with it.
        await vi.advanceTimersByTimeAsync(0);
      };
      requests.push({ food, said, answer });
    });
  store = createStockStore({ say: request, read: (food) => request(food) });
});
afterEach(() => void vi.useRealTimers());

const next = () => requests.shift()!;
const tapped = () => [...store.getNews().taps].map(([id, { said }]) => `${id} ${said.state}`);
const failed = () => store.getNews().failures.map(({ food, said, error }) => `${food.name} ${"state" in said ? said.state : said.grams}: ${error}`);
const unsure = () => [...store.getNews().unsure.keys()];
const shown = (id: string) => store.getNews().answers.get(id);

describe("a tap", () => {
  test("counts until the answer, and then the answer does", async () => {
    store.tap(milk, "out");
    expect(tapped()).toEqual(["milk out"]);
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    expect([tapped(), failed(), unsure()]).toEqual([[], [], []]);
    expect(shown("milk")).toMatchObject({ state: "out" });
  });

  test("waits for the one before on the same food, and only the last is sent, as of the answer", async () => {
    store.tap(milk, "out");
    store.tap(milk, "low");
    store.tap(milk, "have");
    store.tap(bread, "low");
    expect(requests).toMatchObject([
      { food: "milk", said: { state: "out", seenAt: "monday" } },
      { food: "bread", said: { state: "low", seenAt: null } },
    ]);
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    next();
    expect(tapped()).toEqual(["milk have", "bread low"]);
    expect(requests).toMatchObject([{ food: "milk", said: { state: "have", seenAt: "tuesday" } }]);
    await next().answer({ details: food("milk", { state: "have", confirmedAt: "wednesday" }) });
    expect([tapped(), requests]).toEqual([["bread low"], []]);
  });

  test("that is refused is no longer shown, but kept with its reason until somebody deals with it", async () => {
    store.tap(milk, "out");
    store.tap(bread, "low");
    await next().answer({ error: "signedOut" });
    await next().answer({ error: "trackingChanged", details: food("bread", { grams: 0 }) });
    expect([tapped(), unsure()]).toEqual([[], []]);
    expect(failed()).toEqual(["Milch out: signedOut", "Brot low: trackingChanged"]);
    // What can only be wrong again stays as it is.
    store.retry();
    expect(requests).toMatchObject([{ food: "milk", said: { state: "out" } }]);
    expect(failed()).toEqual(["Brot low: trackingChanged"]);
    store.dismiss();
    expect(failed()).toEqual([]);
  });
});

test("what somebody has said while another person was signed in waits for them", async () => {
  store.tap(milk, "out");
  await next().answer({ error: "otherPerson" });
  expect([tapped(), failed(), unsure(), requests]).toEqual([[], ["Milch out: otherPerson"], [], []]);
  store.retry();
  expect(requests).toMatchObject([{ food: "milk", said: { state: "out", seenAt: "monday" } }]);
});

test("only what got no answer waits for the connection, not what somebody has to deal with", async () => {
  const waiting = () => countWaiting(store.getNews());
  store.tap(milk, "out");
  store.tap(bread, "low");
  void store.save(rice, { grams: 200, seen: 500, seenAt: "monday" });
  expect(waiting()).toBe(3);
  await next().answer({ error: "unconfirmed" });
  await next().answer({ error: "signedOut" });
  expect(waiting()).toBe(2);
});

describe("without an answer", () => {
  /** Nobody knows whether the milk is stored as gone. The food is asked for at once. */
  async function lose() {
    store.tap(milk, "out");
    await next().answer({ error: "unconfirmed" });
    expect([tapped(), failed(), unsure()]).toEqual([[], ["Milch out: unconfirmed"], ["milk"]]);
    expect(requests).toMatchObject([{ food: "milk", said: undefined }]);
  }

  test("the stock is read until that works, and what was stored after all is no failure", async () => {
    await lose();
    await next().answer({ error: "unconfirmed" });
    expect([failed().length, unsure(), requests.length]).toEqual([1, ["milk"], 0]);
    await vi.advanceTimersByTimeAsync(10_000);
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    expect([failed(), unsure()]).toEqual([[], []]);
    expect(shown("milk")).toMatchObject({ state: "out" });
  });

  test("the stock is read once more a while later, as a request can still arrive after that", async () => {
    await lose();
    await next().answer({ details: food("milk", { state: "low", confirmedAt: "monday" }) });
    store.dismiss();
    await next().answer({ details: food("milk", { state: "low", confirmedAt: "monday" }) });
    expect([failed(), unsure(), requests]).toEqual([[], [], []]);
    await vi.advanceTimersByTimeAsync(30_000);
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    expect(shown("milk")).toMatchObject({ state: "out" });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(requests).toEqual([]);
  });

  test("a food stays unsure as long as the request can still arrive, and is read again when the note goes", async () => {
    await lose();
    await next().answer({ details: food("milk", { state: "low", confirmedAt: "monday" }) });
    expect([failed().length, unsure()]).toEqual([1, ["milk"]]);
    store.dismiss();
    expect([failed(), unsure()]).toEqual([[], ["milk"]]);
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    expect(unsure()).toEqual([]);
    expect(shown("milk")).toMatchObject({ state: "out" });
  });

  test("the next tap first asks what counts, so that the one before is not taken for somebody else's", async () => {
    await lose();
    await next().answer({ error: "unconfirmed" });
    store.tap(milk, "low");
    expect([tapped(), failed()]).toEqual([["milk low"], []]);
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    expect(requests).toMatchObject([{ food: "milk", said: { state: "low", seenAt: "tuesday" } }]);
    await next().answer({ details: food("milk", { state: "low", confirmedAt: "wednesday" }) });
    expect([tapped(), failed(), unsure()]).toEqual([[], [], []]);
  });

  test("a tap that waited is sent in the same way, and one that is stored already is not sent again", async () => {
    store.tap(milk, "out");
    store.tap(milk, "have");
    await next().answer({ error: "unconfirmed" });
    expect([tapped(), failed()]).toEqual([["milk have"], []]);
    await next().answer({ details: food("milk", { state: "low", confirmedAt: "monday" }) });
    await next().answer({ error: "unconfirmed" });
    next();
    store.retry();
    await next().answer({ details: food("milk", { state: "have", confirmedAt: "tuesday" }) });
    expect([tapped(), failed(), unsure(), requests]).toEqual([[], [], [], []]);
  });

  test("the next tap does not take the place of what somebody else has said since", async () => {
    await lose();
    await next().answer({ error: "unconfirmed" });
    store.tap(milk, "have");
    await next().answer({ details: food("milk", { state: "low", confirmedAt: "tuesday" }) });
    expect(requests).toMatchObject([{ food: "milk", said: { state: "have", seenAt: "monday" } }]);
  });

  test("what the server has said since is not replaced by something older", async () => {
    const old = food("milk", { state: "low" });
    store.tap(milk, "out");
    await next().answer({ details: food("milk", { state: "out" }) });
    store.learn(old);
    expect(shown("milk")).toMatchObject({ state: "out" });
  });
});

describe("an amount", () => {
  test("is answered to whoever has said it, and tells the page", async () => {
    const saving = store.save(rice, { grams: 200, seen: 500, seenAt: "monday" });
    await next().answer({ error: "stockChanged", details: food("rice", { grams: 400 }) });
    expect(await saving).toMatchObject({ error: "stockChanged" });
    expect(shown("rice")).toMatchObject({ grams: 400 });
    // The sheet has said so.
    expect(failed()).toEqual([]);
  });

  test("without an answer is kept like a tap, and can be tried again", async () => {
    void store.save(rice, { grams: 0, seen: 500, seenAt: "monday" });
    await next().answer({ error: "unconfirmed" });
    await next().answer({ details: food("rice", { grams: 500, confirmedAt: "monday" }) });
    expect([failed(), unsure()]).toEqual([["Reis 0: unconfirmed"], ["rice"]]);
    store.retry();
    expect(failed()).toEqual([]);
    await next().answer({ details: food("rice", { grams: 400, confirmedAt: "tuesday" }) });
    expect(requests).toMatchObject([{ said: { grams: 0, seen: 500, seenAt: "monday" } }]);
    await next().answer({ error: "stockChanged", details: food("rice", { grams: 400, confirmedAt: "tuesday" }) });
    // Nobody else would say so now.
    expect([failed(), unsure()]).toEqual([["Reis 0: stockChanged"], []]);
  });

  test("that turns out to be stored is no failure", async () => {
    void store.save(rice, { grams: 300, seen: 500, seenAt: "monday" });
    await next().answer({ error: "unconfirmed" });
    await next().answer({ details: food("rice", { grams: 300, confirmedAt: "tuesday" }) });
    expect([failed(), unsure()]).toEqual([[], []]);
  });

  test("that confirms what was there is only stored once somebody has looked since", async () => {
    void store.save(rice, { grams: 500, seen: 500, seenAt: "monday" });
    await next().answer({ error: "unconfirmed" });
    await next().answer({ details: food("rice", { grams: 500, confirmedAt: "monday" }) });
    expect(failed()).toEqual(["Reis 500: unconfirmed"]);
  });

  test("that corrects a lost one follows it, if that has arrived", async () => {
    void store.save(rice, { grams: 300, seen: 500, seenAt: "monday" });
    await next().answer({ error: "unconfirmed" });
    await next().answer({ error: "unconfirmed" });
    const saving = store.save(rice, { grams: 350, seen: 500, seenAt: "monday" });
    await next().answer({ details: food("rice", { grams: 300, confirmedAt: "tuesday" }) });
    expect(requests).toMatchObject([{ said: { grams: 350, seen: 300, seenAt: "tuesday" } }]);
    await next().answer({ details: food("rice", { grams: 350, confirmedAt: "wednesday" }) });
    expect(await saving).toMatchObject({ details: { grams: 350 } });
    expect([failed(), unsure()]).toEqual([[], []]);
  });
});

test("whatever else is saved about a food settles what was open", async () => {
  store.tap(milk, "out");
  await next().answer({ error: "unconfirmed" });
  store.settle(food("milk", { grams: 0 }));
  expect([failed(), unsure()]).toEqual([[], []]);
  // Without an answer to something else, it is only read again.
  store.doubt("milk");
  expect(unsure()).toEqual(["milk"]);
  requests.shift();
  await next().answer({ details: food("milk", { grams: 0 }) });
  expect(unsure()).toEqual([]);
});

describe("whoever leaves", () => {
  const unsaved = () => countUnsaved(store.getNews());

  test("learns how much is not saved for sure, but not of what can never be", async () => {
    store.tap(milk, "out");
    store.tap(bread, "low");
    expect(unsaved()).toBe(2);
    await next().answer({ error: "signedOut" });
    await next().answer({ error: "trackingChanged", details: food("bread", { grams: 0 }) });
    expect(unsaved()).toBe(1);
    store.retry();
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    expect(unsaved()).toBe(0);
  });

  test("learns of an amount that is being tried again, until it has its answer", async () => {
    void store.save(rice, { grams: 300, seen: 1500, seenAt: "monday" });
    expect(unsaved()).toBe(1);
    await next().answer({ error: "unconfirmed" });
    await next().answer({ error: "unconfirmed" });
    expect(unsaved()).toBe(1);
    store.retry();
    expect(unsaved()).toBe(1);
    await next().answer({ details: food("rice", { grams: 1500, confirmedAt: "monday" }) });
    expect(requests).toMatchObject([{ food: "rice", said: { grams: 300 } }]);
    expect(unsaved()).toBe(1);
    await next().answer({ details: food("rice", { grams: 300, confirmedAt: "tuesday" }) });
    expect([failed(), unsaved()]).toEqual([[], 0]);
  });

  test("gives up what is open, and nothing more is sent or read", async () => {
    store.tap(bread, "low");
    await next().answer({ error: "unconfirmed" });
    store.tap(milk, "out");
    store.tap(milk, "low");
    store.stop();
    expect([tapped(), failed(), unsure(), unsaved()]).toEqual([[], [], [], 0]);
    next();
    await next().answer({ details: food("milk", { state: "out", confirmedAt: "tuesday" }) });
    await vi.advanceTimersByTimeAsync(60_000);
    expect([failed(), unsure(), requests]).toEqual([[], [], []]);
  });

  test.each([{ error: "signedOut" }, { error: "unconfirmed" }] as const)("hears nothing of what fails afterwards: $error", async (answer) => {
    store.tap(milk, "out");
    void store.save(rice, { grams: 300, seen: 1500, seenAt: "monday" });
    await requests.pop()!.answer({ error: "otherPerson" });
    void store.save(rice, { grams: 300, seen: 1500, seenAt: "monday" });
    store.stop();
    await next().answer(answer);
    await next().answer(answer);
    expect([tapped(), failed(), unsure(), unsaved(), requests]).toEqual([[], [], [], 0, []]);
  });

  test("hears nothing of an amount that was tried again and is refused afterwards", async () => {
    void store.save(rice, { grams: 300, seen: 1500, seenAt: "monday" });
    await next().answer({ error: "unconfirmed" });
    await next().answer({ error: "unconfirmed" });
    store.retry();
    store.stop();
    await next().answer({ error: "signedOut" });
    expect([failed(), unsure(), requests]).toEqual([[], [], []]);
  });
});

test("nobody is told once they have stopped listening", () => {
  let calls = 0;
  const stop = store.subscribe(() => calls++);
  store.dismiss();
  stop();
  store.dismiss();
  expect(calls).toBe(1);
});
