import type { ErrorCode } from "@/messages";
import type { ListItem, ListView } from "@/server/shopping";
import type { ItemOp, OpResult, RejectReason } from "@/server/shopping-ops";
import type { Row } from "./rows";
import { aimed, isMade, type Waiting, withUnsaved } from "./unsaved";

/** What the server says to a change, with the list as it is then. */
export type SentAnswer = OpResult & { list: ListView | null };
export type ListServer = { send: (op: ItemOp) => Promise<SentAnswer>; read: () => Promise<ListView | null> };

/**
 * Why there is no answer to work with. "refused": this request is wrong and stays so. "failed": something
 * broke on the server. "otherPerson": somebody else is signed in by now. Everything else that is thrown means
 * that nobody was reached.
 */
export class ServerProblem extends Error {
  constructor(
    readonly kind: "signedOut" | "otherPerson" | "refused" | "failed",
    readonly code: ErrorCode = "unavailable",
  ) {
    super(`The list: ${kind}`);
  }
}

/**
 * A change that is not on the list, and what it was about. `booked` is the item that somebody else has ticked
 * before, or if it was a correction, has corrected before.
 */
export type Refusal = Pick<ListItem, "text" | "textLang"> & { reason: RejectReason | ErrorCode; booked: ListItem | null; isCorrection: boolean };
export type Trouble = "slow" | "unreachable" | "signedOut" | "otherPerson";
export type ShoppingState = {
  /** With all changes, also those on their way. Null if there is no list, and undefined while no screen shows it. */
  list: ListView | null | undefined;
  /** How many changes the server has not confirmed yet. */
  unsaved: number;
  trouble: Trouble | null;
  refusals: Refusal[];
  /** The item whose details are open. */
  opened: string | null;
};

/** Exactly what the person has entered, or if nobody has entered anything, what the row shows. */
export type Amount = { grams: number | null; isAssumed?: true };

type Unsaved = Waiting & Pick<ListItem, "text" | "textLang">;

const SLOW_MS = 4000;
const LONGEST_PAUSE_MS = 10_000;
/** A server that is reached and fails so often at one change will not take it a moment later either. */
const MAX_FAILURES = 3;
/** One lost request is nothing unusual in a shop, and the next one comes soon. */
const MAX_LOST_READINGS = 1;
/** So long after a line has changed by itself, a tap can still have been meant for what stood there before. */
const SURPRISE_MS = 1000;

export type ShoppingStore = ReturnType<typeof createShoppingStore>;

/**
 * Keeps the list that is on the screen. Changes show at once and go to the server one after the other, each
 * with the same request until there is an answer, so that nothing is booked twice or in the wrong order. They
 * live as long as the app is open, whatever page it shows, and nowhere else.
 */
