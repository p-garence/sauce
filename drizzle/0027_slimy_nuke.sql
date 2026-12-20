CREATE TABLE "asset_packs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(24) NOT NULL,
	"owner_id" text NOT NULL,
	"name" varchar(50) NOT NULL,
	"description" text,
	"payload" jsonb NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"is_deleted_by_owner" boolean DEFAULT false NOT NULL,
	"is_instance_default" boolean DEFAULT false NOT NULL,
	"likes_count" integer DEFAULT 0 NOT NULL,
	"source_domain" varchar(255),
	"remote_pack_id" varchar(255),
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_asset_packs" (
	"user_id" text NOT NULL,
	"pack_id" uuid NOT NULL,
	"is_saved" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"is_default_disabled" boolean DEFAULT false NOT NULL,
	"is_liked" boolean DEFAULT false NOT NULL,
	"admin_pushed_at" timestamp,
	"saved_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_asset_packs_user_id_pack_id_pk" PRIMARY KEY("user_id","pack_id")
);
--> statement-breakpoint
ALTER TABLE "post_drafts" ADD COLUMN "attached_pack_id" uuid;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "attached_pack_id" uuid;--> statement-breakpoint
ALTER TABLE "asset_packs" ADD CONSTRAINT "asset_packs_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_asset_packs" ADD CONSTRAINT "user_asset_packs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_asset_packs" ADD CONSTRAINT "user_asset_packs_pack_id_asset_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."asset_packs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_packs_kind_owner_idx" ON "asset_packs" USING btree ("kind","owner_id","is_deleted_by_owner");--> statement-breakpoint
CREATE INDEX "asset_packs_kind_default_idx" ON "asset_packs" USING btree ("kind","is_instance_default");--> statement-breakpoint
CREATE UNIQUE INDEX "asset_packs_source_remote_uidx" ON "asset_packs" USING btree ("source_domain","remote_pack_id") WHERE "asset_packs"."source_domain" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "user_asset_packs_user_active_idx" ON "user_asset_packs" USING btree ("user_id","is_active");--> statement-breakpoint
CREATE INDEX "user_asset_packs_pack_liked_idx" ON "user_asset_packs" USING btree ("pack_id","is_liked");--> statement-breakpoint
ALTER TABLE "post_drafts" ADD CONSTRAINT "post_drafts_attached_pack_id_asset_packs_id_fk" FOREIGN KEY ("attached_pack_id") REFERENCES "public"."asset_packs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_attached_pack_id_asset_packs_id_fk" FOREIGN KEY ("attached_pack_id") REFERENCES "public"."asset_packs"("id") ON DELETE set null ON UPDATE no action;