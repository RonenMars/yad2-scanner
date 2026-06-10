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

// Scheduled reminders: a JSONB array of { id, message, scheduledAt, sentAt? }.
// Written by the web app; dispatched by remind.py which stamps sentAt.
await sql`
  ALTER TABLE listing_user_meta
    ADD COLUMN IF NOT EXISTS notifications JSONB NOT NULL DEFAULT '[]'::jsonb
`;

console.log("✅ listing_user_meta is ready.");
