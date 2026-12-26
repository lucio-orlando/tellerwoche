import { integer, pgTable, primaryKey, text, unique } from "drizzle-orm/pg-core";
import { SECTIONS } from "../../domain/food";
import { householdId } from "./people";

/** The sections of the shop as one household walks through them. Without rows, they are as in `SECTIONS`. */
export const shopSection = pgTable(
  "shop_section",
  {
    householdId: householdId(),
    section: text("section", { enum: SECTIONS }).notNull(),
    /** As the household has typed it, for every language. Empty as long as nobody has renamed it. */
    label: text("label"),
    /** From 0 on, in the order of the shop. */
    position: integer("position").notNull(),
  },
  (table) => [
    primaryKey({ name: "shop_section_pk", columns: [table.householdId, table.section] }),
    unique("shop_section_one_place").on(table.householdId, table.position),
  ],
);
