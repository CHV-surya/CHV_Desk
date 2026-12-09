CREATE TABLE "chat_room_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"member_role" varchar(20) DEFAULT 'member' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "chat_rooms" ALTER COLUMN "department_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_read_states" ADD COLUMN "last_read_message_id" uuid;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "room_type" varchar(20) DEFAULT 'department' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "name" varchar(120);--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "description" varchar(500);--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "direct_pair_key" varchar(80);--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "created_by" uuid;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_room_members" ADD CONSTRAINT "chat_room_members_room_id_chat_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."chat_rooms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_room_members" ADD CONSTRAINT "chat_room_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_room_members_room_user_unique_idx" ON "chat_room_members" USING btree ("room_id","user_id");--> statement-breakpoint
CREATE INDEX "chat_room_members_user_active_idx" ON "chat_room_members" USING btree ("user_id","is_active");--> statement-breakpoint
CREATE INDEX "chat_room_members_room_active_idx" ON "chat_room_members" USING btree ("room_id","is_active");--> statement-breakpoint
ALTER TABLE "chat_read_states" ADD CONSTRAINT "chat_read_states_last_read_message_id_chat_messages_id_fk" FOREIGN KEY ("last_read_message_id") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_rooms" ADD CONSTRAINT "chat_rooms_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_rooms_direct_pair_key_unique_idx" ON "chat_rooms" USING btree ("direct_pair_key") WHERE "chat_rooms"."direct_pair_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "chat_rooms_type_idx" ON "chat_rooms" USING btree ("room_type");