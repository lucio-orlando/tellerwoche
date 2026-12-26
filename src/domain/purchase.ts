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
  /** What of it belongs to which tick since a correction, see `correctPurchase`. Null as long as the rule decides. */
  fixed: Parts | null;
};

/** Grams by the ID of the tick that they count with. */
export type Parts = ReadonlyMap<string, number>;

export type Counted = {
  /** What each tick counts for, by its ID, and always above 0. */
  ticks: Map<string, number>;
  /** What of each package belongs to which tick, by its ID. One without any part counts by itself. */
  partOf: Map<string, Parts>;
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
 * Once somebody has corrected an amount, the packages around it stay with what they belonged to then, see
 * `correctPurchase`.
 *
 * A package that belongs to a tick never counts by itself later, whichever other packages or ticks, with their
 * packages, are taken back. New ones only join the last unpacking, so one that the tick has passed over stays empty.
 */
export function countPurchases(ticks: readonly Tick[], scans: readonly Scan[]): Counted {
  const amounts = new Map(ticks.map(({ id, grams }) => [id, grams]));
  const partOf = new Map(scans.map(({ id }) => [id, new Map<string, number>()]));
  const ordered = scans.toSorted((a, b) => a.seq - b.seq);
  const waiting = ticks
    .map((tick) => ({ ...tick, left: tick.grams, packages: unpackingOf(tick, ordered) }))
    .sort(inOrder);

  for (const scan of ordered.filter(({ isTakenBack }) => !isTakenBack)) {
    const parts = partOf.get(scan.id)!;
    const give = (tick: (typeof waiting)[number], grams: number) => {
      const isReplaced = tick.isAssumed && tick.left > 0;
      const covered = tick.isAssumed ? 0 : Math.min(grams, tick.left);
      tick.left = tick.isAssumed ? 0 : sumGrams([tick.left, -covered]);
      if (isReplaced) amounts.set(tick.id, grams);
      else if (grams > covered) amounts.set(tick.id, sumGrams([amounts.get(tick.id)!, grams, -covered]));
      parts.set(tick.id, sumGrams([parts.get(tick.id) ?? 0, grams]));
    };
    if (scan.fixed) {
      for (const [id, grams] of scan.fixed) give(waiting.find((tick) => tick.id === id)!, grams);
      continue;
    }
    const meant = waiting.filter(({ packages }) => packages.has(scan));
    let beyond = scan.grams;
    let last = meant.at(-1);
    for (const tick of meant.filter(({ isAssumed, left }) => !isAssumed && left > 0)) {
      if (beyond === 0) break;
      const covered = Math.min(beyond, tick.left);
      give(tick, covered);
      beyond = sumGrams([beyond, -covered]);
      last = tick;
    }
    const assumed = meant.filter(({ isAssumed, left }) => isAssumed && left > 0);
    if (beyond > 0 && assumed.length > 0) for (const [tick, share] of shares(beyond, assumed)) give(tick, share);
    else if (beyond > 0 && last) give(last, beyond);
  }
  return { ticks: amounts, partOf };
}

export type Correction = {
  /** What the tick says from now on. */
  says: number;
  /** Goes to `Scan.fixed`, by the ID of each package around the tick. */
  fixed: Map<string, Parts>;
  /** Packages of which nothing is left. */
  takenBack: string[];
};

/**
 * Somebody corrects what a tick counts for, from `was` to `is`. They speak about this one line, so no other tick
 * changes, and no other package gets lost. What every package around it belongs to is fixed for that:
 * - Less than its packages: it loses them, and only what was said counts.
 * - More: packages of the same unpacking that count by themselves can be what the person means. They belong to the
 *   tick then, which counts for at least as much as was there. `free` are those that may.
 *
 * `partOf` says what the packages belong to now.
 */
export function correctPurchase(
  tick: Pick<Tick, "id" | "at" | "afterScan">,
  { was, is }: { was: number; is: number },
  scans: readonly Scan[],
  partOf: ReadonlyMap<string, Parts>,
  free: ReadonlySet<string>,
): Correction {
  const ordered = scans.toSorted((a, b) => a.seq - b.seq);
  const unpacking = unpackingOf(tick, ordered);
  const around = ordered.filter((scan) => !scan.isTakenBack && (unpacking.has(scan) || partOf.get(scan.id)!.has(tick.id)));
  const own = sumGrams(around.map(({ id }) => partOf.get(id)!.get(tick.id) ?? 0));
  const joining = is > was ? around.filter(({ id }) => free.has(id)) : [];
  const partsNow = (scan: Scan): Parts => {
    const parts = partOf.get(scan.id)!;
    if (joining.includes(scan)) return new Map([[tick.id, scan.grams]]);
    return own > is ? new Map([...parts].filter(([id]) => id !== tick.id)) : parts;
  };
  const fixed = new Map(around.map((scan) => [scan.id, partsNow(scan)]));
  // Of what was said, but is in no package, the packages that join it know nothing.
  const atLeast = own < was ? sumGrams([was, ...joining.map(({ grams }) => grams)]) : 0;
  return {
    says: is > was ? Math.max(is, atLeast) : is,
    fixed,
    takenBack: around.map(({ id }) => id).filter((id) => partOf.get(id)!.size > 0 && fixed.get(id)!.size === 0),
  };
}

/**
 * The packages of the first unpacking after the tick of which anything is left. None if that was too late. One
 * that has only lost its packages by a correction did take place.
 */
function unpackingOf(tick: Pick<Tick, "at" | "afterScan">, ordered: readonly Scan[]): Set<Scan> {
  const unpackings: Scan[][] = [];
  for (const scan of ordered.filter(({ seq }) => seq > tick.afterScan)) {
    const current = unpackings.at(-1);
    if (current && isWithin(UNPACKING_MS, current[0]!, scan)) current.push(scan);
    else unpackings.push([scan]);
  }
  const first = unpackings.find((packages) => packages.some(({ isTakenBack, fixed }) => !isTakenBack || fixed));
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
