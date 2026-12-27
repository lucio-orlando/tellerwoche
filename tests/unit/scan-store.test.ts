import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  type CheckResult, canDismiss, countOf, countUnfinished, createScanStore, effectOf, failureOf, type LinkResult, openAmong, type ScanResult, type ScanStore,
  statusOf, type TakeBackResult, waitingAmong,
} from "@/app/(app)/scannen/scan-store";
import type { PantryDetails } from "@/server/pantry";
import type { ListEffect } from "@/server/purchases";

const RICE = "7610000000017";
const OATS = "7610000000024";

type Request =
  | { kind: "scan"; opId: string; code: string; answer: (answer: ScanResult) => Promise<void> }
  | { kind: "link"; opId: string; answer: (answer: LinkResult) => Promise<void> }
  | { kind: "takeBack"; opId: string; food: string | null; answer: (answer: TakeBackResult) => Promise<void> }
  | { kind: "check"; opIds: string[]; foodIds: string[]; answer: (answer: CheckResult) => Promise<void> };

let store: ScanStore;
/** What has reached the server and has no answer yet, the oldest first. */
let requests: Request[];
/** The same for what is only asked, which never holds up anything else. */
let questions: Request[];

beforeEach(() => {
  vi.useFakeTimers();
  [requests, questions] = [[], []];
  const ask = <T,>(request: object) =>
    new Promise<T>((resolve) => {
      const answer = async (given: T) => {
        resolve(given);
        // Until the store has dealt with it.
        await vi.advanceTimersByTimeAsync(0);
      };
      const sent = { ...request, answer } as unknown as Request;
      (sent.kind === "check" ? questions : requests).push(sent);
    });
  store = createScanStore({
    scan: (opId, code) => ask({ kind: "scan", opId, code }),
    link: (opId) => ask({ kind: "link", opId }),
    takeBack: (opId, food) => ask({ kind: "takeBack", opId, food }),
    check: (opIds, foodIds) => ask({ kind: "check", opIds, foodIds }),
  });
});
afterEach(() => void vi.useRealTimers());

const next = <K extends Request["kind"]>(kind: K) => {
  const request = (kind === "check" ? questions : requests).shift();
  expect(request?.kind).toBe(kind);
  return request as Extract<Request, { kind: K }>;
};
const booked = (scanId: string, list: ListEffect = "none", more: { food?: string; grams?: number } = {}) => ({
  result: "booked" as const, scanId, list, grams: more.grams ?? 500,
  product: { id: "product", name: "Basmati" }, food: { id: more.food ?? "rice", name: "Reis" },
  stock: { id: "rice", grams: 500 } as PantryDetails,
});
const needsFood = (code: string) => ({ result: "needs_food" as const, code, name: "Haferflocken fein", grams: 500, per100g: {}, extras: { fibre: null, saturatedFat: null }, suggestion: null });
const notReached = (reason: "limit" | "service", retryAfterSec: number) => ({ result: "not_reached" as const, code: OATS, reason, retryAfterSec });
const LINK = { barcode: OATS, name: null, grams: 500, food: { id: "oats" } };

const lines = () => store.getEntries().map((entry) => `${entry.code} ${statusOf(entry)} ${countOf(entry)}`);
const entry = (place = 0) => store.getEntries()[place]!;
/** Scans a package that the household knows. */
async function scanned(code = RICE, list: ListEffect = "none") {
  store.add(code);
  const { opId, answer } = next("scan");
  await answer(booked(opId, list));
  return entry().id;
}

