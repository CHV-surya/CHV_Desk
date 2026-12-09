CREATE TABLE "department_employee_permissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"department_id" uuid NOT NULL,
	"permission_key" varchar(100) NOT NULL,
	"is_granted" boolean DEFAULT true NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_departments" ADD COLUMN "department_role" varchar(30) DEFAULT 'employee' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_departments" ADD COLUMN "department_role_granted_by" uuid;--> statement-breakpoint
ALTER TABLE "user_departments" ADD COLUMN "department_role_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "department_employee_permissions" ADD CONSTRAINT "department_employee_permissions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_employee_permissions" ADD CONSTRAINT "department_employee_permissions_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "department_employee_permissions" ADD CONSTRAINT "department_employee_permissions_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dept_emp_perm_unique_idx" ON "department_employee_permissions" USING btree ("user_id","department_id","permission_key");--> statement-breakpoint
CREATE INDEX "dept_emp_perm_user_dept_idx" ON "department_employee_permissions" USING btree ("user_id","department_id");--> statement-breakpoint
CREATE INDEX "dept_emp_perm_dept_idx" ON "department_employee_permissions" USING btree ("department_id");--> statement-breakpoint
ALTER TABLE "user_departments" ADD CONSTRAINT "user_departments_department_role_granted_by_users_id_fk" FOREIGN KEY ("department_role_granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;