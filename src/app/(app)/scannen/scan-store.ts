import type { LinkAnswer, Refusal, WithStock } from "@/app/api/scan/handle";
import type { ScansAnswer } from "@/app/api/scan/now/route";
import type { PantryDetails } from "@/server/pantry";
import type { Booked, LinkInput, ScanAnswer } from "@/server/products";
import type { ListEffect } from "@/server/purchases";

/** Why something did not work. "unconfirmed": nobody knows whether it did. */
export type ScanError = "unconfirmed" | "signedOut" | "otherPerson" | "conflict" | "notFound" | "refused";
export type Failed = { error: ScanError; code?: Refusal["error"]; fields?: string[] };
type WithBooked<A> = Exclude<A, Booked> | (Booked & WithStock);

export type ScanResult = WithBooked<ScanAnswer> | Failed;
export type LinkResult = WithBooked<LinkAnswer> | Failed;
export type TakeBackResult = Partial<WithStock & Pick<ScansAnswer, "openFoods">> | Failed;
export type CheckResult = ScansAnswer | Failed;
export type Link = Omit<LinkInput, "opId">;

export type ScanServer = {
  scan: (opId: string, code: string) => Promise<ScanResult>;
  link: (opId: string, link: Link) => Promise<LinkResult>;
  /** With the ID of a food, the answer brings its stock, and whether it is open on the list. */
  takeBack: (opId: string, foodId: string | null) => Promise<TakeBackResult>;
  check: (opIds: string[], foodIds: string[]) => Promise<CheckResult>;
};

/** What has to be said before the package can be booked. */
export type Missing = Exclude<ScanAnswer, Booked | { result: "shop_label" }>;

/** What somebody has said about a code: all of it, or all but the weight. */
type Learned = "booked" | "needs_weight";
type Doing = "booking" | "takingBack";
/** One package in somebody's hand, with one request that counts once, however often it is sent. */
type Package = {
  opId: string;
  isBooked: boolean;
  list: ListEffect;
  doing: Doing | null;
  failure: { during: Doing; error: ScanError } | null;
  /** An answer was lost, so it can be booked without anybody knowing. */
  isUnsure: boolean;
  /** Somebody has taken it back before it was booked, or before anybody knew. It goes as soon as that is known. */
  isUnwanted: boolean;
};

/** A line on the screen: a scan, and the same package again for each "one more". */
export type ScanEntry = {
  /** The first request of the line. */
  id: string;
  at: number;
  /** Null for a label of the shop, which holds a price and stands for no product. */
  code: string | null;
  missing: Missing | null;
  booked: Booked | null;
  /** At least one of its packages had to do with an item of the list. */
  wasOnList: boolean;
  /** An item of its food is open on the list, as far as the server has said. */
  isOnList: boolean;
  packages: readonly Package[];
  /** From when on the same question makes sense again. Null if that takes too long to wait for. */
  askAgain: { at: number; isByItself: boolean } | null;
  hasAskedByItself: boolean;
};

export type ScanStatus = "label" | "waiting" | "open" | "failed" | "booked" | "takingBack" | "takenBack";

/** Nobody stands in the kitchen and waits for longer. */
const SHORT_WAIT_SEC = 60;
/** What was put away an hour ago is no news any more. */
const OLD_MS = 3_600_000;

export function statusOf(entry: ScanEntry): ScanStatus {
  const { code, packages, booked } = entry;
  if (code === null) return "label";
  if (packages.some(({ failure }) => failure)) return "failed";
  if (packages.length > 0 && countOf(entry) === 0) return "takingBack";
  if (booked) return packages.length > 0 ? "booked" : "takenBack";
  return packages.some(({ doing }) => doing) ? "waiting" : "open";
}

const counts = ({ isBooked, isUnwanted, doing, failure }: Package) => !isUnwanted && doing !== "takingBack" && (isBooked || !failure);
/** How many packages the line stands for, as if all that is on its way had arrived. */
export const countOf = ({ packages }: ScanEntry): number => packages.filter(counts).length;

