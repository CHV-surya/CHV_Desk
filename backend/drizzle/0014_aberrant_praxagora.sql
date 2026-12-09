CREATE TABLE "monthly_client_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"client_name_snapshot" varchar(255) NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"monthly_payment" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"pending_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monthly_employee_salaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"registered_employee_id" uuid,
	"manual_employee_id" uuid,
	"employee_name_snapshot" varchar(255) NOT NULL,
	"employee_type" varchar(20) NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"salary_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "monthly_emp_sal_exactly_one_emp_chk" CHECK (("monthly_employee_salaries"."registered_employee_id" IS NOT NULL AND "monthly_employee_salaries"."manual_employee_id" IS NULL) OR ("monthly_employee_salaries"."registered_employee_id" IS NULL AND "monthly_employee_salaries"."manual_employee_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "monthly_expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"expense_category_id" uuid NOT NULL,
	"expense_name_snapshot" varchar(255) NOT NULL,
	"year" integer NOT NULL,
	"month" integer NOT NULL,
	"amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"default_monthly_payment" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_employee_defaults" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"default_monthly_salary" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"default_monthly_salary" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_expense_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"normalized_name" varchar(255) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "monthly_client_payments" ADD CONSTRAINT "monthly_client_payments_client_id_payment_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."payment_clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_employee_salaries" ADD CONSTRAINT "monthly_employee_salaries_registered_employee_id_users_id_fk" FOREIGN KEY ("registered_employee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_employee_salaries" ADD CONSTRAINT "monthly_employee_salaries_manual_employee_id_payment_employees_id_fk" FOREIGN KEY ("manual_employee_id") REFERENCES "public"."payment_employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monthly_expenses" ADD CONSTRAINT "monthly_expenses_expense_category_id_payment_expense_categories_id_fk" FOREIGN KEY ("expense_category_id") REFERENCES "public"."payment_expense_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_employee_defaults" ADD CONSTRAINT "payment_employee_defaults_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_client_payments_unique_idx" ON "monthly_client_payments" USING btree ("client_id","year","month");--> statement-breakpoint
CREATE INDEX "monthly_client_payments_period_idx" ON "monthly_client_payments" USING btree ("year","month");--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_emp_sal_reg_unique_idx" ON "monthly_employee_salaries" USING btree ("registered_employee_id","year","month") WHERE "monthly_employee_salaries"."registered_employee_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_emp_sal_man_unique_idx" ON "monthly_employee_salaries" USING btree ("manual_employee_id","year","month") WHERE "monthly_employee_salaries"."manual_employee_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "monthly_emp_sal_period_idx" ON "monthly_employee_salaries" USING btree ("year","month");--> statement-breakpoint
CREATE UNIQUE INDEX "monthly_expenses_unique_idx" ON "monthly_expenses" USING btree ("expense_category_id","year","month");--> statement-breakpoint
CREATE INDEX "monthly_expenses_period_idx" ON "monthly_expenses" USING btree ("year","month");--> statement-breakpoint
CREATE INDEX "payment_clients_active_idx" ON "payment_clients" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "payment_clients_name_idx" ON "payment_clients" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_emp_defaults_user_unique_idx" ON "payment_employee_defaults" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "payment_employees_active_idx" ON "payment_employees" USING btree ("is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_expense_categories_norm_name_unique_idx" ON "payment_expense_categories" USING btree ("normalized_name");--> statement-breakpoint
CREATE INDEX "payment_expense_categories_active_idx" ON "payment_expense_categories" USING btree ("is_active");