describe("a scan", () => {
  test("shows at once, and one after the other is sent with a request of its own", async () => {
    store.add(RICE);
    store.add(RICE);
    store.add(OATS);
    expect(lines()).toEqual([`${OATS} waiting 1`, `${RICE} waiting 1`, `${RICE} waiting 1`]);
    expect(requests).toHaveLength(1);
    const first = next("scan");
    await first.answer(booked(first.opId, "ticked"));
    expect(lines()).toEqual([`${OATS} waiting 1`, `${RICE} waiting 1`, `${RICE} booked 1`]);
    const second = next("scan");
    expect(second.opId).not.toBe(first.opId);
    await second.answer(booked(second.opId));
    await next("scan").answer(needsFood(OATS));
    expect(lines()).toEqual([`${OATS} open 1`, `${RICE} booked 1`, `${RICE} booked 1`]);
    expect(entry(2).booked).toMatchObject({ product: { name: "Basmati" } });
  });

  test("that fails stays, does not hold up the next one, and is sent again with the same ID", async () => {
    store.add(RICE);
    store.add(OATS);
    const lost = next("scan");
    await lost.answer({ error: "unconfirmed" });
    await next("scan").answer(needsFood(OATS));
    expect(lines()).toEqual([`${OATS} open 1`, `${RICE} failed 0`]);
    store.retry(entry(1).id);
    store.retry(entry(1).id);
    expect(lines()[1]).toBe(`${RICE} waiting 1`);
    const again = next("scan");
    expect(again).toMatchObject({ opId: lost.opId, code: RICE });
    await again.answer(booked(again.opId));
    expect(lines()[1]).toBe(`${RICE} booked 1`);
    expect(requests).toEqual([]);
  });

  test("tells the stock that results", async () => {
    const stocks: PantryDetails[] = [];
    const stop = store.onStock((stock) => stocks.push(stock));
    const id = await scanned();
    store.takeBack(id);
    await next("takeBack").answer({ stock: { id: "rice", grams: 0 } as PantryDetails });
    expect(stocks.map(({ grams }) => grams)).toEqual([500, 0]);
    stop();
  });

  test("of a label from the shop asks nobody, and goes once somebody has dealt with it", () => {
    store.addLabel();
    expect(lines()).toEqual(["null label 0"]);
    expect(requests).toEqual([]);
    store.dismiss(entry().id);
    expect(lines()).toEqual([]);
  });

  test("keeps the page from closing until everything has its answer", async () => {
    expect(countUnfinished(store.getEntries())).toBe(0);
    store.add(RICE);
    expect(countUnfinished(store.getEntries())).toBe(1);
    const { opId, answer } = next("scan");
    await answer(booked(opId));
    store.addLabel();
    expect(countUnfinished(store.getEntries())).toBe(0);
    store.add(OATS);
    await next("scan").answer({ result: "unknown", code: OATS });
    expect(countUnfinished(store.getEntries())).toBe(1);
  });
});

