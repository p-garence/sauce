ALTER TYPE "public"."feed_source" ADD VALUE 'friends_network';--> statement-breakpoint
CREATE TABLE "federated_feed_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_domain" varchar(255) NOT NULL,
	"remote_post_id" varchar(255) NOT NULL,
	"author_username" varchar(255) NOT NULL,
	"payload" jsonb NOT NULL,
	"published_at" timestamp NOT NULL,
	"fetched_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "username" SET DATA TYPE varchar(255);--> statement-breakpoint
ALTER TABLE "instance_settings" ALTER COLUMN "federation_settings" SET DEFAULT '{"enabled":false,"feedCacheStrategy":"memory","feedCacheTtlSeconds":120,"directorySyncIntervalMinutes":15,"remoteFetchTimeoutMs":3000,"mediaCacheMaxBytes":536870912,"mediaCacheTtlHours":24}'::jsonb;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "is_remote" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "home_domain" varchar(255);--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "remote_actor_id" varchar(512);--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "synced_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "fed_feed_cache_domain_post_uidx" ON "federated_feed_cache" USING btree ("source_domain","remote_post_id");--> statement-breakpoint
CREATE INDEX "fed_feed_cache_domain_pub_idx" ON "federated_feed_cache" USING btree ("source_domain","published_at");--> statement-breakpoint
CREATE INDEX "fed_feed_cache_expires_idx" ON "federated_feed_cache" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_remote_actor_id_unique" UNIQUE("remote_actor_id");