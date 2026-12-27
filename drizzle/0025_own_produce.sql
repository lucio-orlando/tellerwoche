ALTER TABLE "food" ALTER COLUMN "is_produce" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "food" ALTER COLUMN "is_produce" DROP NOT NULL;--> statement-breakpoint
-- Nobody has said anything yet about the foods that households have typed in.
UPDATE "food" SET "is_produce" = NULL WHERE "household_id" IS NOT NULL;
