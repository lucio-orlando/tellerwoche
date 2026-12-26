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
