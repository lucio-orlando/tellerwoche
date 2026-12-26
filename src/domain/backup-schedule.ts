import { TIME_ZONE } from "./dates";

const BACKUP_HOUR = 3;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** So many days without a backup are no longer one bad night. */
const MAX_DAYS = 2;

const wallClock = new Intl.DateTimeFormat("en", { hour: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE });

/**
 * The latest three o'clock at night that is not in the future. It looks at the clock on the wall
 * instead of counting 24 hours, because two days a year are shorter or longer. Three o'clock itself
 * exists exactly once on each of them: the clock jumps from 2 to 3, or from 3 back to 2.
 */
export function lastBackupTime(now: Date): Date {
  // The zone is whole hours away from UTC, so full hours are the same in both.
  let hour = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
  while (Number(wallClock.format(hour)) !== BACKUP_HOUR) hour = new Date(hour.getTime() - HOUR_MS);
  return hour;
}

/** Also true after nights in which the server was off, and if `last` was written while the clock was wrong. */
export function isBackupDue(last: Date | null, now: Date): boolean {
  return last === null || last < lastBackupTime(now) || last > now;
}

/** What can be read about the last good backup, by when it was started. "unknown" is not "none": nobody can tell. */
export type LastBackup = { state: "made"; at: Date } | { state: "none" } | { state: "unknown" };

export type BackupStatus = { state: "recent"; at: Date } | { state: "old"; at: Date; days: number } | { state: "none" } | { state: "unknown" };

/** What to tell administrators. A time in the future says nothing, as the clock was wrong then, or is now. */
export function backupStatus(last: LastBackup, now: Date): BackupStatus {
  if (last.state !== "made") return last;
  const age = now.getTime() - last.at.getTime();
  if (age < 0) return { state: "unknown" };
  return age > MAX_DAYS * DAY_MS ? { state: "old", at: last.at, days: Math.floor(age / DAY_MS) } : { state: "recent", at: last.at };
}
