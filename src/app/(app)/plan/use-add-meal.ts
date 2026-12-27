import { useI18n } from "@/i18n/client";
import { fill } from "@/i18n/format";
import { SLOTS_BY_WEIGHT } from "./main-dish";
import { usePlanner } from "./planner";
import type { Day } from "./week-data";

/**
 * What a button needs that adds a meal to a day, at the most likely time, and its name. A day has one for a phone and
 * one for a column, of which only one can be seen, see `addButtonOf`.
 */
export function useAddMeal({ date, name, meals }: Day) {
  const { t } = useI18n();
  const { open } = usePlanner();
  const slot = SLOTS_BY_WEIGHT.find((slot) => !meals.some((meal) => meal.slot === slot)) ?? "snack";
  return {
    label: fill(t.week.add, { day: name }),
    button: { type: "button", "data-add": date, onClick: () => open({ date, slot }) },
  } as const;
}
