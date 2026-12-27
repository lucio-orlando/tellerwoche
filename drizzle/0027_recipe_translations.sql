CREATE TABLE "recipe_translation" (
	"household_id" uuid NOT NULL,
	"recipe_id" uuid NOT NULL,
	"language" text NOT NULL,
	"texts" jsonb NOT NULL,
	CONSTRAINT "recipe_translation_recipe_id_language_pk" PRIMARY KEY("recipe_id","language")
);
--> statement-breakpoint
ALTER TABLE "household" ADD COLUMN "recipe_languages" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe_translation" ADD CONSTRAINT "recipe_translation_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_translation" ADD CONSTRAINT "recipe_translation_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_translation_household_id_index" ON "recipe_translation" USING btree ("household_id");