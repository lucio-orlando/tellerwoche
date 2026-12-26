import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createShoppingStore, type ListServer, type SentAnswer, ServerProblem } from "@/app/(app)/einkauf/shopping-store";
import type { ListItem, ListView } from "@/server/shopping";
import type { ItemOp } from "@/server/shopping-ops";
import { itemOf, listOf } from "./shopping-items";

/** A server whose answers the test gives, in any order and as late as it likes. */
function fakeServer() {
  const sent: { op: ItemOp; answer: (answer: SentAnswer) => void; fail: (error: Error) => void }[] = [];
  const reads: { answer: (list: ListView | null) => void; fail: (error: Error) => void }[] = [];
  const server: ListServer = {
    send: (op) => new Promise((answer, fail) => sent.push({ op, answer, fail })),
    read: () => new Promise((answer, fail) => reads.push({ answer, fail })),
  };
  return { server, sent, reads };
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const LOST = new TypeError("Failed to fetch");

let fake: ReturnType<typeof fakeServer>;
let store: ReturnType<typeof createShoppingStore>;
beforeEach(() => {
  vi.useFakeTimers();
  fake = fakeServer();
  store = createShoppingStore(fake.server);
  store.enter(listOf([itemOf("reis"), itemOf("mehl")]));
});
afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

const states = () => store.getState().list?.items.map(({ id, state, grams }) => [id, state, grams].join(" "));
const item = (id: string) => store.getState().list!.items.find((found) => found.id === id)!;
const tick = (id: string, grams: number | null = 200) => store.setState({ ...item(id), itemIds: [id] }, "bought", grams);
const untick = (id: string) => store.setState({ ...item(id), itemIds: [id] }, "needed", null);
const bought = (id: string, more: Partial<ListItem> = {}) => itemOf(id, { state: "bought", settled: { by: "Anna", at: "2026-12-30T10:00:00.000Z" }, ...more });
const applied = (...items: ListItem[]): SentAnswer => ({ result: "applied", list: listOf(items) });

describe("a tick", () => {
  test("shows at once, and what the server says replaces it", async () => {
    tick("reis", 500);
    expect(states()).toEqual(["reis bought 500", "mehl needed 200"]);
    expect(fake.sent[0]!.op).toMatchObject({ kind: "set_state", itemIds: ["reis"], state: "bought", grams: 500 });
    fake.sent[0]!.answer(applied(bought("reis", { grams: 500 }), itemOf("mehl", { grams: 250 })));
    await settle();
    expect(states()).toEqual(["reis bought 500", "mehl needed 250"]);
    expect(store.getState()).toMatchObject({ unsaved: 0, trouble: null, refusals: [] });
  });

  test("waits for the answer to the one before", async () => {
    tick("reis");
    tick("mehl");
    untick("mehl");
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
    expect(fake.sent).toHaveLength(1);
    fake.sent[0]!.answer(applied(bought("reis"), itemOf("mehl")));
    await settle();
    expect(fake.sent.map(({ op }) => "state" in op && op.state)).toEqual(["bought", "bought"]);
    fake.sent[1]!.answer(applied(bought("reis"), bought("mehl")));
    await settle();
    // Still taken back on the screen, although the server has it ticked at this moment.
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
    fake.sent[2]!.answer(applied(bought("reis"), itemOf("mehl")));
    await settle();
    expect(store.getState().unsaved).toBe(0);
  });

  test("that is refused goes away and says why, and the others stay", async () => {
    tick("reis");
    tick("mehl");
    fake.sent[0]!.answer({ result: "rejected", reason: "gone", list: listOf([itemOf("mehl")]) });
    await settle();
    expect(states()).toEqual(["mehl bought 200"]);
    expect(store.getState().refusals).toEqual([{ text: "reis", reason: "gone", booked: null }]);
    fake.sent[1]!.answer(applied(bought("mehl")));
    await settle();
    expect(store.getState().refusals).toHaveLength(1);
    store.dismiss();
    expect(store.getState().refusals).toEqual([]);
  });

  test("that comes after one with another amount says what is booked, and leads there", async () => {
    tick("reis", 500);
    const booked = bought("reis", { grams: 300, settled: { by: "Beat", at: "2026-12-30T10:00:00.000Z" } });
    fake.sent[0]!.answer({ result: "rejected", reason: "already_settled", list: listOf([booked, itemOf("mehl")]) });
    await settle();
    expect(states()).toEqual(["reis bought 300", "mehl needed 200"]);
    expect(store.getState().refusals).toEqual([{ text: "reis", reason: "already_settled", booked }]);
    store.open("reis");
    expect(store.getState().opened).toBe("reis");
    store.open(null);
    expect(store.getState().opened).toBeNull();
  });

  test("follows its food if taking it back has left another item", async () => {
    store.enter(listOf([bought("reis"), itemOf("mehr-reis", { foodId: "food of reis", grams: 300, isExtra: true })]));
    untick("reis");
    tick("reis", 500);
    fake.sent[0]!.answer(applied(itemOf("mehr-reis", { foodId: "food of reis", grams: 500 })));
    await settle();
    expect(fake.sent[1]!.op).toMatchObject({ itemIds: ["mehr-reis"], state: "bought", grams: 500 });
    expect(states()).toEqual(["mehr-reis bought 500"]);
    fake.sent[1]!.answer(applied(bought("mehr-reis", { foodId: "food of reis", grams: 500 })));
    await settle();
  });

  test("is corrected twice while the answers take long, and the last word counts", async () => {
    const more = (change: Partial<ListItem>) => itemOf("mehr-reis", { foodId: "food of reis", ...change });
    store.enter(listOf([bought("reis"), more({ grams: 550, isExtra: true })]));
    untick("reis");
    tick("reis", 300);
    untick("reis");
    tick("reis", 500);
    fake.sent[0]!.answer(applied(more({ grams: 750 })));
    await settle();
    // Each answer is about another item than the one that was tapped.
    expect(states()).toEqual(["mehr-reis bought 500"]);
    fake.sent[1]!.answer(applied(bought("mehr-reis", { foodId: "food of reis", grams: 300 }), itemOf("rest", { foodId: "food of reis", grams: 450, isExtra: true })));
    await settle();
    fake.sent[2]!.answer(applied(itemOf("rest", { foodId: "food of reis", grams: 750 })));
    await settle();
    expect(fake.sent.slice(1).map(({ op }) => op)).toMatchObject([
      { itemIds: ["mehr-reis"], state: "bought", grams: 300 },
      { itemIds: ["mehr-reis"], state: "needed" },
      { itemIds: ["rest"], state: "bought", grams: 500 },
    ]);
    fake.sent[3]!.answer(applied(bought("rest", { foodId: "food of reis", grams: 500 })));
    await settle();
  });
});

describe("own items", () => {
  test("appear at once at the end, and only once", async () => {
    store.add("Kerzen");
    expect(states()).toEqual(["reis needed 200", "mehl needed 200", expect.stringMatching(/ needed $/)]);
    const { op } = fake.sent[0]!;
    if (op.kind !== "add_manual") throw new Error("Not added");
    expect(op).toMatchObject({ listId: "list", text: "Kerzen" });
    store.read();
    fake.sent[0]!.answer(applied(itemOf("reis"), itemOf(op.itemId, { origin: "manual", text: "Kerzen" })));
    await settle();
    expect(store.getState().list!.items).toHaveLength(2);
  });

  test("can be ticked and removed before they are saved", async () => {
    store.add("Kerzen");
    const added = store.getState().list!.items.at(-1)!;
    tick(added.id, null);
    expect(states()!.at(-1)).toBe(`${added.id} bought `);
    store.remove(added);
    expect(states()).toHaveLength(2);
    for (const i of [0, 1, 2]) {
      fake.sent[i]!.answer(applied(itemOf("reis"), itemOf("mehl")));
      await settle();
    }
    expect(fake.sent.map(({ op }) => op.kind)).toEqual(["add_manual", "set_state", "remove_manual"]);
  });

  test("that the list cannot take are taken back with the reason", async () => {
    store.add("Kerzen");
    fake.sent[0]!.fail(new ServerProblem("refused", "listFull"));
    await settle();
    expect(states()).toHaveLength(2);
    expect(store.getState().refusals).toEqual([{ text: "Kerzen", reason: "listFull", booked: null }]);
  });
});

describe("without an answer", () => {
  test("the same request goes again, with more and more time between, until there is one", async () => {
    tick("reis");
    tick("mehl");
    for (const [i, wait] of [1000, 2000, 4000, 8000, 10_000, 10_000].entries()) {
      fake.sent[i]!.fail(LOST);
      await settle();
      expect(store.getState()).toMatchObject({ unsaved: 2, trouble: "unreachable" });
      expect(states()).toEqual(["reis bought 200", "mehl bought 200"]);
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(fake.sent).toHaveLength(i + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(fake.sent).toHaveLength(i + 2);
    }
    expect(new Set(fake.sent.map(({ op }) => op.opId)).size).toBe(1);
    fake.sent[6]!.answer({ result: "duplicate", list: listOf([bought("reis"), itemOf("mehl")]) });
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 1, trouble: null });
    fake.sent[7]!.answer(applied(bought("reis"), bought("mehl")));
    await settle();
  });

  test("somebody can try again right away", async () => {
    tick("reis");
    fake.sent[0]!.fail(LOST);
    await settle();
    store.wake();
    await settle();
    expect(fake.sent).toHaveLength(2);
    // Already under way
    store.wake();
    await settle();
    expect(fake.sent).toHaveLength(2);
    fake.sent[1]!.answer(applied(bought("reis")));
    await settle();
  });

  test("it says so after a while that the answer takes long", async () => {
    tick("reis");
    await vi.advanceTimersByTimeAsync(3999);
    expect(store.getState().trouble).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(store.getState().trouble).toBe("slow");
    fake.sent[0]!.answer(applied(bought("reis")));
    await settle();
    expect(store.getState().trouble).toBeNull();
  });

  test("whoever is signed out keeps the ticks and is not asked for over and over", async () => {
    tick("reis");
    fake.sent[0]!.fail(new ServerProblem("signedOut"));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fake.sent).toHaveLength(1);
    expect(store.getState()).toMatchObject({ unsaved: 1, trouble: "signedOut" });
    store.wake();
    await settle();
    fake.sent[1]!.answer(applied(bought("reis")));
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 0, trouble: null });
  });

  test("what the server fails at three times is taken back, and the next one goes", async () => {
    tick("reis");
    tick("mehl");
    for (const i of [0, 1, 2]) {
      fake.sent[i]!.fail(new ServerProblem("failed", "unavailable"));
      await vi.advanceTimersByTimeAsync(i < 2 ? 4000 : 0);
    }
    expect(states()).toEqual(["reis needed 200", "mehl bought 200"]);
    expect(store.getState()).toMatchObject({ unsaved: 1, refusals: [{ text: "reis", reason: "unavailable" }] });
    fake.sent[3]!.answer(applied(itemOf("reis"), bought("mehl")));
    await settle();
  });
});

