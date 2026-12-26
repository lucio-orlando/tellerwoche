import type { AtHome } from "./at-home";
import { addDays } from "./dates";

// Which recipes stand out for a day, and why.

export type Candidate = {
  id: string;
  atHome: AtHome;
  /** Whose day it completes, see `fitsDay`. */
  fitsFor: string[] | null;
  /** The last day before this one on which it is eaten, or was. */
  before: string | null;
  /** The next one from this day on. */
  after: string | null;
};

export type Reason = { kind: "atHome"; atHome: AtHome } | { kind: "day"; personIds: string[] } | { kind: "longAgo" };
export type Suggestion = { id: string; reasons: Reason[] };

const MAX_SUGGESTIONS = 3;
const MAX_REASONS = 2;
/** Nobody wants the same again so soon. */
const APART_DAYS = 2;
const LONG_AGO_DAYS = 21;

/**
 * The best ones first. What saves a trip to the shop is said before what fits the day, and both together beat
 * either. After that, less that is missing decides, then certainty, and then what was not eaten for long. Equals
 * stay in the order in which they came.
 */
export function suggest(candidates: readonly Candidate[], date: string): Suggestion[] {
  const isApart = ({ before, after }: Candidate, days: number) =>
    (before === null || before < addDays(date, -days)) && (after === null || after > addDays(date, days));
  return candidates
    .filter((candidate) => isApart(candidate, APART_DAYS))
    .map((candidate) => {
      const { id, atHome, fitsFor, before } = candidate;
      const good: Reason[] = [];
      if (atHome.isNearlyAll) good.push({ kind: "atHome", atHome });
      if (fitsFor) good.push({ kind: "day", personIds: fitsFor });
      return { id, atHome, good, isLongAgo: before !== null && isApart(candidate, LONG_AGO_DAYS - 1) };
    })
    .filter(({ good }) => good.length > 0)
    .sort(
      (a, b) =>
        b.good.length - a.good.length ||
        Number(b.atHome.isNearlyAll) - Number(a.atHome.isNearlyAll) ||
        (a.atHome.isNearlyAll ? byMissing(a, b) : 0) ||
        Number(b.isLongAgo) - Number(a.isLongAgo),
    )
    .slice(0, MAX_SUGGESTIONS)
    .map(({ id, good, isLongAgo }) => ({
      id, reasons: [...good, ...(isLongAgo ? [{ kind: "longAgo" } as const] : [])].slice(0, MAX_REASONS),
    }));
}

/** For looking at the recipes from the side of the stock: those of which something is there, the most complete ones first. What lacks its main ingredient goes last. */
export const byWhatIsMissing = <T extends { atHome: AtHome }>(recipes: readonly T[]): T[] =>
  recipes.filter(({ atHome }) => atHome.isAnyKnown).sort((a, b) => Number(b.atHome.isMainThere) - Number(a.atHome.isMainThere) || byMissing(a, b));

/** What nobody can say anything about may be missing as well. */
const byMissing = ({ atHome: a }: { atHome: AtHome }, { atHome: b }: { atHome: AtHome }): number =>
  a.missing.length + a.unclear - (b.missing.length + b.unclear) || a.missing.length - b.missing.length || Number(b.isSure) - Number(a.isSure);
