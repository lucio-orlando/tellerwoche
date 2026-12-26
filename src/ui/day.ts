import { dateOf, weekdayOf } from "@/domain/dates";

type DayProps = { "data-day": number; "data-today"?: true };

/** Gives an element, and all that is in it, the colours of a day, see globals.css. Today is bright in the dark too. */
export const dayProps = (date: string, today?: string): DayProps => ({
  "data-day": weekdayOf(dateOf(date)),
  ...(date === today && { "data-today": true }),
});
