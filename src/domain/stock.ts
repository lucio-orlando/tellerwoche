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
  /**
   * Whether somebody should look: never checked, confirmed too long ago, or used more than there was. Stock
   * that is known to be gone is not doubtful.
   */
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

/** The last check or purchase that counts, and until when the stock is trusted because of it. */
type Trust = { at: Date; until: number };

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
  const daysAfterPurchase = Math.max(daysAfterCheck, DOUBTFUL_AFTER_PURCHASE_DAYS);
  let total = 0;
  let state: StockState | null = null;
  let trust: Trust | null = null;

  const isTrusted = (at: Date): boolean => {
    const grams = sumGrams([total]);
    if (trust === null || grams < 0) return false;
    // Of what is gone, nothing more can be used, however long ago somebody looked.
    const isGone = byAmount ? grams < 1 : state === "out";
    return isGone || at.getTime() < trust.until;
  };
  // A look at what was bought never ends the trust sooner than the purchase alone.
  const trustedSince = ({ at, reason }: LedgerEntry): Trust => {
    const days = isPurchase(reason) ? daysAfterPurchase : daysAfterCheck;
    return { at, until: Math.max(trust?.until ?? 0, at.getTime() + days * DAY_MS) };
  };

  for (const change of inOrder(changes)) {
    const grams = byAmount ? (change.grams ?? 0) : 0;
    if (change.mode === "set") {
      const isKnown = (byAmount ? change.grams : change.state) !== null;
      trust = isKnown ? trustedSince(change) : null;
      total = grams;
      state = byAmount ? null : change.state;
    } else {
      // Buying more says nothing about an old rest, so only stock that was trusted until then stays so.
      if (grams > 0 && isPurchase(change.reason) && isTrusted(change.at)) trust = trustedSince(change);
      total += grams;
    }
  }
  return {
    grams: Math.max(0, sumGrams([total])),
    state,
    confirmedAt: trust?.at ?? null,
    doubtful: !isTrusted(now),
  };
}

const inOrder = (changes: readonly LedgerEntry[]) =>
  changes.filter(({ voidedAt }) => voidedAt === null).sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq);

const isPurchase = (reason: LedgerEntry["reason"]) => reason === "bought" || reason === "scan";
