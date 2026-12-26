import { sql } from "drizzle-orm";
import { check, date, integer, pgTable, primaryKey, uuid } from "drizzle-orm/pg-core";
import { MAX_WEIGHT, MIN_WEIGHT } from "../../domain/weight";
import { user } from "./auth";
import { household, person } from "./people";

/**
 * What people have weighed, one row per person and day. Nobody but they may ever see it, so only
 * src/server/weights.ts reads it.
 *
 * A row belongs to the login as well as to the person. So it is gone in the moment in which either is, whatever
 * deletes them, and there can be none for somebody without a login.
 */
export const weight = pgTable(
  "weight",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** YYYY-MM-DD in Zurich */
    day: date("day").notNull(),
    grams: integer("grams").notNull(),
  },
  (table) => [
    primaryKey({ name: "weight_pk", columns: [table.personId, table.day] }),
    check("weight_grams", sql`${table.grams} between ${sql.raw(String(MIN_WEIGHT))} and ${sql.raw(String(MAX_WEIGHT))}`),
  ],
);