describe("one more and one less", () => {
  test("each have a request of their own, and the line counts them", async () => {
    const id = await scanned(RICE, "ticked");
    store.more(id);
    store.more(id);
    expect(lines()).toEqual([`${RICE} booked 3`]);
    const second = next("scan");
    expect(second.opId).not.toBe(id);
    await second.answer(booked(second.opId));
    const third = next("scan");
    await third.answer(booked(third.opId));
    expect(effectOf(entry())).toBe("ticked");

    store.less(id);
    expect(lines()).toEqual([`${RICE} booked 2`]);
    const less = next("takeBack");
    expect(less).toMatchObject({ opId: third.opId, food: "rice" });
    await less.answer({});
    store.less(id);
    await next("takeBack").answer({});
    // The last one goes with "take back".
    store.less(id);
    expect(requests).toEqual([]);
    expect(lines()).toEqual([`${RICE} booked 1`]);
  });

  test("right after each other leave nothing behind", async () => {
    const id = await scanned();
    store.more(id);
    store.more(id);
    // The second one has not been sent yet, and the first one is on its way.
    store.less(id);
    store.less(id);
    expect(lines()).toEqual([`${RICE} booked 1`]);
    const more = next("scan");
    await more.answer(booked(more.opId));
    const undo = next("takeBack");
    expect(undo.opId).toBe(more.opId);
    await undo.answer({});
    expect(requests).toEqual([]);
    expect(lines()).toEqual([`${RICE} booked 1`]);
    expect(countUnfinished(store.getEntries())).toBe(0);
  });

  test("that is lost says so, and keeps what is there", async () => {
    const id = await scanned();
    store.more(id);
    const more = next("scan");
    await more.answer({ error: "unconfirmed" });
    expect(lines()).toEqual([`${RICE} failed 1`]);
    // Nobody knows whether it was booked, or still will be. Once it is for sure, it can be taken back.
    store.dismiss(id);
    expect(lines()).toEqual([`${RICE} booked 1`]);
    const again = next("scan");
    expect(again.opId).toBe(more.opId);
    await again.answer(booked(more.opId));
    const undo = next("takeBack");
    expect(undo.opId).toBe(more.opId);
    await undo.answer({});
    expect(lines()).toEqual([`${RICE} booked 1`]);
    expect(requests).toEqual([]);
  });

  test("of a product that is another one by now stands on a line of its own", async () => {
    const id = await scanned();
    store.more(id);
    const more = next("scan");
    await more.answer(booked(more.opId, "none", { food: "noodles" }));
    expect(lines()).toEqual([`${RICE} booked 1`, `${RICE} booked 1`]);
    expect(entry().booked!.food.id).toBe("noodles");
    store.more(id);
    await next("scan").answer({ result: "needs_weight", code: RICE, product: { id: "product", name: "Basmati" }, food: { id: "rice", name: "Reis" } });
    expect(lines()).toEqual([`${RICE} open 1`, `${RICE} booked 1`, `${RICE} booked 1`]);
  });
});

describe("taking back", () => {
  test("takes all packages of the line, which stays with its name", async () => {
    const id = await scanned(RICE, "ticked");
    store.more(id);
    const more = next("scan");
    await more.answer(booked(more.opId));
    store.takeBack(id);
    store.takeBack(id);
    expect(requests).toHaveLength(2);
    expect(lines()).toEqual([`${RICE} takingBack 0`]);
    await next("takeBack").answer({});
    // Somebody else was faster.
    await next("takeBack").answer({ error: "notFound" });
    expect(lines()).toEqual([`${RICE} takenBack 0`]);
    expect(entry()).toMatchObject({ booked: { product: { name: "Basmati" } } });
  });

  test("that fails leaves the package, and can be tried again or left", async () => {
    const id = await scanned();
    store.takeBack(id);
    await next("takeBack").answer({ error: "unconfirmed" });
    expect(lines()).toEqual([`${RICE} failed 1`]);
    // It can be gone, so it must not stand there as booked.
    store.dismiss(id);
    expect(lines()).toEqual([`${RICE} failed 1`]);
    store.retry(id);
    await next("takeBack").answer({ error: "conflict" });
    expect(lines()).toEqual([`${RICE} failed 1`]);
    store.dismiss(id);
    expect(lines()).toEqual([`${RICE} booked 1`]);
    expect(requests).toEqual([]);
  });
});

