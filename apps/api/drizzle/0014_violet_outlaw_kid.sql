CREATE TABLE "alert_rule_sources" (
	"alert_rule_id" uuid NOT NULL,
	"source_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alert_rule_sources" ADD CONSTRAINT "alert_rule_sources_alert_rule_id_alert_rules_id_fk" FOREIGN KEY ("alert_rule_id") REFERENCES "public"."alert_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_rule_sources" ADD CONSTRAINT "alert_rule_sources_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alert_rule_sources_unique" ON "alert_rule_sources" USING btree ("alert_rule_id","source_id");--> statement-breakpoint
CREATE INDEX "alert_rule_sources_source_id_idx" ON "alert_rule_sources" USING btree ("source_id");