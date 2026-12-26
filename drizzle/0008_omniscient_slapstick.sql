CREATE TABLE "ai_requests" (
	"person_id" uuid NOT NULL,
	"day" date NOT NULL,
	"count" integer NOT NULL,
	CONSTRAINT "ai_requests_person_id_day_pk" PRIMARY KEY("person_id","day")
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"month" text PRIMARY KEY NOT NULL,
	"micro_usd" bigint NOT NULL,
	CONSTRAINT "ai_usage_not_negative" CHECK ("ai_usage"."micro_usd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_requests" ADD CONSTRAINT "ai_requests_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE cascade ON UPDATE no action;