describe("a new product", () => {
  test("is linked with the ID of its scan", async () => {
    store.add(OATS);
    const { opId, answer } = next("scan");
    await answer(needsFood(OATS));
    const linking = store.link(entry().id, LINK);
    const link = next("link");
    expect(link.opId).toBe(opId);
    await link.answer(booked(opId, "ticked"));
    expect(await linking).toMatchObject({ result: "booked" });
    expect(lines()).toEqual([`${OATS} booked 1`]);
  });

  test("keeps its question if it lacks something or is refused", async () => {
    store.add(OATS);
    await next("scan").answer(needsFood(OATS));
    const answers: LinkResult[] = [{ result: "no_values" }, { error: "refused", fields: ["fat"] }];
    for (const answer of answers) {
      const linking = store.link(entry().id, LINK);
      await next("link").answer(answer);
      expect(await linking).toEqual(answer);
      expect(entry().missing).toMatchObject({ result: "needs_food" });
    }
    void store.link(entry().id, LINK);
    await next("link").answer({ result: "needs_weight", code: OATS, product: { id: "product", name: "Hafer" }, food: { id: "oats", name: "Hafer" } });
    expect(entry().missing).toMatchObject({ result: "needs_weight" });
  });

  test("whose link got no answer is looked up again, as it may be booked", async () => {
    store.add(OATS);
    const { opId, answer } = next("scan");
    await answer(needsFood(OATS));
    void store.link(entry().id, LINK);
    await next("link").answer({ error: "unconfirmed" });
    expect(lines()).toEqual([`${OATS} open 1`]);
    store.retry(entry().id);
    await next("scan").answer(booked(opId));
    expect(lines()).toEqual([`${OATS} booked 1`]);
  });

  test("that is booked meanwhile does not become a question again", async () => {
    store.add(OATS);
    const { opId, answer } = next("scan");
    await answer(notReached("service", 10));
    store.retry(entry().id);
    const late = next("scan");
    void store.link(entry().id, LINK);
    await next("link").answer(booked(opId));
    await late.answer(needsFood(OATS));
    expect(lines()).toEqual([`${OATS} booked 1`]);
  });

  test("can be left out, and is only taken back if it may be booked", async () => {
    store.add(OATS);
    await next("scan").answer(needsFood(OATS));
    store.dismiss(entry().id);
    expect([lines(), requests]).toEqual([[], []]);

    // The first request can still arrive. After this one it changes nothing any more.
    store.add(OATS);
    const lost = next("scan");
    await lost.answer({ error: "unconfirmed" });
    store.dismiss(entry().id);
    expect(lines()).toEqual([`${OATS} takingBack 0`]);
    const again = next("scan");
    expect(again.opId).toBe(lost.opId);
    await again.answer(booked(lost.opId));
    expect(lines()).toEqual([`${OATS} takingBack 0`]);
    const undo = next("takeBack");
    expect(undo.opId).toBe(lost.opId);
    await undo.answer({});
    expect(lines()).toEqual([`${OATS} takenBack 0`]);
  });

  test("that is left out and was never booked goes without a trace", async () => {
    for (const answer of [needsFood(OATS), { error: "refused" as const }]) {
      store.add(OATS);
      await next("scan").answer({ error: "unconfirmed" });
      store.dismiss(entry().id);
      await next("scan").answer(answer);
      expect([lines(), requests]).toEqual([[], []]);
    }
  });

  test("that is left out without an answer does not count when it is tried again", async () => {
    store.add(OATS);
    const { opId, answer } = next("scan");
    await answer({ error: "unconfirmed" });
    store.dismiss(entry().id);
    await next("scan").answer({ error: "unconfirmed" });
    expect(lines()).toEqual([`${OATS} failed 0`]);
    expect(failureOf(entry())).toEqual({ during: "takingBack", error: "unconfirmed" });
    expect(canDismiss(entry())).toBe(false);
    // Signed out meanwhile, it is no more certain than before.
    store.retry(entry().id);
    await next("scan").answer({ error: "signedOut" });
    expect([lines(), canDismiss(entry())]).toEqual([[`${OATS} failed 0`], false]);
    store.retry(entry().id);
    await next("scan").answer(booked(opId));
    await next("takeBack").answer({ error: "conflict" });
    // It is there and cannot go any more, and has to count then.
    store.dismiss(entry().id);
    expect(lines()).toEqual([`${OATS} booked 1`]);
  });

  test("is explained once, however many packages of it wait", async () => {
    for (const code of [OATS, OATS, RICE]) {
      store.add(code);
      await next("scan").answer(needsFood(code));
    }
    store.add(OATS);
    const [, , second, first] = store.getEntries();
    const late = next("scan");
    void store.link(first!.id, LINK);
    await next("link").answer(booked(first!.id));
    expect(lines()).toEqual([`${OATS} waiting 1`, `${RICE} open 1`, `${OATS} waiting 1`, `${OATS} booked 1`]);
    // It was looked up before anybody had said what it is.
    await late.answer(needsFood(OATS));
    const again = next("scan");
    expect(again.opId).toBe(second!.id);
    await again.answer(booked(second!.id));
    const last = next("scan");
    expect(last.opId).toBe(late.opId);
    // If the product is gone again by now, that is no reason to ask for ever.
    await last.answer(needsFood(OATS));
    expect(requests).toEqual([]);
    expect(lines()).toEqual([`${OATS} open 1`, `${RICE} open 1`, `${OATS} booked 1`, `${OATS} booked 1`]);
  });
});

