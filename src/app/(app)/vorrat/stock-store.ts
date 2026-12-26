import type { StockState } from "@/domain/stock";
import type { ErrorCode } from "@/messages";
import type { PantryDetails, PantryFood } from "@/server/pantry";

/** `seenAt` is `confirmedAt` of the food that the person had in front of them, and tells a newer change from an older one. */
type SaidState = { state: StockState; seenAt: string | null };
/** `seen` is the amount that the person had in front of them. */
type SaidAmount = { grams: number; seen: number };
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
  failures: readonly Failure[];
  /** The last answer about each food. */
  answers: ReadonlyMap<string, PantryDetails>;
  /** The foods of which something may be stored that nobody has seen since. */
  unsure: ReadonlySet<string>;
};

/** With these, the same can work the next time. */
export const canPass = ({ error }: Failure): boolean => error === "unconfirmed" || error === "signedOut";

const READ_AGAIN_MS = 5000;

export type StockStore = ReturnType<typeof createStockStore>;

/**
 * Keeps what was said about the stock until the server has answered, whatever page or list is in view by then.
 * Of each food, one tap is under way at a time. Whoever taps again meanwhile only changes what is sent next.
 * Nothing is sent again by itself, but after a lost answer the food is read again until that works.
 */
export function createStockStore({ say, read }: StockServer) {
  let news: News = { taps: new Map(), failures: [], answers: new Map(), unsure: new Set() };
  const listeners = new Set<() => void>();
  const change = (next: Partial<News>) => {
    news = { ...news, ...next };
    for (const listener of listeners) listener();
  };
  const failuresWithout = (foodId: string) => news.failures.filter(({ food }) => food.id !== foodId);
  const failureOf = (foodId: string) => news.failures.find(({ food }) => food.id === foodId);
  const isOutdated = ({ id, readAt }: PantryDetails) => (news.answers.get(id)?.readAt ?? "") > readAt;
  const withAnswer = (details: PantryDetails) => (isOutdated(details) ? news.answers : new Map(news.answers).set(details.id, details));
  const sure = (foodId: string) => new Set([...news.unsure].filter((id) => id !== foodId));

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
  async function readUntilSure(foodId: string) {
    clearTimeout(timers.get(foodId));
    const { error, details } = await read(foodId);
    if (details) return learn(details);
    clearTimeout(timers.get(foodId));
    if (error === "unconfirmed" && news.unsure.has(foodId)) timers.set(foodId, setTimeout(readUntilSure, READ_AGAIN_MS, foodId));
  }

  function doubt(foodId: string) {
    change({ unsure: new Set(news.unsure).add(foodId) });
    void readUntilSure(foodId);
  }

  /** `next` is what else changes with the answer. */
  function fail(failure: Failure, details: PantryDetails | undefined, next: Partial<News> = {}) {
    const known = details ? settled(details) : {};
    change({ ...known, ...next, failures: [...failuresWithout(failure.food.id), failure] });
    if (failure.error === "unconfirmed") doubt(failure.food.id);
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
      const { error, details } = await sendTap(foodId, sent.said);
      const taps = new Map(news.taps);
      const latest = taps.get(foodId)!;
      if (latest !== sent) {
        // Of what the first one has changed, nobody has to be told.
        if (details && !error) taps.set(foodId, { ...latest, said: { ...latest.said, seenAt: details.confirmedAt } });
        change({ ...(details && settled(details)), taps });
        if (error === "unconfirmed") doubt(foodId);
        continue;
      }
      taps.delete(foodId);
      if (error) return fail({ ...sent, error }, details, { taps });
      return change({ ...(details && settled(details)), taps });
    }
  }

  async function sendTap(foodId: string, said: SaidState): Promise<StockAnswer> {
    if (!news.unsure.has(foodId)) return say(foodId, said);
    // What was said before may be stored, and would look like a change by somebody else.
    const { error, details } = await read(foodId);
    if (!details) return { error };
    return isStored(said, details) ? { details } : say(foodId, { ...said, seenAt: details.confirmedAt });
  }

  /** Whoever says an amount waits for the answer. Only a lost one is kept as a failure, as everything else is certain. */
  async function save({ id, name }: Named, said: SaidAmount): Promise<StockAnswer> {
    change({ failures: failuresWithout(id) });
    const answer = await say(id, said);
    if (answer.error === "unconfirmed") fail({ food: { id, name }, said, error: answer.error }, answer.details);
    else if (answer.details) change(settled(answer.details));
    return answer;
  }

  async function saveAgain(food: Named, said: SaidAmount) {
    const { error, details } = await save(food, said);
    if (error && error !== "unconfirmed") fail({ food, said, error }, details);
  }

  const readUnsure = () => news.unsure.forEach((foodId) => void readUntilSure(foodId));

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
    doubt,
    readUnsure,
    retry: () => {
      for (const { food, said } of news.failures.filter(canPass)) {
        if ("state" in said) tap({ ...food, confirmedAt: said.seenAt }, said.state);
        else void saveAgain(food, said);
      }
    },
    dismiss: () => {
      change({ failures: [] });
      readUnsure();
    },
  };
}

/** Whether this is what counts now, so that it has arrived. */
function isStored(said: Said, now: PantryDetails): boolean {
  if ("state" in said) return now.state === said.state && now.confirmedAt !== said.seenAt;
  return now.tracking === "amount" && now.grams === said.grams && !now.isDoubtful;
}
