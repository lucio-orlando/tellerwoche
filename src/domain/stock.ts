import type { Section, Tracking } from "./food";
import { sumGrams } from "./grams";

export type StockState = "have" | "low" | "out";

/** What a row of the ledger says. A `set` has either grams or a state. */
export type LedgerEntry = {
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

/** One row of the ledger. Rows are never deleted or changed, only voided. */
export type StockChange = LedgerEntry & { id: string };

export type Stock = {
  /** Never below 0. Always 0 for simply tracked foods. */
  grams: number;
  /** Always null for foods tracked by amount, and null if nobody has ever said. */
  state: StockState | null;
  /** When somebody last checked, or bought more while the stock was not doubtful. Null without any check. */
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
/** A weekly shop lasts a week, whatever was bought. */
const DOUBTFUL_AFTER_PURCHASE_DAYS = 8;

type Confirmation = { at: Date; days: number };

/**
 * What is there according to all changes of one food, in any order: the last `set` and the deltas after it.
 * Without a `set`, the ledger starts at 0. Voided rows count as if they had never been written. A `set` for
 * the other way of tracking makes the stock unknown, as nobody knows what happened before the food was
 * switched back.
 */
export function currentStock(
  changes: readonly LedgerEntry[],
  { section, tracking }: { section: Section; tracking: Tracking },
  now: Date,
): Stock {
  const byAmount = tracking === "amount";
  const daysAfterCheck = DOUBTFUL_AFTER_DAYS[section] ?? USUALLY_DOUBTFUL_AFTER_DAYS;
  const confirmedBy = ({ at, reason }: LedgerEntry): Confirmation => ({
    at,
    days: isPurchase(reason) ? Math.max(daysAfterCheck, DOUBTFUL_AFTER_PURCHASE_DAYS) : daysAfterCheck,
  });

  let total = 0;
  let state: StockState | null = null;
  let confirmed: Confirmation | null = null;
  for (const change of inOrder(changes)) {
    const grams = byAmount ? (change.grams ?? 0) : 0;
    if (change.mode === "set") {
      const isKnown = (byAmount ? change.grams : change.state) !== null;
      total = grams;
      state = byAmount ? null : change.state;
      confirmed = isKnown ? confirmedBy(change) : null;
    } else {
      // Buying more says nothing about an old rest, so only stock that was trusted until then stays so.
      const renews = grams > 0 && isPurchase(change.reason) && isTrusted(total, confirmed, change.at);
      if (renews) confirmed = confirmedBy(change);
      total += grams;
    }
  }
  return {
    grams: Math.max(0, sumGrams([total])),
    state,
    confirmedAt: confirmed?.at ?? null,
    doubtful: !isTrusted(total, confirmed, now),
  };
}

const inOrder = (changes: readonly LedgerEntry[]) =>
  changes.filter(({ voidedAt }) => voidedAt === null).sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq);

const isPurchase = (reason: LedgerEntry["reason"]) => reason === "bought" || reason === "scan";

const isTrusted = (total: number, confirmed: Confirmation | null, at: Date): boolean =>
  confirmed !== null && at.getTime() - confirmed.at.getTime() < confirmed.days * DAY_MS && sumGrams([total]) >= 0;
