"""
db.py — Neon PostgreSQL operations + local JSON fallback.

Design (logged decision):
- `listings`      : the rich table from the spec, holding ONLY listings that
                    matched the feature filter. notified_at IS NULL therefore
                    means "matched & not yet notified" — the single source of
                    truth for notification eligibility. date_found lets the
                    daily summary count "new matching apartments today".
- `seen_listings`: every listing_id ever observed (matched or not). This exists
                    purely to satisfy "visit detail pages ONLY for new listings"
                    — without it, non-matching listings would be re-detailed on
                    every run.
- `daily_summaries`: as specified, one row per day.
- `scan_state`   : key/value (last_run_at, last_run_quiet) used to title the
                    first post-quiet flush "🌅 סיכום לילה".

If Neon is unreachable we transparently fall back to listings_backup.json and
mirror the same method surface; the next successful DB run syncs the backup in.
"""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta, timezone
from pathlib import Path


try:
    import psycopg2
    import psycopg2.extras
except Exception:  # noqa: BLE001 — allow import even if not installed yet
    psycopg2 = None

log = logging.getLogger("yad2.db")

PROJECT_DIR = Path(__file__).resolve().parent
BACKUP_PATH = PROJECT_DIR / "listings_backup.json"
LOGS_DIR = PROJECT_DIR / "logs"
LOGS_DIR.mkdir(exist_ok=True)

DDL = """
CREATE TABLE IF NOT EXISTS listings (
  id SERIAL PRIMARY KEY,
  listing_id TEXT UNIQUE,
  address TEXT, neighborhood TEXT, city TEXT,
  price INT, rooms FLOAT, sqm INT, floor TEXT, property_type TEXT,
  elevator TEXT, phone TEXT, map_url TEXT,
  features JSONB,
  images JSONB,
  listing_url TEXT, thumbnail_url TEXT,
  date_found DATE,
  notified_at TIMESTAMP,
  last_seen DATE,
  price_history JSONB,
  removed_at TIMESTAMPTZ,
  removal_notified_at TIMESTAMPTZ
);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS elevator TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS map_url TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS removal_notified_at TIMESTAMPTZ;
ALTER TABLE listings ALTER COLUMN last_seen TYPE TIMESTAMPTZ USING last_seen::TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS reopened_notified_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS price_changed_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS price_change_notified_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS images JSONB;
CREATE TABLE IF NOT EXISTS daily_summaries (
  id SERIAL PRIMARY KEY,
  summary_date DATE UNIQUE,
  new_count INT, avg_price INT, min_price INT, max_price INT,
  price_trend_vs_7d FLOAT,
  top_listings JSONB, price_drops JSONB,
  created_at TIMESTAMP
);
CREATE TABLE IF NOT EXISTS seen_listings (
  listing_id TEXT PRIMARY KEY,
  last_seen DATE
);
CREATE TABLE IF NOT EXISTS scan_state (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS notification_settings (
  chat_id TEXT PRIMARY KEY,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  schedule_preset TEXT NOT NULL DEFAULT 'default',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS scan_settings (
  id INT PRIMARY KEY DEFAULT 1,
  price_min INT NOT NULL DEFAULT 6000,
  price_max INT NOT NULL DEFAULT 9000,
  rooms_min FLOAT NOT NULL DEFAULT 4,
  rooms_max FLOAT NOT NULL DEFAULT 5,
  area INT NOT NULL DEFAULT 8,
  require_balcony BOOLEAN NOT NULL DEFAULT TRUE,
  require_shelter BOOLEAN NOT NULL DEFAULT TRUE,
  require_warehouse BOOLEAN NOT NULL DEFAULT TRUE,
  required_features JSONB NOT NULL DEFAULT '[]',
  quiet_start TEXT NOT NULL DEFAULT '23:30',
  quiet_end TEXT NOT NULL DEFAULT '08:30',
  scan_interval_minutes INT NOT NULL DEFAULT 180,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
INSERT INTO scan_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS audit_log (
  id         BIGSERIAL PRIMARY KEY,
  ts         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event_type TEXT NOT NULL,
  actor      TEXT NOT NULL DEFAULT 'scanner',
  listing_id TEXT,
  payload    JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS audit_log_ts_idx        ON audit_log (ts DESC);
CREATE INDEX IF NOT EXISTS audit_log_event_type_idx ON audit_log (event_type);
CREATE INDEX IF NOT EXISTS audit_log_listing_id_idx ON audit_log (listing_id) WHERE listing_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS app_log (
  id       BIGSERIAL PRIMARY KEY,
  ts       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  run_id   TEXT,
  level    TEXT NOT NULL,
  logger   TEXT NOT NULL,
  message  TEXT NOT NULL,
  payload  JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS app_log_ts_idx     ON app_log (ts DESC);
CREATE INDEX IF NOT EXISTS app_log_run_id_idx ON app_log (run_id) WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS app_log_level_idx  ON app_log (level);
"""

LISTING_COLS = ["listing_id", "address", "neighborhood", "city", "price",
                "rooms", "sqm", "floor", "property_type", "elevator", "phone",
                "map_url", "features", "images",
                "listing_url", "thumbnail_url", "date_found", "notified_at",
                "last_seen", "price_history"]


def _today() -> date:
    # date passed explicitly from scan.py for tz-correctness; this is a fallback.
    return datetime.now().date()


