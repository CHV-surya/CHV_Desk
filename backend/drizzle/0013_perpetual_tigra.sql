CREATE TABLE "bda_customer_followups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"entry_type" varchar(30) DEFAULT 'follow_up' NOT NULL,
	"note" text NOT NULL,
	"follow_up_status" varchar(50),
	"next_follow_up_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bda_customer_followups" ADD CONSTRAINT "bda_customer_followups_customer_id_bda_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."bda_customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bda_customer_followups" ADD CONSTRAINT "bda_customer_followups_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bda_customer_followups_customer_created_idx" ON "bda_customer_followups" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "bda_customer_followups_author_idx" ON "bda_customer_followups" USING btree ("author_id");