CREATE TABLE "shopping_item" (
	"household_id" uuid NOT NULL,
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"food_id" uuid,
	"text" text NOT NULL,
	"grams" double precision,
	"section" text NOT NULL,
	"state" text NOT NULL,
	"origin" text NOT NULL,
	"stock_change_id" uuid,
	"meal_ids" uuid[] NOT NULL,
	"settled_by" uuid,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_item_pk" PRIMARY KEY("household_id","id"),
	CONSTRAINT "shopping_item_state" CHECK ("shopping_item"."state" in ('needed', 'have', 'bought')),
	CONSTRAINT "shopping_item_origin" CHECK ("shopping_item"."origin" = 'plan'
        or ("shopping_item"."origin" = 'manual' and num_nonnulls("shopping_item"."food_id", "shopping_item"."grams", "shopping_item"."stock_change_id") = 0
          and cardinality("shopping_item"."meal_ids") = 0)),
	CONSTRAINT "shopping_item_grams" CHECK ("shopping_item"."grams" is null or ("shopping_item"."grams" > 0 and "shopping_item"."grams" < 'Infinity' and "shopping_item"."food_id" is not null)),
	CONSTRAINT "shopping_item_settled" CHECK (("shopping_item"."settled_at" is null) = ("shopping_item"."state" = 'needed') and ("shopping_item"."settled_by" is null or "shopping_item"."settled_at" is not null)),
	CONSTRAINT "shopping_item_change" CHECK ("shopping_item"."stock_change_id" is null or "shopping_item"."state" <> 'needed')
);
--> statement-breakpoint
CREATE TABLE "shopping_list" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"calculated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "shopping_list_dates" CHECK ("shopping_list"."start_date" <= "shopping_list"."end_date")
);
--> statement-breakpoint
CREATE TABLE "shopping_op" (
	"household_id" uuid NOT NULL,
	"op_id" uuid NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "shopping_op_pk" PRIMARY KEY("household_id","op_id")
);
--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_list_id_shopping_list_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."shopping_list"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_stock_change_id_stock_change_id_fk" FOREIGN KEY ("stock_change_id") REFERENCES "public"."stock_change"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_settled_by_person_id_fk" FOREIGN KEY ("settled_by") REFERENCES "public"."person"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_list" ADD CONSTRAINT "shopping_list_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_op" ADD CONSTRAINT "shopping_op_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shopping_item_list" ON "shopping_item" USING btree ("list_id");--> statement-breakpoint
CREATE INDEX "shopping_item_settled_line" ON "shopping_item" USING btree ("household_id") WHERE "shopping_item"."food_id" is null and "shopping_item"."origin" = 'plan' and "shopping_item"."state" <> 'needed';--> statement-breakpoint
CREATE UNIQUE INDEX "shopping_item_one_change" ON "shopping_item" USING btree ("stock_change_id");--> statement-breakpoint
CREATE INDEX "shopping_list_household" ON "shopping_list" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shopping_list_one_active" ON "shopping_list" USING btree ("household_id") WHERE "shopping_list"."closed_at" is null;--> statement-breakpoint
CREATE INDEX "shopping_op_age" ON "shopping_op" USING btree ("household_id","at");