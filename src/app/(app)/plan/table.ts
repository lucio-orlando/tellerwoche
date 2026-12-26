import {
  cookInstead, giveShare, inviteGuests, leaveTable, mostFor, sitDown, type Split, stepPortion,
} from "@/domain/dividing";
import { keepLeftovers, withLeftoverShare } from "@/domain/meal";
import { keepServings, suggestShares, WHOLE } from "@/domain/portions";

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
  /** Planned as leftovers already: this share of a dish of so many servings. They stay as many servings. */
  planned?: { share: number; cooked: number };
  /** What the server has divided for this table. */
  stored?: { eaters: string[]; guests: number; cooked: number; split: Split };
  /** So many servings are cooked already. Whoever eats, that is a fact. */
  inPot?: number;
  /** It was on a past day, so nobody can change any more who ate how much of it relative to the others. */
  isEaten?: boolean;
};

export const newTable = (eaters: string[]): Table => ({ eaters, guests: 0, cooked: Math.max(1, eaters.length), byHand: null });

/**
 * How the app divides the dish. Null if that depends on a hidden goal: only the server knows it, and a guess
 * would look like a fact.
 */
export function automaticSplit(table: Table, goals: KcalGoals): Split | null {
  const { eaters, guests, cooked, stored, isEaten } = table;
  const keep = (split: Split) => keepLeftovers(split, reservedOf(table));
  if (stored && isSameCompany(table, stored)) {
    if (stored.cooked === cooked) return stored.split;
    if (isEaten && stored.split.leftoverShare < WHOLE) return keep(withLeftoverShare(stored.split, equalSplit(table).leftoverShare));
  }
  if (eaters.some((id) => goals[id] === undefined)) return null;
  return keep(suggestShares({ eaters: eaters.map((personId) => ({ personId, kcalGoal: goals[personId]! })), guests, servingsToCook: cooked }));
}

/** What is left over of it does not depend on goals. */
const equalSplit = ({ eaters, guests, cooked }: Table): Split =>
  suggestShares({ eaters: eaters.map((personId) => ({ personId, kcalGoal: null })), guests, servingsToCook: cooked });

/** What is planned as leftovers, in servings: its share if just one were cooked. */
export const plannedServings = ({ planned }: Pick<Table, "planned">): number =>
  planned ? keepServings([planned.share], planned.cooked, 1)[0]! / WHOLE : 0;

/** The part of the dish that nobody at the table gets, exactly as the server will reckon it. */
export function reservedOf({ planned, cooked: now }: Table, cooked = now): number {
  if (!planned) return 0;
  return cooked === planned.cooked ? planned.share : keepServings([planned.share], planned.cooked, cooked)[0]!;
}

/** One serving for everybody at the table and for what is planned as leftovers. */
const oneEach = ({ eaters, guests, planned }: Pick<Table, "eaters" | "guests" | "planned">) =>
  Math.max(1, Math.ceil(eaters.length + guests + plannedServings({ planned })));

/**
 * With less, the planned leftovers would not be there. By hand, everybody at the table can get less instead.
 * If the dish is cooked already, it can be less than that.
 */
export function leastToCook(table: Table): number {
  if (!table.planned) return 1;
  return table.byHand ? Math.floor(plannedServings(table)) + 1 : oneEach(table);
}

const isSameCompany = (now: Table, { eaters, guests }: NonNullable<Table["stored"]>) =>
  now.guests === guests && now.eaters.length === eaters.length && eaters.every((id) => now.eaters.includes(id));

export const splitOf = (table: Table, goals: KcalGoals): Split | null => table.byHand ?? automaticSplit(table, goals);

/** What is left over does not depend on goals, so it is always known. */
export function leftoverOf(table: Table, goals: KcalGoals): number {
  const split = splitOf(table, goals);
  if (split) return split.leftoverShare;
  return Math.max(reservedOf(table), equalSplit(table).leftoverShare);
}

/** Somebody eats, or does not eat after all. */
export function toggleEater(table: Table, personId: string): Table {
  const isLeaving = table.eaters.includes(personId);
  const eaters = isLeaving ? table.eaters.filter((id) => id !== personId) : [...table.eaters, personId];
  return seat(table, { eaters, guests: table.guests }, (split, cooked, reserved) =>
    isLeaving ? leaveTable(split, personId) : sitDown(split, personId, cooked, reserved),
  );
}

export function invite(table: Table, guests: number): Table {
  return seat(table, { eaters: table.eaters, guests }, (split, cooked, reserved) =>
    inviteGuests(split, { from: table.guests, to: guests }, cooked, reserved),
  );
}

function seat(
  table: Table,
  next: Pick<Table, "eaters" | "guests">,
  divide: (split: Split, cooked: number, reserved: number) => Split,
): Table {
  const cooked = cookedFor(table, next);
  if (!table.byHand) return { ...table, ...next, cooked };
  // More is cooked before somebody joins, and less after they have left.
  const isGrowing = cooked > table.cooked;
  const resize = (split: Split) => cookInstead(split, { from: table.cooked, to: cooked }, reservedOf(table, cooked));
  const change = (split: Split, amount: number) => divide(split, amount, reservedOf(table, amount));
  const byHand = isGrowing ? change(resize(table.byHand), cooked) : resize(change(table.byHand, table.cooked));
  return { ...table, ...next, cooked, byHand };
}

/** If there was one serving for everybody, that stays so. Otherwise somebody has said how much is cooked. */
function cookedFor(table: Table, next: Pick<Table, "eaters" | "guests">): number {
  if (table.cooked === table.inPot) return table.cooked;
  const needed = oneEach({ ...table, ...next });
  if (table.inPot === undefined && table.cooked === oneEach(table)) return needed;
  return Math.max(table.cooked, leastToCook({ ...table, ...next }));
}

export function cook(table: Table, cooked: number): Table {
  const byHand = table.byHand && cookInstead(table.byHand, { from: table.cooked, to: cooked }, reservedOf(table, cooked));
  return { ...table, cooked, byHand };
}

/** By hand from here on, starting with what stands there. */
export function movePortion(table: Table, personId: string, direction: 1 | -1, goals: KcalGoals): Table {
  const split = splitOf(table, goals);
  const reserved = reservedOf(table);
  const share = split && nextPortion(split, personId, table.cooked, direction, reserved);
  return share === null ? table : { ...table, byHand: giveShare(split!, personId, share, reserved) };
}

/** A quarter of a serving more or less, or whatever is there. Null if that is not possible. */
export function nextPortion(split: Split, personId: string, cooked: number, direction: 1 | -1, reserved = 0): number | null {
  const share = split.shares[personId] ?? 0;
  const next = Math.min(stepPortion(share, cooked, direction), Math.max(share, mostFor(split, personId, cooked, reserved)));
  return next > 0 && next !== share ? next : null;
}

/** Whether a quarter more for this person is a little less for the others, as not enough is left over. */
export function takesFromOthers(split: Split, personId: string, cooked: number, reserved = 0): boolean {
  const next = nextPortion(split, personId, cooked, 1, reserved);
  return next !== null && next - split.shares[personId]! > split.leftoverShare - reserved;
}

/** Where the app cannot show its own split, dividing by hand starts with the same for everybody. */
export function divideByHand(table: Table): Table {
  return { ...table, byHand: keepLeftovers(equalSplit(table), reservedOf(table)) };
}

/** The app gives everybody at the table their serving, so there may have to be more. */
export function divideAutomatically(table: Table): Table {
  const automatic = { ...table, byHand: null };
  return { ...automatic, cooked: cookedFor(automatic, automatic) };
}
