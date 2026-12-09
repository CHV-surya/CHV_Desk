ALTER TABLE "daily_activities" ADD COLUMN "end_latitude" double precision;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "end_longitude" double precision;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "end_location_accuracy" double precision;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "end_location_captured_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "end_location_label" varchar(255);--> statement-breakpoint
ALTER TABLE "daily_activities" ADD COLUMN "end_location_address" text;