describe("a new product without a weight", () => {
  const LIGHT = { barcode: OATS, name: null, grams: null, food: { id: "oats" } };
  const needsWeight = { result: "needs_weight" as const, code: OATS, product: { id: "product", name: "Haferflocken fein" }, food: { id: "oats", name: "Haferflocken" } };
  const questions = () => store.getEntries().map(({ missing }) => missing?.result);

  test("only lacks that on every line, once somebody has said what it is", async () => {
    for (let i = 0; i < 3; i++) {
      store.add(OATS);
      await next("scan").answer(needsFood(OATS));
    }
    void store.link(entry(1).id, LIGHT);
    await next("link").answer(needsWeight);
    // The line itself knows already, and its sheet stays open.
    expect(lines()).toEqual([`${OATS} waiting 1`, `${OATS} open 1`, `${OATS} waiting 1`]);
    await next("scan").answer(needsWeight);
    await next("scan").answer(needsWeight);
    expect(questions()).toEqual(["needs_weight", "needs_weight", "needs_weight"]);
    expect(requests).toEqual([]);

    void store.link(entry(1).id, LINK);
    await next("link").answer(booked(entry(1).id));
    for (let i = 0; i < 2; i++) {
      const { opId, answer } = next("scan");
      await answer(booked(opId));
    }
    expect(lines()).toEqual([`${OATS} booked 1`, `${OATS} booked 1`, `${OATS} booked 1`]);
  });

  test("is also known to a package that was looked up before", async () => {
    store.add(OATS);
    await next("scan").answer(needsFood(OATS));
    store.add(OATS);
    const late = next("scan");
    void store.link(entry(1).id, LIGHT);
    await next("link").answer(needsWeight);
    await late.answer(needsFood(OATS));
    const again = next("scan");
    expect(again.opId).toBe(late.opId);
    await again.answer(needsWeight);
    expect(questions()).toEqual(["needs_weight", "needs_weight"]);
    expect(requests).toEqual([]);
  });
});

describe("whoever signs out", () => {
  test("is told how many lines would be lost, whatever they wait for", async () => {
    await scanned();
    store.add(OATS);
    await next("scan").answer(needsFood(OATS));
    store.add(RICE);
    await next("scan").answer({ error: "unconfirmed" });
    store.add(RICE);
    store.addLabel();
    expect(countUnfinished(store.getEntries())).toBe(3);
  });

  test("leaves nothing behind, and nothing is sent or comes back afterwards", async () => {
    store.add(OATS);
    await next("scan").answer(notReached("limit", 5));
    store.add(RICE);
    store.add(RICE);
    const { opId, answer } = next("scan");
    store.stop();
    expect(store.getEntries()).toEqual([]);
    await answer(booked(opId));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.getEntries()).toEqual([]);
    expect(requests).toEqual([]);
  });
});

