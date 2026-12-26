import { sql } from "drizzle-orm";
import { bigint, check, date, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { person } from "./people";

/**
 * What AI has cost in a month, together with what running requests may cost at the most. It counts for the
 * whole installation, so it refers to no household and stays when one is deleted.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    /** YYYY-MM in Zurich */
    month: text("month").primaryKey(),
    /** Millionths of a US dollar */
    microUsd: bigint("micro_usd", { mode: "number" }).notNull(),
  },
  (table) => [check("ai_usage_not_negative", sql`${table.microUsd} >= 0`)],
);

/** How many times a person has asked the AI on a day. */
export const aiRequests = pgTable(
  "ai_requests",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.personId, table.day] })],
);
