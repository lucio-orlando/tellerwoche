import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import type { Dictionary } from "../../domain/translation";
import { UNITS } from "../../domain/units";
import { LOCALES } from "../../i18n/locale";
import { time } from "./columns";
import { food } from "./foods";
import { image } from "./images";
import { householdId } from "./people";

export const recipe = pgTable(
  "recipe",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    title: text("title").notNull(),
    /** All amounts are for this many. Empty until somebody answers, as a wrong number is worse than none. */
    servings: integer("servings"),
    /** How the website itself puts it, such as "1 Kuchen". */
    servingsText: text("servings_text"),
    steps: text("steps").array().notNull(),
    sourceUrl: text("source_url"),
    imageId: uuid("image_id").references(() => image.id, { onDelete: "set null" }),
    /** Counts the changes of title, servings and steps. Every ingredient has a version of its own. */
    version: integer("version").notNull().default(1),
    /** Archived recipes stay for the meals that use them, but are no longer offered. */
    archivedAt: time("archived_at"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    index().on(table.householdId),
    index().on(table.imageId),
    check("recipe_servings", sql`${table.servings} > 0`),
  ],
);

/**
 * What AI made of the texts of a recipe in another language, by the text itself. One that nobody has changed
 * therefore keeps its translation, and a changed one has none until it is translated again.
 */
export const recipeTranslation = pgTable(
  "recipe_translation",
  {
    householdId: householdId(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    language: text("language", { enum: LOCALES }).notNull(),
    texts: jsonb("texts").$type<Dictionary>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.recipeId, table.language] }), index().on(table.householdId)],
);

export const INGREDIENT_STATUSES = ["ok", "to_taste", "ignored", "unresolved"] as const;

export const recipeIngredient = pgTable(
  "recipe_ingredient",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => recipe.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    /** As the recipe has it. Everything below is what the app or a person makes of it. */
    originalLine: text("original_line").notNull(),
    /** What the line says all in all: 800 g for "2 Dosen à 400 g". A single amount has the same number twice. */
    quantityMin: doublePrecision("quantity_min"),
    quantityMax: doublePrecision("quantity_max"),
    unit: text("unit", { enum: UNITS }),
    /** What the AI called the food. Empty as long as nobody has read the line. */
    foodWord: text("food_word"),
    foodId: uuid("food_id").references(() => food.id, { onDelete: "set null" }),
    note: text("note"),
    status: text("status", { enum: INGREDIENT_STATUSES }).notNull(),
    /** Only suggested, and not yet accepted by a person. */
    uncertain: boolean("uncertain").notNull().default(false),
    /** When a person last answered or wrote this line. The app itself no longer touches it then. */
    editedAt: time("edited_at"),
    version: integer("version").notNull().default(1),
  },
  (table) => [
    index().on(table.recipeId, table.position),
    // To find how the same line was answered in another recipe.
    index().on(table.householdId, table.originalLine),
    index().on(table.foodId),
    check("recipe_ingredient_quantity", sql`(${table.quantityMin} is null) = (${table.quantityMax} is null)`),
    check("recipe_ingredient_food", sql`${table.status} <> 'ignored' or ${table.foodId} is null`),
  ],
);
