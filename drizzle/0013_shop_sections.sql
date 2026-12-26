CREATE TABLE "shop_section" (
	"household_id" uuid NOT NULL,
	"section" text NOT NULL,
	"label" text,
	"position" integer NOT NULL,
	CONSTRAINT "shop_section_pk" PRIMARY KEY("household_id","section"),
	CONSTRAINT "shop_section_one_place" UNIQUE("household_id","position")
);
--> statement-breakpoint
ALTER TABLE "shop_section" ADD CONSTRAINT "shop_section_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;