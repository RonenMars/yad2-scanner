// One-time (idempotent) creation of the web-owned `listing_user_meta` table.
//
// This app has no migration runner — the scraper owns the DB schema and we only
// `drizzle-kit pull` it read-only. This table is OURS, so we create it directly.
// Run with Node's built-in env loader:  npm run db:init-meta
//
// Safe to re-run: CREATE TABLE IF NOT EXISTS is a no-op once it exists, and it
// never touches scraper-owned tables.

import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set (run with: node --env-file=.env …)");
  process.exit(1);
}

const sql = neon(url);

await sql`
  CREATE TABLE IF NOT EXISTS listing_user_meta (
    listing_id   TEXT PRIMARY KEY,
    status       TEXT NOT NULL DEFAULT 'pending',
    comment      TEXT,
    follow_up_at TIMESTAMP,
    updated_at   TIMESTAMP NOT NULL DEFAULT now()
  )
`;

console.log("✅ listing_user_meta is ready.");
