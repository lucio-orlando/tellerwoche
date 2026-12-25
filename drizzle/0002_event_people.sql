ALTER TABLE "security_event" DROP CONSTRAINT "security_event_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "security_event" ADD COLUMN "person_id" uuid;--> statement-breakpoint
ALTER TABLE "security_event" ADD COLUMN "actor_id" uuid;--> statement-breakpoint
ALTER TABLE "security_event" ADD CONSTRAINT "security_event_person_id_person_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "security_event" ADD CONSTRAINT "security_event_actor_id_person_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "security_event" SET "person_id" = "person"."id" FROM "person" WHERE "person"."user_id" = "security_event"."user_id";--> statement-breakpoint
ALTER TABLE "security_event" DROP COLUMN "user_id";