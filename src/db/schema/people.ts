import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { LOCALES } from "../../i18n/locale";
import { user } from "./auth";
import { time } from "./columns";

const createdAt = () => time("created_at").notNull().defaultNow();

export const household = pgTable("household", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** Into which languages AI translates the recipes. Each costs money, so nobody has any until an administrator chooses. */
  recipeLanguages: text("recipe_languages", { enum: LOCALES }).array().notNull().default([]),
  createdAt: createdAt(),
});

/** Whose row it is. Everything goes with the household. */
export const householdId = () =>
  uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" });

/** Anyone who eats. Only those with a user can log in. */
export const person = pgTable(
  "person",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    userId: uuid("user_id")
      .unique()
      .references(() => user.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    role: text("role", { enum: ["admin", "member"] }).notNull().default("member"),
    /**
     * Goals per day, in kcal and grams. They may be hidden, so only src/server/people.ts reads them, and
     * src/server/meal-shares.ts to split a dish.
     */
    goalKcal: integer("goal_kcal"),
    goalProtein: integer("goal_protein"),
    goalFat: integer("goal_fat"),
    goalCarbs: integer("goal_carbs"),
    /**
     * Whether the household sees goals and daily totals. Null: not chosen yet, which means hidden. Of a removed
     * person, null means that administrators still see the past totals.
     */
    goalsVisible: boolean("goals_visible"),
    /** The row stays for past meals and security events. Everywhere else, a removed person no longer exists. */
    removedAt: time("removed_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index().on(table.householdId),
    check("person_role", sql`${table.role} in ('admin', 'member')`),
    check("person_removed", sql`${table.removedAt} is null or ${table.userId} is null`),
  ],
);

/** Single-use links. Only the hash of a token is stored. */
export const accessToken = pgTable(
  "access_token",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    kind: text("kind", { enum: ["invite", "reset"] }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    /** Invitation for this existing person. Without one, a new person is created. */
    personId: uuid("person_id").references(() => person.id, { onDelete: "cascade" }),
    /** The user whose password may be reset. */
    userId: uuid("user_id").references(() => user.id, { onDelete: "cascade" }),
    /** Empty only for links of the server command. Removing the issuer therefore removes the link. */
    issuedBy: uuid("issued_by").references(() => user.id, { onDelete: "cascade" }),
    expiresAt: time("expires_at").notNull(),
    usedAt: time("used_at"),
    createdAt: createdAt(),
  },
  (table) => [
    check(
      "access_token_target",
      sql`(${table.kind} = 'invite' and ${table.userId} is null)
        or (${table.kind} = 'reset' and ${table.userId} is not null and ${table.personId} is null)`,
    ),
  ],
);
