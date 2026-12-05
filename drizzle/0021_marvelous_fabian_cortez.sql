CREATE TABLE "post_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" text NOT NULL,
	"caption" text,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"custom_tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"removed_tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"visibility" "post_visibility" DEFAULT 'public' NOT NULL,
	"group_id" text,
	"icon_set_id" uuid,
	"emoji_set_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "post_drafts" ADD CONSTRAINT "post_drafts_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_drafts" ADD CONSTRAINT "post_drafts_icon_set_id_icon_sets_id_fk" FOREIGN KEY ("icon_set_id") REFERENCES "public"."icon_sets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_drafts" ADD CONSTRAINT "post_drafts_emoji_set_id_emoji_sets_id_fk" FOREIGN KEY ("emoji_set_id") REFERENCES "public"."emoji_sets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "post_drafts_author_id_idx" ON "post_drafts" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "post_drafts_author_updated_idx" ON "post_drafts" USING btree ("author_id","updated_at" DESC NULLS LAST);