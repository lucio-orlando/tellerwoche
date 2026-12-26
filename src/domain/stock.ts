import type { Section, Tracking } from "./food";
import { sumGrams } from "./grams";

export type StockState = "have" | "low" | "out";

/** One row of the ledger. Rows are never deleted or changed, only voided. */
export type StockChange = {
  id: string;
  /** Counts up in the order in which rows are written, and decides between changes at the same time. */
  seq: number;
  /** When it happened, which may be before it was recorded: a dinner is recorded when its day is over. */
  at: Date;
  /** `set` says what is there, `delta` what came or went. */
  mode: "set" | "delta";
  /** For foods tracked by amount. Negative for what was used. */
  grams: number | null;
  /** For simply tracked foods, always with `set`. */
  state: StockState | null;
  reason: "scan" | "bought" | "cooked" | "check";
  voidedAt: Date | null;
};

export type Stock = {
  /** Never below 0. Always 0 for simply tracked foods. */
  grams: number;
  /** Always null for foods tracked by amount, and null if nobody has ever said. */
  state: StockState | null;
  /**
   * When somebody last checked, or bought some more after a check. A purchase is only added to stock that is
   * not doubtful, so all of it was seen recently. Cooking confirms nothing. Null without any check.
   */
  confirmedAt: Date | null;
  /** Whether somebody should look: never checked, confirmed too long ago, or used more than there was. */
  doubtful: boolean;
};

const DAY_MS = 86_400_000;
const DOUBTFUL_AFTER_DAYS: Partial<Record<Section, number>> = {
  gemuese_fruechte: 5,
  fleisch_fisch: 5,
  milch_eier: 5,
  brot: 5,
  gewuerze_oel: 60,
};
const USUALLY_DOUBTFUL_AFTER_DAYS = 14;

/**
 * What is there according to all changes of one food, in any order: the last `set` and the deltas after it.
 * Without a `set`, the ledger starts at 0. Voided rows count as if they had never been written, and so do
 * rows for the other way of tracking, which are left when a household switches.
 */
export function currentStock(
  changes: readonly StockChange[],
  { section, tracking }: { section: Section; tracking: Tracking },
  now: Date,
): Stock {
  const byAmount = tracking === "amount";
  const counting = changes
    .filter((change) => change.voidedAt === null && (byAmount ? change.grams : change.state) !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq);
  const start = counting.findLastIndex(({ mode }) => mode === "set");
  const lastSet = start < 0 ? null : counting[start];
  const confirmedAt = lastSet && (counting.slice(start).findLast(isPurchase) ?? lastSet).at;

  const total = byAmount ? sumGrams(counting.slice(Math.max(0, start)).map(({ grams }) => grams ?? 0)) : 0;
  const limit = (DOUBTFUL_AFTER_DAYS[section] ?? USUALLY_DOUBTFUL_AFTER_DAYS) * DAY_MS;
  return {
    grams: Math.max(0, total),
    state: byAmount ? null : (lastSet?.state ?? null),
    confirmedAt,
    doubtful: confirmedAt === null || now.getTime() - confirmedAt.getTime() >= limit || total < 0,
  };
}

const isPurchase = ({ grams, reason }: StockChange) =>
  grams !== null && grams > 0 && (reason === "bought" || reason === "scan");
