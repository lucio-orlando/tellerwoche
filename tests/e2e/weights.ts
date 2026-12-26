import { addDays, todayInZurich } from "@/domain/dates";
import { db } from "./db";

/** Kilos, by how many days ago they were measured. */
export type Measured = Record<number, number>;

/** What this person has weighed, in place of whatever was there. */
export async function weighed(personId: string, measured: Measured) {
  await db`delete from weight where person_id = ${personId}`;
  const [owner] = await db`select household_id, id as person_id, user_id from person where id = ${personId}`;
  const rows = Object.entries(measured).map(([daysAgo, kilos]) => ({
    ...owner, day: addDays(todayInZurich(), -Number(daysAgo)), grams: Math.round(kilos * 1000),
  }));
  if (rows.length > 0) await db`insert into weight ${db(rows)}`;
}

/** In kilos, the newest first. */
export const storedOf = async (personId: string) =>
  (await db`select day::text as day, grams from weight where person_id = ${personId} order by day desc`).map(({ day, grams }) => [day, grams / 1000]);

/** Every day for so long, up and down as with a real person. */
export const everyDay = (count: number, from = 0): Measured =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => {
      const day = from + i;
      return [day, Math.round((72.4 + day * 0.006 + Math.sin(day * 2.1) * 0.6 + Math.sin(day / 17) * 0.7) * 10) / 10];
    }),
  );
