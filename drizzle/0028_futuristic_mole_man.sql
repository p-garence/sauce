ALTER TABLE "emoji_sets" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_saved_emoji_sets" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "icon_sets" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user_saved_icon_sets" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "emoji_sets" CASCADE;--> statement-breakpoint
DROP TABLE "user_saved_emoji_sets" CASCADE;--> statement-breakpoint
DROP TABLE "icon_sets" CASCADE;--> statement-breakpoint
DROP TABLE "user_saved_icon_sets" CASCADE;--> statement-breakpoint
ALTER TABLE "post_drafts" DROP CONSTRAINT IF EXISTS "post_drafts_icon_set_id_icon_sets_id_fk";
--> statement-breakpoint
ALTER TABLE "post_drafts" DROP CONSTRAINT IF EXISTS "post_drafts_emoji_set_id_emoji_sets_id_fk";
--> statement-breakpoint
ALTER TABLE "posts" DROP CONSTRAINT IF EXISTS "posts_icon_set_id_icon_sets_id_fk";
--> statement-breakpoint
ALTER TABLE "posts" DROP CONSTRAINT IF EXISTS "posts_emoji_set_id_emoji_sets_id_fk";
--> statement-breakpoint
ALTER TABLE "instance_settings" DROP CONSTRAINT IF EXISTS "instance_settings_default_icon_set_id_icon_sets_id_fk";
--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "active_icon_set_id";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "active_emoji_set_id";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "active_emoji_set_ids";--> statement-breakpoint
ALTER TABLE "user" DROP COLUMN "disabled_emoji_set_ids";--> statement-breakpoint
ALTER TABLE "post_drafts" DROP COLUMN "icon_set_id";--> statement-breakpoint
ALTER TABLE "post_drafts" DROP COLUMN "emoji_set_id";--> statement-breakpoint
ALTER TABLE "posts" DROP COLUMN "icon_set_id";--> statement-breakpoint
ALTER TABLE "posts" DROP COLUMN "emoji_set_id";--> statement-breakpoint
ALTER TABLE "instance_settings" DROP COLUMN "default_icon_set_id";--> statement-breakpoint
ALTER TABLE "instance_settings" DROP COLUMN "default_emoji_set_ids";