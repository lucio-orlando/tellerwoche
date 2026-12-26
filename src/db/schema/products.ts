import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";
import { time } from "./columns";
import { food } from "./foods";
import { household } from "./people";
import { stockChange } from "./stock";

const householdId = () =>
  uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" });

/** A package that a household has scanned before, and which food is in it. */
export const product = pgTable(
  "product",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: householdId(),
    /** As `parseBarcode` gives it. */
    code: text("code").notNull(),
    name: text("name").notNull(),
    foodId: uuid("food_id")
      .notNull()
      .references(() => food.id),
    /** Null if nobody has said, which is enough for a simply tracked food. */
    packageGrams: doublePrecision("package_grams"),
    version: integer("version").notNull().default(1),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    unique("product_code").on(table.householdId, table.code),
    check("product_grams", sql`${table.packageGrams} > 0 and ${table.packageGrams} < 'Infinity'`),
  ],
);

/** What a package has done to the shopping list, see `ListEffect` in src/server/purchases.ts. */
export const LIST_EFFECTS = ["none", "ticked", "counted", "included"] as const;

/**
 * Every package that was scanned. Together with what is ticked on the lists, they say what was bought, see
 * `countPurchases` in src/domain/purchase.ts. They are kept, so that the same request never counts twice.
 */
export const productScan = pgTable(
  "product_scan",
  {
    householdId: householdId(),
    /** From the browser. With the household, so that nobody learns whether another one has used it. */
    opId: uuid("op_id").notNull(),
    seq: bigint("seq", { mode: "number" }).notNull().generatedAlwaysAsIdentity(),
    productId: uuid("product_id")
      .notNull()
      .references(() => product.id),
    /** The food and the weight of the product at that time. */
    foodId: uuid("food_id")
      .notNull()
      .references(() => food.id),
    /** Null for a simply tracked food. */
    grams: doublePrecision("grams"),
    /** Null if it belongs to something that was ticked before, whose change then counts it. */
    stockChangeId: uuid("stock_change_id").references(() => stockChange.id),
    /**
     * What of it belongs to which item of a list, by the ID of the item, since an amount beside it was corrected or
     * another package was taken back. Null as long as `countPurchases` decides, see src/domain/purchase.ts.
     */
    fixedParts: jsonb("fixed_parts").$type<Record<string, number>>(),
    effect: text("effect", { enum: LIST_EFFECTS }).notNull(),
    at: time("at").notNull(),
    takenBackAt: time("taken_back_at"),
    /** The household tracks the food in another way since, so what was bought before says nothing any more. */
    isClosed: boolean("is_closed").notNull().default(false),
  },
  (table) => [
    primaryKey({ name: "product_scan_pk", columns: [table.householdId, table.opId] }),
    index("product_scan_food").on(table.householdId, table.foodId),
    uniqueIndex("product_scan_one_change").on(table.stockChangeId),
    check("product_scan_grams", sql`${table.grams} > 0 and ${table.grams} < 'Infinity'`),
    check("product_scan_effect", sql`${table.effect} in ('none', 'ticked', 'counted', 'included')`),
    check("product_scan_taken_back", sql`${table.takenBackAt} is null or ${table.stockChangeId} is null`),
  ],
);
