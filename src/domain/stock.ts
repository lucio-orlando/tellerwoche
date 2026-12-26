import type { Section, Tracking } from "./food";
import { sumGrams } from "./grams";

export const STOCK_STATES = ["have", "low", "out"] as const;
export type StockState = (typeof STOCK_STATES)[number];

/** Ten tons. The limit only keeps out nonsense, as an item for a thousand servings has to pass. */
export const MAX_STOCK_GRAMS = 10_000_000;

export const CHANGE_REASONS = ["scan", "bought", "cooked", "check"] as const;

/** What a row of the ledger says. A `set` has either grams or a state, or neither if nobody knows. */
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

/**
 * One row of the ledger. Rows are never deleted, only voided. One that has to say something else because an
 * earlier one was voided keeps its ID, and a voided copy keeps what it said before.
 */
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
  /** Only for a list, see `currentStock`: a meal has used some of it since `confirmedAt`, which is the only reason for the doubt. */
  isUsed?: true;
};

/** Whether nothing is left, if anybody has ever said. Of a food without an amount, `state` tells. */
export const isGone = ({ grams, state }: Pick<Stock, "grams" | "state">): boolean => (state === null ? grams < 1 : state === "out");

const DAY_MS = 86_400_000;
const FRESH_DAYS = 5;
const DOUBTFUL_AFTER_DAYS: Partial<Record<Section, number>> = {
  gemuese_fruechte: FRESH_DAYS,
  fleisch_fisch: FRESH_DAYS,
  milch_eier: FRESH_DAYS,
  brot: FRESH_DAYS,
  gewuerze_oel: 60,
};
const USUALLY_DOUBTFUL_AFTER_DAYS = 14;
/** A weekly shop lasts a week, whatever was bought. */
const DOUBTFUL_AFTER_PURCHASE_DAYS = 8;

/** The last check or purchase that counts, and until when the stock is trusted because of it. */
type Trust = { at: Date; until: number };

/** What the ledger says at one moment. `grams` is null for a simply tracked food, and may be below 0. */
type Balance = { grams: number | null; state: StockState | null; trust: Trust | null };

/** Whoever comes back after an answer, or after shopping, is not asked again. */
export const SURE_FOR_MS = 12 * 3_600_000;

/**
 * What a list has to know about a food: `neededAt` is when the first meal needs it, `usedAt` when the last one has
 * used it, and `madeAt` when the list was made.
 */
export type ForList = { neededAt: Date | null; usedAt: Date | null; madeAt: Date };

/** Oil and salt last for many meals. */
const LASTING: Section = "gewuerze_oel";
/** Whether it is most likely eaten or bad by the time that somebody has to look again. */
export const isFresh = (section: Section): boolean => DOUBTFUL_AFTER_DAYS[section] === FRESH_DAYS;

/**
 * What is there according to all changes of one food, in any order: the last `set` and the deltas after it.
 * Without a `set`, the ledger starts at 0. Voided rows count as if they had never been written. A `set` for
 * the other way of tracking, or without any content, makes the stock unknown.
 *
 * A list is for the days ahead, so with `forList`, stock is also doubtful if it will be when it is first needed.
 * So is a simply tracked food once a meal has used it, as nobody knows what that has left.
 * What somebody has looked at or bought for that list is left alone until its time is up, or it would be back on
 * the list right after the tick.
 */
export function currentStock(
  changes: readonly LedgerEntry[],
  { section, tracking }: { section: Section; tracking: Tracking },
  now: Date,
  forList?: ForList,
): Stock {
  const balance = inOrder(changes).reduce((before, change) => after(before, change, section), unknownBalance(tracking));
  const stock = stockAt(balance, now);
  if (stock.doubtful || !forList?.neededAt) return stock;
  const isForThisList = forList.madeAt.getTime() - balance.trust!.at.getTime() <= SURE_FOR_MS;
  if (isForThisList) return stock;
  const isUsed = forList.usedAt !== null && forList.usedAt > balance.trust!.at;
  if (tracking === "simple" && section !== LASTING && isUsed && balance.state !== "out") return { ...stock, doubtful: true, isUsed: true };
  return stockAt(balance, forList.neededAt);
}

const unknownBalance = (tracking: Tracking): Balance => ({ grams: tracking === "amount" ? 0 : null, state: null, trust: null });

const after = (before: Balance, change: LedgerEntry, section: Section): Balance =>
  (change.mode === "set" ? afterSet : afterDelta)(before, change, section);

