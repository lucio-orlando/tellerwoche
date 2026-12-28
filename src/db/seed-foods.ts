import { sql } from "drizzle-orm";
import type { Section, Tracking } from "@/domain/food";
import type { Macros } from "@/domain/nutrition";
import type { Extras } from "@/domain/strengths";
import type { Portion } from "@/domain/units";
import type { OtherLocale } from "@/i18n/locale";
import { db } from "./client";
import type { TERM_USES } from "./schema/foods";

/** The content of data/foods.json, made by scripts/build-foods.ts. */
export type FoodData = { source: { title: string; version: string; publisher: string; url: string }; foods: SeedFood[] };
export type SeedFood = {
  /** The source's own ID, or a number below 0 for our own additions. */
  id: number;
  name: string;
  names?: Record<OtherLocale, string>;
  sourceName: string | null;
  section: Section;
  tracking: Tracking;
  per100g: Macros;
  extras: Extras;
  portions: Portion[];
  terms: Record<string, (typeof TERM_USES)[number]>;
  /** These two are only there if they are true. */
  isProduce?: boolean;
  isTapWater?: boolean;
};

/**
 * Brings the shared foods up to date. It runs at every start, so it only writes what differs. Rows of
 * households are never touched, and foods that left the source stay for the recipes that use them,
 * but lose their terms and are therefore no longer offered.
 */
export async function seedFoods({ foods }: FoodData): Promise<void> {
  const rows = foods.map(({ id, name, names, sourceName, section, tracking, per100g, extras, isProduce = false, isTapWater = false }) => ({
    source_id: id, name, name_en: names?.en ?? null, name_es: names?.es ?? null, name_fr: names?.fr ?? null, name_it: names?.it ?? null,
    source_name: sourceName, section, tracking, ...per100g,
    fibre: extras.fibre, saturated_fat: extras.saturatedFat, is_produce: isProduce, is_tap_water: isTapWater,
  }));
  const terms = foods.flatMap(({ id, terms }) => Object.entries(terms).map(([term, use]) => ({ source_id: id, term, use })));
  const portions = foods.flatMap(({ id, portions }) => portions.map((portion) => ({ source_id: id, ...portion })));
  await db.transaction(async (tx) => {
    // Two servers may start at the same time.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('seed-foods'))`);
    await tx.execute(sql`
      insert into food as old (source_id, name, name_en, name_es, name_fr, name_it, source_name, section, tracking, kcal,
        protein, fat, carbs, fibre, saturated_fat, is_produce, is_tap_water)
      select source_id, name, name_en, name_es, name_fr, name_it, source_name, section, tracking, kcal, protein, fat, carbs,
        fibre, saturated_fat, is_produce, is_tap_water
      from jsonb_populate_recordset(null::food, ${JSON.stringify(rows)}::jsonb)
      on conflict (source_id) do update set
        name = excluded.name, name_en = excluded.name_en, name_es = excluded.name_es,
        name_fr = excluded.name_fr, name_it = excluded.name_it, source_name = excluded.source_name, section = excluded.section,
        tracking = excluded.tracking, kcal = excluded.kcal, protein = excluded.protein, fat = excluded.fat,
        carbs = excluded.carbs, fibre = excluded.fibre, saturated_fat = excluded.saturated_fat,
        is_produce = excluded.is_produce, is_tap_water = excluded.is_tap_water
      where (old.name, old.name_en, old.name_es, old.name_fr, old.name_it, old.source_name, old.section, old.tracking, old.kcal,
          old.protein, old.fat, old.carbs, old.fibre, old.saturated_fat, old.is_produce, old.is_tap_water)
        is distinct from (excluded.name, excluded.name_en, excluded.name_es, excluded.name_fr, excluded.name_it, excluded.source_name,
          excluded.section, excluded.tracking, excluded.kcal, excluded.protein, excluded.fat, excluded.carbs, excluded.fibre,
          excluded.saturated_fat, excluded.is_produce, excluded.is_tap_water)`);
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
    // PostgreSQL counts rows by itself from time to time. If it does so halfway through this, it takes the tables for
    // empty until the next time, and searches them in a way that needs minutes instead of milliseconds.
    await tx.execute(sql`analyze food, food_term, food_portion`);
  });
}