const EFFECTS: ListEffect[] = ["ticked", "counted", "included"];
/** What the packages of the line did to the shopping list. */
export const effectOf = ({ packages }: ScanEntry): ListEffect =>
  EFFECTS.find((effect) => packages.some(({ list }) => list === effect)) ?? "none";

export const isBusy = ({ packages }: ScanEntry): boolean => packages.some(({ doing }) => doing);
export const failureOf = ({ packages }: ScanEntry) => packages.find(({ failure }) => failure)?.failure ?? null;
/** With these, the server has decided that nothing happens. */
const isRefusal = (error: ScanError) => ["refused", "conflict", "notFound"].includes(error);
/** With these, the same can work the next time. */
export const canPass = (error: ScanError | undefined): boolean => error === "unconfirmed" || error === "signedOut" || error === "otherPerson";
/** If taking back got no answer, the package can be gone or not, and the line must not say either. */
export const canDismiss = ({ packages }: ScanEntry): boolean =>
  packages.every(({ failure, isUnsure }) => failure?.during !== "takingBack" || !isUnsure || isRefusal(failure.error));

/** The scans that still need somebody. */
export const openAmong = (entries: readonly ScanEntry[]): ScanEntry[] =>
  entries.filter((entry) => ["open", "failed", "label"].includes(statusOf(entry)));

/** The scans that only wait for the server, so that nobody has to look at them before it can be reached again. */
export const waitingAmong = (entries: readonly ScanEntry[]): ScanEntry[] =>
  entries.filter((entry) =>
    statusOf(entry) === "failed" ? entry.packages.every(({ failure }) => !failure || failure.error === "unconfirmed") : isBusy(entry),
  );

const isUnfinished = (entry: ScanEntry) => isBusy(entry) || ["waiting", "open", "failed"].includes(statusOf(entry));
/** How many lines would be lost with the page. */
export const countUnfinished = (entries: readonly ScanEntry[]): number => entries.filter(isUnfinished).length;

export type ScanStore = ReturnType<typeof createScanStore>;

/**
 * The scans of a person as long as the app is open, on whichever page. Packages are booked one after the other in
 * the order of the scans, as the first one can tick an item that the next one then counts for.
 */
