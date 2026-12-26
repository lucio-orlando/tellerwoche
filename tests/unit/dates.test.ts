import { describe, expect, test } from "vitest";
import {
  addDays, daysOf, isStillToday, MEAL_ENDS, mondayOf, startOfNextDay, startOfNextMonth, timeInZurich, todayInZurich, weekdayOf, weekNumberOf,
} from "@/domain/dates";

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
  expect(todayInZurich(new Date(instant))).toBe(day);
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

describe("todayInZurich", () => {
  test.each([
    ["in winter", "2027-01-14T22:59:59.999Z", "2027-01-14", "2027-01-14T23:00:00Z", "2027-01-15"],
    ["in summer", "2027-07-14T21:59:59.999Z", "2027-07-14", "2027-07-14T22:00:00Z", "2027-07-15"],
    ["at the end of the year", "2026-12-31T22:59:59.999Z", "2026-12-31", "2026-12-31T23:00:00Z", "2027-01-01"],
    ["before the clocks go forward", "2027-03-27T22:59:59.999Z", "2027-03-27", "2027-03-27T23:00:00Z", "2027-03-28"],
    ["after the clocks went forward", "2027-03-28T21:59:59.999Z", "2027-03-28", "2027-03-28T22:00:00Z", "2027-03-29"],
    ["before the clocks go back", "2027-10-30T21:59:59.999Z", "2027-10-30", "2027-10-30T22:00:00Z", "2027-10-31"],
    ["after the clocks went back", "2027-10-31T22:59:59.999Z", "2027-10-31", "2027-10-31T23:00:00Z", "2027-11-01"],
  ])("changes at midnight %s", (_, before, dayBefore, midnight, dayAfter) => {
    expect(todayInZurich(new Date(before))).toBe(dayBefore);
    expect(todayInZurich(new Date(midnight))).toBe(dayAfter);
  });

  test("refuses a time that is none", () => {
    expect(() => todayInZurich(new Date("never"))).toThrow(RangeError);
  });
});

describe("timeInZurich", () => {
  test.each([
    ["winter", "2027-01-14", ["09:00", "13:00", "16:00", "20:00"]],
    ["summer", "2027-07-14", ["08:00", "12:00", "15:00", "19:00"]],
    ["the last day of winter time", "2027-03-27", ["09:00", "13:00", "16:00", "20:00"]],
    ["the day the clocks go forward", "2027-03-28", ["08:00", "12:00", "15:00", "19:00"]],
    ["the last day of summer time", "2027-10-30", ["08:00", "12:00", "15:00", "19:00"]],
    ["the day the clocks go back", "2027-10-31", ["09:00", "13:00", "16:00", "20:00"]],
  ])("knows when meals end in %s", (_, date, inUtc) => {
    const { fruehstueck, mittagessen, snack, abendessen } = MEAL_ENDS;
    const ends = [fruehstueck, mittagessen, snack, abendessen].map((time) => timeInZurich(date, time));
    expect(ends).toEqual(inUtc.map((time) => new Date(`${date}T${time}:00Z`)));
  });

  test("starts and ends the day in Zurich", () => {
    expect(timeInZurich("2027-01-01", "00:00")).toEqual(new Date("2026-12-31T23:00:00Z"));
    expect(timeInZurich("2027-07-14", "00:00")).toEqual(new Date("2027-07-13T22:00:00Z"));
    expect(timeInZurich("2027-12-31", "23:59")).toEqual(new Date("2027-12-31T22:59:00Z"));
  });

  test("moves a time that is skipped an hour on, and takes the first of two", () => {
    expect(timeInZurich("2027-03-28", "01:59")).toEqual(new Date("2027-03-28T00:59:00Z"));
    expect(timeInZurich("2027-03-28", "02:30")).toEqual(new Date("2027-03-28T01:30:00Z"));
    expect(timeInZurich("2027-03-28", "03:00")).toEqual(new Date("2027-03-28T01:00:00Z"));
    expect(timeInZurich("2027-10-31", "02:30")).toEqual(new Date("2027-10-31T00:30:00Z"));
    expect(timeInZurich("2027-10-31", "03:00")).toEqual(new Date("2027-10-31T02:00:00Z"));
  });

  test.each([
    ["2027-02-29", "10:00"],
    ["2027-01-01", "24:00"],
    ["2027-01-01", "9:00"],
    ["2027-01-01", "10:60"],
    ["2027-01-01", ""],
  ])("refuses %j at %j", (date, time) => {
    expect(() => timeInZurich(date, time)).toThrow(RangeError);
  });
});

