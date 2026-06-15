import { pgTable, unique, serial, text, integer, doublePrecision, jsonb, date, timestamp } from "drizzle-orm/pg-core"



export const listings = pgTable("listings", {
	id: serial().primaryKey().notNull(),
	listingId: text("listing_id"),
	address: text(),
	neighborhood: text(),
	city: text(),
	price: integer(),
	rooms: doublePrecision(),
	sqm: integer(),
	floor: text(),
	propertyType: text("property_type"),
	elevator: text(),
	phone: text(),
	mapUrl: text("map_url"),
	features: jsonb(),
	images: jsonb(),
	listingUrl: text("listing_url"),
	thumbnailUrl: text("thumbnail_url"),
	dateFound: date("date_found"),
	notifiedAt: timestamp("notified_at", { mode: 'string' }),
	lastSeen: date("last_seen"),
	priceHistory: jsonb("price_history"),
	removedAt: timestamp("removed_at", { withTimezone: true, mode: 'string' }),
	removalNotifiedAt: timestamp("removal_notified_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	unique("listings_listing_id_key").on(table.listingId),
]);

export const dailySummaries = pgTable("daily_summaries", {
	id: serial().primaryKey().notNull(),
	summaryDate: date("summary_date"),
	newCount: integer("new_count"),
	avgPrice: integer("avg_price"),
	minPrice: integer("min_price"),
	maxPrice: integer("max_price"),
	priceTrendVs7D: doublePrecision("price_trend_vs_7d"),
	topListings: jsonb("top_listings"),
	priceDrops: jsonb("price_drops"),
	createdAt: timestamp("created_at", { mode: 'string' }),
}, (table) => [
	unique("daily_summaries_summary_date_key").on(table.summaryDate),
]);

export const seenListings = pgTable("seen_listings", {
	listingId: text("listing_id").primaryKey().notNull(),
	lastSeen: date("last_seen"),
});

export const scanState = pgTable("scan_state", {
	key: text().primaryKey().notNull(),
	value: text(),
});
