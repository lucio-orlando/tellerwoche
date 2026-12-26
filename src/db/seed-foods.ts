import { sql } from "drizzle-orm";
import type { Section, Tracking } from "@/domain/food";
import type { Macros } from "@/domain/nutrition";
import type { Portion } from "@/domain/units";
import { db } from "./client";
import type { TERM_USES } from "./schema/foods";

/** The content of data/foods.json, made by scripts/build-foods.ts. */
export type FoodData = { source: { title: string; version: string; publisher: string; url: string }; foods: SeedFood[] };
export type SeedFood = {
  /** The source's own ID, or a number below 0 for our own additions. */
  id: number;
  name: string;
  sourceName: string | null;
  section: Section;
  tracking: Tracking;
  per100g: Macros;
  portions: Portion[];
  terms: Record<string, (typeof TERM_USES)[number]>;
  /** Only there if it is true. */
  isTapWater?: boolean;
};

/**
 * Brings the shared foods up to date. It runs at every start, so it only writes what differs. Rows of
 * households are never touched, and foods that left the source stay for the recipes that use them,
 * but lose their terms and are therefore no longer offered.
 */
export async function seedFoods({ foods }: FoodData): Promise<void> {
  const rows = foods.map(({ id, name, sourceName, section, tracking, per100g, isTapWater = false }) => ({
    source_id: id, name, source_name: sourceName, section, tracking, ...per100g, is_tap_water: isTapWater,
  }));
  const terms = foods.flatMap(({ id, terms }) => Object.entries(terms).map(([term, use]) => ({ source_id: id, term, use })));
  const portions = foods.flatMap(({ id, portions }) => portions.map((portion) => ({ source_id: id, ...portion })));
  await db.transaction(async (tx) => {
    // Two servers may start at the same time.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('seed-foods'))`);
    await tx.execute(sql`
      insert into food as old (source_id, name, source_name, section, tracking, kcal, protein, fat, carbs, is_tap_water)
      select source_id, name, source_name, section, tracking, kcal, protein, fat, carbs, is_tap_water
      from jsonb_populate_recordset(null::food, ${JSON.stringify(rows)}::jsonb)
      on conflict (source_id) do update set
        name = excluded.name, source_name = excluded.source_name, section = excluded.section,
        tracking = excluded.tracking, kcal = excluded.kcal, protein = excluded.protein, fat = excluded.fat,
        carbs = excluded.carbs, is_tap_water = excluded.is_tap_water
      where (old.name, old.source_name, old.section, old.tracking, old.kcal, old.protein, old.fat, old.carbs,
          old.is_tap_water)
        is distinct from (excluded.name, excluded.source_name, excluded.section, excluded.tracking, excluded.kcal,
          excluded.protein, excluded.fat, excluded.carbs, excluded.is_tap_water)`);
    await tx.execute(sql`
      with wanted as materialized (
        select food.id as food_id, term, use
        from jsonb_to_recordset(${JSON.stringify(terms)}::jsonb) as given (source_id int, term text, use text)
        join food using (source_id)
      ), gone as (
        delete from food_term as old where household_id is null and not exists (
          select from wanted where wanted.food_id = old.food_id and wanted.term = old.term)
      )
      insert into food_term as old (food_id, term, use) select food_id, term, use from wanted
      on conflict (food_id, household_id, term) do update set use = excluded.use where old.use <> excluded.use`);
    await tx.execute(sql`
      with wanted as materialized (
        select food.id as food_id, unit, grams
        from jsonb_to_recordset(${JSON.stringify(portions)}::jsonb) as given (source_id int, unit text, grams float8)
        join food using (source_id)
      ), gone as (
        delete from food_portion as old where household_id is null and not exists (
          select from wanted where wanted.food_id = old.food_id and wanted.unit = old.unit)
      )
      insert into food_portion as old (food_id, unit, grams) select food_id, unit, grams from wanted
      on conflict (food_id, household_id, unit) do update set grams = excluded.grams where old.grams <> excluded.grams`);
  });
}