describe("reading again", () => {
  test("never brings back what was there before a tick", async () => {
    store.read();
    tick("reis");
    fake.sent[0]!.answer(applied(bought("reis"), itemOf("mehl")));
    await settle();
    fake.reads[0]!.answer(listOf([itemOf("reis"), itemOf("mehl")]));
    await settle();
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
  });

  test("shows ticks that are still on their way on top of what others did", async () => {
    store.read();
    tick("reis");
    fake.reads[0]!.answer(listOf([itemOf("reis"), bought("mehl")]));
    await settle();
    expect(states()).toEqual(["reis bought 200", "mehl bought 200"]);
    fake.sent[0]!.answer(applied(bought("reis"), bought("mehl")));
    await settle();
  });

  test("waits for ticks and for the last reading", async () => {
    store.read();
    store.read();
    expect(fake.reads).toHaveLength(1);
    fake.reads[0]!.answer(listOf([itemOf("reis")]));
    await settle();
    tick("reis");
    store.read();
    expect(fake.reads).toHaveLength(1);
    fake.sent[0]!.answer(applied(bought("reis")));
    await settle();
    store.read();
    expect(fake.reads).toHaveLength(2);
    fake.reads[1]!.answer(null);
    await settle();
    expect(store.getState().list).toBeNull();
  });

  test("may fail once, and then says that the list is old", async () => {
    for (const trouble of [null, "unreachable"]) {
      store.read();
      fake.reads.at(-1)!.fail(LOST);
      await settle();
      expect(store.getState().trouble).toBe(trouble);
    }
    store.read();
    fake.reads.at(-1)!.answer(listOf([itemOf("reis")]));
    await settle();
    expect(store.getState().trouble).toBeNull();
    store.read();
    fake.reads.at(-1)!.fail(new ServerProblem("signedOut"));
    await settle();
    expect(store.getState().trouble).toBe("signedOut");
  });

  test("goes on with the ticks if there are any", async () => {
    tick("reis");
    store.leave();
    expect(store.getState()).toMatchObject({ list: undefined, unsaved: 1 });
    // The page was made before the tick arrived.
    store.enter(listOf([itemOf("reis"), itemOf("mehl")]));
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
    fake.sent[0]!.answer(applied(bought("reis")));
    await settle();
  });
});

test("whoever listens hears of every change, until they stop", async () => {
  const heard = vi.fn();
  const stop = store.subscribe(heard);
  tick("reis");
  expect(heard).toHaveBeenCalledTimes(1);
  const before = store.getState();
  expect(store.getState()).toBe(before);
  stop();
  fake.sent[0]!.answer(applied(bought("reis")));
  await settle();
  expect(heard).toHaveBeenCalledTimes(1);
});
