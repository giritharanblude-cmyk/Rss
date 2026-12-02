ALTER TABLE "alert_rules" ADD COLUMN "topic_set_id" uuid;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_topic_set_id_topic_sets_id_fk" FOREIGN KEY ("topic_set_id") REFERENCES "public"."topic_sets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alert_rules_topic_set_id_idx" ON "alert_rules" USING btree ("topic_set_id");
