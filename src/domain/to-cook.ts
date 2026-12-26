import { keepServings, WHOLE } from "./portions";

// How much of a dish is cooked while people come and go. The sheet follows it when somebody is taken out of a
// meal there, and the server when somebody is removed from the household.

export type Pot = {
  /** Everybody at the table, guests included. */
  people: number;
  /** What is planned of it for another day, in servings. */
  planned: number;
  /** In servings. */
  cooked: number;
  isByHand: boolean;
};

/** A share of a dish of so many servings, in servings: the share if just one were cooked. */
export const plannedServings = (share: number, cooked: number): number => (share > 0 ? keepServings([share], cooked, 1)[0]! / WHOLE : 0);

/** One serving for everybody at the table and for what is planned for another day. */
const oneEach = ({ people, planned }: Pick<Pot, "people" | "planned">): number => Math.max(1, Math.ceil(people + planned));

/**
 * With less, the planned leftovers would not be there. By hand, everybody at the table can get less instead.
 * If the dish is cooked already, it can be less than that.
 */
export function leastToCook(pot: Pot): number {
  if (pot.planned === 0) return 1;
  return pot.isByHand ? Math.floor(pot.planned) + 1 : oneEach(pot);
}

/** If there was one serving for everybody, that stays so. Otherwise somebody has said how much is cooked. */
export function cookedFor(pot: Pot, next: Pick<Pot, "people" | "planned">): number {
  return pot.cooked === oneEach(pot) ? oneEach(next) : Math.max(pot.cooked, leastToCook({ ...pot, ...next }));
}
