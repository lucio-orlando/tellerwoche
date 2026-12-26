import { sql } from "drizzle-orm";
import {
  type AnyPgColumn, boolean, check, date, doublePrecision, index, integer, jsonb, numeric, pgTable, primaryKey, text, uuid,
} from "drizzle-orm/pg-core";
import { MEAL_STATUSES, MEAL_TYPES, type MealSnapshot, SLOTS } from "../../domain/meal";
import { time } from "./columns";
import { food } from "./foods";
import { household, person } from "./people";
import { recipe } from "./recipes";

const householdId = () =>
  uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" });

/** Parts of a dish are basis points of everything that is cooked. */
export const plannedMeal = pgTable(
  "planned_meal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    /** YYYY-MM-DD in Zurich */
    date: date("date").notNull(),
    slot: text("slot", { enum: SLOTS }).notNull(),
    /** Says which of the fields below are filled. A leftover stays one, and nothing else becomes one. */
    type: text("type", { enum: MEAL_TYPES }).notNull(),
    status: text("status", { enum: MEAL_STATUSES }).notNull().default("planned"),
    recipeId: uuid("recipe_id").references(() => recipe.id),
    servingsToCook: numeric("servings_to_cook", { precision: 6, scale: 2, mode: "number" }),
    guests: integer("guests"),
    /** For all guests together. */
    guestShare: integer("guest_share"),
    leftoverShare: integer("leftover_share"),
    /** Otherwise the shares follow the goals. */
    sharesByHand: boolean("shares_by_hand"),
    foodId: uuid("food_id").references(() => food.id),
    /** The planned recipe that a leftover is from. */
    sourceMealId: uuid("source_meal_id").references((): AnyPgColumn => plannedMeal.id),
    note: text("note"),
    /** What everybody got of a cooked meal, as it was when it was settled. For all others it is calculated. */
    snapshot: jsonb("snapshot").$type<MealSnapshot>(),
    /** When a cooked meal was marked or settled. From its usual end on, its food counts as used at that end. */
    cookedAt: time("cooked_at"),
    /** Counts the changes that people make, but not when a dish is only split again for new goals or leftovers. */
    version: integer("version").notNull().default(1),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("planned_meal_day").on(table.householdId, table.date),
    index("planned_meal_source").on(table.sourceMealId),
    // Before every reading of the week, somebody looks for past meals that are still planned.
    index("planned_meal_open").on(table.householdId, table.date).where(sql`${table.status} = 'planned'`),
    check("planned_meal_slot", sql`${table.slot} in ('fruehstueck', 'mittagessen', 'snack', 'abendessen')`),
    check("planned_meal_status", sql`${table.status} in ('planned', 'cooked', 'skipped')`),
    check(
      "planned_meal_type_fields",
      sql`num_nonnulls(${table.recipeId}, ${table.servingsToCook}, ${table.guests}, ${table.guestShare}, ${table.leftoverShare}, ${table.sharesByHand})
          = case when ${table.type} = 'recipe' then 6 else 0 end
        and (${table.foodId} is not null) = (${table.type} = 'food')
        and (${table.sourceMealId} is not null) = (${table.type} = 'leftover')
        and (${table.note} is not null) = (${table.type} = 'note')
        and ${table.type} in ('recipe', 'food', 'leftover', 'note')`,
    ),
    check("planned_meal_servings", sql`${table.servingsToCook} > 0 and ${table.servingsToCook} <= 1000`),
    check("planned_meal_guests", sql`${table.guests} between 0 and 100`),
    check(
      "planned_meal_shares",
      sql`${table.guestShare} between 0 and 10000 and ${table.leftoverShare} between 0 and 10000
        and ${table.guestShare} + ${table.leftoverShare} <= 10000`,
    ),
    check("planned_meal_source_other", sql`${table.sourceMealId} <> ${table.id}`),
    // Without one, a cooked meal would go on following its recipe. Of a skipped one, nobody got anything.
    check(
      "planned_meal_snapshot",
      sql`num_nonnulls(${table.snapshot}, ${table.cookedAt}) = case when ${table.status} = 'cooked' then 2 else 0 end`,
    ),
  ],
);

/** Who eats a meal. Of a dish it is a share, of a single food an amount, and of a note neither. */
export const mealShare = pgTable(
  "meal_share",
  {
    householdId: householdId(),
    mealId: uuid("meal_id")
      .notNull()
      .references(() => plannedMeal.id, { onDelete: "cascade" }),
    // Not deleted with the person: past meals would lose what they are based on, see `removePerson`.
    personId: uuid("person_id")
      .notNull()
      .references(() => person.id),
    share: integer("share"),
    grams: doublePrecision("grams"),
  },
  (table) => [
    primaryKey({ name: "meal_share_pk", columns: [table.mealId, table.personId] }),
    index("meal_share_person").on(table.personId),
    check("meal_share_range", sql`${table.share} between 0 and 10000`),
    check("meal_share_grams", sql`${table.grams} > 0`),
    check("meal_share_one_kind", sql`num_nonnulls(${table.share}, ${table.grams}) <= 1`),
  ],
);
