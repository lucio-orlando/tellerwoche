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
const tick = (id: string, grams: number | null = 200) => store.settle({ ...item(id), itemIds: [id] }, "bought", { grams });
const untick = (id: string) => store.takeBack({ ...item(id), itemIds: [id] });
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

  test("says whether anybody has entered the amount, in the same way whenever it is sent", async () => {
    store.enter(listOf([itemOf("zwiebel", { grams: 390, portions: [{ unit: "stueck", grams: 130 }] }), itemOf("mehl")]));
    store.toggle({ ...item("zwiebel"), itemIds: ["zwiebel"] });
    tick("mehl", 250);
    fake.sent[0]!.fail(LOST);
    await settle();
    store.wake();
    await settle();
    fake.sent[1]!.answer(applied(bought("zwiebel", { grams: 390 }), itemOf("mehl")));
    await settle();
    fake.sent[2]!.answer(applied(bought("zwiebel", { grams: 390 }), bought("mehl", { grams: 250 })));
    await settle();
    store.toggle({ ...item("mehl"), itemIds: ["mehl"] });
    fake.sent[3]!.answer(applied(bought("zwiebel", { grams: 390 }), itemOf("mehl")));
    await settle();
    expect(fake.sent[1]!.op).toEqual(fake.sent[0]!.op);
    expect(fake.sent[0]!.op).toMatchObject({ state: "bought", grams: 390, isAssumed: true });
    for (const i of [2, 3]) expect(fake.sent[i]!.op).not.toHaveProperty("isAssumed");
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
    expect(store.getState().refusals).toEqual([{ text: "reis", reason: "gone", booked: null, isCorrection: false }]);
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
    expect(store.getState().refusals).toEqual([{ text: "reis", reason: "already_settled", booked, isCorrection: false }]);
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

  test("is corrected with one change each, also while the answers take long", async () => {
    tick("reis", 300);
    tick("reis", 500);
    expect(states()).toEqual(["reis bought 500", "mehl needed 200"]);
    fake.sent[0]!.answer(applied(bought("reis", { grams: 300 }), itemOf("mehl")));
    await settle();
    expect(states()).toEqual(["reis bought 500", "mehl needed 200"]);
    tick("reis", 400);
    fake.sent[1]!.answer(applied(bought("reis", { grams: 500 }), itemOf("mehl")));
    await settle();
    expect(fake.sent.map(({ op }) => op)).toMatchObject([
      { itemIds: ["reis"], state: "bought", grams: 300 },
      { itemIds: ["reis"], state: "bought", grams: 500, corrects: 300 },
      { itemIds: ["reis"], state: "bought", grams: 400, corrects: 500 },
    ]);
    expect(fake.sent[0]!.op).not.toHaveProperty("corrects");
    fake.sent[2]!.answer(applied(bought("reis", { grams: 400 }), itemOf("mehl")));
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 0, refusals: [] });
  });

  test("that is corrected keeps who has ticked it and when, and 'have it' is no correction of it", async () => {
    store.enter(listOf([bought("reis"), itemOf("mehl")]));
    const { settled } = item("reis");
    tick("reis", 500);
    expect(item("reis").settled).toEqual(settled);
    store.settle({ ...item("reis"), itemIds: ["reis"] }, "have", { grams: 500 });
    expect(item("reis").settled).toEqual({ by: null, at: expect.any(String) });
    fake.sent[0]!.answer(applied(bought("reis", { grams: 500 })));
    await settle();
    expect(fake.sent[1]!.op).not.toHaveProperty("corrects");
    fake.sent[1]!.answer(applied(bought("reis", { state: "have", grams: 500 })));
    await settle();
  });

  test("that is corrected after somebody else has changed it says what is booked", async () => {
    store.enter(listOf([bought("reis", { grams: 300 })]));
    tick("reis", 500);
    const booked = bought("reis", { grams: 800 });
    fake.sent[0]!.answer({ result: "rejected", reason: "already_settled", list: listOf([booked]) });
    await settle();
    expect(states()).toEqual(["reis bought 800"]);
    expect(store.getState().refusals).toEqual([{ text: "reis", reason: "already_settled", booked, isCorrection: true }]);
  });

  test("does not take the place of another one of the same food that waits as well", async () => {
    const rice = (id: string, more: Partial<ListItem> = {}) => itemOf(id, { foodId: "food of reis", ...more });
    store.enter(listOf([bought("reis"), rice("mehr-reis", { isExtra: true })]));
    untick("reis");
    tick("mehr-reis", 100);
    tick("reis", 500);
    fake.sent[0]!.answer(applied(rice("mehr-reis")));
    await settle();
    fake.sent[1]!.answer(applied(bought("mehr-reis", { foodId: "food of reis", grams: 100 }), rice("rest", { isExtra: true })));
    await settle();
    expect(fake.sent.slice(1).map(({ op }) => op)).toMatchObject([
      { itemIds: ["mehr-reis"], grams: 100 },
      { itemIds: ["rest"], grams: 500 },
    ]);
    fake.sent[2]!.answer(applied(bought("rest")));
    await settle();
    expect(store.getState().refusals).toEqual([]);
  });

  test("trades places with another one of the same food if the server has left that one", async () => {
    const rice = (id: string, grams: number) => bought(id, { foodId: "food of reis", grams });
    store.enter(listOf([rice("a", 10), rice("b", 20)]));
    untick("a");
    untick("b");
    tick("a", 1);
    tick("b", 2);
    fake.sent[0]!.answer(applied(itemOf("a", { foodId: "food of reis" }), rice("b", 20)));
    await settle();
    fake.sent[1]!.answer(applied(itemOf("b", { foodId: "food of reis" })));
    await settle();
    fake.sent[2]!.answer(applied(rice("b", 1), itemOf("rest", { foodId: "food of reis" })));
    await settle();
    expect(fake.sent.slice(2).map(({ op }) => op)).toMatchObject([
      { itemIds: ["b"], grams: 1 },
      { itemIds: ["rest"], grams: 2 },
    ]);
    fake.sent[3]!.answer(applied(rice("b", 1), rice("rest", 2)));
    await settle();
  });

  test("stays with the item of its own list if there is a new one with the same food", async () => {
    const rice = { foodId: "food of reis" };
    store.enter(listOf([bought("reis", rice), itemOf("rest", { ...rice, isExtra: true })]));
    store.add("Kerzen");
    untick("reis");
    tick("reis", 300);
    const newList = (...items: ListItem[]): SentAnswer => ({ result: "applied", list: listOf(items, { id: "new list" }) });
    fake.sent[0]!.answer(newList(itemOf("new reis", rice)));
    await settle();
    // What is said on the new list still means that one.
    tick("new reis", 50);
    fake.sent[1]!.answer(newList(itemOf("new reis", rice)));
    await settle();
    fake.sent[2]!.answer(newList(bought("new reis", { ...rice, grams: 300 }), itemOf("new rest", rice)));
    await settle();
    fake.sent[3]!.answer(newList());
    await settle();
    expect(fake.sent.slice(1).map(({ op }) => op)).toMatchObject([
      { itemIds: ["reis"], state: "needed" },
      { itemIds: ["reis"], state: "bought", grams: 300 },
      { itemIds: ["new reis"], state: "bought", grams: 50 },
    ]);
  });

  test("stays with the changes before it that wait for their item", async () => {
    const rice = (id: string, more: Partial<ListItem> = {}) => itemOf(id, { foodId: "food of reis", ...more });
    store.enter(listOf([bought("reis"), rice("mehr-reis", { isExtra: true })]));
    untick("reis");
    tick("reis", 10);
    tick("mehr-reis", 100);
    untick("reis");
    untick("mehr-reis");
    fake.sent[0]!.answer(applied(rice("reis")));
    await settle();
    fake.sent[1]!.answer(applied(bought("reis", { foodId: "food of reis" }), rice("rest", { isExtra: true })));
    await settle();
    for (const i of [2, 3, 4]) {
      fake.sent[i]!.answer(applied(bought("reis", { foodId: "food of reis" }), bought("rest", { foodId: "food of reis" })));
      await settle();
    }
    expect(fake.sent.slice(1).map(({ op }) => "itemIds" in op && `${op.itemIds} ${op.state}`)).toEqual([
      "reis bought", "rest bought", "reis needed", "rest needed",
    ]);
  });
});

