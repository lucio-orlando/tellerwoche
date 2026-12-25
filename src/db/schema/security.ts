import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";
import { household } from "./people";

const time = (name: string) => timestamp(name, { withTimezone: true });

/** See src/server/rate-limit.ts. */
export const rateLimit = pgTable(
  "rate_limit",
  {
    key: text("key").primaryKey(),
    attempts: time("attempts").array().notNull(),
    expiresAt: time("expires_at").notNull(),
  },
  (table) => [index().on(table.expiresAt)],
);

/** What happened around logins, without secrets. See src/server/security-events.ts. */
export const securityEvent = pgTable(
  "security_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type").notNull(),
    /** Both are empty when nobody could be identified, for example after a login with an unknown email. */
    householdId: uuid("household_id").references(() => household.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => user.id, { onDelete: "set null" }),
    address: text("address"),
    createdAt: time("created_at").notNull(),
  },
  (table) => [index().on(table.createdAt)],
);
