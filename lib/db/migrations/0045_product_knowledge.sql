CREATE TABLE "inspiration_image_vectors" (
	"inspiration_item_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_knowledge" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"studio_id" uuid NOT NULL,
	"profile" jsonb,
	"profile_version" integer DEFAULT 0 NOT NULL,
	"profile_model" text,
	"profiled_at" timestamp with time zone,
	"attempted_at" timestamp with time zone,
	"fingerprint" text,
	"category" text,
	"sub_type" text,
	"primary_material" text,
	"colour_family" text,
	"style_tags" text[],
	"scale" text,
	"indoor_outdoor" text,
	"image_embedding" vector(1536),
	"gallery_embedding" vector(1536),
	"image_model" text,
	"image_count" integer DEFAULT 0 NOT NULL,
	"image_embedded_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inspiration_image_vectors" ADD CONSTRAINT "inspiration_image_vectors_inspiration_item_id_inspiration_items_id_fk" FOREIGN KEY ("inspiration_item_id") REFERENCES "public"."inspiration_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inspiration_image_vectors" ADD CONSTRAINT "inspiration_image_vectors_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inspiration_image_vectors" ADD CONSTRAINT "inspiration_image_vectors_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_knowledge" ADD CONSTRAINT "product_knowledge_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_knowledge" ADD CONSTRAINT "product_knowledge_studio_id_studios_id_fk" FOREIGN KEY ("studio_id") REFERENCES "public"."studios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inspiration_image_vectors_project_idx" ON "inspiration_image_vectors" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "product_knowledge_studio_category_idx" ON "product_knowledge" USING btree ("studio_id","category","sub_type");--> statement-breakpoint
CREATE INDEX "product_knowledge_studio_colour_idx" ON "product_knowledge" USING btree ("studio_id","colour_family");--> statement-breakpoint
CREATE INDEX "product_knowledge_studio_material_idx" ON "product_knowledge" USING btree ("studio_id","primary_material");--> statement-breakpoint
CREATE INDEX "product_knowledge_style_tags_idx" ON "product_knowledge" USING gin ("style_tags");--> statement-breakpoint
CREATE INDEX "product_knowledge_version_idx" ON "product_knowledge" USING btree ("profile_version");--> statement-breakpoint
CREATE INDEX "product_knowledge_image_hnsw_idx" ON "product_knowledge" USING hnsw ("image_embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "products_studio_width_idx" ON "products" USING btree ("studio_id","width_mm");