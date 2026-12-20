CREATE TABLE "supplier_logos" (
	"supplier_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"logo_blob_pathname" text,
	"logo_content_type" text,
	"logo_source_url" text,
	"logo_source" text DEFAULT 'auto' NOT NULL,
	"logo_background" text,
	"logo_fetched_at" timestamp with time zone,
	"logo_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "supplier_logos" ADD CONSTRAINT "supplier_logos_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_logos" ADD CONSTRAINT "supplier_logos_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_logos_studio_idx" ON "supplier_logos" USING btree ("studio_id");