class Store:
    def __init__(self, database_url: str | None = None):
        import os
        self.url = database_url or os.environ.get("DATABASE_URL")
        self.conn = None
        self.backup = None  # loaded lazily in fallback mode
        self._connect()

    # ------------------------------------------------------------------ #
    # connection / fallback
    # ------------------------------------------------------------------ #
    def _connect(self):
        if not self.url or psycopg2 is None:
            log.warning("no DATABASE_URL or psycopg2 -> JSON fallback mode")
            self._enter_fallback()
            return
        try:
            log.debug("connecting to Neon (timeout=15s) url=***%s", self.url[-20:] if self.url else "")
            self.conn = psycopg2.connect(self.url, connect_timeout=15)
            self.conn.autocommit = True
            with self.conn.cursor() as cur:
                cur.execute(DDL)
            log.info("connected to Neon PostgreSQL")
            self._sync_backup_if_any()
        except Exception as e:  # noqa: BLE001
            log.warning("DB connect failed (%s) -> JSON fallback mode", e)
            self.conn = None
            self._enter_fallback()

    @property
    def fallback(self) -> bool:
        return self.conn is None

    def _enter_fallback(self):
        if BACKUP_PATH.exists():
            try:
                self.backup = json.loads(BACKUP_PATH.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                self.backup = None
        if not self.backup:
            self.backup = {"listings": {}, "seen": {}, "daily_summaries": {},
                           "state": {}, "notification_settings": {},
                           "scan_settings": {}}
        self.insert_audit_event("db.fallback", "scanner", None, {"reason": "db_unavailable"})

    def _save_backup(self):
        BACKUP_PATH.write_text(
            json.dumps(self.backup, ensure_ascii=False, indent=1, default=str),
            encoding="utf-8")

    def _sync_backup_if_any(self):
        """On a successful DB connect, push any locally-buffered backup into the
        DB, then archive it so we do not double-apply."""
        if not BACKUP_PATH.exists():
            return
        try:
            data = json.loads(BACKUP_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            return
        log.info("syncing local backup into DB (%s listings, %s seen)",
                 len(data.get("listings", {})), len(data.get("seen", {})))
        with self.conn.cursor() as cur:
            for sid, ls in data.get("seen", {}).items():
                cur.execute(
                    "INSERT INTO seen_listings(listing_id,last_seen) VALUES(%s,%s) "
                    "ON CONFLICT (listing_id) DO UPDATE SET last_seen=EXCLUDED.last_seen",
                    (sid, ls))
            for lid, row in data.get("listings", {}).items():
                cur.execute(
                    "INSERT INTO listings (listing_id,address,neighborhood,city,"
                    "price,rooms,sqm,floor,property_type,elevator,phone,map_url,features,images,"
                    "listing_url,thumbnail_url,date_found,notified_at,last_seen,"
                    "price_history) "
                    "VALUES (%(listing_id)s,%(address)s,%(neighborhood)s,%(city)s,"
                    "%(price)s,%(rooms)s,%(sqm)s,%(floor)s,%(property_type)s,"
                    "%(elevator)s,%(phone)s,%(map_url)s,%(features)s,%(images)s,%(listing_url)s,"
                    "%(thumbnail_url)s,%(date_found)s,"
                    "%(notified_at)s,%(last_seen)s,%(price_history)s) "
                    "ON CONFLICT (listing_id) DO NOTHING",
                    self._row_for_sql(row))
        BACKUP_PATH.replace(BACKUP_PATH.with_suffix(".json.synced"))
        log.info("backup synced and archived")

    @staticmethod
    def _row_for_sql(row: dict) -> dict:
        r = dict(row)
        r.setdefault("elevator", None)
        r.setdefault("phone", None)
        r.setdefault("map_url", None)
        r["features"] = json.dumps(r.get("features") or [], ensure_ascii=False)
        r["images"] = json.dumps(r.get("images") or [], ensure_ascii=False)
        r["price_history"] = json.dumps(r.get("price_history") or [],
                                        ensure_ascii=False)
        return r

    # ------------------------------------------------------------------ #
    # reads
    # ------------------------------------------------------------------ #
    def known_listing_ids(self) -> set:
        if self.fallback:
            return set(self.backup["seen"].keys())
        with self.conn.cursor() as cur:
            cur.execute("SELECT listing_id FROM seen_listings")
            return {r[0] for r in cur.fetchall()}

    def get_unnotified(self) -> list:
        if self.fallback:
            return [r for r in self.backup["listings"].values()
                    if not r.get("notified_at")]
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM listings WHERE notified_at IS NULL "
                        "ORDER BY price NULLS LAST")
            return [dict(r) for r in cur.fetchall()]

    def listings_found_on(self, day: date) -> list:
        if self.fallback:
            return [r for r in self.backup["listings"].values()
                    if str(r.get("date_found")) == str(day)]
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM listings WHERE date_found = %s", (day,))
            return [dict(r) for r in cur.fetchall()]

    def avg_price_between(self, start: date, end: date):
        """Avg price of listings found in [start, end]. Returns (avg, distinct_days)."""
        if self.fallback:
            rows = [r for r in self.backup["listings"].values()
                    if r.get("price") and start <= _as_date(r.get("date_found")) <= end]
            if not rows:
                return None, 0
            days = {str(r.get("date_found")) for r in rows}
            return sum(r["price"] for r in rows) / len(rows), len(days)
        with self.conn.cursor() as cur:
            cur.execute("SELECT AVG(price), COUNT(DISTINCT date_found) "
                        "FROM listings WHERE date_found BETWEEN %s AND %s "
                        "AND price IS NOT NULL", (start, end))
            avg, days = cur.fetchone()
            return (float(avg) if avg is not None else None), int(days or 0)

    def recent_price_drops(self, since: date) -> list:
        """Listings whose price_history shows a decrease, seen since `since`."""
        rows = (self.backup["listings"].values() if self.fallback
                else self._all_listings_seen_since(since))
        drops = []
        for r in rows:
            ph = r.get("price_history") or []
            if isinstance(ph, str):
                ph = json.loads(ph)
            if len(ph) >= 2 and ph[-1].get("price") and ph[-2].get("price"):
                delta = ph[-1]["price"] - ph[-2]["price"]
                if delta < 0:
                    d = dict(r)
                    d["delta"] = delta
                    drops.append(d)
        return drops

    def _all_listings_seen_since(self, since: date) -> list:
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM listings WHERE last_seen >= %s", (since,))
            return [dict(r) for r in cur.fetchall()]

    def summary_exists(self, day: date) -> bool:
        if self.fallback:
            return str(day) in self.backup["daily_summaries"]
        with self.conn.cursor() as cur:
            cur.execute("SELECT 1 FROM daily_summaries WHERE summary_date=%s", (day,))
            return cur.fetchone() is not None

    # ------------------------------------------------------------------ #
    # writes
    # ------------------------------------------------------------------ #
    def upsert_listings(self, listings: list, matched_ids: set, today: date):
        """Record every seen listing; insert NEW matched ones into `listings`
        (notified_at NULL); update last_seen / price_history for ones already in
        `listings`."""
        n_insert = n_update = n_seen_only = 0
        for x in listings:
            lid = x["listing_id"]
            self._upsert_seen(lid, today)
            if self._listing_exists(lid):
                self._update_existing(x, today)
                n_update += 1
            elif lid in matched_ids:
                self._insert_matched(x, today)
                n_insert += 1
            else:
                n_seen_only += 1
        log.debug("upsert_listings: total=%d inserted=%d updated=%d seen_only=%d",
                  len(listings), n_insert, n_update, n_seen_only)
        if self.fallback:
            self._save_backup()

    def _listing_exists(self, lid: str) -> bool:
        if self.fallback:
            return lid in self.backup["listings"]
        with self.conn.cursor() as cur:
            cur.execute("SELECT 1 FROM listings WHERE listing_id=%s", (lid,))
            return cur.fetchone() is not None

    def _upsert_seen(self, lid: str, today: date):
        if self.fallback:
            self.backup["seen"][lid] = str(today)
            return
        with self.conn.cursor() as cur:
            cur.execute(
                "INSERT INTO seen_listings(listing_id,last_seen) VALUES(%s,%s) "
                "ON CONFLICT (listing_id) DO UPDATE SET last_seen=EXCLUDED.last_seen",
                (lid, today))

    def _insert_matched(self, x: dict, today: date):
        log.debug("inserting matched listing: id=%s price=%s addr=%s city=%s features=%s",
                  x.get("listing_id"), x.get("price"), x.get("address"),
                  x.get("city"), x.get("features"))
        row = {
            "listing_id": x["listing_id"], "address": x.get("address"),
            "neighborhood": x.get("neighborhood"), "city": x.get("city"),
            "price": x.get("price"), "rooms": x.get("rooms"),
            "sqm": x.get("sqm"), "floor": x.get("floor"),
            "property_type": x.get("property_type"),
            "elevator": x.get("elevator"),
            "phone": x.get("phone"), "map_url": x.get("map_url"),
            "features": x.get("features") or [],
            "images": x.get("images") or [],
            "listing_url": x.get("listing_url"),
            "thumbnail_url": x.get("thumbnail_url"),
            "date_found": str(today), "notified_at": None,
            "last_seen": datetime.now(timezone.utc).isoformat(),
            "price_history": [{"date": str(today), "price": x.get("price")}],
        }
        if self.fallback:
            self.backup["listings"][x["listing_id"]] = row
        else:
            with self.conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO listings (listing_id,address,neighborhood,city,price,"
                    "rooms,sqm,floor,property_type,elevator,phone,map_url,features,images,"
                    "listing_url,thumbnail_url,date_found,notified_at,last_seen,price_history) VALUES "
                    "(%(listing_id)s,%(address)s,%(neighborhood)s,%(city)s,%(price)s,"
                    "%(rooms)s,%(sqm)s,%(floor)s,%(property_type)s,%(elevator)s,%(phone)s,"
                    "%(map_url)s,%(features)s,%(images)s,"
                    "%(listing_url)s,%(thumbnail_url)s,%(date_found)s,%(notified_at)s,"
                    "NOW(),%(price_history)s) ON CONFLICT (listing_id) DO NOTHING",
                    self._row_for_sql(row))
        self.insert_audit_event("listing.new", "scanner", x["listing_id"], {
            "price": x.get("price"), "address": x.get("address"),
            "neighborhood": x.get("neighborhood"), "city": x.get("city"),
            "rooms": x.get("rooms"), "sqm": x.get("sqm"), "floor": x.get("floor"),
        })

    def _update_existing(self, x: dict, today: date):
        lid = x["listing_id"]
        new_price = x.get("price")
        log.debug("updating existing listing: id=%s new_price=%s", lid, new_price)
        if self.fallback:
            row = self.backup["listings"].get(lid)
            if not row:
                return
            was_removed = bool(row.get("removed_at"))
            was_notified = bool(row.get("notified_at"))
            row["last_seen"] = datetime.now(timezone.utc).isoformat()
            if was_removed:
                row["reopened_at"] = datetime.now(timezone.utc).isoformat()
                row["removed_at"] = None
                row["removal_notified_at"] = None
                self.insert_audit_event("listing.reopened", "scanner", lid,
                                        {"price": x.get("price"), "address": row.get("address")})
            if new_price and new_price != row.get("price"):
                ph = row.get("price_history") or []
                ph.append({"date": str(today), "price": new_price})
                row["price_history"] = ph
                old_price = row.get("price")
                row["price"] = new_price
                if not was_removed and was_notified:
                    row["price_changed_at"] = datetime.now(timezone.utc).isoformat()
                    row["price_change_notified_at"] = None
                    self.insert_audit_event("listing.price_changed", "scanner", lid,
                                            {"old_price": old_price, "new_price": new_price,
                                             "address": row.get("address")})
            return
        with self.conn.cursor() as cur:
            cur.execute(
                "SELECT price, price_history, removed_at, notified_at, address "
                "FROM listings WHERE listing_id=%s", (lid,))
            cur_row = cur.fetchone()
            if not cur_row:
                return
            old_price, ph, removed_at, notified_at, address = cur_row
            was_removed = removed_at is not None
            was_notified = notified_at is not None
            price_changed = bool(new_price and new_price != old_price)
            set_parts = ["last_seen=NOW()"]
            params: list = []
            if was_removed:
                set_parts += ["reopened_at=NOW()", "removed_at=NULL",
                               "removal_notified_at=NULL"]
                self.insert_audit_event("listing.reopened", "scanner", lid,
                                        {"price": new_price or old_price, "address": address})
            if price_changed:
                new_ph = (ph or []) + [{"date": str(today), "price": new_price}]
                set_parts += ["price=%s", "price_history=%s"]
                params += [new_price, json.dumps(new_ph, ensure_ascii=False)]
                if not was_removed and was_notified:
                    set_parts += ["price_changed_at=NOW()", "price_change_notified_at=NULL"]
                    self.insert_audit_event("listing.price_changed", "scanner", lid,
                                            {"old_price": old_price, "new_price": new_price,
                                             "address": address})
            params.append(lid)
            cur.execute(
                f"UPDATE listings SET {', '.join(set_parts)} WHERE listing_id=%s",
                params)

    def mark_notified(self, listing_ids: list, ts: datetime):
        if not listing_ids:
            return
        if self.fallback:
            for lid in listing_ids:
                if lid in self.backup["listings"]:
                    self.backup["listings"][lid]["notified_at"] = ts.isoformat()
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute("UPDATE listings SET notified_at=%s WHERE listing_id = ANY(%s)",
                        (ts, list(listing_ids)))

    # ------------------------------------------------------------------ #
    # removed-listing tracking
    # ------------------------------------------------------------------ #
    def mark_removed_if_absent(self, scraped_ids: set, today: date,
                               interval_minutes: int) -> list:
        """Stamp removed_at on notified listings absent from this scrape for at
        least 3 consecutive scan cycles (interval_minutes * 3). Returns newly-marked rows."""
        threshold_minutes = interval_minutes * 3
        log.debug("mark_removed_if_absent: scraped=%d threshold=%dmin (%.1fh)",
                  len(scraped_ids), threshold_minutes, threshold_minutes / 60)
        if not scraped_ids:
            # An empty scrape means something upstream broke — never mass-mark.
            return []
        if self.fallback:
            threshold = datetime.now(timezone.utc) - timedelta(minutes=interval_minutes * 3)
            marked = []
            for lid, row in self.backup["listings"].items():
                if (lid not in scraped_ids
                        and row.get("notified_at")
                        and not row.get("removed_at")
                        and row.get("last_seen")
                        and _as_datetime(row["last_seen"]) < threshold):
                    row["removed_at"] = datetime.now(timezone.utc).isoformat()
                    marked.append({"listing_id": lid,
                                   "address": row.get("address"),
                                   "price": row.get("price"),
                                   "neighborhood": row.get("neighborhood")})
            if marked:
                self._save_backup()
            log.debug("mark_removed_if_absent (fallback): marked %d listings", len(marked))
            for r in marked:
                self.insert_audit_event("listing.removed", "scanner", r["listing_id"],
                                        {"price": r.get("price"), "address": r.get("address"),
                                         "neighborhood": r.get("neighborhood")})
            return marked
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "UPDATE listings SET removed_at = NOW() "
                "WHERE listing_id != ALL(%(ids)s) "
                "AND notified_at IS NOT NULL "
                "AND removed_at IS NULL "
                "AND last_seen < NOW() - (%(minutes)s * INTERVAL '1 minute') "
                "RETURNING listing_id, address, price, neighborhood",
                {"ids": list(scraped_ids), "minutes": interval_minutes * 3})
            rows = [dict(r) for r in cur.fetchall()]
            log.debug("mark_removed_if_absent (neon): marked %d listings", len(rows))
            for r in rows:
                self.insert_audit_event("listing.removed", "scanner", r["listing_id"],
                                        {"price": r.get("price"), "address": r.get("address"),
                                         "neighborhood": r.get("neighborhood")})
            return rows

    def get_removed_unnotified(self) -> list:
        if self.fallback:
            return sorted(
                [r for r in self.backup["listings"].values()
                 if r.get("removed_at") and not r.get("removal_notified_at")],
                key=lambda r: str(r.get("removed_at")))
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM listings WHERE removed_at IS NOT NULL "
                        "AND removal_notified_at IS NULL ORDER BY removed_at")
            return [dict(r) for r in cur.fetchall()]

    def clear_removed(self, listing_ids: list):
        """Clear removed_at/removal_notified_at and refresh last_seen for listings
        confirmed still live on Yad2 via URL check."""
        if not listing_ids:
            return
        if self.fallback:
            now_iso = datetime.now(timezone.utc).isoformat()
            for lid in listing_ids:
                if lid in self.backup["listings"]:
                    self.backup["listings"][lid]["removed_at"] = None
                    self.backup["listings"][lid]["removal_notified_at"] = None
                    self.backup["listings"][lid]["last_seen"] = now_iso
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute(
                "UPDATE listings SET removed_at=NULL, removal_notified_at=NULL, "
                "last_seen=NOW() WHERE listing_id = ANY(%s)", (list(listing_ids),))

    def mark_removal_notified(self, listing_ids: list, ts: datetime):
        if not listing_ids:
            return
        if self.fallback:
            for lid in listing_ids:
                if lid in self.backup["listings"]:
                    self.backup["listings"][lid]["removal_notified_at"] = ts.isoformat()
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute("UPDATE listings SET removal_notified_at=%s "
                        "WHERE listing_id = ANY(%s)", (ts, list(listing_ids)))

    def get_reopened_unnotified(self) -> list:
        if self.fallback:
            return sorted(
                [r for r in self.backup["listings"].values()
                 if r.get("reopened_at") and not r.get("reopened_notified_at")],
                key=lambda r: str(r.get("reopened_at")))
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM listings WHERE reopened_at IS NOT NULL "
                        "AND reopened_notified_at IS NULL ORDER BY reopened_at")
            return [dict(r) for r in cur.fetchall()]

    def mark_reopened_notified(self, listing_ids: list, ts: datetime):
        if not listing_ids:
            return
        if self.fallback:
            for lid in listing_ids:
                if lid in self.backup["listings"]:
                    self.backup["listings"][lid]["reopened_notified_at"] = ts.isoformat()
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute("UPDATE listings SET reopened_notified_at=%s "
                        "WHERE listing_id = ANY(%s)", (ts, list(listing_ids)))

    def get_price_change_unnotified(self) -> list:
        if self.fallback:
            return sorted(
                [r for r in self.backup["listings"].values()
                 if r.get("price_changed_at") and not r.get("price_change_notified_at")
                 and r.get("notified_at")],
                key=lambda r: str(r.get("price_changed_at")))
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM listings WHERE price_changed_at IS NOT NULL "
                        "AND price_change_notified_at IS NULL AND notified_at IS NOT NULL "
                        "ORDER BY price_changed_at")
            return [dict(r) for r in cur.fetchall()]

    def mark_price_change_notified(self, listing_ids: list, ts: datetime):
        if not listing_ids:
            return
        if self.fallback:
            for lid in listing_ids:
                if lid in self.backup["listings"]:
                    self.backup["listings"][lid]["price_change_notified_at"] = ts.isoformat()
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute("UPDATE listings SET price_change_notified_at=%s "
                        "WHERE listing_id = ANY(%s)", (ts, list(listing_ids)))

    def count_removed_on(self, day: date) -> int:
        if self.fallback:
            return sum(1 for r in self.backup["listings"].values()
                       if r.get("removed_at")
                       and _as_date(r["removed_at"]) == day)
        with self.conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) FROM listings WHERE "
                        "(removed_at AT TIME ZONE 'Asia/Jerusalem')::date = %s",
                        (day,))
            return int(cur.fetchone()[0])

    def insert_summary(self, row: dict):
        if self.fallback:
            self.backup["daily_summaries"][str(row["summary_date"])] = row
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute(
                "INSERT INTO daily_summaries (summary_date,new_count,avg_price,"
                "min_price,max_price,price_trend_vs_7d,top_listings,price_drops,"
                "created_at) VALUES (%(summary_date)s,%(new_count)s,%(avg_price)s,"
                "%(min_price)s,%(max_price)s,%(price_trend_vs_7d)s,%(top_listings)s,"
                "%(price_drops)s,%(created_at)s) ON CONFLICT (summary_date) DO NOTHING",
                {**row,
                 "top_listings": json.dumps(row.get("top_listings") or [], ensure_ascii=False),
                 "price_drops": json.dumps(row.get("price_drops") or [], ensure_ascii=False)})

    # ------------------------------------------------------------------ #
    # scan_state (quiet-hours catch-up)
    # ------------------------------------------------------------------ #
    def _get_state(self, key: str):
        if self.fallback:
            return self.backup["state"].get(key)
        with self.conn.cursor() as cur:
            cur.execute("SELECT value FROM scan_state WHERE key=%s", (key,))
            r = cur.fetchone()
            return r[0] if r else None

    def _set_state(self, key: str, value: str):
        if self.fallback:
            self.backup["state"][key] = value
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute(
                "INSERT INTO scan_state(key,value) VALUES(%s,%s) "
                "ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value", (key, value))

    def is_first_run_after_quiet(self, now: datetime) -> bool:
        """True when the previous recorded run was during quiet hours and this
        one is not — i.e. the first flush after the overnight accumulation."""
        prev_quiet = self._get_state("last_run_quiet")
        return prev_quiet == "1"

    def record_run(self, status: str, now: datetime, quiet: bool):
        self._set_state("last_run_at", now.isoformat())
        self._set_state("last_run_quiet", "1" if quiet else "0")
        self._set_state("last_run_status", status)

    # ------------------------------------------------------------------ #
    # notification_settings (per-recipient mute / schedule preferences)
    # ------------------------------------------------------------------ #
    _DEFAULT_SETTINGS = {"muted": False, "schedule_preset": "default"}

    def get_notification_settings(self, chat_id: str) -> dict:
        """Return {chat_id, muted, schedule_preset}. Never raises; returns
        defaults when no row exists for this chat_id."""
        if self.fallback:
            row = self.backup.get("notification_settings", {}).get(chat_id)
            if not row:
                return {"chat_id": chat_id, **self._DEFAULT_SETTINGS}
            return dict(row)
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT chat_id, muted, schedule_preset FROM notification_settings "
                "WHERE chat_id = %s", (chat_id,))
            row = cur.fetchone()
            if row is None:
                return {"chat_id": chat_id, **self._DEFAULT_SETTINGS}
            return dict(row)

    def upsert_notification_settings(self, chat_id: str,
                                      muted: bool | None = None,
                                      schedule_preset: str | None = None) -> dict:
        """Partial update — only supplied (non-None) fields are changed.
        Returns the final state dict."""
        if self.fallback:
            ns = self.backup.setdefault("notification_settings", {})
            current = ns.get(chat_id, {"chat_id": chat_id, **self._DEFAULT_SETTINGS})
            if muted is not None:
                current["muted"] = muted
            if schedule_preset is not None:
                current["schedule_preset"] = schedule_preset
            current["chat_id"] = chat_id
            ns[chat_id] = current
            self._save_backup()
            return dict(current)
        # Build a partial UPDATE + INSERT (upsert)
        current = self.get_notification_settings(chat_id)
        new_muted = muted if muted is not None else current["muted"]
        new_preset = schedule_preset if schedule_preset is not None else current["schedule_preset"]
        with self.conn.cursor() as cur:
            cur.execute(
                "INSERT INTO notification_settings (chat_id, muted, schedule_preset, updated_at) "
                "VALUES (%s, %s, %s, NOW()) "
                "ON CONFLICT (chat_id) DO UPDATE SET "
                "muted = EXCLUDED.muted, "
                "schedule_preset = EXCLUDED.schedule_preset, "
                "updated_at = NOW()",
                (chat_id, new_muted, new_preset))
        return {"chat_id": chat_id, "muted": new_muted, "schedule_preset": new_preset}

    def list_notification_settings(self) -> list[dict]:
        """All rows in notification_settings ordered by chat_id."""
        if self.fallback:
            return sorted(self.backup.get("notification_settings", {}).values(),
                          key=lambda r: r.get("chat_id", ""))
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                "SELECT chat_id, muted, schedule_preset, updated_at "
                "FROM notification_settings ORDER BY chat_id")
            return [dict(r) for r in cur.fetchall()]

    # ------------------------------------------------------------------ #
    # scan_settings (single-row search config)
    # ------------------------------------------------------------------ #
    def get_scan_settings(self) -> dict:
        """Return the scan_settings row as a dict, or {} if none exists."""
        if self.fallback:
            return dict(self.backup.get("scan_settings") or {})
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute("SELECT * FROM scan_settings WHERE id = 1")
            row = cur.fetchone()
            if row is None:
                return {}
            d = dict(row)
            if isinstance(d.get("required_features"), str):
                d["required_features"] = json.loads(d["required_features"])
            return d

    def save_scan_settings(self, settings: dict):
        """Upsert the single scan_settings row."""
        if self.fallback:
            self.backup["scan_settings"] = settings
            self._save_backup()
            return
        with self.conn.cursor() as cur:
            cur.execute(
                "INSERT INTO scan_settings "
                "(id, price_min, price_max, rooms_min, rooms_max, area, "
                "require_balcony, require_shelter, require_warehouse, "
                "required_features, quiet_start, quiet_end, "
                "scan_interval_minutes, updated_at) "
                "VALUES (1, %(price_min)s, %(price_max)s, %(rooms_min)s, %(rooms_max)s, "
                "%(area)s, %(require_balcony)s, %(require_shelter)s, %(require_warehouse)s, "
                "%(required_features)s, %(quiet_start)s, %(quiet_end)s, "
                "%(scan_interval_minutes)s, NOW()) "
                "ON CONFLICT (id) DO UPDATE SET "
                "price_min=EXCLUDED.price_min, price_max=EXCLUDED.price_max, "
                "rooms_min=EXCLUDED.rooms_min, rooms_max=EXCLUDED.rooms_max, "
                "area=EXCLUDED.area, require_balcony=EXCLUDED.require_balcony, "
                "require_shelter=EXCLUDED.require_shelter, "
                "require_warehouse=EXCLUDED.require_warehouse, "
                "required_features=EXCLUDED.required_features, "
                "quiet_start=EXCLUDED.quiet_start, quiet_end=EXCLUDED.quiet_end, "
                "scan_interval_minutes=EXCLUDED.scan_interval_minutes, "
                "updated_at=NOW()",
                {**settings,
                 "required_features": json.dumps(
                     settings.get("required_features") or [], ensure_ascii=False)})

    # ------------------------------------------------------------------ #
    # audit_log
    # ------------------------------------------------------------------ #
    def insert_audit_event(self, event_type: str, actor: str,
                           listing_id: str | None, payload: dict,
                           ts: datetime | None = None) -> None:
        """Append one audit event. Never raises — failures are swallowed silently."""
        try:
            ts = ts or datetime.now(timezone.utc)
            if self.fallback:
                line = json.dumps({
                    "ts": ts.isoformat(), "event_type": event_type,
                    "actor": actor, "listing_id": listing_id, "payload": payload,
                }, ensure_ascii=False, default=str)
                with (LOGS_DIR / "audit_log.jsonl").open("a", encoding="utf-8") as f:
                    f.write(line + "\n")
                return
            with self.conn.cursor() as cur:
                cur.execute(
                    "INSERT INTO audit_log (ts, event_type, actor, listing_id, payload) "
                    "VALUES (%s, %s, %s, %s, %s)",
                    (ts, event_type, actor, listing_id,
                     json.dumps(payload, ensure_ascii=False, default=str)))
        except Exception as e:  # noqa: BLE001
            log.debug("insert_audit_event failed silently: %s %s", event_type, e)

    def get_audit_events(self, event_type: str | None = None,
                         listing_id: str | None = None,
                         limit: int = 50, since: str | None = None) -> list[dict]:
        if self.fallback:
            jsonl_path = LOGS_DIR / "audit_log.jsonl"
            if not jsonl_path.exists():
                return []
            rows = []
            try:
                for line in jsonl_path.read_text(encoding="utf-8").splitlines():
                    try:
                        row = json.loads(line)
                    except Exception:  # noqa: BLE001
                        continue
                    if event_type and row.get("event_type") != event_type:
                        continue
                    if listing_id and row.get("listing_id") != listing_id:
                        continue
                    if since and row.get("ts", "") < since:
                        continue
                    rows.append(row)
            except Exception:  # noqa: BLE001
                return []
            return sorted(rows, key=lambda r: r.get("ts", ""), reverse=True)[:limit]
        clauses: list[str] = []
        params: list = []
        if event_type:
            clauses.append("event_type = %s")
            params.append(event_type)
        if listing_id:
            clauses.append("listing_id = %s")
            params.append(listing_id)
        if since:
            clauses.append("ts >= %s")
            params.append(since)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        params.append(limit)
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                f"SELECT id, ts, event_type, actor, listing_id, payload "
                f"FROM audit_log {where} ORDER BY ts DESC LIMIT %s",
                params)
            return [dict(r) for r in cur.fetchall()]

    # ------------------------------------------------------------------ #
    # app_log (Python log records shipped to Neon)
    # ------------------------------------------------------------------ #
    def insert_log_batch(self, rows: list[dict]) -> None:
        """Bulk-insert log records into app_log. Silent on error; skipped in fallback."""
        if self.fallback or not rows:
            return
        try:
            with self.conn.cursor() as cur:
                cur.executemany(
                    "INSERT INTO app_log (ts, run_id, level, logger, message, payload) "
                    "VALUES (%(ts)s, %(run_id)s, %(level)s, %(logger)s, %(message)s, %(payload)s)",
                    [{**r, "payload": json.dumps(r.get("payload") or {}, ensure_ascii=False, default=str)}
                     for r in rows])
        except Exception as e:  # noqa: BLE001
            log.debug("insert_log_batch failed: %s", e)

    def get_log_records(self, level: str | None = None, run_id: str | None = None,
                        logger_name: str | None = None,
                        limit: int = 100, since: str | None = None) -> list[dict]:
        if self.fallback:
            return []
        clauses: list[str] = []
        params: list = []
        if level:
            clauses.append("level = %s")
            params.append(level)
        if run_id:
            clauses.append("run_id = %s")
            params.append(run_id)
        if logger_name:
            clauses.append("logger = %s")
            params.append(logger_name)
        if since:
            clauses.append("ts >= %s")
            params.append(since)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        params.append(min(limit, 500))
        with self.conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
            cur.execute(
                f"SELECT id, ts, run_id, level, logger, message, payload "
                f"FROM app_log {where} ORDER BY ts DESC LIMIT %s",
                params)
            return [dict(r) for r in cur.fetchall()]

    def close(self):
        if self.conn:
            try:
                self.conn.close()
            except Exception:  # noqa: BLE001
                pass


