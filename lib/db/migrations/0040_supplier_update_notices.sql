CREATE TABLE "supplier_update_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"round_key" text NOT NULL,
	"recipients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" jsonb NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_update_notices_round" UNIQUE("studio_id","round_key")
);
--> statement-breakpoint
CREATE TABLE "supplier_update_settings" (
	"studio_id" uuid PRIMARY KEY NOT NULL,
	"summary_recipients" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "supplier_update_notices" ADD CONSTRAINT "supplier_update_notices_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_update_settings" ADD CONSTRAINT "supplier_update_settings_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_update_notices_studio_idx" ON "supplier_update_notices" USING btree ("studio_id","created_at");