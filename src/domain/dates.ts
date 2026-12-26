// Days belong to the household's place, wherever the server or the phone is.
export const TIME_ZONE = "Europe/Zurich";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** 0 for Monday to 6 for Sunday. */
export function weekdayOf(date: Date): number {
  return WEEKDAYS.indexOf(date.toLocaleDateString("en", { weekday: "short", timeZone: TIME_ZONE }));
}

/** The day in the form YYYY-MM-DD, which Swedish uses. */
export const dayOf = (date: Date): string => date.toLocaleDateString("sv", { timeZone: TIME_ZONE });

export function startOfNextDay(now: Date): Date {
  const [year, month, day] = partsOf(now);
  return startOfDay(Date.UTC(year, month - 1, day + 1));
}

export function startOfNextMonth(now: Date): Date {
  const [year, month] = partsOf(now);
  return startOfDay(Date.UTC(year, month, 1));
}

const partsOf = (date: Date) => dayOf(date).split("-").map(Number) as [number, number, number];

/**
 * Midnight in Zurich, for a day given as its midnight in UTC. That is one or two hours later in Zurich,
 * and the clocks never change in between.
 */
function startOfDay(utcMidnight: number): Date {
  const hours = new Date(utcMidnight).toLocaleString("en", { hour: "2-digit", hourCycle: "h23", timeZone: TIME_ZONE });
  return new Date(utcMidnight - Number(hours) * 3_600_000);
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// Swedish writes dates as YYYY-MM-DD.
const ZURICH_DAY = new Intl.DateTimeFormat("sv", { dateStyle: "short", timeZone: TIME_ZONE });
const ZURICH_TIME = new Intl.DateTimeFormat("sv", { timeStyle: "short", timeZone: TIME_ZONE });

/**
 * When a meal is usually over. Its ingredients are deducted as of then, so that somebody who checks the
 * stock late in the evening has already seen that they are gone.
 */
export const MEAL_ENDS = {
  fruehstueck: "10:00",
  mittagessen: "14:00",
  snack: "17:00",
  abendessen: "21:00",
} as const;

// Days are written "YYYY-MM-DD", so they can be compared as text. The functions below calculate in UTC,
// where every day has 24 hours, and throw a RangeError for a day that does not exist.

/** The day it is in the household's place. */
export function todayInZurich(now: Date = new Date()): string {
  return ZURICH_DAY.format(now);
}

/**
 * The moment at which clocks in Zurich show a time, written "HH:MM". Where they show it twice in autumn, it
 * is the first; the hour that is skipped in spring counts on, so that 02:30 is 03:30.
 */
export function timeInZurich(date: string, time: string): Date {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new RangeError("Not a time in the form HH:MM");
  const asUtc = startOf(date) + Date.parse(`1970-01-01T${time}Z`);
  const inSummer = new Date(asUtc - 2 * HOUR_MS);
  return ZURICH_TIME.format(inSummer) === time ? inSummer : new Date(asUtc - HOUR_MS);
}

/** The first day of the week that a day belongs to. */
export function mondayOf(date: string): string {
  const daysSinceMonday = (new Date(startOf(date)).getUTCDay() + 6) % 7;
  return addDays(date, -daysSinceMonday);
}

/** `days` is a whole number and may be negative. */
export function addDays(date: string, days: number): string {
  if (!Number.isInteger(days)) throw new RangeError(`${days} is no whole number of days`);
  return dayAt(startOf(date) + days * DAY_MS);
}

/** Every day from the first to the last, both included. Empty if the last is before the first. */
export function daysOf(first: string, last: string): string[] {
  const start = startOf(first);
  const count = Math.max(0, (startOf(last) - start) / DAY_MS + 1);
  return Array.from({ length: count }, (_, i) => dayAt(start + i * DAY_MS));
}

function startOf(date: string): number {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T00:00:00Z`) : Number.NaN;
  // Date.parse may read 30 February as 2 March.
  if (Number.isNaN(time) || dayAt(time) !== date) throw new RangeError("Not a day in the form YYYY-MM-DD");
  return time;
}

function dayAt(time: number): string {
  const [day] = new Date(time).toISOString().split("T");
  if (day.length !== 10) throw new RangeError("Years have four digits");
  return day;
}
