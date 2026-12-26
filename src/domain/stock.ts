import type { Section, Tracking } from "./food";
import { sumGrams } from "./grams";

export const STOCK_STATES = ["have", "low", "out"] as const;
export type StockState = (typeof STOCK_STATES)[number];

export const CHANGE_REASONS = ["scan", "bought", "cooked", "check"] as const;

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
  reason: (typeof CHANGE_REASONS)[number];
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

/** What the ledger says at one moment. `grams` is null for a simply tracked food, and may be below 0. */
type Balance = { grams: number | null; state: StockState | null; trust: Trust | null };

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
  const unknown: Balance = { grams: tracking === "amount" ? 0 : null, state: null, trust: null };
  const balance = inOrder(changes).reduce(
    (before, change) => (change.mode === "set" ? afterSet : afterDelta)(before, change, section),
    unknown,
  );
  return {
    grams: Math.max(0, sumGrams([balance.grams ?? 0])),
    state: balance.state,
    confirmedAt: balance.trust?.at ?? null,
    doubtful: !isTrusted(balance, now),
  };
}

function afterSet(before: Balance, change: LedgerEntry, section: Section): Balance {
  const isAmount = before.grams !== null;
  const isKnown = (isAmount ? change.grams : change.state) !== null;
  return {
    grams: isAmount ? (change.grams ?? 0) : null,
    state: isAmount ? null : change.state,
    trust: isKnown ? trustAfter(before, change, section) : null,
  };
}

function afterDelta(before: Balance, change: LedgerEntry, section: Section): Balance {
  if (before.grams === null || change.grams === null) return before;
  // Buying more says nothing about an old rest, so only stock that was trusted until then stays so.
  const isRenewed = change.grams > 0 && isPurchase(change) && isTrusted(before, change.at);
  return {
    ...before,
    grams: before.grams + change.grams,
    trust: isRenewed ? trustAfter(before, change, section) : before.trust,
  };
}

/** A look at what was bought never ends the trust sooner than the purchase alone. */
function trustAfter({ trust }: Balance, change: LedgerEntry, section: Section): Trust {
  const afterCheck = DOUBTFUL_AFTER_DAYS[section] ?? USUALLY_DOUBTFUL_AFTER_DAYS;
  const days = isPurchase(change) ? Math.max(afterCheck, DOUBTFUL_AFTER_PURCHASE_DAYS) : afterCheck;
  return { at: change.at, until: Math.max(trust?.until ?? 0, change.at.getTime() + days * DAY_MS) };
}

function isTrusted({ grams, state, trust }: Balance, at: Date): boolean {
  const rounded = grams === null ? null : sumGrams([grams]);
  if (trust === null || (rounded !== null && rounded < 0)) return false;
  // Of what is gone, nothing more can be used, however long ago somebody looked.
  const isGone = rounded === null ? state === "out" : rounded < 1;
  return isGone || at.getTime() < trust.until;
}

const inOrder = (changes: readonly LedgerEntry[]) =>
  changes.filter(({ voidedAt }) => voidedAt === null).sort((a, b) => a.at.getTime() - b.at.getTime() || a.seq - b.seq);

const isPurchase = ({ reason }: LedgerEntry) => reason === "bought" || reason === "scan";
