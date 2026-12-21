CREATE TABLE "product_galleries" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"source_urls" text[] DEFAULT '{}' NOT NULL,
	"listed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"copied_at" timestamp with time zone,
	"copy_failures" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "product_galleries" ADD CONSTRAINT "product_galleries_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_galleries" ADD CONSTRAINT "product_galleries_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_galleries_studio_idx" ON "product_galleries" USING btree ("studio_id");--> statement-breakpoint
-- Added by hand: a clipped product could hold the same picture address twice. The later copy is dropped so the unique index can be made.
DELETE FROM "product_images" a USING "product_images" b WHERE a."product_id" = b."product_id" AND a."source_url" = b."source_url" AND (a."created_at", a."id") > (b."created_at", b."id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_images_product_source_unique" ON "product_images" USING btree ("product_id","source_url");--> statement-breakpoint
CREATE INDEX "product_images_studio_source_idx" ON "product_images" USING btree ("studio_id","source_url");