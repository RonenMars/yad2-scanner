import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";

import * as schema from "./schema";

/**
 * Read-only Neon client for Server Components and route handlers.
 *
 * Uses the `@neondatabase/serverless` HTTP driver (no connection pool) so we
 * never exhaust Neon's serverless connection limit. `DATABASE_URL` must be the
 * pooled connection string (host contains `-pooler`).
 */
const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set");
}

const sql = neon(url);

export const db = drizzle(sql, { schema });
