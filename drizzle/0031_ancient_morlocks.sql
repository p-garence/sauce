CREATE TABLE "federated_story_recipients" (
	"story_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "federated_story_recipients_story_id_user_id_pk" PRIMARY KEY("story_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "host_domain" varchar(255);--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "remote_chat_id" varchar(255);--> statement-breakpoint
ALTER TABLE "federated_story_recipients" ADD CONSTRAINT "federated_story_recipients_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "federated_story_recipients" ADD CONSTRAINT "federated_story_recipients_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "federated_story_recipients_user_idx" ON "federated_story_recipients" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chats_host_remote_uidx" ON "chats" USING btree ("host_domain","remote_chat_id");