describe("an answer that cannot be read", () => {
  test("is none, and does not hold up the next one", async () => {
    store.add(RICE);
    store.add(OATS);
    await next("scan").answer(null as unknown as ScanResult);
    await next("scan").answer(needsFood(OATS));
    expect(lines()).toEqual([`${OATS} open 1`, `${RICE} failed 0`]);
    expect(failureOf(entry(1))).toEqual({ during: "booking", error: "unconfirmed" });
    const linking = store.link(entry().id, LINK);
    await next("link").answer(null as unknown as LinkResult);
    expect(await linking).toEqual({ error: "unconfirmed" });
  });

  test("leaves open whether a package is taken back", async () => {
    const id = await scanned();
    store.takeBack(id);
    await next("takeBack").answer(null as unknown as TakeBackResult);
    expect(lines()).toEqual([`${RICE} failed 1`]);
    expect(failureOf(entry())).toEqual({ during: "takingBack", error: "unconfirmed" });
  });
});

describe("a service that gives no answer", () => {
  test("is only asked again by a person, and says from when on", async () => {
    store.add(OATS);
    await next("scan").answer(notReached("service", 10));
    expect(entry().askAgain).toEqual({ at: Date.now() + 10_000, isByItself: false });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(requests).toEqual([]);
  });

  test("because of many questions is asked again once by itself after a short time", async () => {
    store.add(OATS);
    const first = next("scan");
    await first.answer(notReached("limit", 40));
    expect(entry().askAgain!.isByItself).toBe(true);
    await vi.advanceTimersByTimeAsync(39_000);
    expect(requests).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    const second = next("scan");
    expect(second.opId).toBe(first.opId);
    await second.answer(notReached("limit", 40));
    expect(entry().askAgain!.isByItself).toBe(false);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(requests).toEqual([]);
  });

  test("for hours leaves it to the person", async () => {
    store.add(OATS);
    await next("scan").answer(notReached("limit", 50_400));
    expect(entry().askAgain).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000_000);
    expect(requests).toEqual([]);
  });

  test("is not asked again for what somebody has linked or left out meanwhile", async () => {
    store.add(OATS);
    const { opId, answer } = next("scan");
    await answer(notReached("limit", 40));
    void store.link(entry().id, LINK);
    await next("link").answer(booked(opId));
    store.add(OATS);
    await next("scan").answer(notReached("limit", 40));
    store.dismiss(entry().id);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requests).toEqual([]);
  });
});

