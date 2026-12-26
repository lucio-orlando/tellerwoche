import type { StockState } from "@/domain/stock";
import type { ErrorCode } from "@/messages";
import type { PantryDetails, PantryFood } from "@/server/pantry";

/** `seenAt` is `confirmedAt` of the food that the person had in front of them, and tells a newer change from an older one. */
type SaidState = { state: StockState; seenAt: string | null };
/** `seen` is the amount that they had in front of them. */
type SaidAmount = { grams: number; seen: number; seenAt: string | null };
/** What somebody says about the stock of a food. */
export type Said = SaidState | SaidAmount;

/** `details` is the food as it is now, also after an error that has to do with a change of somebody else. */
export type StockAnswer = { error?: ErrorCode; details?: PantryDetails };

/** Neither of the two ever fails. No answer is the error "unconfirmed". */
export type StockServer = {
  say: (foodId: string, said: Said) => Promise<StockAnswer>;
  read: (foodId: string) => Promise<StockAnswer>;
};

type Named = Pick<PantryFood, "id" | "name">;
type Tap = { food: Named; said: SaidState };
/** Something that is not saved, or of which nobody knows. */
export type Failure = { food: Named; said: Said; error: ErrorCode };

type News = {
  /** What was tapped and has no answer yet, by the ID of the food. */
  taps: ReadonlyMap<string, Tap>;
  /** The amounts that have no answer yet, by the ID of the food. */
  amounts: ReadonlyMap<string, SaidAmount>;
  failures: readonly Failure[];
  /** The last answer about each food. */
  answers: ReadonlyMap<string, PantryDetails>;
  /**
   * The foods of which something may be stored that nobody has seen since, by ID, with what was said about the
   * stock. Nothing if it was something else.
   */
  unsure: ReadonlyMap<string, readonly Said[]>;
};

/** With these, the same can work the next time. */
export const canPass = ({ error }: Failure): boolean => error === "unconfirmed" || needsLogin(error);
/** Whoever has said it is not signed in any more. */
export const needsLogin = (error: ErrorCode | undefined): boolean => error === "signedOut" || error === "otherPerson";

/** How much would be lost if nobody tried again. */
export const countUnsaved = ({ taps, amounts, failures }: News): number => taps.size + amounts.size + failures.filter(canPass).length;

/** What got no answer, so that only a connection is missing. */
export const isLost = ({ error }: Failure): boolean => error === "unconfirmed";
export const countWaiting = ({ taps, amounts, failures }: News): number => taps.size + amounts.size + failures.filter(isLost).length;

const READ_AGAIN_MS = 5000;
/** So long after a lost answer, a request that was held up on its way has arrived, or never will. */
const READ_LATE_MS = 30_000;

export type StockStore = ReturnType<typeof createStockStore>;

/**
 * Keeps what was said about the stock until the server has answered, whatever page or list is in view by then.
 * Of each food, one tap is under way at a time. Whoever taps again meanwhile only changes what is sent next.
 * Nothing is sent again by itself, but after a lost answer the food is read again until that works.
 */
