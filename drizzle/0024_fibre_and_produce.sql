ALTER TABLE "food" ADD COLUMN "fibre" double precision;--> statement-breakpoint
ALTER TABLE "food" ADD COLUMN "saturated_fat" double precision;--> statement-breakpoint
ALTER TABLE "food" ADD COLUMN "is_produce" boolean DEFAULT false NOT NULL;