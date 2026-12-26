import { expect, test } from "vitest";
import { backupStatus, isBackupDue, lastBackupTime } from "@/domain/backup-schedule";

test.each([
  ["in winter", "2026-12-26T01:59:59Z", "2026-12-25T02:00:00Z"],
  ["at three o'clock sharp", "2026-12-26T02:00:00Z", "2026-12-26T02:00:00Z"],
  ["in summer", "2027-07-01T12:34:56Z", "2027-07-01T01:00:00Z"],
  // On 28 March 2027 the clock jumps from 2 to 3.
  ["before the clocks go forward", "2027-03-28T00:59:59Z", "2027-03-27T02:00:00Z"],
  ["when the clocks go forward", "2027-03-28T01:00:00Z", "2027-03-28T01:00:00Z"],
  // On 31 October 2027 the hour from 2 to 3 happens twice.
  ["in the first hour after two", "2027-10-31T00:30:00Z", "2027-10-30T01:00:00Z"],
  ["in the second hour after two", "2027-10-31T01:59:59Z", "2027-10-30T01:00:00Z"],
  ["when the clocks went back", "2027-10-31T02:00:00Z", "2027-10-31T02:00:00Z"],
])("the last backup time %s", (_name, now, expected) => {
  expect(lastBackupTime(new Date(now))).toEqual(new Date(expected));
});

test.each([
  ["there is none yet", null, true],
  ["the last one is from the night before", "2026-12-25T02:00:05Z", true],
  ["the last one was made during the evening", "2026-12-25T21:00:00Z", true],
  ["this night's is done", "2026-12-26T02:00:05Z", false],
  ["the clock was wrong and the last one is from the future", "2030-01-01T00:00:00Z", true],
])("whether a backup is due if %s", (_name, last, due) => {
  expect(isBackupDue(last === null ? null : new Date(last), new Date("2026-12-26T09:00:00Z"))).toBe(due);
});

test("a year has one backup per day", () => {
  const start = Date.parse("2027-01-01T12:00:00Z");
  const times = new Set<number>();
  for (let hour = 0; hour < 365 * 24; hour++) {
    times.add(lastBackupTime(new Date(start + hour * 60 * 60 * 1000)).getTime());
  }
  expect(times.size).toBe(366); // The first one is from before the start.
});

test.each([
  ["made last night", "2026-12-26T02:00:05Z", { state: "recent" }],
  ["made the night before", "2026-12-25T02:00:05Z", { state: "recent" }],
  ["made just within two days", "2026-12-24T09:00:00Z", { state: "recent" }],
  ["older than two days", "2026-12-24T08:59:59Z", { state: "old", days: 2 }],
  ["made ten days ago", "2026-12-16T02:00:05Z", { state: "old", days: 10 }],
])("a backup %s", (_name, at, expected) => {
  const made = new Date(at);
  expect(backupStatus({ state: "made", at: made }, new Date("2026-12-26T09:00:00Z"))).toEqual({ ...expected, at: made });
});

test("what is not known about backups never looks like a good one", () => {
  const now = new Date("2026-12-26T09:00:00Z");
  expect(backupStatus({ state: "none" }, now)).toEqual({ state: "none" });
  expect(backupStatus({ state: "unknown" }, now)).toEqual({ state: "unknown" });
  // The clock was wrong then, or is now.
  expect(backupStatus({ state: "made", at: new Date("2026-12-26T09:00:01Z") }, now)).toEqual({ state: "unknown" });
});
