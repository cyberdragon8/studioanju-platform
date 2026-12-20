ALTER TABLE "photo_tours" ALTER COLUMN "plan_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "photo_tour_rooms" ADD COLUMN "source" text DEFAULT 'plan' NOT NULL;--> statement-breakpoint
ALTER TABLE "photo_tour_rooms" ADD COLUMN "stage" text;--> statement-breakpoint
ALTER TABLE "photo_tours" ADD COLUMN "build" jsonb;