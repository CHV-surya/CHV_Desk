CREATE TABLE "bda_assignment_configs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"is_in_rotation" boolean DEFAULT false NOT NULL,
	"rotation_order" integer DEFAULT 999 NOT NULL,
	"can_upload_excel" boolean DEFAULT false NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bda_assignment_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"previous_assignee_id" uuid,
	"new_assignee_id" uuid,
	"assigned_by" uuid,
	"assignment_type" varchar(30) NOT NULL,
	"upload_batch_id" uuid,
	"notes" text,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bda_meetings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid,
	"client_name" varchar(255) NOT NULL,
	"client_phone" varchar(50) NOT NULL,
	"normalized_client_phone" varchar(30) NOT NULL,
	"meeting_title" varchar(255) NOT NULL,
	"normalized_title" varchar(255) NOT NULL,
	"meeting_date" date NOT NULL,
	"meeting_time" varchar(10) NOT NULL,
	"notes" text,
	"schedule_mode" varchar(30) DEFAULT 'one_time' NOT NULL,
	"series_id" uuid,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bda_upload_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"file_hash" varchar(64) NOT NULL,
	"idempotency_key" varchar(120),
	"total_rows" integer DEFAULT 0 NOT NULL,
	"imported_count" integer DEFAULT 0 NOT NULL,
	"exact_duplicate_count" integer DEFAULT 0 NOT NULL,
	"potential_match_count" integer DEFAULT 0 NOT NULL,
	"invalid_count" integer DEFAULT 0 NOT NULL,
	"updated_count" integer DEFAULT 0 NOT NULL,
	"distribution_summary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bda_customers" ADD COLUMN "assigned_to" uuid;--> statement-breakpoint
ALTER TABLE "bda_customers" ADD COLUMN "normalized_phone" varchar(30);--> statement-breakpoint
ALTER TABLE "bda_customers" ADD COLUMN "normalized_name" varchar(255);--> statement-breakpoint
ALTER TABLE "bda_customers" ADD COLUMN "upload_batch_id" uuid;--> statement-breakpoint
ALTER TABLE "bda_customers" ADD COLUMN "source_type" varchar(30) DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "bda_assignment_configs" ADD CONSTRAINT "bda_assignment_configs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_assignment_configs" ADD CONSTRAINT "bda_assignment_configs_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_assignment_history" ADD CONSTRAINT "bda_assignment_history_customer_id_bda_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."bda_customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_assignment_history" ADD CONSTRAINT "bda_assignment_history_previous_assignee_id_users_id_fk" FOREIGN KEY ("previous_assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_assignment_history" ADD CONSTRAINT "bda_assignment_history_new_assignee_id_users_id_fk" FOREIGN KEY ("new_assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_assignment_history" ADD CONSTRAINT "bda_assignment_history_assigned_by_users_id_fk" FOREIGN KEY ("assigned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_assignment_history" ADD CONSTRAINT "bda_assignment_history_upload_batch_id_bda_upload_batches_id_fk" FOREIGN KEY ("upload_batch_id") REFERENCES "public"."bda_upload_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_meetings" ADD CONSTRAINT "bda_meetings_customer_id_bda_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."bda_customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_meetings" ADD CONSTRAINT "bda_meetings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_upload_batches" ADD CONSTRAINT "bda_upload_batches_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bda_assignment_configs_user_id_unique_idx" ON "bda_assignment_configs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "bda_assignment_configs_rotation_idx" ON "bda_assignment_configs" USING btree ("is_in_rotation","rotation_order");--> statement-breakpoint
CREATE INDEX "bda_assignment_history_customer_idx" ON "bda_assignment_history" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "bda_assignment_history_new_assignee_idx" ON "bda_assignment_history" USING btree ("new_assignee_id");--> statement-breakpoint
CREATE INDEX "bda_assignment_history_assigned_at_idx" ON "bda_assignment_history" USING btree ("assigned_at");--> statement-breakpoint
CREATE UNIQUE INDEX "bda_meetings_dedupe_unique_idx" ON "bda_meetings" USING btree ("meeting_date","meeting_time","normalized_client_phone","normalized_title");--> statement-breakpoint
CREATE INDEX "bda_meetings_date_idx" ON "bda_meetings" USING btree ("meeting_date");--> statement-breakpoint
CREATE INDEX "bda_meetings_created_by_idx" ON "bda_meetings" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "bda_meetings_customer_id_idx" ON "bda_meetings" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "bda_meetings_series_id_idx" ON "bda_meetings" USING btree ("series_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bda_upload_batches_idempotency_key_unique_idx" ON "bda_upload_batches" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "bda_upload_batches_uploaded_by_idx" ON "bda_upload_batches" USING btree ("uploaded_by");--> statement-breakpoint
CREATE INDEX "bda_upload_batches_file_hash_idx" ON "bda_upload_batches" USING btree ("file_hash");--> statement-breakpoint
CREATE INDEX "bda_upload_batches_created_at_idx" ON "bda_upload_batches" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "bda_customers" ADD CONSTRAINT "bda_customers_assigned_to_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_customers" ADD CONSTRAINT "bda_customers_upload_batch_id_bda_upload_batches_id_fk" FOREIGN KEY ("upload_batch_id") REFERENCES "public"."bda_upload_batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bda_customers_assigned_to_idx" ON "bda_customers" USING btree ("assigned_to");--> statement-breakpoint
CREATE INDEX "bda_customers_normalized_phone_idx" ON "bda_customers" USING btree ("normalized_phone");--> statement-breakpoint
CREATE INDEX "bda_customers_normalized_name_idx" ON "bda_customers" USING btree ("normalized_name");--> statement-breakpoint
CREATE INDEX "bda_customers_upload_batch_idx" ON "bda_customers" USING btree ("upload_batch_id");