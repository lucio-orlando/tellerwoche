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
  /** The ticks that it belongs to, with what of it counts for each. Null as long as `countPurchases` decides. */
  fixed: Parts | null;
};

/** Grams by the ID of the tick that they count with. 0 for a tick of the same unpacking that got nothing. */
export type Parts = ReadonlyMap<string, number>;

export type Counted = {
  /** What each tick counts for, by its ID, and always above 0. */
  ticks: Map<string, number>;
  /** What of each package belongs to which tick, by its ID. One that belongs to no tick counts by itself. */
  partOf: Map<string, Parts>;
};

const HOUR_MS = 3_600_000;
/** Not everybody unpacks on the day of the purchase. */
const WAITS_MS = 48 * HOUR_MS;
/** From the first package to the last. */
const UNPACKING_MS = 3 * HOUR_MS;
const LEAST_GRAMS = 0.001;

/**
 * What was bought of one food. A purchase that was ticked and the packages of its unpacking are the same:
 * - An amount that somebody said counts as the larger of itself and its packages.
 * - An assumed amount counts as its packages, or as itself as long as there are none.
 *
 * A package first goes to what was said and is not covered yet, or a single one could make the stock smaller
 * although everything was bought. What is more than that counts with a tick as well, and so at its time: whoever
 * has looked at the stock while unpacking has seen all of it. Any other package counts by itself, at its own time.
 *
 * A new package never changes what the others belong to. If one is taken back, `keepParts` says what has to be fixed
 * for that, and if an amount is corrected, `correctPurchase` does.
 */
export function countPurchases(ticks: readonly Tick[], scans: readonly Scan[]): Counted {
  const partOf = new Map<string, Parts>();
  const inPackages = (id: string) => sumGrams([...partOf.values()].map((parts) => parts.get(id) ?? 0));
  const ordered = scans.toSorted((a, b) => a.seq - b.seq);
  const waiting = ticks.map((tick) => ({ ...tick, packages: unpackingOf(tick, ordered) })).sort(inOrder);
  for (const scan of ordered) {
    const meant = waiting.filter(({ packages }) => packages.has(scan));
    partOf.set(scan.id, scan.isTakenBack ? new Map() : (scan.fixed ?? divided(scan.grams, meant, inPackages)));
  }
  const amountOf = ({ id, grams, isAssumed }: Tick) => (isAssumed ? inPackages(id) || grams : Math.max(grams, inPackages(id)));
  return { ticks: new Map(ticks.map((tick) => [tick.id, amountOf(tick)])), partOf };
}

/** Divides one package among the ticks that it belongs to. `inPackages` says what they have got before. */
function divided(grams: number, ticks: Tick[], inPackages: (id: string) => number): Parts {
  const parts = new Map(ticks.map(({ id }) => [id, 0]));
  let beyond = grams;
  let last = ticks.at(-1);
  for (const tick of ticks.filter(({ isAssumed }) => !isAssumed)) {
    const covered = Math.min(beyond, Math.max(0, sumGrams([tick.grams, -inPackages(tick.id)])));
    if (covered === 0) continue;
    parts.set(tick.id, covered);
    beyond = sumGrams([beyond, -covered]);
    last = tick;
  }
  const assumed = ticks.filter(({ id, isAssumed }) => isAssumed && inPackages(id) === 0);
  if (beyond > 0 && assumed.length > 0) for (const [{ id }, share] of shares(beyond, assumed)) parts.set(id, share);
  else if (beyond > 0 && last) parts.set(last.id, sumGrams([parts.get(last.id)!, beyond]));
  return parts;
}

/**
 * A tick that has lost all its packages waits again, but only for what is scanned from then on: a package that
 * counts by itself or for another tick stays there. This says which ones have to be fixed, so that each belongs to
 * the same ticks as in `before`.
 */
export function keepParts(ticks: readonly Tick[], scans: readonly Scan[], before: ReadonlyMap<string, Parts>): Map<string, Parts> {
  const kept = new Map<string, Parts>();
  for (;;) {
    const { partOf } = countPurchases(ticks, scans.map((scan) => ({ ...scan, fixed: kept.get(scan.id) ?? scan.fixed })));
    const moved = scans.filter(({ id, isTakenBack }) => !isTakenBack && !hasSameTicks(partOf.get(id)!, before.get(id)!));
    if (moved.length === 0) return kept;
    // Without these, the tick can reach for the next unpacking.
    for (const { id } of moved) kept.set(id, before.get(id)!);
  }
}

const hasSameTicks = (one: Parts, other: Parts) => one.size === other.size && [...one.keys()].every((id) => other.has(id));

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
    return own > is && parts.has(tick.id) ? new Map([...parts, [tick.id, 0]]) : parts;
  };
  const isEmpty = (parts: Parts) => parts.size > 0 && [...parts.values()].every((grams) => grams === 0);
  const fixed = new Map(around.map((scan) => [scan.id, partsNow(scan)]));
  // Of what was said, but is in no package, the packages that join it know nothing.
  const atLeast = own < was ? sumGrams([was, ...joining.map(({ grams }) => grams)]) : 0;
  return {
    says: is > was ? Math.max(is, atLeast) : is,
    fixed,
    takenBack: around.map(({ id }) => id).filter((id) => isEmpty(fixed.get(id)!)),
  };
}

/**
 * The packages of the first unpacking after the tick of which anything is left for it. None if that was too late.
 * One that has only lost its packages by a correction did take place, and one that is fixed to others did not.
 */
function unpackingOf(tick: Pick<Tick, "id" | "at" | "afterScan">, ordered: readonly Scan[]): Set<Scan> {
  const unpackings: Scan[][] = [];
  for (const scan of ordered.filter(({ seq }) => seq > tick.afterScan)) {
    const current = unpackings.at(-1);
    if (current && isWithin(UNPACKING_MS, current[0]!, scan)) current.push(scan);
    else unpackings.push([scan]);
  }
  const first = unpackings.find((packages) => packages.some(({ isTakenBack, fixed }) => (fixed ? fixed.has(tick.id) : !isTakenBack)));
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