export function createShoppingStore(server: ListServer) {
  let stored: ListView | null | undefined;
  let unsaved: Unsaved[] = [];
  let trouble: Trouble | null = null;
  let refusals: Refusal[] = [];
  let opened: string | null = null;
  let state: ShoppingState = { list: undefined, unsaved: 0, trouble, refusals, opened };
  const listeners = new Set<() => void>();
  /** When an item was last ticked or opened by somebody else, by its ID. */
  const surprises = new Map<string, number>();
  let isSending = false;
  /** The reading that is under way. Whatever is newer than it takes it away, as its list is out of date then. */
  let reading: object | null = null;
  let lostReadings = 0;
  let endPause = () => {};

  function publish() {
    const before = new Map((state.list?.items ?? []).map((item) => [item.id, item.state]));
    state = { list: stored && withUnsaved(stored, unsaved.map(({ op }) => op)), unsaved: unsaved.length, trouble, refusals, opened };
    for (const item of state.list?.items ?? []) {
      if (before.has(item.id) && before.get(item.id) !== item.state) surprises.set(item.id, Date.now());
    }
    for (const listener of listeners) listener();
  }

  /** Whoever makes a change knows of it, and is told if the server refuses it. */
  function expectChange({ op }: Unsaved) {
    if (op.kind === "set_state") for (const id of op.itemIds) surprises.delete(id);
  }

  function change(made: Omit<Unsaved, "listId">) {
    const next = { ...made, listId: stored?.id ?? null };
    unsaved = [...unsaved, next];
    publish();
    expectChange(next);
    // Whoever goes on may have reception again.
    endPause();
    void sendAll();
  }

  async function sendAll() {
    if (isSending) return;
    isSending = true;
    let attempts = 0;
    let failures = 0;
    while (unsaved.length > 0) {
      const next = unsaved[0]!;
      try {
        const { list, ...answer } = await noticing(server.send(next.op));
        if (isGivenUp(next)) continue;
        if (answer.result === "rejected") refuse(next, answer.reason, list);
        finish(list);
        attempts = failures = 0;
      } catch (error) {
        if (isGivenUp(next)) continue;
        const problem = error instanceof ServerProblem ? error : null;
        attempts++;
        if (problem?.kind === "failed") failures++;
        const isHopeless = problem?.kind === "failed" && failures >= MAX_FAILURES;
        if (problem?.kind === "refused") {
          refuse(next, problem.code);
          finish(stored);
          attempts = failures = 0;
        } else if (isHopeless && (await giveUp(next, problem.code))) {
          attempts = failures = 0;
        } else {
          trouble = troubleOf(error);
          publish();
          await pause(trouble !== "unreachable" ? null : Math.min(LONGEST_PAUSE_MS, 1000 * 2 ** (attempts - 1)));
        }
      }
    }
    isSending = false;
  }

  /** See `stop`. */
  const isGivenUp = (change: Unsaved) => !unsaved.includes(change);

  /** An answer that was lost can have been a good one, so only the list tells. False if that cannot be read either. */
  async function giveUp(next: Unsaved, code: ErrorCode): Promise<boolean> {
    const list = await noticing(server.read()).catch(() => undefined);
    if (list === undefined) return false;
    if (isGivenUp(next)) return true;
    if (!isMade(next, list)) refuse(next, code);
    finish(list);
    return true;
  }

  /** Says that it takes long, unless there is worse to say. */
  async function noticing<T>(work: Promise<T>): Promise<T> {
    const timer = setTimeout(() => {
      trouble ??= "slow";
      publish();
    }, SLOW_MS);
    return work.finally(() => clearTimeout(timer));
  }

  function refuse({ op, text, textLang }: Unsaved, reason: Refusal["reason"], list: ListView | null = null) {
    const isMeant = ({ id }: ListItem) => op.kind === "set_state" && op.itemIds.includes(id);
    const booked = reason === "already_settled" ? list?.items.find(isMeant) : undefined;
    const isCorrection = op.kind === "set_state" && op.corrects !== undefined;
    refusals = [...refusals, { text, textLang, reason, booked: booked ?? null, isCorrection }];
  }

  function finish(list: ListView | null | undefined) {
    reading = null;
    trouble = null;
    // No screen shows it any more.
    if (stored !== undefined) stored = list;
    const [done, ...waiting] = unsaved;
    unsaved = list ? aimed(waiting, list) : waiting;
    publish();
    if (done) expectChange(done);
  }

  /** Until it is time to try again, or somebody wants to. Without a time, only then. */
  const pause = (ms: number | null) =>
    new Promise<void>((resolve) => {
      const timer = ms === null ? undefined : setTimeout(resolve, ms);
      endPause = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  async function read() {
    // Every answer to a change brings the list along.
    if (stored === undefined || reading || unsaved.length > 0) return;
    const own = {};
    reading = own;
    try {
      const list = await server.read();
      if (reading !== own) return;
      lostReadings = 0;
      if (unsaved.length === 0) trouble = null;
      stored = list;
    } catch (error) {
      if (reading !== own) return;
      lostReadings++;
      const found = troubleOf(error);
      if (found !== "unreachable" || lostReadings > MAX_LOST_READINGS) trouble = found;
    }
    reading = null;
    publish();
  }

  const base = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });
  /** What was bought or found. Another amount for what is settled in this way already corrects the one that the row shows. */
  function settle({ itemIds, text, textLang, foodId, ...row }: Row, state: "bought" | "have", amount: Amount) {
    const corrects = row.state === state && row.grams !== null && !amount.isAssumed && { corrects: row.grams };
    change({ op: { ...base(), kind: "set_state", itemIds, state, ...amount, ...corrects }, text, textLang, foodId });
  }
  function takeBack({ itemIds, text, textLang, foodId }: Row) {
    change({ op: { ...base(), kind: "set_state", itemIds, state: "needed", grams: null }, text, textLang, foodId });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** A screen shows the list, as the page has brought it. */
    enter(list: ListView | null) {
      stored = list;
      reading = null;
      publish();
    },
    leave() {
      stored = undefined;
      reading = null;
      // Nobody waits for the list any more, so whether it can be read is no news.
      if (unsaved.length === 0) trouble = null;
      lostReadings = 0;
      publish();
    },
    /** Gives up what waits. One change can be on its way to the server already. */
    stop() {
      unsaved = [];
      trouble = null;
      publish();
      endPause();
    },
    toggle(row: Row) {
      const isSurprise = row.itemIds.some((id) => Date.now() - (surprises.get(id) ?? 0) < SURPRISE_MS);
      // Whoever wanted to tick or open it has got that already.
      if (isSurprise) return;
      if (row.state === "needed") settle(row, "bought", { grams: row.grams, isAssumed: true });
      else takeBack(row);
    },
    settle,
    takeBack,
    add(text: string) {
      if (stored) change({ op: { ...base(), kind: "add_manual", itemId: crypto.randomUUID(), listId: stored.id, text }, text, foodId: null });
    },
    remove({ id, text }: ListItem) {
      change({ op: { ...base(), kind: "remove_manual", itemId: id }, text, foodId: null });
    },
    /** Shows the details of an item, or closes them. */
    open(id: string | null) {
      opened = id;
      publish();
    },
    dismiss() {
      refusals = [];
      publish();
    },
    read,
    /** After a change of the list that no reading under way knows of. */
    refresh() {
      reading = null;
      return read();
    },
    /** Tries again what waits, or reads the list. */
    wake() {
      endPause();
      void read();
    },
  };
}

const troubleOf = (error: unknown): Trouble =>
  error instanceof ServerProblem && (error.kind === "signedOut" || error.kind === "otherPerson") ? error.kind : "unreachable";
