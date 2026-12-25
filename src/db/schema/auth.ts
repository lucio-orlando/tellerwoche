import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const time = (name: string) => timestamp(name, { withTimezone: true });

/** A login. Names and roles belong to the person, see people.ts. */
export const user = pgTable("user", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** In lower case. */
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  /** Encrypted. Without `totpEnabledAt`, it still waits for its first code. */
  totpSecret: text("totp_secret"),
  totpEnabledAt: time("totp_enabled_at"),
  /** The 30-second step of the last accepted code, so that no code works twice. */
  totpLastStep: integer("totp_last_step"),
  /** Keyed hashes of the unused codes. */
  recoveryCodes: text("recovery_codes").array().notNull().default(sql`'{}'`),
  createdAt: time("created_at").notNull().defaultNow(),
});

const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

/** One signed-in device. Deleting the row ends the session at once. */
export const session = pgTable(
  "session",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: userId(),
    verifierHash: text("verifier_hash").notNull(),
    previousVerifierHash: text("previous_verifier_hash"),
    /** When the refresh token was last replaced, which is also when the device was last seen. */
    rotatedAt: time("rotated_at").notNull(),
    /** When the password, and the code if needed, were last given in this session. */
    confirmedAt: time("confirmed_at").notNull(),
    expiresAt: time("expires_at").notNull(),
    userAgent: text("user_agent"),
    createdAt: time("created_at").notNull(),
  },
  (table) => [index().on(table.userId)],
);

/** A login whose password was right and whose code is still missing. */
export const loginChallenge = pgTable(
  "login_challenge",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: userId(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: time("expires_at").notNull(),
  },
  (table) => [index().on(table.userId)],
);
