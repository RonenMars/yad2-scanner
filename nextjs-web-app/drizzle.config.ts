import "dotenv/config";
import { defineConfig } from "drizzle-kit";

/**
 * Read-only introspection config.
 *
 * The scraper owns every write to this database. This app only ever runs
 * `drizzle-kit pull` to regenerate `src/db/schema.ts` from the live schema.
 * Never `generate`/`push`/`migrate` against these tables.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./src/db",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
