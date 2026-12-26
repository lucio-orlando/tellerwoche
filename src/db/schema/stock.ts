import { sql } from "drizzle-orm";
import { bigint, check, doublePrecision, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { CHANGE_REASONS, STOCK_STATES } from "../../domain/stock";
import { time } from "./columns";
import { food } from "./foods";
import { household } from "./people";
import { plannedMeal } from "./plan";

/**
 * The ledger of what came and went. Rows are never deleted, only voided, see `StockChange`. `currentStock` in
 * src/domain/stock.ts says what they add up to.
 */
export const stockChange = pgTable(
  "stock_change",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Counts up as rows are written, and decides between changes at the same time. */
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    foodId: uuid("food_id")
      .notNull()
      .references(() => food.id),
    /** The meal that used the food. Empty again once that is deleted, as the food stays eaten. */
    mealId: uuid("meal_id").references(() => plannedMeal.id, { onDelete: "set null" }),
    /** When it happened, which can be before it was written. */
    at: time("at").notNull(),
    mode: text("mode", { enum: ["set", "delta"] }).notNull(),
    grams: doublePrecision("grams"),
    state: text("state", { enum: STOCK_STATES }),
    reason: text("reason", { enum: CHANGE_REASONS }).notNull(),
    voidedAt: time("voided_at"),
  },
  (table) => [
    index("stock_change_food").on(table.householdId, table.foodId),
    index("stock_change_meal").on(table.mealId),
    // Whatever goes wrong, a meal takes its food off the stock only once.
    uniqueIndex("stock_change_one_deduction")
      .on(table.mealId, table.foodId)
      .where(sql`${table.voidedAt} is null`),
    check("stock_change_state", sql`${table.state} in ('have', 'low', 'out')`),
    check(
      "stock_change_mode",
      sql`(${table.mode} = 'set' and num_nonnulls(${table.grams}, ${table.state}) <= 1)
        or (${table.mode} = 'delta' and ${table.grams} is not null and ${table.state} is null)`,
    ),
    // Only a meal takes away, and only a check says that there is less or nothing, or that nobody knows.
    check(
      "stock_change_reason",
      sql`case ${table.reason}
        when 'cooked' then ${table.mode} = 'delta' and ${table.grams} <= 0
        when 'check' then ${table.mode} = 'set' and ${table.mealId} is null and coalesce(${table.grams}, 0) >= 0
        when 'bought' then ${table.mealId} is null and coalesce(${table.grams} > 0, ${table.state} = 'have', false)
        when 'scan' then ${table.mealId} is null and coalesce(${table.grams} > 0, ${table.state} = 'have', false)
        else false end`,
    ),
    // Which also refuses NaN, as PostgreSQL sorts it above everything.
    check("stock_change_finite", sql`${table.grams} > '-Infinity' and ${table.grams} < 'Infinity'`),
  ],
);
