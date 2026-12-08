CREATE TABLE "instance_identity" (
	"id" varchar(50) PRIMARY KEY DEFAULT 'default' NOT NULL,
	"public_key_pem" text NOT NULL,
	"private_key_pem" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "profile_visibility" SET DEFAULT '{"isPublicProfile":true,"bio":true,"site":false,"age":false,"genre":false,"contactEmail":false,"requireFollowRequest":false,"requireMessageApproval":false,"showFollowers":true,"showFollowing":true}'::jsonb;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "display_name" varchar(120);--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "public_key" text;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "protocol_version" varchar(20);--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "friendship_status" varchar(20) DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "last_seen_at" timestamp;--> statement-breakpoint
ALTER TABLE "instances" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "instance_settings" ADD COLUMN "federation_settings" jsonb DEFAULT '{"enabled":false}'::jsonb;