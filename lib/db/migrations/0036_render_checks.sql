CREATE TABLE "render_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"render_id" uuid NOT NULL,
	"status" text DEFAULT 'checking' NOT NULL,
	"result" jsonb,
	"model" text,
	"cost_usd" numeric(10, 4),
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "render_checks_render_unique" UNIQUE("render_id")
);
--> statement-breakpoint
ALTER TABLE "render_checks" ADD CONSTRAINT "render_checks_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "render_checks" ADD CONSTRAINT "render_checks_render_id_renders_id_fk" FOREIGN KEY ("render_id") REFERENCES "public"."renders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "render_checks_studio_idx" ON "render_checks" USING btree ("studio_id");