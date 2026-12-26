ALTER TABLE "food" ADD COLUMN "is_tap_water" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Water was the closest food there was for mineral water, which has to be bought.
DELETE FROM "food_name" WHERE "wording" ~ '(mineralwasser|sprudel|mineral water|sparkling water|agua mineral|agua con gas)' AND "food_id" IN (SELECT "id" FROM "food" WHERE "source_id" = 47);