describe("mondayOf", () => {
  test("is the same for all seven days, also in week 53 and across the end of the year", () => {
    const week = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
    expect(week.map(mondayOf)).toEqual(week.map(() => "2026-12-28"));
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(mondayOf("2027-01-04")).toBe("2027-01-04");
  });

  test("holds in the weeks in which the clocks change", () => {
    expect(mondayOf("2027-03-28")).toBe("2027-03-22");
    expect(mondayOf("2027-03-29")).toBe("2027-03-29");
    expect(mondayOf("2027-10-31")).toBe("2027-10-25");
    expect(mondayOf("2027-11-01")).toBe("2027-11-01");
  });
});

describe("addDays", () => {
  test.each([
    ["2027-03-27", 1, "2027-03-28"],
    ["2027-03-28", 1, "2027-03-29"],
    ["2027-10-30", 1, "2027-10-31"],
    ["2027-10-31", 1, "2027-11-01"],
    ["2027-11-01", -1, "2027-10-31"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2027-01-01", -1, "2026-12-31"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2027-02-28", 1, "2027-03-01"],
    ["2027-01-01", 365, "2028-01-01"],
    ["2027-01-01", 0, "2027-01-01"],
  ])("%s and %i days is %s", (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });

  test("refuses parts of days and years that need five digits", () => {
    expect(() => addDays("2027-01-01", 0.5)).toThrow(RangeError);
    expect(() => addDays("9999-12-31", 1)).toThrow(RangeError);
  });
});

describe("daysOf", () => {
  test("lists every day once, the first and the last included", () => {
    expect(daysOf("2027-03-27", "2027-03-30")).toEqual(["2027-03-27", "2027-03-28", "2027-03-29", "2027-03-30"]);
    expect(daysOf("2027-10-30", "2027-11-01")).toEqual(["2027-10-30", "2027-10-31", "2027-11-01"]);
    expect(daysOf("2027-01-01", "2027-01-01")).toEqual(["2027-01-01"]);
    expect(new Set(daysOf("2028-01-01", "2028-12-31")).size).toBe(366);
  });

  test("is empty if the end is before the start", () => {
    expect(daysOf("2027-01-02", "2027-01-01")).toEqual([]);
  });
});

test.each([
  "2027-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "2027-01-00", "2027-1-1", "27-01-01",
  "2027-01-01T00:00", " 2027-01-01", "2027-01-01\n", "",
])("refuses %j, which is no day", (date) => {
  expect(() => mondayOf(date)).toThrow(RangeError);
  expect(() => addDays(date, 1)).toThrow(RangeError);
  expect(() => daysOf(date, "2027-01-01")).toThrow(RangeError);
  expect(() => daysOf("2027-01-01", date)).toThrow(RangeError);
});

test.each([
  ["2026-12-28", 53],
  ["2027-01-04", 1],
  ["2025-12-29", 1],
  ["2026-06-15", 25],
  ["2020-12-28", 53],
])("the week from %s has the number %i, as calendars here count", (monday, number) => {
  expect(weekNumberOf(monday)).toBe(number);
});

test("until four at night, the day before is still today", () => {
  const at = (time: string) => ["2026-10-24", "2026-10-25", "2026-10-26"].filter((day) => isStillToday(day, new Date(time)));
  expect(at("2026-10-24T23:59:00+02:00")).toEqual(["2026-10-24"]);
  // The clocks change during this night, which makes it an hour longer.
  expect(at("2026-10-25T03:59:00+01:00")).toEqual(["2026-10-24", "2026-10-25"]);
  expect(at("2026-10-25T04:00:00+01:00")).toEqual(["2026-10-25"]);
});