export function createStockStore({ say, read }: StockServer) {
  let news: News = { taps: new Map(), amounts: new Map(), failures: [], answers: new Map(), unsure: new Map() };
  const listeners = new Set<() => void>();
  const change = (next: Partial<News>) => {
    news = { ...news, ...next };
    for (const listener of listeners) listener();
  };
  const failuresWithout = (foodId: string) => news.failures.filter(({ food }) => food.id !== foodId);
  const failureOf = (foodId: string) => news.failures.find(({ food }) => food.id === foodId);
  const isOutdated = ({ id, readAt }: PantryDetails) => (news.answers.get(id)?.readAt ?? "") > readAt;
  const withAnswer = (details: PantryDetails) => (isOutdated(details) ? news.answers : new Map(news.answers).set(details.id, details));
  const sure = (foodId: string) => new Map([...news.unsure].filter(([id]) => id !== foodId));

  /** What the server says after a change that it has dealt with. Whatever was open before is settled. */
  const settled = (details: PantryDetails) =>
    ({ answers: withAnswer(details), unsure: sure(details.id), failures: failuresWithout(details.id) }) satisfies Partial<News>;

  /** What the server says to somebody who has only asked. */
  function learn(details: PantryDetails) {
    if (isOutdated(details)) return;
    const failure = failureOf(details.id);
    if (failure?.error !== "unconfirmed") return change({ answers: withAnswer(details), unsure: sure(details.id) });
    // If it is not there, it can still be on its way.
    change(isStored(failure.said, details) ? settled(details) : { answers: withAnswer(details) });
  }

  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const lateTimers = new Map<string, ReturnType<typeof setTimeout>>();
  async function readUntilSure(foodId: string) {
    clearTimeout(timers.get(foodId));
    const { error, details } = await read(foodId);
    if (details) return learn(details);
    clearTimeout(timers.get(foodId));
    if (error === "unconfirmed" && news.unsure.has(foodId)) timers.set(foodId, setTimeout(readUntilSure, READ_AGAIN_MS, foodId));
  }

  function doubt(foodId: string, said?: Said) {
    const known = news.unsure.get(foodId) ?? [];
    change({ unsure: new Map(news.unsure).set(foodId, said ? [...known, said] : known) });
    void readUntilSure(foodId);
    clearTimeout(lateTimers.get(foodId));
    lateTimers.set(foodId, setTimeout(readUntilSure, READ_LATE_MS, foodId));
  }

  /** `next` is what else changes with the answer. */
  function fail(failure: Failure, details: PantryDetails | undefined, next: Partial<News> = {}) {
    const known = details ? settled(details) : {};
    change({ ...known, ...next, failures: [...failuresWithout(failure.food.id), failure] });
    if (failure.error === "unconfirmed") doubt(failure.food.id, failure.said);
  }

  function tap({ id, name, confirmedAt }: Named & Pick<PantryFood, "confirmedAt">, state: StockState) {
    const isUnderWay = news.taps.has(id);
    const said = { state, seenAt: confirmedAt };
    change({ taps: new Map(news.taps).set(id, { food: { id, name }, said }), failures: failuresWithout(id) });
    if (!isUnderWay) void sendTaps(id);
  }

  async function sendTaps(foodId: string) {
    for (;;) {
      const sent = news.taps.get(foodId)!;
      const { error, details } = await send(foodId, sent.said);
      const taps = new Map(news.taps);
      const latest = taps.get(foodId);
      // See `stop`.
      if (!latest) return;
      if (latest !== sent) {
        // Of what the first one has changed, nobody has to be told.
        if (details && !error) taps.set(foodId, { ...latest, said: { ...latest.said, seenAt: details.confirmedAt } });
        change({ ...(details && settled(details)), taps });
        if (error === "unconfirmed") doubt(foodId, sent.said);
        continue;
      }
      taps.delete(foodId);
      if (error) return fail({ ...sent, error }, details, { taps });
      return change({ ...(details && settled(details)), taps });
    }
  }

  async function send(foodId: string, said: Said): Promise<StockAnswer> {
    const lost = news.unsure.get(foodId);
    if (!lost) return say(foodId, said);
    const { error, details } = await read(foodId);
    if (!details) return { error };
    if (isStored(said, details)) return { details };
    // What they have said before may be stored, and would look like a change by somebody else.
    return say(foodId, lost.some((before) => isStored(before, details)) ? asOf(details, said) : said);
  }

  /** An error for which `isKept` stays as a failure. */
  async function sendAmount({ id, name }: Named, said: SaidAmount, isKept: (error: ErrorCode) => boolean): Promise<StockAnswer> {
    change({ amounts: new Map(news.amounts).set(id, said), failures: failuresWithout(id) });
    const answer = await send(id, said);
    // A newer one is on its way, or see `stop`.
    if (news.amounts.get(id) !== said) return answer;
    const amounts = new Map(news.amounts);
    amounts.delete(id);
    const { error, details } = answer;
    if (error && isKept(error)) fail({ food: { id, name }, said, error }, details, { amounts });
    else change({ ...(details && settled(details)), amounts });
    return answer;
  }

  /** Whoever says an amount waits for the answer. Only a lost one is kept as a failure, as everything else is certain. */
  const save = (food: Named, said: SaidAmount) => sendAmount(food, said, (error) => error === "unconfirmed");

  const readUnsure = () => {
    for (const foodId of news.unsure.keys()) void readUntilSure(foodId);
  };

  return {
    getNews: () => news,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    tap,
    save,
    learn,
    settle: (details: PantryDetails) => change(settled(details)),
    /** After something else about the food has got no answer. */
    doubt: (foodId: string) => doubt(foodId),
    readUnsure,
    retry: () => {
      for (const { food, said } of news.failures.filter(canPass)) {
        if ("state" in said) tap({ ...food, confirmedAt: said.seenAt }, said.state);
        // Nobody waits for this answer.
        else void sendAmount(food, said, () => true);
      }
    },
    /** Gives up what is open. One request can be on its way to the server already. */
    stop: () => {
      for (const timer of [...timers.values(), ...lateTimers.values()]) clearTimeout(timer);
      change({ taps: new Map(), amounts: new Map(), failures: [], unsure: new Map() });
    },
    dismiss: () => {
      change({ failures: [] });
      readUnsure();
    },
  };
}

/** Whether this is what counts now, so that it has arrived. Before, somebody can only have said the same. */
function isStored(said: Said, now: PantryDetails): boolean {
  if (now.confirmedAt === said.seenAt) return false;
  return "state" in said ? now.state === said.state : now.tracking === "amount" && now.grams === said.grams;
}

/** The same, said in front of `now`. */
function asOf({ grams, confirmedAt }: PantryDetails, said: Said): Said {
  return "state" in said ? { ...said, seenAt: confirmedAt } : { ...said, seen: grams, seenAt: confirmedAt };
}
