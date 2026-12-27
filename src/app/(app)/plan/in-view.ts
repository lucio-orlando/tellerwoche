// The week draws some things twice, for a phone and for a wide screen, and closes days. Only the browser knows what is
// there to be seen, and can get the focus.

export const isShown = (element: Element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";

/** The button that adds a meal to this day, unless the day is closed. */
export const addButtonOf = (date: string) => [...document.querySelectorAll<HTMLElement>(`[data-add="${date}"]`)].find(isShown);
