CREATE TABLE "weight" (
	"household_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"day" date NOT NULL,
	"grams" integer NOT NULL,
	CONSTRAINT "weight_pk" PRIMARY KEY("person_id","day"),
	CONSTRAINT "weight_grams" CHECK ("weight"."grams" between 20000 and 400000)
);
--> statement-breakpoint
ALTER TABLE "weight" ADD CONSTRAINT "weight_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weight" ADD CONSTRAINT "weight_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weight" ADD CONSTRAINT "weight_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;