describe("a tap on a line", () => {
  const tap = (id: string) => store.toggle({ ...item(id), itemIds: [id] });
  const giveUp = async () => {
    store.stop();
    fake.sent.at(-1)!.fail(LOST);
    await settle();
  };

  test("ticks it, or takes the tick back", async () => {
    tap("reis");
    tap("mehl");
    tap("mehl");
    expect(fake.sent[0]!.op).toMatchObject({ itemIds: ["reis"], state: "bought", grams: 200 });
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
    expect(store.getState().unsaved).toBe(3);
    await giveUp();
  });

  test("right after somebody else has changed it means what stood there before", async () => {
    store.read();
    fake.reads[0]!.answer(listOf([bought("reis"), itemOf("mehl")]));
    await vi.advanceTimersByTimeAsync(150);
    tap("reis");
    expect(store.getState().unsaved).toBe(0);
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
    tap("mehl");
    expect(states()).toEqual(["reis bought 200", "mehl bought 200"]);
    await vi.advanceTimersByTimeAsync(1000);
    tap("reis");
    expect(states()).toEqual(["reis needed 200", "mehl bought 200"]);
    await giveUp();
  });

  test("is taken back at once if it was a mistake, also when the answer has just come", async () => {
    tap("reis");
    fake.sent[0]!.answer(applied(bought("reis"), itemOf("mehl")));
    await settle();
    tap("reis");
    expect(states()).toEqual(["reis needed 200", "mehl needed 200"]);
    await giveUp();
  });
});

