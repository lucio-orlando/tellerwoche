import { index, pgTable, uuid } from "drizzle-orm/pg-core";
import { time } from "./columns";
import { household } from "./people";

/** Pictures of recipes. The files themselves are named after the ID, see src/server/import/images.ts. */
export const image = pgTable(
  "image",
  {
    id: uuid("id").primaryKey(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => household.id, { onDelete: "cascade" }),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [index().on(table.householdId)],
);
