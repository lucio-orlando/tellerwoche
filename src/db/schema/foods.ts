import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, index, integer, pgTable, primaryKey, text, unique, uuid,
} from "drizzle-orm/pg-core";
import { SECTIONS, TRACKINGS } from "../../domain/food";
import { UNITS } from "../../domain/units";
import { time } from "./columns";
import { household } from "./people";

const householdId = () => uuid("household_id").references(() => household.id, { onDelete: "cascade" });

/** Foods of the Swiss database are shared by all households, those typed in belong to one. */
export const food = pgTable(
  "food",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The Swiss database's own ID, by which an update finds the food again. Our own additions are below 0. */
    sourceId: integer("source_id").unique(),
    householdId: householdId(),
    /** In German, or as the household has typed it. */
    name: text("name").notNull(),
    /** In the other languages of the app. Empty for a food that a household has typed in. */
    nameEn: text("name_en"),
    nameEs: text("name_es"),
    nameFr: text("name_fr"),
    nameIt: text("name_it"),
    /** The full name in the Swiss database, which says how the food was measured. */
    sourceName: text("source_name"),
    section: text("section", { enum: SECTIONS }).notNull(),
    tracking: text("tracking", { enum: TRACKINGS }).notNull(),
    /** Per 100 g. */
    kcal: doublePrecision("kcal").notNull(),
    protein: doublePrecision("protein").notNull(),
    fat: doublePrecision("fat").notNull(),
    carbs: doublePrecision("carbs").notNull(),
    /** Empty if nobody knows it. */
    fibre: doublePrecision("fibre"),
    saturatedFat: doublePrecision("saturated_fat"),
    /** Vegetables and fruit. Of an own food, it is what somebody has said, and empty if nobody has. */
    isProduce: boolean("is_produce"),
    /** It comes out of the wall, so nobody buys it or looks whether there is any. */
    isTapWater: boolean("is_tap_water").notNull().default(false),
    /** Goes up with every correction of a food that a household has typed in. */
    version: integer("version").notNull().default(1),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    index().on(table.householdId),
    check("food_origin", sql`(${table.sourceId} is null) = (${table.householdId} is not null)`),
  ],
);

const foodId = () =>
  uuid("food_id")
    .notNull()
    .references(() => food.id, { onDelete: "cascade" });

export const TERM_USES = ["same", "suggest", "name", "search"] as const;

/** The words by which a food is found, in the form that src/domain/food-words.ts gives them. */
export const foodTerm = pgTable(
  "food_term",
  {
    foodId: foodId(),
    /** Empty for words that all households share. */
    householdId: householdId(),
    term: text("term").notNull(),
    /** Whether the word means exactly this food, may mean it, is its name in another language, or only finds it when typing. */
    use: text("use", { enum: TERM_USES }).notNull(),
  },
  (table) => [
    unique().on(table.foodId, table.householdId, table.term).nullsNotDistinct(),
    index().on(table.term),
    // Written at once: a list of pending entries would make the index look too slow to be used.
    index("food_term_trigrams").using("gin", table.term.op("gin_trgm_ops")).with({ fastupdate: false }),
  ],
);

/** What a household has decided a wording in a recipe means. */
export const foodName = pgTable(
  "food_name",
  {
    householdId: householdId().notNull(),
    wording: text("wording").notNull(),
    foodId: foodId(),
  },
  (table) => [primaryKey({ columns: [table.householdId, table.wording] })],
);

/** What a household has changed about a food. Empty fields follow the food. */
export const foodPref = pgTable(
  "food_pref",
  {
    householdId: householdId().notNull(),
    foodId: foodId(),
    displayName: text("display_name"),
    section: text("section", { enum: SECTIONS }),
    tracking: text("tracking", { enum: TRACKINGS }),
    /** Bought again and again, so the quick check asks about it. */
    regular: boolean("regular").notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.householdId, table.foodId] })],
);

/** What one unit of a food weighs. */
export const foodPortion = pgTable(
  "food_portion",
  {
    foodId: foodId(),
    /** Empty for the shared weights. A household's own weight comes first. */
    householdId: householdId(),
    unit: text("unit", { enum: UNITS }).notNull(),
    grams: doublePrecision("grams").notNull(),
  },
  (table) => [unique().on(table.foodId, table.householdId, table.unit).nullsNotDistinct()],
);
