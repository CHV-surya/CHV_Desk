ALTER TABLE "daily_activities" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "location_accuracy" double precision;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "location_captured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "location_label" varchar(255);--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "location_address" text;