describe("a package that was undone somewhere else", () => {
  const isReopened = (place = 0) => entry(place).wasOnList && entry(place).isOnList;

  test("goes with one question for all lines, and one more then counts by itself", async () => {
    const id = await scanned(RICE, "ticked");
    store.more(id);
    const second = next("scan");
    await second.answer(booked(second.opId));
    await next("check").answer({ counting: [id, second.opId], openFoods: [], stocks: [] });
    await scanned(OATS);
    store.add(OATS);
    await next("scan").answer(needsFood(OATS));
    void store.check();
    const question = next("check");
    // What was never booked is no question for it.
    expect(question).toMatchObject({ opIds: [entry(1).id, id, second.opId], foodIds: ["rice"] });
    const stock = { id: "rice", grams: 500 } as PantryDetails;
    const told: PantryDetails[] = [];
    store.onStock((one) => told.push(one));
    await question.answer({ counting: [entry(1).id, second.opId], openFoods: ["rice"], stocks: [stock] });
    expect(told).toEqual([stock]);
    expect(lines()).toEqual([`${OATS} open 1`, `${OATS} booked 1`, `${RICE} booked 1`]);
    store.more(id);
    const third = next("scan");
    await third.answer(booked(third.opId));
    expect(lines()[2]).toBe(`${RICE} booked 2`);
  });

  test("leaves the line as taken back, and says whether the list is open for as long as it is", async () => {
    await scanned(RICE, "ticked");
    void store.check();
    await next("check").answer({ counting: [], openFoods: ["rice"], stocks: [] });
    expect(lines()).toEqual([`${RICE} takenBack 0`]);
    expect(isReopened()).toBe(true);
    // Somebody ticks it by hand.
    void store.check();
    const question = next("check");
    expect(question).toMatchObject({ opIds: [], foodIds: ["rice"] });
    await question.answer({ counting: [], openFoods: [], stocks: [] });
    expect(isReopened()).toBe(false);
  });

  test("is asked about again if something was taken back meanwhile, as the answer cannot know that", async () => {
    const id = await scanned(RICE, "ticked");
    void store.check();
    void store.check();
    expect(questions).toHaveLength(1);
    const early = next("check");
    store.takeBack(id);
    await next("takeBack").answer({ openFoods: ["rice"] });
    expect(isReopened()).toBe(true);
    await early.answer({ counting: [id], openFoods: [], stocks: [] });
    expect(isReopened()).toBe(true);
    await next("check").answer({ counting: [], openFoods: ["rice"], stocks: [] });
    expect(questions).toEqual([]);
    expect(isReopened()).toBe(true);
  });

  test("is asked about again once another package has ticked the list", async () => {
    store.takeBack(await scanned(RICE, "ticked"));
    await next("takeBack").answer({ openFoods: ["rice"] });
    await scanned(RICE, "ticked");
    await next("check").answer({ counting: [entry().id], openFoods: [], stocks: [] });
    expect(lines()).toEqual([`${RICE} booked 1`, `${RICE} takenBack 0`]);
    expect(isReopened(1)).toBe(false);
  });

  test("stays as it was without an answer, and nobody is asked for nothing", async () => {
    void store.check();
    expect(questions).toEqual([]);
    await scanned();
    void store.check();
    await next("check").answer({ error: "unconfirmed" });
    expect(lines()).toEqual([`${RICE} booked 1`]);
    // One that is just being taken back has an answer of its own.
    store.takeBack(entry().id);
    void store.check();
    const back = next("takeBack");
    expect(next("check").opIds).toEqual([]);
    await back.answer({});
    expect(lines()).toEqual([`${RICE} takenBack 0`]);
  });
});

describe("a question about what still counts", () => {
  const gone = { counting: [], openFoods: ["rice"], stocks: [] };

  test("without an answer is asked again when the connection is back, also if it is still under way then", async () => {
    await scanned(RICE, "ticked");
    void store.check();
    // The connection is back before the old question is given up.
    store.retryLost();
    expect(questions).toHaveLength(1);
    await next("check").answer({ error: "unconfirmed" });
    await next("check").answer({ error: "unconfirmed" });
    expect(questions).toEqual([]);
    store.retryLost();
    await next("check").answer(gone);
    expect(lines()).toEqual([`${RICE} takenBack 0`]);
    store.retryLost();
    expect(questions).toEqual([]);
  });

  test("that was answered before a new scan says nothing about the list", async () => {
    await scanned(RICE, "ticked");
    void store.check();
    const early = next("check");
    await scanned(RICE, "ticked");
    await early.answer(gone);
    await next("check").answer({ counting: [entry().id], openFoods: [], stocks: [] });
    expect(lines()).toEqual([`${RICE} booked 1`, `${RICE} takenBack 0`]);
    expect(entry(1).isOnList).toBe(false);
    expect(questions).toEqual([]);
  });

  test("comes with the answer to one more and one less, but not with taking back all", async () => {
    const id = await scanned(RICE, "ticked");
    expect(questions).toEqual([]);
    store.more(id);
    const second = next("scan");
    expect(questions).toEqual([]);
    await second.answer(booked(second.opId));
    // Somebody has undone the first one on another phone.
    await next("check").answer({ counting: [second.opId], openFoods: [], stocks: [] });
    expect(lines()).toEqual([`${RICE} booked 1`]);
    store.more(id);
    const third = next("scan");
    await third.answer(booked(third.opId));
    await next("check").answer({ counting: [second.opId, third.opId], openFoods: [], stocks: [] });
    store.less(id);
    await next("takeBack").answer({ openFoods: [] });
    await next("check").answer({ counting: [second.opId], openFoods: [], stocks: [] });
    store.more(id);
    const fourth = next("scan");
    await fourth.answer(booked(fourth.opId));
    await next("check").answer({ counting: [second.opId, fourth.opId], openFoods: [], stocks: [] });
    store.takeBack(id);
    await next("takeBack").answer({ openFoods: [] });
    await next("takeBack").answer({ openFoods: [] });
    expect(questions).toEqual([]);
  });
});

