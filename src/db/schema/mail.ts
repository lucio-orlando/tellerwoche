import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { time } from "./columns";

export const MAIL_KINDS = [
  "login",
  "login_unfinished",
  "password_known",
  "recovery_code_used",
  "refresh_reused",
  "device_changed",
  "password_changed",
  "password_reset",
  "reset_link_created",
  "two_factor_enabled",
  "two_factor_moved",
  "two_factor_disabled",
  "recovery_codes_renewed",
  "invitation_used",
  "admin_added",
  "backup_missing",
] as const;

/** Mails that wait to be sent, those sent in the last two days, and what got lost last. See src/server/mail. */
export const mail = pgTable(
  "mail",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /**
     * To whom. Not a reference on purpose: that would lock the logins of others at the end of a change, against the
     * order in src/server/locks.ts. A mail to a login that is gone is dropped.
     */
    userId: uuid("user_id").notNull(),
    kind: text("kind", { enum: MAIL_KINDS }).notNull(),
    device: text("device"),
    /** When it happened. */
    createdAt: time("created_at").notNull(),
    /** When it is sent, or tried again. Never again if there is none. */
    dueAt: time("due_at"),
    failures: integer("failures").notNull().default(0),
    sentAt: time("sent_at"),
  },
  (table) => [index().on(table.dueAt)],
);
