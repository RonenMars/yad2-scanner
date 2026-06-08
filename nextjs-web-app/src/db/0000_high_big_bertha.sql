-- Current sql file was generated after introspecting the database
-- If you want to run this migration please uncomment this code before executing migrations
/*
CREATE TABLE "listings" (
	"id" serial PRIMARY KEY NOT NULL,
	"listing_id" text,
	"address" text,
	"neighborhood" text,
	"city" text,
	"price" integer,
	"rooms" double precision,
	"sqm" integer,
	"floor" text,
	"property_type" text,
	"elevator" text,
	"phone" text,
	"map_url" text,
	"features" jsonb,
	"listing_url" text,
	"thumbnail_url" text,
	"date_found" date,
	"notified_at" timestamp,
	"last_seen" date,
	"price_history" jsonb,
	CONSTRAINT "listings_listing_id_key" UNIQUE("listing_id")
);
--> statement-breakpoint
CREATE TABLE "daily_summaries" (
	"id" serial PRIMARY KEY NOT NULL,
	"summary_date" date,
	"new_count" integer,
	"avg_price" integer,
	"min_price" integer,
	"max_price" integer,
	"price_trend_vs_7d" double precision,
	"top_listings" jsonb,
	"price_drops" jsonb,
	"created_at" timestamp,
	CONSTRAINT "daily_summaries_summary_date_key" UNIQUE("summary_date")
);
--> statement-breakpoint
CREATE TABLE "seen_listings" (
	"listing_id" text PRIMARY KEY NOT NULL,
	"last_seen" date
);
--> statement-breakpoint
CREATE TABLE "scan_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text
);

*/