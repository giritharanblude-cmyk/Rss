ALTER TABLE "users"
ADD COLUMN "dashboard_theme" jsonb NOT NULL DEFAULT '{"background":"#f7f9fb","surface":"#ffffff","text":"#1f2933","primary":"#2458c6","accent":"#2f6fed"}'::jsonb;

CREATE TABLE "favorites" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "news_item_id" uuid NOT NULL REFERENCES "news_items"("id") ON DELETE CASCADE,
  CONSTRAINT "favorites_pkey" PRIMARY KEY ("user_id", "news_item_id")
);

CREATE INDEX "favorites_news_item_id_idx" ON "favorites" USING btree ("news_item_id");
