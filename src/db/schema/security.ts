import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { time } from "./columns";
import { household, person } from "./people";

/** See src/server/rate-limit.ts, and src/server/password-notice.ts for the one notice that is kept here. */
export const rateLimit = pgTable(
  "rate_limit",
  {
    key: text("key").primaryKey(),
    attempts: time("attempts").array().notNull(),
    expiresAt: time("expires_at").notNull(),
  },
  (table) => [index().on(table.expiresAt)],
);

export const SECURITY_EVENTS = [
  "household_set_up",
  "login",
  "login_failed",
  "second_factor_failed",
  "recovery_code_used",
  "confirmation_failed",
  "limit_reached",
  "refresh_reused",
  "device_changed",
  "device_ended",
  "other_devices_ended",
  "two_factor_enabled",
  "two_factor_moved",
  "two_factor_disabled",
  "two_factor_disabled_on_server",
  "recovery_codes_renewed",
  "password_changed",
  "password_reset",
  "invitation_created",
  "invitation_used",
  "invitation_revoked",
  "reset_link_created",
  "admin_added",
  "admin_removed",
  "login_removed",
  "person_removed",
] as const;

/** What happened around logins, without secrets. See src/server/security-events.ts. */
export const securityEvent = pgTable(
  "security_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type", { enum: SECURITY_EVENTS }).notNull(),
    /** Both are empty when nobody could be identified, for example after a login with an unknown email. */
    householdId: uuid("household_id").references(() => household.id, { onDelete: "cascade" }),
    /** Whose login it is about. The person stays when the login is removed. */
    personId: uuid("person_id").references(() => person.id, { onDelete: "set null" }),
    /** Who did it, if it was somebody else. */
    actorId: uuid("actor_id").references(() => person.id, { onDelete: "set null" }),
    address: text("address"),
    createdAt: time("created_at").notNull(),
  },
  (table) => [index().on(table.createdAt)],
);
