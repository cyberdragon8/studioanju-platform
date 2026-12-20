CREATE TABLE "supplier_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"url" text NOT NULL,
	"lastmod" timestamp with time zone,
	"listed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_read_at" timestamp with time zone,
	CONSTRAINT "supplier_pages_supplier_url" UNIQUE("supplier_id","url")
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "source_version" text;--> statement-breakpoint
ALTER TABLE "scrape_runs" ADD COLUMN "products_changed" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "scrape_runs" ADD COLUMN "products_unchanged" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "scrape_runs" ADD COLUMN "full_refresh" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "supplier_pages" ADD CONSTRAINT "supplier_pages_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_pages" ADD CONSTRAINT "supplier_pages_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_pages_studio_idx" ON "supplier_pages" USING btree ("studio_id");