import { expect, test } from "vitest";
import { dayOf, startOfNextDay, startOfNextMonth, weekdayOf } from "@/domain/dates";

test("weeks start on Monday, and days at midnight in Zurich", () => {
  expect(weekdayOf(new Date("2026-12-21T12:00:00Z"))).toBe(0);
  expect(weekdayOf(new Date("2026-12-27T22:59:59Z"))).toBe(6);
  expect(weekdayOf(new Date("2026-12-27T23:00:00Z"))).toBe(0);
});

test.each([
  ["2026-12-27T22:59:59Z", "2026-12-27"],
  ["2026-12-27T23:00:00Z", "2026-12-28"],
  ["2026-07-31T21:59:59Z", "2026-07-31"],
  ["2026-07-31T22:00:00Z", "2026-08-01"],
])("%s is on %s in Zurich", (instant, day) => {
  expect(dayOf(new Date(instant))).toBe(day);
});

test.each([
  ["in winter", "2026-12-26T12:00:00Z", "2026-12-26T23:00:00.000Z"],
  ["in summer", "2026-07-01T12:00:00Z", "2026-07-01T22:00:00.000Z"],
  ["right at its start", "2026-12-26T23:00:00Z", "2026-12-27T23:00:00.000Z"],
  ["before the clocks go forward", "2027-03-27T12:00:00Z", "2027-03-27T23:00:00.000Z"],
  ["when the clocks go forward", "2027-03-28T00:30:00Z", "2027-03-28T22:00:00.000Z"],
  ["when the clocks go back", "2026-10-25T00:30:00Z", "2026-10-25T23:00:00.000Z"],
  ["at the end of the year", "2026-12-31T12:00:00Z", "2026-12-31T23:00:00.000Z"],
])("the next day starts at midnight in Zurich, %s", (_name, now, start) => {
  expect(startOfNextDay(new Date(now)).toISOString()).toBe(start);
});

test.each([
  ["2026-12-26T12:00:00Z", "2026-12-31T23:00:00.000Z"],
  ["2026-12-31T22:59:59Z", "2026-12-31T23:00:00.000Z"],
  ["2026-12-31T23:00:00Z", "2027-01-31T23:00:00.000Z"],
  ["2027-03-31T12:00:00Z", "2027-03-31T22:00:00.000Z"],
])("after %s, the next month starts at %s", (now, start) => {
  expect(startOfNextMonth(new Date(now)).toISOString()).toBe(start);
});