export function createScanStore(server: ScanServer) {
  let entries: readonly ScanEntry[] = [];
  const listeners = new Set<() => void>();
  const stockListeners = new Set<(stock: PantryDetails) => void>();
  const queue: string[] = [];
  /** What is known about codes since the last scan was sent, whose answer may not know of it yet. */
  const justLearned = new Map<string, Learned>();
  let isSending = false;
  let isChecking = false;
  let hasToCheckAgain = false;
  /** The last question got no answer. */
  let isUnanswered = false;

  const set = (next: readonly ScanEntry[]) => {
    entries = next;
    listeners.forEach((listener) => listener());
  };
  const find = (id: string) => entries.find((entry) => entry.id === id);
  const update = (id: string, change: Partial<ScanEntry>) => set(entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)));
  /** A package can move to a line of its own, so it is looked for each time. */
  const locate = (opId: string) => {
    const entry = entries.find(({ packages }) => packages.some((one) => one.opId === opId));
    return entry && { entry, one: entry.packages.find((each) => each.opId === opId)! };
  };
  const updatePackage = (opId: string, change: Partial<Package>, more: Partial<ScanEntry> = {}) => {
    const found = locate(opId);
    if (found) update(found.entry.id, { ...more, packages: found.entry.packages.map((one) => (one.opId === opId ? { ...one, ...change } : one)) });
  };
  /** A line that was never booked goes with its last package. */
  function drop(opId: string) {
    const found = locate(opId);
    if (!found) return;
    const packages = found.entry.packages.filter((one) => one.opId !== opId);
    if (packages.length > 0 || found.entry.booked) update(found.entry.id, { packages });
    else set(entries.filter((entry) => entry !== found.entry));
  }
  const tellStock = (stock: PantryDetails | undefined) => stock && stockListeners.forEach((listener) => listener(stock));

  function book(opId: string) {
    updatePackage(opId, { doing: "booking", failure: null }, { askAgain: null });
    queue.push(opId);
    void sendAll();
  }

  async function sendAll() {
    if (isSending) return;
    isSending = true;
    try {
      for (let opId = queue.shift(); opId; opId = queue.shift()) {
        const found = locate(opId);
        if (!found || found.one.doing !== "booking") continue;
        if (found.one.isUnwanted && !found.one.isUnsure) drop(opId);
        else await send(opId, found.entry.code!);
      }
    } finally {
      isSending = false;
    }
  }

  async function send(opId: string, code: string) {
    justLearned.clear();
    try {
      receive(opId, await server.scan(opId, code));
    } catch {
      // What cannot be read is no answer.
      fail(opId, "booking", "unconfirmed");
    }
    lookUpAgain(code);
  }

  /** Once the household has said what a product is, nobody has to say it again for the next package. */
  function learn(code: string, learned: Learned) {
    justLearned.set(code, learned);
    lookUpAgain(code);
  }

  function lookUpAgain(code: string) {
    const learned = justLearned.get(code);
    if (!learned) return;
    for (const entry of entries) {
      if (entry.code === code && entry.missing && entry.missing.result !== learned && !isBusy(entry)) retry(entry);
    }
  }

  function receive(opId: string, answer: ScanResult | LinkResult) {
    const found = locate(opId);
    // Whoever has said meanwhile what it is was faster than the answer that asks for it.
    if (!found || (found.one.isBooked && !("scanId" in answer))) return;
    if ("error" in answer) return fail(opId, "booking", answer.error);
    if (answer.result === "booked") return receiveBooked(opId, answer);
    if (found.one.isUnwanted) return drop(opId);
    if (answer.result === "shop_label" || answer.result === "no_values" || answer.result === "odd_energy") return updatePackage(opId, { doing: null });
    if (found.entry.booked) split(opId);
    updatePackage(opId, { doing: null, isUnsure: false }, { missing: answer });
    if (answer.result === "not_reached") plan(opId, answer.reason, answer.retryAfterSec);
  }

  function receiveBooked(opId: string, { stock, ...booked }: Booked & WithStock) {
    const before = locate(opId)!.entry.booked;
    if (before && (before.food.id !== booked.food.id || before.grams !== booked.grams)) split(opId);
    const { entry, one } = locate(opId)!;
    updatePackage(
      opId,
      { isBooked: true, list: booked.list, doing: null, failure: null, isUnsure: false, isUnwanted: false },
      { booked, missing: null, askAgain: null, wasOnList: entry.wasOnList || booked.list !== "none" },
    );
    tellStock(stock);
    if (one.isUnwanted) void sendBack(opId);
    learn(entry.code!, "booked");
    // With one more, the others have to be right as well. Sent once more, it can have been taken back meanwhile. What an
    // earlier line says about the list may not be true any more, and a question under way can have been answered before.
    if (before || one.isUnsure || isChecking || entries.some(({ isOnList, booked: earlier }) => isOnList && earlier?.food.id === booked.food.id)) void check();
  }

  function fail(opId: string, doing: Doing, error: ScanError) {
    const one = locate(opId)?.one;
    if (!one) return;
    // Refused, it is not booked, and nothing has to be taken back.
    if (one.isUnwanted && isRefusal(error)) return drop(opId);
    const during = one.isUnwanted ? "takingBack" : doing;
    updatePackage(opId, { doing: null, failure: { during, error }, isUnsure: error === "unconfirmed" || one.isUnsure });
  }

  /** The household has changed what is in it since the first package of the line. */
  function split(opId: string) {
    const { entry, one } = locate(opId)!;
    const rest = { ...entry, packages: entry.packages.filter((each) => each !== one) };
    set([newEntry(entry.code, one), ...entries.map((each) => (each === entry ? rest : each))]);
  }

  /** Too many questions pass with time, so that one is asked again by itself, but only once. */
  function plan(opId: string, reason: "limit" | "service", afterSec: number) {
    const { entry } = locate(opId)!;
    if (afterSec > SHORT_WAIT_SEC) return;
    const isByItself = reason === "limit" && !entry.hasAskedByItself;
    update(entry.id, { askAgain: { at: Date.now() + afterSec * 1000, isByItself }, hasAskedByItself: entry.hasAskedByItself || isByItself });
    if (!isByItself) return;
    setTimeout(() => {
      const found = locate(opId);
      if (found && !found.one.doing && found.entry.askAgain?.isByItself) book(opId);
    }, afterSec * 1000);
  }

  async function sendBack(opId: string) {
    const found = locate(opId);
    if (!found) return;
    updatePackage(opId, { doing: "takingBack", failure: null });
    try {
      const answer = await server.takeBack(opId, found.entry.booked?.food.id ?? null);
      // Not found, somebody else was faster.
      if ("error" in answer && answer.error !== "notFound") return fail(opId, "takingBack", answer.error);
      const entry = locate(opId)?.entry;
      const foodId = entry?.booked?.food.id;
      if ("openFoods" in answer && foodId) learnList(foodId, answer.openFoods!);
      drop(opId);
      if ("stock" in answer) tellStock(answer.stock);
      // The same as for one more. If all of them go, each answer says enough.
      const hasOthers = entry?.packages.some((one) => one.opId !== opId && !one.doing);
      if (hasOthers || isChecking) void check();
    } catch {
      fail(opId, "takingBack", "unconfirmed");
    }
  }

  const learnList = (foodId: string, openFoods: string[]) =>
    set(entries.map((entry) => (entry.booked?.food.id === foodId ? withList(entry, openFoods) : entry)));

  /**
   * Packages can be taken back on the list and in the stock as well, by anybody. Once one is, it never counts again,
   * so an answer can be late but not wrong. Without an answer, the lines stay as they are.
   */
  async function check() {
    if (isChecking) return void (hasToCheckAgain = true);
    isChecking = true;
    try {
      do {
        hasToCheckAgain = false;
        const booked = entries.filter((entry) => entry.booked);
        if (booked.length === 0) return;
        const opIds = booked.flatMap(({ packages }) => packages.filter((one) => one.isBooked && !one.doing).map((one) => one.opId));
        const foodIds = [...new Set(booked.map((entry) => entry.booked!.food.id))];
        const answer = await server.check(opIds, foodIds);
        isUnanswered = "error" in answer;
        if ("error" in answer) continue;
        const isGone = ({ opId, doing }: Package) => !doing && opIds.includes(opId) && !answer.counting.includes(opId);
        const openFoods = hasToCheckAgain ? null : answer.openFoods;
        // All at once, so that a line is read out once.
        set(entries.map((entry) => {
          if (!entry.booked || !foodIds.includes(entry.booked.food.id)) return entry;
          const left = { ...entry, packages: entry.packages.filter((one) => !isGone(one)) };
          return openFoods ? withList(left, openFoods) : left;
        }));
        answer.stocks.forEach(tellStock);
      } while (hasToCheckAgain);
    } finally {
      isChecking = false;
    }
  }

  function sendAgain({ opId, isBooked, failure }: Package) {
    if (isBooked && failure?.during === "takingBack") void sendBack(opId);
    else book(opId);
  }

  /** Sends again what has failed, or asks again what the package is. */
  const retry = ({ packages }: ScanEntry) => packages.filter(({ doing, failure, isBooked }) => !doing && (failure || !isBooked)).forEach(sendAgain);

  function giveUp({ opId, doing, isBooked }: Package) {
    if (doing === "booking") updatePackage(opId, { isUnwanted: true });
    else if (!doing && isBooked) void sendBack(opId);
  }

  function add(code: string) {
    const one = newPackage();
    set([newEntry(code, one), ...entries]);
    book(one.opId);
  }

  return {
    getEntries: () => entries,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Hears of every stock that a package has changed. */
    onStock: (listener: (stock: PantryDetails) => void) => {
      stockListeners.add(listener);
      return () => void stockListeners.delete(listener);
    },
    add,
    addLabel: () => set([newEntry(null), ...entries]),
    more: (id: string) => {
      const entry = find(id);
      if (!entry?.booked) return;
      const one = newPackage();
      update(id, { packages: [...entry.packages, one] });
      book(one.opId);
    },
    /** The last one goes with `takeBack`, which says so. */
    less: (id: string) => {
      const entry = find(id);
      if (entry && countOf(entry) > 1) giveUp(entry.packages.findLast(counts)!);
    },
    /** All packages of the line. */
    takeBack: (id: string) => find(id)?.packages.forEach(giveUp),
    link: async (id: string, link: Link): Promise<LinkResult> => {
      let answer: LinkResult;
      try {
        answer = await server.link(id, link);
        if (!("error" in answer)) receive(id, answer);
        if ("result" in answer && answer.result === "needs_weight") learn(answer.code, "needs_weight");
      } catch {
        answer = { error: "unconfirmed" };
      }
      // The sheet says so itself, and the question stays.
      if ("error" in answer && answer.error === "unconfirmed") updatePackage(id, { isUnsure: true });
      return answer;
    },
    retry: (id: string) => {
      const entry = find(id);
      if (entry) retry(entry);
    },
    check,
    /** Everything that got no answer or came under the wrong person, once there is a connection or the person is back. */
    retryLost: () => {
      const packages = entries.toReversed().flatMap((entry) => entry.packages);
      packages.filter(({ failure }) => canPass(failure?.error)).forEach(sendAgain);
      // One that is still under way was sent without a connection.
      if (isUnanswered || isChecking) void check();
    },
    /**
     * Leaves it at what is there. What can be booked without anybody knowing is sent once more and then taken back,
     * as the first request can still arrive, but only counts if the server has not seen its ID yet.
     */
    dismiss: (id: string) => {
      const entry = find(id);
      if (!entry || !canDismiss(entry)) return;
      if (entry.code === null) return set(entries.filter((each) => each !== entry));
      for (const { opId, isBooked, isUnsure, doing } of entry.packages) {
        if (doing) continue;
        if (isBooked) updatePackage(opId, { failure: null });
        else if (isUnsure) {
          updatePackage(opId, { isUnwanted: true });
          book(opId);
        } else drop(opId);
      }
    },
    /** Gives up everything. One request can be on its way to the server already. */
    stop: () => set([]),
    /** Removes what is done and long ago. */
    tidy: () => {
      const isOld = (entry: ScanEntry) => Date.now() - entry.at > OLD_MS && !isUnfinished(entry);
      if (entries.some(isOld)) set(entries.filter((entry) => !isOld(entry)));
    },
  };
}

const withList = (entry: ScanEntry, openFoods: string[]): ScanEntry => ({ ...entry, isOnList: openFoods.includes(entry.booked!.food.id) });

const newPackage = (): Package => ({
  opId: crypto.randomUUID(), isBooked: false, list: "none", doing: null, failure: null, isUnsure: false, isUnwanted: false,
});

const newEntry = (code: string | null, one?: Package): ScanEntry => ({
  id: one?.opId ?? crypto.randomUUID(), at: Date.now(), code, missing: null, booked: null, wasOnList: false, isOnList: false,
  packages: one ? [one] : [], askAgain: null, hasAskedByItself: false,
});
