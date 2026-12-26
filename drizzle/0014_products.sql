CREATE TABLE "product" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"food_id" uuid NOT NULL,
	"package_grams" double precision,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_code" UNIQUE("household_id","code"),
	CONSTRAINT "product_grams" CHECK ("product"."package_grams" > 0 and "product"."package_grams" < 'Infinity')
);
--> statement-breakpoint
CREATE TABLE "product_scan" (
	"household_id" uuid NOT NULL,
	"op_id" uuid NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "product_scan_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" uuid NOT NULL,
	"food_id" uuid NOT NULL,
	"grams" double precision,
	"stock_change_id" uuid,
	"effect" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"taken_back_at" timestamp with time zone,
	"is_closed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "product_scan_pk" PRIMARY KEY("household_id","op_id"),
	CONSTRAINT "product_scan_grams" CHECK ("product_scan"."grams" > 0 and "product_scan"."grams" < 'Infinity'),
	CONSTRAINT "product_scan_effect" CHECK ("product_scan"."effect" in ('none', 'ticked', 'counted', 'included')),
	CONSTRAINT "product_scan_taken_back" CHECK ("product_scan"."taken_back_at" is null or "product_scan"."stock_change_id" is null)
);
--> statement-breakpoint
ALTER TABLE "shopping_item" ADD COLUMN "ticked_grams" double precision;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD COLUMN "is_assumed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shopping_item" ADD COLUMN "after_scan" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product" ADD CONSTRAINT "product_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_scan" ADD CONSTRAINT "product_scan_household_id_household_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."household"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_scan" ADD CONSTRAINT "product_scan_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_scan" ADD CONSTRAINT "product_scan_food_id_food_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."food"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_scan" ADD CONSTRAINT "product_scan_stock_change_id_stock_change_id_fk" FOREIGN KEY ("stock_change_id") REFERENCES "public"."stock_change"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_scan_food" ON "product_scan" USING btree ("household_id","food_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_scan_one_change" ON "product_scan" USING btree ("stock_change_id");--> statement-breakpoint
ALTER TABLE "shopping_item" ADD CONSTRAINT "shopping_item_ticked" CHECK ("shopping_item"."ticked_grams" is null or ("shopping_item"."ticked_grams" > 0 and "shopping_item"."ticked_grams" < 'Infinity'
        and "shopping_item"."state" = 'bought' and "shopping_item"."grams" is not null and "shopping_item"."stock_change_id" is not null));--> statement-breakpoint
-- What was ticked so far counts as said by a person, as that never counts anything twice. Without what was bought
-- before the household switched how it tracks the food, which has left a change without an amount.
UPDATE "shopping_item" SET "ticked_grams" = "shopping_item"."grams" FROM "stock_change" "bought"
WHERE "bought"."id" = "shopping_item"."stock_change_id" AND "shopping_item"."state" = 'bought' AND "shopping_item"."grams" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "stock_change" "later"
    WHERE "later"."household_id" = "bought"."household_id" AND "later"."food_id" = "bought"."food_id"
      AND "later"."seq" > "bought"."seq" AND "later"."grams" IS NULL
  );
