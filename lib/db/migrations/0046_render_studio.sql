ALTER TABLE "renders" ADD COLUMN "settings" jsonb;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "favourite" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "thumb_pathname" text;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "medium_pathname" text;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "large_pathname" text;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "blur" text;--> statement-breakpoint
ALTER TABLE "renders" ADD COLUMN "cost_usd" numeric(10, 4);