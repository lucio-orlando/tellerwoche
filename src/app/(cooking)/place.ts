/** Where somebody is while cooking: 0 for the ingredients, then the steps from 1 on, and "end" for dishing up. */
export type Place = number | "end";

export const MAX_SERVINGS = 999;

/** The recipe can gain and lose steps while somebody cooks. */
export const placeIn = (place: Place, steps: number): Place => (place === "end" ? place : Math.min(place, steps));

export function turned(place: Place, direction: 1 | -1, steps: number): Place {
  if (place === "end") return direction === 1 ? place : steps;
  return place + direction > steps ? "end" : Math.max(0, place + direction);
}

/** The address of a place. It only counts when the page is loaded again, as phones drop pages in the background. */
export function addressOf(place: Place, servings?: number): string {
  const query = new URLSearchParams();
  if (place !== 0) query.set("schritt", place === "end" ? "anrichten" : String(place));
  if (servings !== undefined) query.set("portionen", String(servings));
  return query.size > 0 ? `?${query}` : "";
}
