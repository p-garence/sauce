ALTER TABLE "stories" ADD COLUMN "source_domain" varchar(255);--> statement-breakpoint
ALTER TABLE "stories" ADD COLUMN "remote_story_id" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX "stories_source_remote_uidx" ON "stories" USING btree ("source_domain","remote_story_id");