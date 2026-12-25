-- For finding misspelt and partly typed food names. Added by hand, as drizzle-kit does not know extensions.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "food" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" integer,
	"household_id" uuid,
	"name" text NOT NULL,
	"source_name" text,
	"section" text NOT NULL,
	"tracking" text NOT NULL,
	"kcal" double precision NOT NULL,
	"protein" double precision NOT NULL,
	"fat" double precision NOT NULL,
	"carbs" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_source_id_unique" UNIQUE("source_id"),
	CONSTRAINT "food_origin" CHECK (("food"."source_id" is null) = ("food"."household_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "food_name" (
	"household_id" uuid NOT NULL,
	"wording" text NOT NULL,
	"food_id" uuid NOT NULL,
	CONSTRAINT "food_name_household_id_wording_pk" PRIMARY KEY("household_id","wording")
);
--> statement-breakpoint
CREATE TABLE "food_portion" (
	"food_id" uuid NOT NULL,
	"household_id" uuid,
	"unit" text NOT NULL,
	"grams" double precision NOT NULL,
	CONSTRAINT "food_portion_food_id_household_id_unit_unique" UNIQUE NULLS NOT DISTINCT("food_id","household_id","unit")
);
--> statement-breakpoint
CREATE TABLE "food_pref" (
	"household_id" uuid NOT NULL,
	"food_id" uuid NOT NULL,
	"display_name" text,
	"section" text,
	"tracking" text,
	"regular" boolean DEFAULT false NOT NULL,
	CONSTRAINT "food_pref_household_id_food_id_pk" PRIMARY KEY("household_id","food_id")
);
--> statement-breakpoint
CREATE TABLE "food_term" (
	"food_id" uuid NOT NULL,
	"household_id" uuid,
	"term" text NOT NULL,
	"use" text NOT NULL,
	CONSTRAINT "food_term_food_id_household_id_term_unique" UNIQUE NULLS NOT DISTINCT("food_id","household_id","term")
);
--> statement-breakpoint
ALTER TABLE "food" ADD CONSTRAINT "food_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_name" ADD CONSTRAINT "food_name_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_name" ADD CONSTRAINT "food_name_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_portion" ADD CONSTRAINT "food_portion_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_portion" ADD CONSTRAINT "food_portion_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_pref" ADD CONSTRAINT "food_pref_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_pref" ADD CONSTRAINT "food_pref_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_term" ADD CONSTRAINT "food_term_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "food_term" ADD CONSTRAINT "food_term_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "food_household_id_index" ON "food" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "food_term_term_index" ON "food_term" USING btree ("term");--> statement-breakpoint
CREATE INDEX "food_term_trigrams" ON "food_term" USING gin ("term" gin_trgm_ops) WITH (fastupdate=false);