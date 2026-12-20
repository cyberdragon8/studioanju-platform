ALTER TABLE "products" ADD COLUMN "image_thumb_pathname" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_medium_pathname" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_large_pathname" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_width" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_height" integer;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_blur" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_colour" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "image_variants_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "thumb_pathname" text;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "medium_pathname" text;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "large_pathname" text;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "blur" text;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "colour" text;--> statement-breakpoint
ALTER TABLE "product_images" ADD COLUMN "variants_checked_at" timestamp with time zone;