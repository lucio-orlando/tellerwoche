import type { ErrorCode } from "@/messages";
import type { ListItem, ListView } from "@/server/shopping";
import type { ItemOp, OpResult, RejectReason } from "@/server/shopping-ops";
import type { Row } from "./rows";
import { withUnsaved } from "./unsaved";

/** "already_settled": somebody has ticked the item before, with another amount. */
type Reason = RejectReason | "already_settled";
/** What the server says to a change, with the list as it is then. */
export type SentAnswer = (OpResult | { result: "rejected"; reason: Reason }) & { list: ListView | null };
export type ListServer = { send: (op: ItemOp) => Promise<SentAnswer>; read: () => Promise<ListView | null> };

/**
 * Why there is no answer to work with. "refused": this request is wrong and stays so. "failed": something
 * broke on the server. Everything else that is thrown means that nobody was reached.
 */
export class ServerProblem extends Error {
  constructor(
    readonly kind: "signedOut" | "refused" | "failed",
    readonly code: ErrorCode = "unavailable",
  ) {
    super(`The list: ${kind}`);
  }
}

/** A change that is not on the list, and what it was about. `booked` is the item that somebody else has ticked before. */
export type Refusal = { text: string; reason: Reason | ErrorCode; booked: ListItem | null };
export type Trouble = "slow" | "unreachable" | "signedOut";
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

/** `foodId` finds the item again if the server has put two of the same food together meanwhile. */
type Unsaved = { op: ItemOp; text: string; foodId: string | null };

const SLOW_MS = 4000;
const LONGEST_PAUSE_MS = 10_000;
/** A server that is reached and fails so often at one change will not take it a moment later either. */
const MAX_FAILURES = 3;
/** One lost request is nothing unusual in a shop, and the next one comes soon. */
const MAX_LOST_READINGS = 1;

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
  /** Counts the changes with an answer, as a list that was read before one is out of date. */
  let answered = 0;
  let isSending = false;
  let isReading = false;
  let lostReadings = 0;
  let endPause = () => {};

  function publish() {
    state = { list: stored && withUnsaved(stored, unsaved.map(({ op }) => op)), unsaved: unsaved.length, trouble, refusals, opened };
    for (const listener of listeners) listener();
  }

  function change(next: Unsaved) {
    unsaved = [...unsaved, next];
    publish();
    // Whoever goes on may have reception again.
    endPause();
    void sendAll();
  }

  async function sendAll() {
    if (isSending) return;
    isSending = true;
    let failures = 0;
    while (unsaved.length > 0) {
      const next = unsaved[0]!;
      try {
        const { list, ...answer } = await noticing(server.send(next.op));
        if (answer.result === "rejected") refuse(next, answer.reason, list);
        finish(list);
        failures = 0;
      } catch (error) {
        failures++;
        const problem = error instanceof ServerProblem ? error : null;
        if (problem?.kind === "refused" || (problem?.kind === "failed" && failures >= MAX_FAILURES)) {
          refuse(next, problem.code);
          finish(stored);
          failures = 0;
        } else {
          trouble = problem?.kind === "signedOut" ? "signedOut" : "unreachable";
          publish();
          await pause(trouble === "signedOut" ? null : Math.min(LONGEST_PAUSE_MS, 1000 * 2 ** (failures - 1)));
        }
      }
    }
    isSending = false;
  }

  /** Says that it takes long, unless there is worse to say. */
  async function noticing<T>(work: Promise<T>): Promise<T> {
    const timer = setTimeout(() => {
      trouble ??= "slow";
      publish();
    }, SLOW_MS);
    return work.finally(() => clearTimeout(timer));
  }

  function refuse({ op, text }: Unsaved, reason: Refusal["reason"], list: ListView | null = null) {
    const isMeant = ({ id }: ListItem) => op.kind === "set_state" && op.itemIds.includes(id);
    const booked = reason === "already_settled" ? list?.items.find(isMeant) : undefined;
    refusals = [...refusals, { text, reason, booked: booked ?? null }];
  }

  function finish(list: ListView | null | undefined) {
    answered++;
    trouble = null;
    // No screen shows it any more.
    if (stored !== undefined) stored = list;
    unsaved = unsaved.slice(1);
    // All of them, as somebody can have corrected an amount more than once meanwhile.
    if (list) unsaved = unsaved.map((next) => aimed(next, list));
    publish();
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
    if (stored === undefined || isReading || unsaved.length > 0) return;
    isReading = true;
    const before = answered;
    try {
      const list = await server.read();
      lostReadings = 0;
      if (unsaved.length === 0) trouble = null;
      if (before === answered && stored !== undefined) stored = list;
      publish();
    } catch (error) {
      lostReadings++;
      const isSignedOut = error instanceof ServerProblem && error.kind === "signedOut";
      if (isSignedOut || lostReadings > MAX_LOST_READINGS) {
        trouble = isSignedOut ? "signedOut" : "unreachable";
        publish();
      }
    } finally {
      isReading = false;
    }
  }

  const base = () => ({ opId: crypto.randomUUID(), at: new Date().toISOString() });
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** A screen shows the list, as the page has brought it. */
    enter(list: ListView | null) {
      stored = list;
      publish();
    },
    leave() {
      stored = undefined;
      publish();
    },
    /** `grams` is what was bought or found: exactly what the person saw or has entered. */
    setState({ itemIds, text, foodId }: Row, to: ListItem["state"], grams: number | null) {
      change({ op: { ...base(), kind: "set_state", itemIds, state: to, grams }, text, foodId });
    },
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
    /** Tries again what waits, or reads the list. */
    wake() {
      endPause();
      void read();
    },
  };
}

/** Taking a tick back can leave the other open item of the same food, and then that one is meant. */
function aimed(next: Unsaved, { items }: ListView): Unsaved {
  const { op, foodId } = next;
  if (op.kind !== "set_state" || foodId === null || items.some(({ id }) => op.itemIds.includes(id))) return next;
  const same = items.find((item) => item.foodId === foodId && item.state === "needed");
  return same ? { ...next, op: { ...op, itemIds: [same.id] } } : next;
}
