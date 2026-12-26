import type { StockState } from "@/domain/stock";
import type { ErrorCode } from "@/messages";
import type { PantryDetails } from "@/server/pantry";

/** What somebody says about the stock of a food. `seen` is the amount that they had in front of them. */
export type Said = { state: StockState } | { grams: number; seen: number };

/** `details` is the food as it is now, also after an error that has to do with a change of somebody else. */
export type StockAnswer = { error?: ErrorCode; details?: PantryDetails };

type Named = { id: string; name: string };
/** A tap that is not saved, or of which nobody knows. */
export type Failure = { food: Named; state: StockState; error: ErrorCode };

type News = {
  /** What was tapped and has no answer yet, by the ID of the food. */
  taps: ReadonlyMap<string, { food: Named; state: StockState }>;
  failures: readonly Failure[];
  /** The last answer about each food. */
  answers: ReadonlyMap<string, PantryDetails>;
};

/** With these, the same tap can work the next time. */
const PASSING = new Set<ErrorCode>(["noConnection", "unavailable", "signedOut"]);
export const canPass = ({ error }: Failure): boolean => PASSING.has(error);

export type StockStore = ReturnType<typeof createStockStore>;

/**
 * Keeps what was said about the stock until the server has answered, whatever page or list is in view by then.
 * Of each food, one request is under way at a time. Whoever taps again meanwhile only changes what is sent
 * next. Nothing is sent again by itself.
 */
export function createStockStore(send: (foodId: string, said: Said) => Promise<StockAnswer>) {
  let news: News = { taps: new Map(), failures: [], answers: new Map() };
  const listeners = new Set<() => void>();
  const change = (next: Partial<News>) => {
    news = { ...news, ...next };
    for (const listener of listeners) listener();
  };
  const withAnswer = (details: PantryDetails | undefined) =>
    details ? new Map(news.answers).set(details.id, details) : news.answers;

  function tap(food: Named, state: StockState) {
    const isUnderWay = news.taps.has(food.id);
    change({
      taps: new Map(news.taps).set(food.id, { food, state }),
      failures: news.failures.filter((failure) => failure.food.id !== food.id),
    });
    if (!isUnderWay) void sendTaps(food.id);
  }

  async function sendTaps(foodId: string) {
    for (;;) {
      const sent = news.taps.get(foodId)!;
      const { error, details } = await send(foodId, { state: sent.state });
      const answers = withAnswer(details);
      if (news.taps.get(foodId) !== sent) {
        change({ answers });
        continue;
      }
      const taps = new Map(news.taps);
      taps.delete(foodId);
      return change({ taps, answers, ...(error && { failures: [...news.failures, { ...sent, error }] }) });
    }
  }

  return {
    getNews: () => news,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    tap,
    /** Whoever says an amount waits for the answer. */
    save: async (foodId: string, amount: { grams: number; seen: number }): Promise<StockAnswer> => {
      const answer = await send(foodId, amount);
      change({ answers: withAnswer(answer.details) });
      return answer;
    },
    retry: () => {
      for (const { food, state } of news.failures.filter(canPass)) tap(food, state);
    },
    dismiss: () => change({ failures: [] }),
  };
}
