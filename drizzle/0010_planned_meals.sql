CREATE TABLE "meal_share" (
	"household_id" uuid NOT NULL,
	"meal_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"share" integer,
	"grams" double precision,
	CONSTRAINT "meal_share_pk" PRIMARY KEY("meal_id","person_id"),
	CONSTRAINT "meal_share_range" CHECK ("meal_share"."share" between 0 and 10000),
	CONSTRAINT "meal_share_grams" CHECK ("meal_share"."grams" > 0),
	CONSTRAINT "meal_share_one_kind" CHECK (num_nonnulls("meal_share"."share", "meal_share"."grams") <= 1)
);
--> statement-breakpoint
CREATE TABLE "planned_meal" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"date" date NOT NULL,
	"slot" text NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"recipe_id" uuid,
	"servings_to_cook" numeric(6, 2),
	"guests" integer,
	"guest_share" integer,
	"leftover_share" integer,
	"shares_by_hand" boolean,
	"food_id" uuid,
	"source_meal_id" uuid,
	"note" text,
	"snapshot" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "planned_meal_slot" CHECK ("planned_meal"."slot" in ('fruehstueck', 'mittagessen', 'snack', 'abendessen')),
	CONSTRAINT "planned_meal_status" CHECK ("planned_meal"."status" in ('planned', 'cooked', 'skipped')),
	CONSTRAINT "planned_meal_type_fields" CHECK (num_nonnulls("planned_meal"."recipe_id", "planned_meal"."servings_to_cook", "planned_meal"."guests", "planned_meal"."guest_share", "planned_meal"."leftover_share", "planned_meal"."shares_by_hand")
          = case when "planned_meal"."type" = 'recipe' then 6 else 0 end
        and ("planned_meal"."food_id" is not null) = ("planned_meal"."type" = 'food')
        and ("planned_meal"."source_meal_id" is not null) = ("planned_meal"."type" = 'leftover')
        and ("planned_meal"."note" is not null) = ("planned_meal"."type" = 'note')
        and "planned_meal"."type" in ('recipe', 'food', 'leftover', 'note')),
	CONSTRAINT "planned_meal_servings" CHECK ("planned_meal"."servings_to_cook" > 0 and "planned_meal"."servings_to_cook" <= 1000),
	CONSTRAINT "planned_meal_guests" CHECK ("planned_meal"."guests" between 0 and 100),
	CONSTRAINT "planned_meal_shares" CHECK ("planned_meal"."guest_share" between 0 and 10000 and "planned_meal"."leftover_share" between 0 and 10000
        and "planned_meal"."guest_share" + "planned_meal"."leftover_share" <= 10000),
	CONSTRAINT "planned_meal_source_other" CHECK ("planned_meal"."source_meal_id" <> "planned_meal"."id"),
	CONSTRAINT "planned_meal_snapshot" CHECK ("planned_meal"."snapshot" is null or "planned_meal"."status" <> 'planned')
);
--> statement-breakpoint
ALTER TABLE "person" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "meal_share" ADD CONSTRAINT "meal_share_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_share" ADD CONSTRAINT "meal_share_meal_id_planned_meal_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."planned_meal"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "meal_share" ADD CONSTRAINT "meal_share_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_source_meal_id_planned_meal_id_fk" FOREIGN KEY ("source_meal_id") REFERENCES "public"."planned_meal"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_share_person" ON "meal_share" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "planned_meal_day" ON "planned_meal" USING btree ("household_id","date");--> statement-breakpoint
CREATE INDEX "planned_meal_source" ON "planned_meal" USING btree ("source_meal_id");--> statement-breakpoint
ALTER TABLE "person" ADD CONSTRAINT "person_removed" CHECK ("person"."removed_at" is null or "person"."user_id" is null);