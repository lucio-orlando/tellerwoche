import {
  cookInstead, giveShare, inviteGuests, leaveTable, mostFor, sitDown, type Split, stepPortion,
} from "@/domain/dividing";
import { suggestShares, WHOLE } from "@/domain/portions";

// Who eats a dish and how much, while somebody is changing it. Every function returns a new table.

/** The calorie goals by person. Null is no goal, and undefined one that is hidden from the viewer. */
export type KcalGoals = Record<string, number | null | undefined>;

export type Table = {
  eaters: string[];
  guests: number;
  /** In servings. */
  cooked: number;
  /** As long as nobody divides by hand, the app does it by goals. */
  byHand: Split | null;
  /** Planned as leftovers already, so nobody at the table gets it. */
  reserved?: number;
  /** What the server has divided for this table. */
  stored?: { eaters: string[]; guests: number; cooked: number; split: Split };
};

export const newTable = (eaters: string[]): Table => ({ eaters, guests: 0, cooked: Math.max(1, eaters.length), byHand: null });

/**
 * How the app divides the dish. Null if that depends on a hidden goal: only the server knows it, and a guess
 * would look like a fact.
 */
export function automaticSplit(table: Table, goals: KcalGoals): Split | null {
  const { eaters, guests, cooked, stored } = table;
  if (stored && isSameTable(table, stored)) return stored.split;
  if (eaters.some((id) => goals[id] === undefined)) return null;
  return suggestShares({ eaters: eaters.map((personId) => ({ personId, kcalGoal: goals[personId]! })), guests, servingsToCook: cooked });
}

const isSameTable = (now: Table, { eaters, guests, cooked }: NonNullable<Table["stored"]>) =>
  now.guests === guests && now.cooked === cooked && now.eaters.length === eaters.length && eaters.every((id) => now.eaters.includes(id));

export const splitOf = (table: Table, goals: KcalGoals): Split | null => table.byHand ?? automaticSplit(table, goals);

/** What is left over does not depend on goals, so it is always known. */
export function leftoverOf(table: Table, goals: KcalGoals): number {
  const split = splitOf(table, goals);
  if (split) return split.leftoverShare;
  const people = table.eaters.length + table.guests;
  return Math.max(0, Math.round(WHOLE - (people * WHOLE) / table.cooked));
}

/** Somebody eats, or does not eat after all. */
export function toggleEater(table: Table, personId: string): Table {
  const isLeaving = table.eaters.includes(personId);
  const eaters = isLeaving ? table.eaters.filter((id) => id !== personId) : [...table.eaters, personId];
  return seat(table, { eaters, guests: table.guests }, (split, cooked) =>
    isLeaving ? leaveTable(split, personId) : sitDown(split, personId, cooked, table.reserved),
  );
}

export function invite(table: Table, guests: number): Table {
  return seat(table, { eaters: table.eaters, guests }, (split, cooked) =>
    inviteGuests(split, { from: table.guests, to: guests }, cooked, table.reserved),
  );
}

/** If there was one serving for everybody, that stays so. Otherwise somebody has chosen how much to cook. */
function seat(
  table: Table,
  next: { eaters: string[]; guests: number },
  divide: (split: Split, cooked: number) => Split,
): Table {
  const isOneEach = table.cooked === Math.max(1, table.eaters.length + table.guests);
  const cooked = isOneEach ? Math.max(1, next.eaters.length + next.guests) : table.cooked;
  if (!table.byHand) return { ...table, ...next, cooked };
  // More is cooked before somebody joins, and less after they have left.
  const isGrowing = cooked > table.cooked;
  const resize = (split: Split) => cookInstead(split, { from: table.cooked, to: cooked }, table.reserved);
  const byHand = isGrowing ? divide(resize(table.byHand), cooked) : resize(divide(table.byHand, table.cooked));
  return { ...table, ...next, cooked, byHand };
}

export function cook(table: Table, cooked: number): Table {
  const byHand = table.byHand && cookInstead(table.byHand, { from: table.cooked, to: cooked }, table.reserved);
  return { ...table, cooked, byHand };
}

/** By hand from here on, starting with what stands there. */
export function movePortion(table: Table, personId: string, direction: 1 | -1, goals: KcalGoals): Table {
  const split = splitOf(table, goals);
  const share = split && nextPortion(split, personId, table.cooked, direction, table.reserved);
  return share === null ? table : { ...table, byHand: giveShare(split!, personId, share, table.reserved) };
}

/** A quarter of a serving more or less, or whatever is there. Null if that is not possible. */
export function nextPortion(split: Split, personId: string, cooked: number, direction: 1 | -1, reserved = 0): number | null {
  const share = split.shares[personId] ?? 0;
  const next = Math.min(stepPortion(share, cooked, direction), Math.max(share, mostFor(split, personId, cooked, reserved)));
  return next > 0 && next !== share ? next : null;
}

/** Where the app cannot show its own split, dividing by hand starts with the same for everybody. */
export function divideByHand(table: Table): Table {
  const equal = suggestShares({
    eaters: table.eaters.map((personId) => ({ personId, kcalGoal: null })), guests: table.guests, servingsToCook: table.cooked,
  });
  return { ...table, byHand: equal };
}
