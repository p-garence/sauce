CREATE TYPE "public"."comment_visibility" AS ENUM('inherit', 'public', 'network', 'followers', 'private');--> statement-breakpoint
CREATE TABLE "federation_inbox_log" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"source_domain" varchar(255) NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"received_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "federation_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_domain" varchar(255) NOT NULL,
	"event_type" varchar(50) NOT NULL,
	"payload" jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_retry_at" timestamp DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"sent_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "remote_message_id" varchar(255);--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "source_domain" varchar(255);--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "remote_comment_id" varchar(255);--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "revoked_remotely_at" timestamp;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "comment_visibility" "comment_visibility" DEFAULT 'inherit' NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "source_domain" varchar(255);--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "remote_post_id" varchar(255);--> statement-breakpoint
CREATE INDEX "fed_inbox_log_received_idx" ON "federation_inbox_log" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "fed_outbox_status_retry_idx" ON "federation_outbox" USING btree ("status","next_retry_at");--> statement-breakpoint
CREATE INDEX "fed_outbox_target_created_idx" ON "federation_outbox" USING btree ("target_domain","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_chat_remote_uidx" ON "messages" USING btree ("chat_id","remote_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "comments_source_remote_uidx" ON "comments" USING btree ("source_domain","remote_comment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "posts_source_remote_uidx" ON "posts" USING btree ("source_domain","remote_post_id");