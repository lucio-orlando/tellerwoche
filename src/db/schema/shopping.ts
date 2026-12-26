import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, doublePrecision, index, pgTable, primaryKey, text, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { SECTIONS } from "../../domain/food";
import type { Item } from "../../domain/shopping-merge";
import { time } from "./columns";
import { food } from "./foods";
import { household, person } from "./people";
import { stockChange } from "./stock";

const householdId = () =>
  uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" });

/** Only the newest list of a household is active. A new one closes it. */
export const shoppingList = pgTable(
  "shopping_list",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    /** Only shown. What is missing counts from today on, whatever this says. */
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    /** When the items were last compared with the plan and the stock, which also change as time passes. */
    calculatedAt: time("calculated_at").notNull().defaultNow(),
    createdAt: time("created_at").notNull().defaultNow(),
    closedAt: time("closed_at"),
  },
  (table) => [
    index("shopping_list_household").on(table.householdId),
    uniqueIndex("shopping_list_one_active").on(table.householdId).where(sql`${table.closedAt} is null`),
    check("shopping_list_dates", sql`${table.startDate} <= ${table.endDate}`),
  ],
);

export const ITEM_STATES = ["needed", "have", "bought"] as const satisfies readonly Item["state"][];
export const ITEM_ORIGINS = ["plan", "manual"] as const satisfies readonly Item["origin"][];

/**
 * See `Item` in src/domain/shopping-merge.ts. That a food is open only once is up to `mergeItems`. An index
 * could not see to it, as an item that is unticked is open beside another one until the merge has run, and
 * on a closed list for good.
 */
export const shoppingItem = pgTable(
  "shopping_item",
  {
    householdId: householdId(),
    /** The browser chooses the ID of a manual item, so it only has to be unique within the household. */
    id: uuid("id").notNull().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => shoppingList.id, { onDelete: "cascade" }),
    foodId: uuid("food_id").references(() => food.id),
    text: text("text").notNull(),
    grams: doublePrecision("grams"),
    plannedGrams: doublePrecision("planned_grams"),
    section: text("section", { enum: SECTIONS }).notNull(),
    state: text("state", { enum: ITEM_STATES }).notNull(),
    origin: text("origin", { enum: ITEM_ORIGINS }).notNull(),
    /** What ticking the item has written to the stock, to undo it. */
    stockChangeId: uuid("stock_change_id").references(() => stockChange.id),
    /** Those that need it. A settled item keeps them, also when they are deleted. */
    mealIds: uuid("meal_ids").array().notNull(),
    /** Who has ticked it, and null for an open item. */
    settledBy: uuid("settled_by").references(() => person.id, { onDelete: "set null" }),
    settledAt: time("settled_at"),
    /**
     * What the tick said for a food that is tracked by amount. `grams` differs from it once packages are
     * scanned, see `countPurchases` in src/domain/purchase.ts. Null if a package has ticked the item.
     */
    tickedGrams: doublePrecision("ticked_grams"),
    /** Somebody has entered another amount since the tick, and need not be `settledBy`. */
    isCorrected: boolean("is_corrected").notNull().default(false),
    /** Nobody said the amount of the tick. It is what the list asked for. */
    isAssumed: boolean("is_assumed").notNull().default(false),
    /** `seq` of the last package that was scanned before the tick. */
    afterScan: bigint("after_scan", { mode: "number" }).notNull().default(0),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: "shopping_item_pk", columns: [table.householdId, table.id] }),
    index("shopping_item_list").on(table.listId),
    // Lines that no stock remembers are looked up on all earlier lists.
    index("shopping_item_settled_line")
      .on(table.householdId)
      .where(sql`${table.foodId} is null and ${table.origin} = 'plan' and ${table.state} <> 'needed'`),
    check("shopping_item_state", sql`${table.state} in ('needed', 'have', 'bought')`),
    check(
      "shopping_item_origin",
      sql`${table.origin} = 'plan'
        or (${table.origin} = 'manual' and num_nonnulls(${table.foodId}, ${table.grams}, ${table.stockChangeId}) = 0
          and cardinality(${table.mealIds}) = 0)`,
    ),
    // PostgreSQL sorts NaN above everything.
    check(
      "shopping_item_grams",
      sql`${table.grams} is null or (${table.grams} > 0 and ${table.grams} < 'Infinity' and ${table.foodId} is not null)`,
    ),
    check("shopping_item_planned_grams", sql`${table.plannedGrams} > 0 and ${table.plannedGrams} < 'Infinity'`),
    // A change belongs to one item only, and the stock looks it up.
    uniqueIndex("shopping_item_one_change").on(table.stockChangeId),
    check(
      "shopping_item_settled",
      sql`(${table.settledAt} is null) = (${table.state} = 'needed') and (${table.settledBy} is null or ${table.settledAt} is not null)`,
    ),
    check("shopping_item_change", sql`${table.stockChangeId} is null or ${table.state} <> 'needed'`),
    check(
      "shopping_item_ticked",
      sql`${table.tickedGrams} is null or (${table.tickedGrams} > 0 and ${table.tickedGrams} < 'Infinity'
        and ${table.state} = 'bought' and ${table.grams} is not null and ${table.stockChangeId} is not null)`,
    ),
  ],
);

/** What an item loses that is needed again. */
export const REOPENED = {
  state: "needed", stockChangeId: null, settledBy: null, settledAt: null, tickedGrams: null, isCorrected: false, isAssumed: false,
  afterScan: 0,
} as const;

/** The changes that were already made, so that a repeated request does nothing. Old ones are deleted. */
export const shoppingOp = pgTable(
  "shopping_op",
  {
    householdId: householdId(),
    /** From the browser. With the household, so that nobody learns whether another one has used it. */
    opId: uuid("op_id").notNull(),
    at: time("at").notNull(),
  },
  (table) => [
    primaryKey({ name: "shopping_op_pk", columns: [table.householdId, table.opId] }),
    index("shopping_op_age").on(table.householdId, table.at),
  ],
);