test("a tap right after an own tick was refused tries it again", async () => {
  store.toggle({ ...item("reis"), itemIds: ["reis"] });
  fake.sent[0]!.fail(new ServerProblem("refused", "invalidInput"));
  await settle();
  expect(states()).toEqual(["reis needed 200", "mehl needed 200"]);
  store.toggle({ ...item("reis"), itemIds: ["reis"] });
  expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
  fake.sent[1]!.answer(applied(bought("reis"), itemOf("mehl")));
  await settle();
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
    expect(store.getState().refusals).toEqual([{ text: "Kerzen", reason: "listFull", booked: null, isCorrection: false }]);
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

  const FAILED = new ServerProblem("failed", "unavailable");
  /** Everything that is sent from now on fails in this way, one after the other. */
  const failWith = async (...errors: Error[]) => {
    for (const [i, error] of errors.entries()) {
      fake.sent.at(-1)!.fail(error);
      await vi.advanceTimersByTimeAsync(i < errors.length - 1 ? 10_000 : 0);
    }
  };

  test("what the server fails at three times is taken back once the list shows it open, and the next one goes", async () => {
    tick("reis");
    tick("mehl");
    await failWith(FAILED, FAILED, FAILED);
    expect(states()).toEqual(["reis bought 200", "mehl bought 200"]);
    expect(store.getState().refusals).toEqual([]);
    fake.reads[0]!.answer(listOf([itemOf("reis"), itemOf("mehl")]));
    await settle();
    expect(states()).toEqual(["reis needed 200", "mehl bought 200"]);
    expect(store.getState()).toMatchObject({ unsaved: 1, refusals: [{ text: "reis", reason: "unavailable" }] });
    fake.sent[3]!.answer(applied(itemOf("reis"), bought("mehl")));
    await settle();
  });

  test("somebody else at the same phone does not get the ticks, and the right person does", async () => {
    tick("reis");
    fake.sent[0]!.fail(new ServerProblem("otherPerson"));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fake.sent).toHaveLength(1);
    expect(store.getState()).toMatchObject({ unsaved: 1, trouble: "otherPerson", refusals: [] });
    store.wake();
    await settle();
    fake.sent[1]!.answer(applied(bought("reis")));
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 0, trouble: null });
  });

  test("what the server fails at is not called done because a new list does not have it", async () => {
    store.enter(listOf([bought("reis")]));
    untick("reis");
    await failWith(FAILED, FAILED, FAILED);
    fake.reads[0]!.answer(listOf([], { id: "new list" }));
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 0, refusals: [{ text: "reis", reason: "unavailable" }] });
  });

  test("whoever gives the ticks up hears no more of them", async () => {
    tick("reis");
    tick("mehl");
    fake.sent[0]!.fail(LOST);
    await settle();
    store.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fake.sent).toHaveLength(1);
    expect(store.getState()).toMatchObject({ unsaved: 0, trouble: null });
    expect(states()).toEqual(["reis needed 200", "mehl needed 200"]);
  });

  test("a tick that is given up on its way can still arrive, but is not sent again", async () => {
    for (const end of ["answer", "fail"] as const) {
      tick("reis");
      store.stop();
      if (end === "answer") fake.sent.at(-1)!.answer(applied(bought("reis"), itemOf("mehl")));
      else fake.sent.at(-1)!.fail(LOST);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(store.getState()).toMatchObject({ unsaved: 0, trouble: null });
    }
    expect(fake.sent).toHaveLength(2);
  });

  test("lost requests are no failures of the server, however many there are", async () => {
    tick("reis");
    await failWith(LOST, LOST, FAILED, LOST, FAILED, LOST);
    expect(fake.reads).toHaveLength(0);
    expect(store.getState()).toMatchObject({ unsaved: 1, trouble: "unreachable", refusals: [] });
    store.wake();
    await settle();
    fake.sent.at(-1)!.answer(applied(bought("reis")));
    await settle();
  });

  test("a change that is on the list after all has not failed", async () => {
    tick("reis");
    await failWith(FAILED, FAILED, FAILED);
    fake.reads[0]!.answer(listOf([bought("reis"), itemOf("mehl")]));
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 0, trouble: null, refusals: [] });
    expect(states()).toEqual(["reis bought 200", "mehl needed 200"]);
  });

  test("nobody hears of a failure as long as the list cannot be read either", async () => {
    tick("reis");
    await failWith(FAILED, FAILED, FAILED);
    fake.reads[0]!.fail(LOST);
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 1, trouble: "unreachable", refusals: [] });
    store.wake();
    await settle();
    fake.sent[3]!.answer({ result: "duplicate", list: listOf([bought("reis")]) });
    await settle();
    expect(store.getState()).toMatchObject({ unsaved: 0, refusals: [] });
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

  test("starts anew after a change that a reading under way does not know of", async () => {
    const endDate = () => store.getState().list!.endDate;
    store.read();
    void store.refresh();
    expect(fake.reads).toHaveLength(2);
    fake.reads[0]!.answer(listOf([itemOf("reis")], { endDate: "2027-01-03" }));
    await settle();
    fake.reads[1]!.answer(listOf([itemOf("reis")], { endDate: "2027-01-05" }));
    await settle();
    expect(endDate()).toBe("2027-01-05");
    // Also if the old answer is the last one.
    store.read();
    void store.refresh();
    fake.reads[3]!.answer(listOf([itemOf("reis")], { endDate: "2027-01-06" }));
    await settle();
    fake.reads[2]!.answer(listOf([itemOf("reis")], { endDate: "2027-01-05" }));
    await settle();
    expect(endDate()).toBe("2027-01-06");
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

  test("troubles nobody who has left the list and waits for nothing", async () => {
    for (const problem of [LOST, new ServerProblem("signedOut")]) {
      for (let i = 0; i < 2; i++) {
        store.read();
        fake.reads.at(-1)!.fail(problem);
        await settle();
      }
      expect(store.getState().trouble).not.toBeNull();
      store.leave();
      expect(store.getState().trouble).toBeNull();
      store.enter(listOf([itemOf("reis")]));
    }
    store.read();
    store.leave();
    fake.reads.at(-1)!.fail(new ServerProblem("signedOut"));
    await settle();
    expect(store.getState().trouble).toBeNull();
    // One lost request is still nothing after coming back.
    store.enter(listOf([itemOf("reis")]));
    store.read();
    fake.reads.at(-1)!.fail(LOST);
    await settle();
    expect(store.getState().trouble).toBeNull();
  });

  test("leaving with ticks that wait keeps saying so", async () => {
    tick("reis");
    fake.sent[0]!.fail(LOST);
    await settle();
    store.leave();
    expect(store.getState()).toMatchObject({ unsaved: 1, trouble: "unreachable" });
    store.stop();
  });

  test("never brings back what was there before the page came anew", async () => {
    store.read();
    store.enter(listOf([itemOf("reis")], { endDate: "2027-01-05" }));
    store.read();
    expect(fake.reads).toHaveLength(2);
    fake.reads[1]!.answer(listOf([itemOf("reis")], { endDate: "2027-01-05" }));
    await settle();
    fake.reads[0]!.answer(listOf([itemOf("reis")], { endDate: "2027-01-03" }));
    await settle();
    expect(store.getState().list!.endDate).toBe("2027-01-05");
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