def _as_date(v) -> date:
    if isinstance(v, date):
        return v
    return datetime.fromisoformat(str(v)).date()


def _as_datetime(v) -> datetime:
    """Parse a last_seen value that may be a legacy date string or a new ISO timestamp."""
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    dt = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


# --------------------------------------------------------------------------- #
# MultiStore — Neon AND Sheets as live channels, JSON as fallback
# --------------------------------------------------------------------------- #
class MultiStore:
    """Fan-out storage. WRITES go to every live backend (Neon and/or Sheets) so
    they stay in sync; READS come from the best available one (Neon's SQL first,
    else Sheets). The local JSON file remains the ultimate fallback — it lives
    inside the base Store, which is Neon-when-reachable and JSON otherwise."""

    def __init__(self, database_url: str | None = None):
        self.base = Store(database_url)          # Neon if reachable, else JSON
        self.sheets = None
        try:
            import sheets_store  # lazy: keeps db importable without google libs
            self.sheets = sheets_store.SheetsStore.maybe_create()
        except Exception as e:  # noqa: BLE001
            log.warning("Sheets backend init failed: %s", e)

        # reader: Neon (real SQL) > Sheets > JSON base
        if not self.base.fallback:
            self.reader, self._reader_name = self.base, "neon"
        elif self.sheets is not None:
            self.reader, self._reader_name = self.sheets, "sheets"
        else:
            self.reader, self._reader_name = self.base, "json"

        self.writers = [self.base] + ([self.sheets] if self.sheets else [])
        base_name = "neon" if not self.base.fallback else "json"
        names = [base_name] + (["sheets"] if self.sheets else [])
        log.info("storage: reader=%s writers=%s", self._reader_name, "+".join(names))

    # ---- reads -> single reader ----
    def known_listing_ids(self):
        return self.reader.known_listing_ids()

    def get_unnotified(self):
        return self.reader.get_unnotified()

    def listings_found_on(self, day):
        return self.reader.listings_found_on(day)

    def avg_price_between(self, start, end):
        return self.reader.avg_price_between(start, end)

    def recent_price_drops(self, since):
        return self.reader.recent_price_drops(since)

    def summary_exists(self, day):
        return self.reader.summary_exists(day)

    def is_first_run_after_quiet(self, now):
        return self.reader.is_first_run_after_quiet(now)

    # ---- writes -> all live backends (best effort) ----
    def _fan(self, method: str, *args):
        for w in self.writers:
            try:
                getattr(w, method)(*args)
            except Exception as e:  # noqa: BLE001 — one backend failing is non-fatal
                log.warning("%s on %s failed: %s", method, type(w).__name__, e)

    def upsert_listings(self, listings, matched_ids, today):
        self._fan("upsert_listings", listings, matched_ids, today)

    def mark_notified(self, listing_ids, ts):
        self._fan("mark_notified", listing_ids, ts)

    def insert_summary(self, row):
        self._fan("insert_summary", row)

    def record_run(self, status, now, quiet):
        self._fan("record_run", status, now, quiet)

    # removal / reopen / price-change tracking — base only (no Sheet columns)
    def mark_removed_if_absent(self, scraped_ids, today, interval_minutes):
        return self.base.mark_removed_if_absent(scraped_ids, today, interval_minutes)

    def get_removed_unnotified(self):
        return self.base.get_removed_unnotified()

    def clear_removed(self, listing_ids):
        self.base.clear_removed(listing_ids)

    def mark_removal_notified(self, listing_ids, ts):
        self.base.mark_removal_notified(listing_ids, ts)

    def get_reopened_unnotified(self):
        return self.base.get_reopened_unnotified()

    def mark_reopened_notified(self, listing_ids, ts):
        self.base.mark_reopened_notified(listing_ids, ts)

    def get_price_change_unnotified(self):
        return self.base.get_price_change_unnotified()

    def mark_price_change_notified(self, listing_ids, ts):
        self.base.mark_price_change_notified(listing_ids, ts)

    def count_removed_on(self, day):
        return self.base.count_removed_on(day)

    # notification_settings — base only (not mirrored to Sheets)
    def get_notification_settings(self, chat_id):
        return self.base.get_notification_settings(chat_id)

    def upsert_notification_settings(self, chat_id, **kwargs):
        return self.base.upsert_notification_settings(chat_id, **kwargs)

    def list_notification_settings(self):
        return self.base.list_notification_settings()

    # scan_settings — base only (not mirrored to Sheets)
    def get_scan_settings(self):
        return self.base.get_scan_settings()

    def save_scan_settings(self, settings):
        self.base.save_scan_settings(settings)

    # audit_log — base only (not mirrored to Sheets)
    def insert_audit_event(self, event_type, actor, listing_id, payload, ts=None):
        self.base.insert_audit_event(event_type, actor, listing_id, payload, ts)

    def get_audit_events(self, event_type=None, listing_id=None,
                         limit=50, since=None) -> list[dict]:
        return self.base.get_audit_events(
            event_type=event_type, listing_id=listing_id, limit=limit, since=since)

    # app_log — base only (not mirrored to Sheets)
    def insert_log_batch(self, rows):
        self.base.insert_log_batch(rows)

    def get_log_records(self, level=None, run_id=None, logger_name=None,
                        limit=100, since=None) -> list[dict]:
        return self.base.get_log_records(
            level=level, run_id=run_id, logger_name=logger_name,
            limit=limit, since=since)

    def close(self):
        for w in self.writers:
            try:
                w.close()
            except Exception:  # noqa: BLE001
                pass


def get_store(database_url: str | None = None) -> MultiStore:
    """Build the project's storage: Neon + Sheets (both written), JSON fallback."""
    return MultiStore(database_url)
