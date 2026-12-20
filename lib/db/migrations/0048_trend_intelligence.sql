CREATE TABLE "project_trend_settings" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"mode" text DEFAULT 'default' NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheme_trend_notes" (
	"scheme_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"brief_id" uuid,
	"note" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "studio_trend_settings" (
	"studio_id" uuid PRIMARY KEY NOT NULL,
	"collect" boolean DEFAULT false NOT NULL,
	"use_products" boolean DEFAULT false NOT NULL,
	"use_finishes" boolean DEFAULT false NOT NULL,
	"strength" text DEFAULT 'subtle' NOT NULL,
	"exclude_fading" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trend_briefs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"month" date NOT NULL,
	"status" text DEFAULT 'making' NOT NULL,
	"summary" text,
	"signals" jsonb,
	"progress" text,
	"error" text,
	"model" text,
	"estimated_cost_usd" real,
	"cost_usd" real,
	"made_by" text,
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trend_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"source_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"url" text,
	"published_at" timestamp with time zone,
	"summary" text,
	"key" text NOT NULL,
	"created_by" text,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trend_items_studio_key" UNIQUE("studio_id","key")
);
--> statement-breakpoint
CREATE TABLE "trend_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"region" text NOT NULL,
	"kind" text NOT NULL,
	"website" text NOT NULL,
	"feed_url" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"notes" text,
	"last_collected_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trend_sources_studio_key" UNIQUE("studio_id","key")
);
--> statement-breakpoint
CREATE TABLE "trend_themes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"brief_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"colour_hex" text,
	"momentum" text DEFAULT 'steady' NOT NULL,
	"confidence" real DEFAULT 0.5 NOT NULL,
	"strength" real DEFAULT 0 NOT NULL,
	"evidence" jsonb DEFAULT '{"items":[],"catalogue":0,"studio":0,"pinterest":0}'::jsonb NOT NULL,
	"attributes" jsonb DEFAULT '{"materials":[],"colourFamilies":[],"styles":[],"words":[]}'::jsonb NOT NULL,
	"embedding" vector(1536),
	"position" integer DEFAULT 0 NOT NULL,
	"edited" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_trend_settings" ADD CONSTRAINT "project_trend_settings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_trend_settings" ADD CONSTRAINT "project_trend_settings_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_trend_settings" ADD CONSTRAINT "project_trend_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheme_trend_notes" ADD CONSTRAINT "scheme_trend_notes_scheme_id_room_schemes_id_fk" FOREIGN KEY ("scheme_id") REFERENCES "public"."room_schemes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheme_trend_notes" ADD CONSTRAINT "scheme_trend_notes_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scheme_trend_notes" ADD CONSTRAINT "scheme_trend_notes_brief_id_trend_briefs_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."trend_briefs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_trend_settings" ADD CONSTRAINT "studio_trend_settings_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "studio_trend_settings" ADD CONSTRAINT "studio_trend_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_briefs" ADD CONSTRAINT "trend_briefs_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_briefs" ADD CONSTRAINT "trend_briefs_made_by_users_id_fk" FOREIGN KEY ("made_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_briefs" ADD CONSTRAINT "trend_briefs_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_items" ADD CONSTRAINT "trend_items_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_items" ADD CONSTRAINT "trend_items_source_id_trend_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."trend_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_items" ADD CONSTRAINT "trend_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_sources" ADD CONSTRAINT "trend_sources_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_themes" ADD CONSTRAINT "trend_themes_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trend_themes" ADD CONSTRAINT "trend_themes_brief_id_trend_briefs_id_fk" FOREIGN KEY ("brief_id") REFERENCES "public"."trend_briefs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trend_briefs_studio_idx" ON "trend_briefs" USING btree ("studio_id","month","created_at");--> statement-breakpoint
CREATE INDEX "trend_items_studio_idx" ON "trend_items" USING btree ("studio_id","collected_at");--> statement-breakpoint
CREATE INDEX "trend_themes_brief_idx" ON "trend_themes" USING btree ("brief_id","position");--> statement-breakpoint
CREATE INDEX "trend_themes_embedding_hnsw_idx" ON "trend_themes" USING hnsw ("embedding" vector_cosine_ops);