test("what failed because of who was signed in is sent again as well", async () => {
  await scanned();
  store.takeBack(entry().id);
  await next("takeBack").answer({ error: "signedOut" });
  store.add(OATS);
  await next("scan").answer({ error: "otherPerson" });
  store.retryLost();
  expect(requests.map(({ kind }) => kind)).toEqual(["takeBack", "scan"]);
});

test("what was lost is sent again when the connection is back, and nothing else", async () => {
  store.add(RICE);
  await next("scan").answer({ error: "unconfirmed" });
  store.add(RICE);
  await next("scan").answer({ error: "refused" });
  store.add(OATS);
  await next("scan").answer(needsFood(OATS));
  store.retryLost();
  expect(requests).toHaveLength(1);
  expect(lines()).toEqual([`${OATS} open 1`, `${RICE} failed 0`, `${RICE} waiting 1`]);
});

test("what still needs somebody is the same everywhere", async () => {
  await scanned();
  store.add(OATS);
  await next("scan").answer(needsFood(OATS));
  store.add(RICE);
  await next("scan").answer({ error: "unconfirmed" });
  store.addLabel();
  store.add(OATS);
  expect(openAmong(store.getEntries()).map(statusOf)).toEqual(["label", "failed", "open"]);
});

test("what is done and long ago goes, and what is open stays", async () => {
  await scanned();
  store.add(OATS);
  await next("scan").answer(needsFood(OATS));
  store.tidy();
  expect(lines()).toHaveLength(2);
  vi.setSystemTime(Date.now() + 2 * 3_600_000);
  store.tidy();
  expect(lines()).toEqual([`${OATS} open 1`]);
});

test("only what got no answer waits for the connection, not what somebody has to say", async () => {
  store.add(RICE);
  store.add(OATS);
  expect(waitingAmong(store.getEntries())).toHaveLength(2);
  await next("scan").answer({ error: "unconfirmed" });
  await next("scan").answer(needsFood(OATS));
  expect(waitingAmong(store.getEntries()).map(({ code }) => code)).toEqual([RICE]);
  expect(openAmong(store.getEntries())).toHaveLength(2);
  store.retryLost();
  await next("scan").answer({ error: "refused" });
  expect(waitingAmong(store.getEntries())).toEqual([]);
});

test("what waits stays the same number while it is sent once more, also for a line that is booked already", async () => {
  const waiting = () => waitingAmong(store.getEntries()).length;
  const id = await scanned();
  store.more(id);
  store.add(OATS);
  await next("scan").answer({ error: "unconfirmed" });
  await next("scan").answer({ error: "unconfirmed" });
  expect(waiting()).toBe(2);
  store.retryLost();
  expect(waiting()).toBe(2);
  const more = next("scan");
  await more.answer(booked(more.opId));
  expect(waiting()).toBe(1);
});

test("a repeated scan asks whether the package still counts, as somebody can have taken it back meanwhile", async () => {
  store.add(RICE);
  const lost = next("scan");
  await lost.answer({ error: "unconfirmed" });
  store.retry(entry().id);
  await next("scan").answer(booked(lost.opId));
  await next("check").answer({ counting: [], openFoods: [], stocks: [] });
  expect(lines()).toEqual([`${RICE} takenBack 0`]);
});