const stockAt = (balance: Balance, now: Date): Stock => ({
  grams: Math.max(0, sumGrams([balance.grams ?? 0])),
  state: balance.state,
  confirmedAt: balance.trust?.at ?? null,
  doubtful: !isTrusted(balance, now),
});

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
  return isGone({ grams: rounded ?? 0, state }) || at.getTime() < trust.until;
}

/** The changes that the stock is made of now, the oldest first: the last `set` and everything after it. */
export function countingOf<T extends LedgerEntry>(changes: readonly T[]): T[] {
  const rows = inOrder(changes);
  return rows.slice(Math.max(0, rows.findLastIndex(({ mode }) => mode === "set")));
}

/**
 * The rows that switched how the food is tracked. One from an amount to simple also says whether something was
 * there, and so looks like a check. It is told by what comes before it, also if that is voided, as nobody can
 * say a state while amounts are tracked.
 */
export function switchesOf<T extends LedgerEntry>(changes: readonly T[]): Set<T> {
  const switches = new Set<T>();
  let wasAmount = false;
  // Meals only take away, whatever is tracked by then.
  for (const change of changes.filter(({ reason }) => reason !== "cooked").sort(compare)) {
    const isAmount = change.grams !== null;
    if (!isAmount && (change.state === null || (wasAmount && change.reason === "check"))) switches.add(change);
    wasAmount = isAmount;
  }
  return switches;
}

/** Doubtful stock counts as nothing. */
export const knownGrams = ({ grams, doubtful }: Pick<Stock, "grams" | "doubtful">): number => (doubtful ? 0 : grams);

/** What a meal has used can still be missing in the ledger, and then has no ID. */
type Written = LedgerEntry & { id?: string };

/**
 * What later changes would have said if one purchase had been another amount, or had never been made, as they
 * have counted it in:
 * - "Have it" on the shopping list says how much there is in all, so it goes up or down with what was known.
 * - A purchase beside doubtful stock is all that is sure, and beside certain stock it adds to that. A change
 *   can turn one into the other, wherever the purchase was entered.
 *
 * `instead` is the new amount, or null for none. `booked` holds what each item of a list has added, by the ID
 * of its change. What a person has checked stays, and so does everything after it.
 */
export function saidInstead(
  changes: readonly Written[],
  changed: StockChange,
  instead: number | null,
  booked: ReadonlyMap<string, number>,
  { section, tracking }: { section: Section; tracking: Tracking },
): { id: string; mode: LedgerEntry["mode"]; grams: number }[] {
  if (changed.grams === null) return [];
  const anew: { id: string; mode: LedgerEntry["mode"]; grams: number }[] = [];
  const rows = inOrder([...changes.filter(({ id }) => id !== changed.id), { ...changed, voidedAt: null }]);
  const start = rows.findIndex(({ id }) => id === changed.id);
  let was = rows.slice(0, start).reduce((before, row) => after(before, row, section), unknownBalance(tracking));
  let is = instead === null ? was : after(was, { ...changed, grams: instead }, section);
  was = after(was, changed, section);
  for (const row of rows.slice(start + 1)) {
    const [stockWas, stockIs] = [stockAt(was, row.at), stockAt(is, row.at)];
    const own = booked.get(row.id ?? "");
    const says = { mode: row.mode, grams: row.grams };
    if (isPurchase(row)) {
      if (stockIs.doubtful) says.mode = "set";
      else if (stockWas.doubtful) says.mode = "delta";
    } else if (row.mode === "set") {
      if (own === undefined || row.grams === null) break;
      // The list has counted on nothing beside it, as that would have been doubtful by the first meal.
      if (own === row.grams && knownGrams(stockWas) > 0) break;
      says.grams = Math.max(own, sumGrams([row.grams, knownGrams(stockIs), -knownGrams(stockWas)]));
    }
    if (says.mode !== row.mode || says.grams !== row.grams) anew.push({ id: row.id!, mode: says.mode, grams: says.grams! });
    was = after(was, row, section);
    is = after(is, { ...row, ...says }, section);
  }
  return anew;
}

const compare = (a: LedgerEntry, b: LedgerEntry) => a.at.getTime() - b.at.getTime() || a.seq - b.seq;

const inOrder = <T extends LedgerEntry>(changes: readonly T[]): T[] =>
  changes.filter(({ voidedAt }) => voidedAt === null).sort(compare);

const isPurchase = ({ reason }: LedgerEntry) => reason === "bought" || reason === "scan";
