CREATE TYPE "public"."picture_source" AS ENUM('site_photo', 'visit_photo', 'floor_plan', 'render', 'tour_room', 'inspiration');--> statement-breakpoint
CREATE TYPE "public"."picture_status" AS ENUM('pending', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "project_pictures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"studio_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"room_id" uuid,
	"source" "picture_source" NOT NULL,
	"source_id" uuid NOT NULL,
	"pathname" text NOT NULL,
	"status" "picture_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"understanding" jsonb,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"text" text,
	"embedding" vector(1536),
	"model" text,
	"cost_usd" numeric(10, 4),
	"error" text,
	"understood_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_pictures" ADD CONSTRAINT "project_pictures_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_pictures" ADD CONSTRAINT "project_pictures_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_pictures" ADD CONSTRAINT "project_pictures_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_pictures_source_idx" ON "project_pictures" USING btree ("source","source_id");--> statement-breakpoint
CREATE INDEX "project_pictures_project_idx" ON "project_pictures" USING btree ("studio_id","project_id","source");--> statement-breakpoint
CREATE INDEX "project_pictures_status_idx" ON "project_pictures" USING btree ("status","attempts");--> statement-breakpoint
CREATE INDEX "project_pictures_embedding_hnsw_idx" ON "project_pictures" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "project_pictures_tags_idx" ON "project_pictures" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "project_pictures_text_trgm_idx" ON "project_pictures" USING gin ("text" gin_trgm_ops);