CREATE TABLE "recipe" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"title" text NOT NULL,
	"servings" integer,
	"servings_text" text,
	"steps" text[] NOT NULL,
	"source_url" text,
	"image_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipe_servings" CHECK ("recipe"."servings" > 0)
);
--> statement-breakpoint
CREATE TABLE "recipe_ingredient" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"recipe_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"original_line" text NOT NULL,
	"quantity_min" double precision,
	"quantity_max" double precision,
	"unit" text,
	"food_word" text,
	"food_id" uuid,
	"note" text,
	"status" text NOT NULL,
	"uncertain" boolean DEFAULT false NOT NULL,
	"edited_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "recipe_ingredient_quantity" CHECK (("recipe_ingredient"."quantity_min" is null) = ("recipe_ingredient"."quantity_max" is null)),
	CONSTRAINT "recipe_ingredient_food" CHECK ("recipe_ingredient"."status" <> 'ignored' or "recipe_ingredient"."food_id" is null)
);
--> statement-breakpoint
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe" ADD CONSTRAINT "recipe_image_id_image_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."image"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_ingredient" ADD CONSTRAINT "recipe_ingredient_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_household_id_index" ON "recipe" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "recipe_image_id_index" ON "recipe" USING btree ("image_id");--> statement-breakpoint
CREATE INDEX "recipe_ingredient_recipe_id_position_index" ON "recipe_ingredient" USING btree ("recipe_id","position");--> statement-breakpoint
CREATE INDEX "recipe_ingredient_household_id_original_line_index" ON "recipe_ingredient" USING btree ("household_id","original_line");--> statement-breakpoint
CREATE INDEX "recipe_ingredient_food_id_index" ON "recipe_ingredient" USING btree ("food_id");