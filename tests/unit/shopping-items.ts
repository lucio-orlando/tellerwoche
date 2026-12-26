import type { ListItem, ListView } from "@/server/shopping";

/** An open item of the plan, 200 g of a food called like its ID. */
export const itemOf = (id: string, more: Partial<ListItem> = {}): ListItem => ({
  id, row: id, foodId: `food of ${id}`, text: id, grams: 200, plannedGrams: null, section: "vorrat", state: "needed", origin: "plan", mealIds: [], portions: [],
  atHome: null, isExtra: false, settled: null, isCorrected: false, ...more,
});

export const listOf = (items: ListItem[], more: Partial<ListView> = {}): ListView => ({
  id: "list", startDate: "2026-12-30", endDate: "2027-01-03", isClosed: false, hasEnded: false, latestEnd: "2027-01-03", uncovered: [], meals: [], items, ...more,
});
