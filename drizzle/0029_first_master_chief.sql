ALTER TABLE "user" ADD COLUMN "moved_to_handle" varchar(255);--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "moved_to_actor_id" varchar(512);--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "moved_at" timestamp;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "authorized_move_from_handle" varchar(255);--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "imported_origin_key" varchar(255);--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "imported_origin_key" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX "posts_author_imported_origin_uidx" ON "posts" USING btree ("author_id","imported_origin_key");--> statement-breakpoint
CREATE UNIQUE INDEX "stories_author_imported_origin_uidx" ON "stories" USING btree ("author_id","imported_origin_key");