CREATE TABLE "stock_change" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "stock_change_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"household_id" uuid NOT NULL,
	"food_id" uuid NOT NULL,
	"meal_id" uuid,
	"at" timestamp with time zone NOT NULL,
	"mode" text NOT NULL,
	"grams" double precision,
	"state" text,
	"reason" text NOT NULL,
	"voided_at" timestamp with time zone,
	CONSTRAINT "stock_change_state" CHECK ("stock_change"."state" in ('have', 'low', 'out')),
	CONSTRAINT "stock_change_mode" CHECK (("stock_change"."mode" = 'set' and num_nonnulls("stock_change"."grams", "stock_change"."state") <= 1)
        or ("stock_change"."mode" = 'delta' and "stock_change"."grams" is not null and "stock_change"."state" is null)),
	CONSTRAINT "stock_change_reason" CHECK (case "stock_change"."reason"
        when 'cooked' then "stock_change"."mode" = 'delta' and "stock_change"."grams" <= 0
        when 'check' then "stock_change"."mode" = 'set' and "stock_change"."meal_id" is null and coalesce("stock_change"."grams", 0) >= 0
        when 'bought' then "stock_change"."meal_id" is null and coalesce("stock_change"."grams" > 0, "stock_change"."state" = 'have', false)
        when 'scan' then "stock_change"."meal_id" is null and coalesce("stock_change"."grams" > 0, "stock_change"."state" = 'have', false)
        else false end),
	CONSTRAINT "stock_change_finite" CHECK ("stock_change"."grams" > '-Infinity' and "stock_change"."grams" < 'Infinity')
);
--> statement-breakpoint
ALTER TABLE "planned_meal" DROP CONSTRAINT "planned_meal_snapshot";--> statement-breakpoint
ALTER TABLE "planned_meal" ADD COLUMN "cooked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_change" ADD CONSTRAINT "stock_change_meal_id_planned_meal_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."planned_meal"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_change_food" ON "stock_change" USING btree ("household_id","food_id");--> statement-breakpoint
CREATE INDEX "stock_change_meal" ON "stock_change" USING btree ("meal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_change_one_deduction" ON "stock_change" USING btree ("meal_id","food_id") WHERE "stock_change"."voided_at" is null;--> statement-breakpoint
CREATE INDEX "planned_meal_open" ON "planned_meal" USING btree ("household_id","date") WHERE "planned_meal"."status" = 'planned';--> statement-breakpoint
ALTER TABLE "planned_meal" ADD CONSTRAINT "planned_meal_snapshot" CHECK (num_nonnulls("planned_meal"."snapshot", "planned_meal"."cooked_at") = case when "planned_meal"."status" = 'cooked' then 2 else 0 end);