import { describe, expect, test } from "vitest";
import { coveredDays, daysOfRow, endNeedsDate, needsDate, openDays } from "@/app/(app)/einkauf/list-days";
import { rowsOf } from "@/app/(app)/einkauf/rows";
import { daysOf } from "@/domain/dates";
import type { ListMeal } from "@/server/shopping";
import { itemOf } from "./shopping-items";

const meal = (id: string, date: string): ListMeal => ({ id, title: id, date, slot: "abendessen" });
/** In the order of time, as the server sends them. */
const MEALS = [meal("suppe", "2027-01-14"), meal("müesli", "2027-01-16"), meal("ragout", "2027-01-16"), meal("wähe", "2027-01-17")];
const [THU, SAT, SUN] = ["2027-01-14", "2027-01-16", "2027-01-17"];

describe("the days of a row", () => {
  const daysFor = (...mealIds: string[]) => daysOfRow(rowsOf([itemOf("äpfel", { mealIds })])[0]!, MEALS);

  test("are those of its meals, each once and in order", () => {
    expect(daysFor("wähe", "ragout", "suppe", "müesli")).toEqual([THU, SAT, SUN]);
  });

  test("leave out a meal that was deleted", () => {
    expect(daysFor("gone", "wähe")).toEqual([SUN]);
  });

  test("are none for an own item, or for one that is only bought again", () => {
    expect(daysFor()).toEqual([]);
  });

  test("are those of all items that stand in it", () => {
    const [row] = rowsOf([itemOf("salz-1", { row: "salz", mealIds: ["wähe"] }), itemOf("salz-2", { row: "salz", mealIds: ["suppe"] })]);
    expect(daysOfRow(row!, MEALS)).toEqual([THU, SUN]);
  });
});

describe("the days with something still needed", () => {
  test("do not count what is settled, whether bought or still there", () => {
    const rows = rowsOf([
      itemOf("mehl", { mealIds: ["wähe"] }), itemOf("äpfel", { mealIds: ["müesli", "wähe"] }),
      itemOf("lauch", { mealIds: ["suppe"], state: "bought" }), itemOf("rahm", { mealIds: ["suppe"], state: "have" }),
      itemOf("kerzen", { origin: "manual" }),
    ]);
    expect(openDays(rows, MEALS)).toEqual([SAT, SUN]);
  });

  test("are none once everything is settled", () => {
    expect(openDays(rowsOf([itemOf("lauch", { mealIds: ["suppe"], state: "bought" })]), MEALS)).toEqual([]);
  });
});

describe("the date beside a day", () => {
  test("is needed from Thursday to the Friday of the next week, and not up to the Wednesday before", () => {
    expect(needsDate(daysOf("2027-01-14", "2027-01-22"))).toBe(true);
    expect(needsDate(daysOf("2027-01-14", "2027-01-20"))).toBe(false);
  });

  test("goes by the days that are left, and by those of meals that are over", () => {
    const isNeeded = (startDate: string, today: string, meals: ListMeal[] = []) => needsDate(coveredDays({ startDate, endDate: "2027-01-24" }, meals, today));
    expect(isNeeded("2027-01-18", "2027-01-16")).toBe(false);
    expect(isNeeded("2027-01-18", "2027-01-16", [meal("heute", "2027-01-16")])).toBe(true);
    expect(isNeeded("2027-01-14", "2027-01-16")).toBe(true);
    expect(isNeeded("2027-01-14", "2027-01-20")).toBe(false);
    expect(isNeeded("2027-01-14", "2027-01-20", [meal("vorbei", "2027-01-14")])).toBe(true);
    expect(isNeeded("2027-01-14", "2027-01-30")).toBe(false);
  });

  test("is not needed because the same day is named twice", () => {
    expect(needsDate([THU, SAT, THU])).toBe(false);
    expect(needsDate([])).toBe(false);
  });
});

test("the last day needs its date if the same day of the week comes before it, counted from today", () => {
  const SATURDAY = "2027-01-16";
  expect(endNeedsDate("2027-01-22", SATURDAY)).toBe(false);
  // The list can begin only on Monday, and tomorrow is a Sunday as well.
  expect(endNeedsDate("2027-01-24", SATURDAY)).toBe(true);
  expect(endNeedsDate(SATURDAY, SATURDAY)).toBe(false);
  // It is over, and nobody would think of a day that has been.
  expect(endNeedsDate("2027-01-15", SATURDAY)).toBe(true);
});
