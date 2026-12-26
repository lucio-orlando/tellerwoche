import { sumGrams } from "./grams";

/** An item of a shopping list that somebody has ticked as bought. */
export type Tick = {
  id: string;
  at: Date;
  /** What the tick said. */
  grams: number;
  /** Nobody said the amount. It is what the list asked for. */
  isAssumed: boolean;
  /** `seq` of the last package that was scanned before it. */
  afterScan: number;
};

/** One package. `seq` counts up in the order in which they were scanned. */
export type Scan = {
  id: string;
  at: Date;
  grams: number;
  seq: number;
  /** It counts for nothing, but still says when somebody was unpacking. */
  isTakenBack: boolean;
};

export type Counted = {
  /** What each tick counts for, by its ID, and always above 0. */
  ticks: Map<string, number>;
  /** The ticks that each package belongs to, by its ID. One without any counts by itself. */
  partOf: Map<string, string[]>;
};

const HOUR_MS = 3_600_000;
/** Not everybody unpacks on the day of the purchase. */
const WAITS_MS = 48 * HOUR_MS;
/** From the first package to the last. */
const UNPACKING_MS = 3 * HOUR_MS;
const LEAST_GRAMS = 0.001;

/**
 * What was bought of one food. A purchase that was ticked and the packages of its unpacking are the same, so
 * these first stand for what was ticked:
 * - An amount that somebody said stays, until there is more in the packages.
 * - An assumed amount gives way to the packages. Beside one that was said, it only does so once that is
 *   covered, or a single package could make the stock smaller although everything was bought.
 *
 * What is more than that counts with the tick as well, and so at its time: whoever has looked at the stock
 * while unpacking has seen all of it. Any other package counts by itself, at its own time.
 *
 * A package that belongs to a tick never counts by itself later, whichever other packages or ticks, with their
 * packages, are taken back. New ones only join the last unpacking, so one that the tick has passed over stays empty.
 */
export function countPurchases(ticks: readonly Tick[], scans: readonly Scan[]): Counted {
  const amounts = new Map(ticks.map(({ id, grams }) => [id, grams]));
  const partOf = new Map(scans.map(({ id }) => [id, [] as string[]]));
  const ordered = scans.toSorted((a, b) => a.seq - b.seq);
  const waiting = ticks
    .map((tick) => ({ ...tick, left: tick.grams, packages: unpackingOf(tick, ordered) }))
    .sort(inOrder);

  for (const scan of ordered.filter(({ isTakenBack }) => !isTakenBack)) {
    const meant = waiting.filter(({ packages }) => packages.has(scan));
    const parts = new Set<string>();
    let beyond = scan.grams;
    let last = meant.at(-1);
    for (const tick of meant.filter(({ isAssumed, left }) => !isAssumed && left > 0)) {
      if (beyond === 0) break;
      const covered = Math.min(beyond, tick.left);
      tick.left = sumGrams([tick.left, -covered]);
      beyond = sumGrams([beyond, -covered]);
      last = tick;
      parts.add(tick.id);
    }
    const assumed = meant.filter(({ isAssumed, left }) => isAssumed && left > 0);
    if (beyond > 0 && assumed.length > 0) {
      for (const [tick, share] of shares(beyond, assumed)) {
        tick.left = 0;
        amounts.set(tick.id, share);
        parts.add(tick.id);
      }
    } else if (beyond > 0 && last) {
      amounts.set(last.id, sumGrams([amounts.get(last.id)!, beyond]));
      parts.add(last.id);
    }
    partOf.set(scan.id, [...parts]);
  }
  return { ticks: amounts, partOf };
}

/** The packages of the first unpacking after the tick of which anything is left. None if that was too late. */
function unpackingOf(tick: Tick, ordered: Scan[]): Set<Scan> {
  const unpackings: Scan[][] = [];
  for (const scan of ordered.filter(({ seq }) => seq > tick.afterScan)) {
    const current = unpackings.at(-1);
    if (current && isWithin(UNPACKING_MS, current[0]!, scan)) current.push(scan);
    else unpackings.push([scan]);
  }
  const first = unpackings.find((packages) => packages.some(({ isTakenBack }) => !isTakenBack));
  return new Set(first && isWithin(WAITS_MS, tick, first[0]!) ? first : []);
}

const isWithin = (ms: number, from: { at: Date }, to: { at: Date }) => to.at.getTime() - from.at.getTime() <= ms;

const inOrder = (a: Tick, b: Tick) => a.afterScan - b.afterScan || a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : 1);

/** Divided like the assumed amounts. The last one gets the rest, so that nothing is lost by rounding. */
function shares<T extends Tick>(grams: number, ticks: T[]): [T, number][] {
  const whole = sumGrams(ticks.map((tick) => tick.grams));
  let rest = grams;
  return ticks.map((tick, i) => {
    const share = i === ticks.length - 1 ? rest : sumGrams([(grams * tick.grams) / whole]);
    rest = sumGrams([rest, -share]);
    return [tick, Math.max(LEAST_GRAMS, share)];
  });
}
