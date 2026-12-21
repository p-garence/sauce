ALTER TYPE "public"."feed_source" ADD VALUE 'recommended';--> statement-breakpoint
CREATE TABLE "reco_servers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(80) NOT NULL,
	"base_url" text NOT NULL,
	"api_token" text NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"enabled_algo_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cached_algorithms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"hmac_salt" varchar(128) NOT NULL,
	"last_synced_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_feeds" ADD COLUMN "reco_server_id" uuid;--> statement-breakpoint
ALTER TABLE "user_feeds" ADD COLUMN "reco_algo_id" varchar(80);--> statement-breakpoint
ALTER TABLE "user_feeds" ADD COLUMN "reco_params" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_feeds" ADD CONSTRAINT "user_feeds_reco_server_id_reco_servers_id_fk" FOREIGN KEY ("reco_server_id") REFERENCES "public"."reco_servers"("id") ON DELETE set null ON UPDATE no action;