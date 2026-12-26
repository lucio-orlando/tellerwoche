import { type Portions, WHOLE } from "./portions";

// What happens to a dish while somebody divides it by hand. Every step returns a split that is whole
// again, and leaves over at least what is `reserved`: leftovers that are planned already.

export type Split = Portions<Record<string, number>>;

/** Stands for all guests together where otherwise the ID of a person is meant. */
export const GUESTS = "guests";

/** People think in quarters of a serving. */
const STEPS_PER_SERVING = 4;

/**
 * Gives somebody this much of the dish. More of it comes out of what is left over, and only then from the
 * others, in proportion. Less of it is left over, as nobody else asked for more.
 */
export function giveShare(split: Split, who: string, wanted: number, reserved = 0): Split {
  const others = Object.entries(partsOf(split)).filter(([id]) => id !== who);
  const theirs = sum(others.map(([, share]) => share));
  const share = Math.max(0, Math.min(wanted, WHOLE - reserved));
  const remaining = Math.min(theirs, WHOLE - reserved - share);
  const kept = spread(others.map(([, part]) => part), remaining);
  return splitOf({ ...Object.fromEntries(others.map(([id], i) => [id, kept[i]!])), [who]: share }, split);
}

/** The most that `giveShare` should be asked for, so that everybody else keeps something to eat. */
export function mostFor(split: Split, who: string, cooked: number, reserved = 0): number {
  const { [who]: own = 0, ...others } = partsOf(split);
  const kept = sum(Object.values(others).map((share) => Math.min(share, WHOLE / (cooked * STEPS_PER_SERVING))));
  return Math.max(own, Math.floor(WHOLE - reserved - kept));
}

/** Another person eats: one serving, or as much as everybody else if there is not enough. */
export function sitDown(split: Split, personId: string, cooked: number, reserved = 0): Split {
  const seated = { ...split, shares: { ...split.shares, [personId]: 0 } };
  return giveShare(seated, personId, fairShare(split, 1, cooked, reserved), reserved);
}

/** What the person would have eaten is left over. */
export function leaveTable(split: Split, personId: string): Split {
  const { [personId]: freed = 0, ...shares } = split.shares;
  return { ...split, shares, leftoverShare: split.leftoverShare + freed };
}

/** The first guests get servings, and every further one as much as those before. */
export function inviteGuests(split: Split, { from, to }: { from: number; to: number }, cooked: number, reserved = 0): Split {
  if (to === from) return split;
  if (from > 0) return giveShare(split, GUESTS, Math.round((split.guestShare * to) / from), reserved);
  return giveShare(split, GUESTS, fairShare(split, to, cooked, reserved), reserved);
}

/** Everybody keeps their portion as long as there is enough, and the rest is left over. */
export function cookInstead(split: Split, { from, to }: { from: number; to: number }, reserved = 0): Split {
  const parts = Object.entries(partsOf(split));
  const eaten = Math.min(Math.round((sum(parts.map(([, share]) => share)) * from) / to), WHOLE - reserved);
  const shares = spread(parts.map(([, share]) => share), eaten);
  return splitOf(Object.fromEntries(parts.map(([id], i) => [id, shares[i]!])), split);
}

/** Everybody gets as much again as of the dish itself, or less if it does not go that far. */
export function divideLeftover(shares: Record<string, number>, available: number): Record<string, number> {
  const people = Object.entries(shares);
  const parts = spread(people.map(([, share]) => share), Math.min(sum(people.map(([, share]) => share)), available));
  return Object.fromEntries(people.flatMap(([id], i) => (parts[i]! > 0 ? [[id, parts[i]!]] : [])));
}

export const servingsOf = (share: number, cooked: number): number => (share * cooked) / WHOLE;

/** The next quarter of a serving in this direction. */
export function stepPortion(share: number, cooked: number, direction: 1 | -1): number {
  const steps = servingsOf(share, cooked) * STEPS_PER_SERVING;
  // Shares are whole points, so a quarter can be stored as slightly more or less than one.
  const rounding = servingsOf(0.51, cooked) * STEPS_PER_SERVING;
  const next = direction > 0 ? Math.floor(steps + rounding) + 1 : Math.ceil(steps - rounding) - 1;
  return Math.round((Math.max(0, next) * WHOLE) / (cooked * STEPS_PER_SERVING));
}

/** For reading: quarters as they are, everything else to a tenth. What is there never becomes 0. */
export function roundPortion(servings: number): number {
  const quarter = Math.round(servings * STEPS_PER_SERVING) / STEPS_PER_SERVING;
  if (Math.abs(servings - quarter) < 0.01 && (quarter > 0 || servings === 0)) return quarter;
  return Math.max(0.1, Math.round(servings * 10) / 10);
}

/** What somebody new gets. Where nothing is left for them, everybody moves closer together. */
function fairShare(split: Split, newcomers: number, cooked: number, reserved: number): number {
  const eaters = Object.keys(split.shares).length;
  const free = Math.max(0, split.leftoverShare - reserved);
  const equal = Math.floor(((WHOLE - reserved) * newcomers) / (eaters + newcomers));
  return Math.min(Math.round((WHOLE * newcomers) / cooked), Math.max(free, equal));
}

const partsOf = ({ shares, guestShare }: Split): Record<string, number> => ({ ...shares, [GUESTS]: guestShare });

/** What nobody gets is left over. The people stay in the order they had. */
function splitOf({ [GUESTS]: guestShare = 0, ...parts }: Record<string, number>, { shares }: Split): Split {
  const inOrder = Object.fromEntries(Object.keys(shares).map((id) => [id, parts[id] ?? 0]));
  return { shares: inOrder, guestShare, leftoverShare: WHOLE - guestShare - sum(Object.values(inOrder)) };
}

/** Divides whole points like the given amounts. Points lost by rounding go to the largest fractions. */
function spread(amounts: number[], points: number): number[] {
  const total = sum(amounts);
  if (total === 0) return amounts;
  const parts = amounts.map((amount) => Math.floor((amount * points) / total));
  const rest = (i: number) => (amounts[i]! * points) % total;
  const favoured = [...amounts.keys()].sort((a, b) => rest(b) - rest(a)).slice(0, points - sum(parts));
  for (const i of favoured) parts[i]!++;
  return parts;
}

const sum = (numbers: number[]): number => numbers.reduce((total, n) => total + n, 0);
