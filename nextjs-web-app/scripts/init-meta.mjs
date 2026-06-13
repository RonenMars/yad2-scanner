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

// Multiple comments per listing: an append-only JSONB thread of
// { id, body, createdAt }. The legacy `comment` column is retained for
// back-compat and surfaced when the thread is empty (see hydrateComments).
await sql`
  ALTER TABLE listing_user_meta
    ADD COLUMN IF NOT EXISTS comments JSONB NOT NULL DEFAULT '[]'::jsonb
`;

// One-time backfill: fold an existing single comment into the thread so it is
// editable/deletable like any other. Idempotent — only touches rows whose
// thread is still empty.
await sql`
  UPDATE listing_user_meta
  SET comments = jsonb_build_array(
    jsonb_build_object(
      'id', gen_random_uuid()::text,
      'body', comment,
      'createdAt', to_char(updated_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
  )
  WHERE comment IS NOT NULL
    AND comment <> ''
    AND comments = '[]'::jsonb
`;

await sql`
  ALTER TABLE listing_user_meta
    ADD COLUMN IF NOT EXISTS notifications JSONB NOT NULL DEFAULT '[]'::jsonb
`;

await sql`
  CREATE TABLE IF NOT EXISTS scan_settings (
    id                    INT PRIMARY KEY DEFAULT 1,
    price_min             INT NOT NULL DEFAULT 6000,
    price_max             INT NOT NULL DEFAULT 9000,
    rooms_min             FLOAT NOT NULL DEFAULT 4,
    rooms_max             FLOAT NOT NULL DEFAULT 5,
    area                  INT NOT NULL DEFAULT 8,
    require_balcony       BOOLEAN NOT NULL DEFAULT TRUE,
    require_shelter       BOOLEAN NOT NULL DEFAULT TRUE,
    require_warehouse     BOOLEAN NOT NULL DEFAULT TRUE,
    required_features     JSONB NOT NULL DEFAULT '[]',
    quiet_start           TEXT NOT NULL DEFAULT '23:30',
    quiet_end             TEXT NOT NULL DEFAULT '08:30',
    scan_interval_minutes INT NOT NULL DEFAULT 180,
    updated_at            TIMESTAMPTZ DEFAULT NOW()
  )
`;

await sql`INSERT INTO scan_settings (id) VALUES (1) ON CONFLICT DO NOTHING`;

// Add columns that may be missing if the table was created by an older scraper version.
await sql`ALTER TABLE scan_settings ADD COLUMN IF NOT EXISTS quiet_start TEXT NOT NULL DEFAULT '23:30'`;
await sql`ALTER TABLE scan_settings ADD COLUMN IF NOT EXISTS quiet_end TEXT NOT NULL DEFAULT '08:30'`;
await sql`ALTER TABLE scan_settings ADD COLUMN IF NOT EXISTS scan_interval_minutes INT NOT NULL DEFAULT 180`;

console.log("✅ listing_user_meta is ready.");
console.log("✅ scan_settings is ready.");
