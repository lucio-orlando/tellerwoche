// Days belong to the household's place, wherever the server or the phone is.
export const TIME_ZONE = "Europe/Zurich";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** 0 for Monday to 6 for Sunday. */
export function weekdayOf(date: Date): number {
  return WEEKDAYS.indexOf(date.toLocaleDateString("en", { weekday: "short", timeZone: TIME_ZONE }));
}
