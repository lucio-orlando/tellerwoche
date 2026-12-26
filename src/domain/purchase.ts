import { sumGrams } from "./grams";

/** An item of a shopping list that somebody has ticked as bought. */
export type Tick = {
  id: string;
  listId: string;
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
  /** The list that was active then. */
  listId: string | null;
  at: Date;
  grams: number;
  seq: number;
};

export type Counted = {
  /** What each tick counts for, by its ID, and always above 0. */
  ticks: Map<string, number>;
  /** The ticks that each package belongs to, by its ID. One without any counts by itself. */
  partOf: Map<string, string[]>;
};

/** For somebody who comes home from the shop and does something else before everything is unpacked. */
const UNPACKED_WITHIN_MS = 86_400_000;
const LEAST_GRAMS = 0.001;

/**
 * What was bought of one food. A purchase that was ticked and the packages that are scanned afterwards are the
 * same, so a package first stands for what was ticked and not scanned yet:
 * - An amount that somebody said stays, until there is more in the packages.
 * - An assumed amount gives way to the packages. Beside one that was said, it only does so once that is
 *   covered, or a single package could make the stock smaller although everything was bought.
 *
 * Once everything that was ticked is scanned, a further package counts by itself, at its own time. But if
 * somebody has looked at the stock since the tick, that look has probably seen it, as unpacking takes a while.
 * For a day, it counts with the tick then, and so not on top of what was seen. `looks` are the times of all
 * looks, also of those that were taken back, or a package would later have to count at a time that is over.
 */
export function countPurchases(ticks: readonly Tick[], scans: readonly Scan[], looks: readonly Date[]): Counted {
  const amounts = new Map(ticks.map(({ id, grams }) => [id, grams]));
  const partOf = new Map(scans.map(({ id }) => [id, [] as string[]]));
  const add = (id: string, grams: number) => amounts.set(id, sumGrams([amounts.get(id)!, grams]));

  const all = ticks.map((tick) => ({ ...tick, left: tick.grams })).sort(inOrder);
  let open = all;
  for (const scan of scans.toSorted((a, b) => a.seq - b.seq)) {
    const meant = open.filter((tick) => canBelongTo(scan, tick));
    let beyond = scan.grams;
    let last = all.findLast((tick) => isSeenSince(looks, tick, scan))?.id;
    for (const tick of meant.filter(({ isAssumed }) => !isAssumed)) {
      if (beyond === 0) break;
      const covered = Math.min(beyond, tick.left);
      tick.left = sumGrams([tick.left, -covered]);
      beyond = sumGrams([beyond, -covered]);
      last = tick.id;
      partOf.get(scan.id)!.push(tick.id);
    }
    const assumed = meant.filter(({ isAssumed }) => isAssumed);
    if (beyond > 0 && assumed.length > 0) {
      for (const [tick, share] of shares(beyond, assumed)) {
        tick.left = 0;
        amounts.set(tick.id, share);
        partOf.get(scan.id)!.push(tick.id);
      }
    } else if (beyond > 0 && last) {
      add(last, beyond);
      partOf.set(scan.id, [...new Set([...partOf.get(scan.id)!, last])]);
    }
    open = open.filter(({ left }) => left > 0);
  }
  return { ticks: amounts, partOf };
}

const inOrder = (a: Tick, b: Tick) => a.afterScan - b.afterScan || a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : 1);

const isUnpacked = (scan: Scan, tick: Tick) =>
  tick.afterScan < scan.seq && scan.at.getTime() - tick.at.getTime() < UNPACKED_WITHIN_MS;

const canBelongTo = (scan: Scan, tick: Tick) =>
  isUnpacked(scan, tick) || (tick.afterScan < scan.seq && tick.listId === scan.listId);

const isSeenSince = (looks: readonly Date[], tick: Tick, scan: Scan) =>
  isUnpacked(scan, tick) && looks.some((look) => look > tick.at && look <= scan.at);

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
