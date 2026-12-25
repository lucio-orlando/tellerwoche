import { expect, test } from "vitest";
import { weekdayOf } from "@/domain/dates";

test("weeks start on Monday, and days at midnight in Zurich", () => {
  expect(weekdayOf(new Date("2026-12-21T12:00:00Z"))).toBe(0);
  expect(weekdayOf(new Date("2026-12-27T22:59:59Z"))).toBe(6);
  expect(weekdayOf(new Date("2026-12-27T23:00:00Z"))).toBe(0);
});
