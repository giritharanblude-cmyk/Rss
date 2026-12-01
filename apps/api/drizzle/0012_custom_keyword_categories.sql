CREATE TABLE "alert_rule_keyword_categories" (
	"alert_rule_id" uuid NOT NULL,
	"keyword_category_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "keyword_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"keywords" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topic_set_keyword_categories" (
	"topic_set_id" uuid NOT NULL,
	"keyword_category_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alert_rule_keyword_categories" ADD CONSTRAINT "alert_rule_keyword_categories_alert_rule_id_alert_rules_id_fk" FOREIGN KEY ("alert_rule_id") REFERENCES "public"."alert_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_rule_keyword_categories" ADD CONSTRAINT "alert_rule_keyword_categories_keyword_category_id_keyword_categories_id_fk" FOREIGN KEY ("keyword_category_id") REFERENCES "public"."keyword_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "keyword_categories" ADD CONSTRAINT "keyword_categories_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_set_keyword_categories" ADD CONSTRAINT "topic_set_keyword_categories_topic_set_id_topic_sets_id_fk" FOREIGN KEY ("topic_set_id") REFERENCES "public"."topic_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_set_keyword_categories" ADD CONSTRAINT "topic_set_keyword_categories_keyword_category_id_keyword_categories_id_fk" FOREIGN KEY ("keyword_category_id") REFERENCES "public"."keyword_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alert_rule_keyword_categories_unique" ON "alert_rule_keyword_categories" USING btree ("alert_rule_id","keyword_category_id");--> statement-breakpoint
CREATE INDEX "alert_rule_keyword_categories_category_id_idx" ON "alert_rule_keyword_categories" USING btree ("keyword_category_id");--> statement-breakpoint
CREATE INDEX "keyword_categories_owner_user_id_idx" ON "keyword_categories" USING btree ("owner_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "keyword_categories_owner_name_unique" ON "keyword_categories" USING btree ("owner_user_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "topic_set_keyword_categories_unique" ON "topic_set_keyword_categories" USING btree ("topic_set_id","keyword_category_id");--> statement-breakpoint
CREATE INDEX "topic_set_keyword_categories_category_id_idx" ON "topic_set_keyword_categories" USING btree ("keyword_category_id");