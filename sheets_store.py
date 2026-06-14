"""
sheets_store.py — Google Sheets storage backend.

Mirrors db.Store's method surface so it can be used interchangeably (and, via
db.MultiStore, ALONGSIDE Neon — both written, kept in sync). Free, simple, and
human-readable: the data lives in four tabs of one spreadsheet you can open and
eyeball:
    listings | seen | daily_summaries | scan_state

It keeps the whole dataset in memory (same dict shape as the JSON fallback) and
flushes changed tabs to Sheets after each write — fine for this project's
volume (low-hundreds of rows, ~8 runs/day, well under Sheets' rate limits).

Setup (one-time):
  1. Enable the Google Sheets API in the SAME Cloud project as Gmail.
  2. Re-consent OAuth (delete token.json, run `scan.py --now`) so the token
     gains the spreadsheets scope (see gauth.py).
  3. Either set YAD2_SHEET_ID to an existing spreadsheet, or let this module
     auto-create one on first run (it saves the id to .sheet_id and logs the URL).
"""

from __future__ import annotations

import json
import logging
import os
from datetime import date, datetime, timezone
from pathlib import Path

import filters
import gauth

log = logging.getLogger("yad2.sheets")

PROJECT_DIR = Path(__file__).resolve().parent
SHEET_ID_FILE = PROJECT_DIR / ".sheet_id"

LISTINGS = "listings"
SEEN = "seen"
SUMMARIES = "daily_summaries"
STATE = "scan_state"
TABS = [LISTINGS, SEEN, SUMMARIES, STATE]

# Base columns, then the ✅/❌ feature comparison columns (Hebrew labels), then
# the rest. This makes the listings tab read like a comparison table.
# Note: the raw `features` JSON and `price_history` are intentionally NOT shown
# in the Sheet (the ✅/❌ feature columns replace `features`). They still live in
# Neon. SheetsStore keeps them in memory during a run, just doesn't persist them.
LISTING_HEADER = (
    ["listing_id", "address", "neighborhood", "city", "price", "rooms", "sqm",
     "floor", "property_type"]
    + filters.FEATURE_LABELS
    + ["phone", "map_url", "listing_url", "thumbnail_url", "date_found",
       "notified_at", "last_seen"])
SEEN_HEADER = ["listing_id", "last_seen"]
SUMMARY_HEADER = ["summary_date", "new_count", "avg_price", "min_price",
                  "max_price", "price_trend_vs_7d", "top_listings",
                  "price_drops", "created_at"]
STATE_HEADER = ["key", "value"]
HEADERS = {LISTINGS: LISTING_HEADER, SEEN: SEEN_HEADER,
           SUMMARIES: SUMMARY_HEADER, STATE: STATE_HEADER}

_JSON_COLS = {"features", "price_history", "top_listings", "price_drops"}
_INT_COLS = {"price", "sqm", "new_count", "avg_price", "min_price", "max_price"}
_FLOAT_COLS = {"rooms", "price_trend_vs_7d"}


# --------------------------------------------------------------------------- #
# cell <-> value helpers
# --------------------------------------------------------------------------- #
def _to_int(v):
    try:
        return int(float(v)) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _to_float(v):
    try:
        return float(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None


def _as_date(v) -> date:
    if isinstance(v, date):
        return v
    return datetime.fromisoformat(str(v)).date()


def _cell_to_value(col: str, raw: str):
    if raw == "" or raw is None:
        return None if col not in _JSON_COLS else []
    if col in _JSON_COLS:
        try:
            return json.loads(raw)
        except Exception:  # noqa: BLE001
            return []
    if col in _INT_COLS:
        return _to_int(raw)
    if col in _FLOAT_COLS:
        return _to_float(raw)
    return raw


def _value_to_cell(col: str, val) -> str:
    if col in _JSON_COLS:
        return json.dumps(val or [], ensure_ascii=False)
    if val is None:
        return ""
    return str(val)


class SheetsStore:
    def __init__(self, service, spreadsheet_id: str):
        self.svc = service
        self.sid = spreadsheet_id
        # in-memory model, same shape as the JSON fallback
        self.data = {"listings": {}, "seen": {}, "daily_summaries": {},
                     "state": {}}
        self._load()

    # ------------------------------------------------------------------ #
    # construction
    # ------------------------------------------------------------------ #
    @classmethod
    def maybe_create(cls) -> "SheetsStore | None":
        """Build a SheetsStore if Google auth + a spreadsheet are available;
        otherwise return None so callers can carry on without Sheets."""
        if os.environ.get("YAD2_SHEETS_DISABLED", "").lower() in ("1", "true", "yes"):
            return None
        service = gauth.get_service("sheets", "v4")
        if not service:
            return None
        try:
            sid = cls._resolve_spreadsheet(service)
            return cls(service, sid)
        except Exception as e:  # noqa: BLE001
            log.warning("Sheets backend unavailable: %s", e)
            return None

    @classmethod
    def _resolve_spreadsheet(cls, service) -> str:
        sid = os.environ.get("YAD2_SHEET_ID")
        if not sid and SHEET_ID_FILE.exists():
            sid = SHEET_ID_FILE.read_text(encoding="utf-8").strip()
        if sid:
            cls._ensure_tabs(service, sid)
            return sid
        # create a fresh spreadsheet with all tabs
        body = {"properties": {"title": "Yad2 Scanner DB"},
                "sheets": [{"properties": {"title": t}} for t in TABS]}
        ss = service.spreadsheets().create(body=body).execute()
        sid = ss["spreadsheetId"]
        SHEET_ID_FILE.write_text(sid, encoding="utf-8")
        log.info("created spreadsheet %s -> https://docs.google.com/spreadsheets/d/%s",
                 sid, sid)
        cls._write_headers(service, sid)
        return sid

    @staticmethod
    def _ensure_tabs(service, sid: str) -> None:
        meta = service.spreadsheets().get(spreadsheetId=sid).execute()
        existing = {s["properties"]["title"] for s in meta.get("sheets", [])}
        requests = [{"addSheet": {"properties": {"title": t}}}
                    for t in TABS if t not in existing]
        if requests:
            service.spreadsheets().batchUpdate(
                spreadsheetId=sid, body={"requests": requests}).execute()
        SheetsStore._write_headers(service, sid, only_missing=existing)

    @staticmethod
    def _write_headers(service, sid: str, only_missing: set | None = None) -> None:
        for tab in TABS:
            if only_missing is not None and tab in only_missing:
                continue  # tab already existed; assume it has its header
            service.spreadsheets().values().update(
                spreadsheetId=sid, range=f"{tab}!A1",
                valueInputOption="RAW",
                body={"values": [HEADERS[tab]]}).execute()

    # ------------------------------------------------------------------ #
    # load / flush
    # ------------------------------------------------------------------ #
    def _load(self) -> None:
        for tab in TABS:
            rows = self._get_rows(tab)
            header = HEADERS[tab]
            for raw in rows:
                rec = {col: _cell_to_value(col, raw[i] if i < len(raw) else "")
                       for i, col in enumerate(header)}
                if tab == LISTINGS and rec.get("listing_id"):
                    self.data["listings"][rec["listing_id"]] = rec
                elif tab == SEEN and rec.get("listing_id"):
                    self.data["seen"][rec["listing_id"]] = rec.get("last_seen")
                elif tab == SUMMARIES and rec.get("summary_date"):
                    self.data["daily_summaries"][str(rec["summary_date"])] = rec
                elif tab == STATE and rec.get("key"):
                    self.data["state"][rec["key"]] = rec.get("value")
        log.info("loaded from Sheets: %s listings, %s seen, %s summaries",
                 len(self.data["listings"]), len(self.data["seen"]),
                 len(self.data["daily_summaries"]))

    def _get_rows(self, tab: str) -> list:
        try:
            resp = self.svc.spreadsheets().values().get(
                spreadsheetId=self.sid, range=f"{tab}!A2:Z").execute()
            return resp.get("values", [])
        except Exception as e:  # noqa: BLE001
            log.warning("read tab %s failed: %s", tab, e)
            return []

    def _flush(self, tabs: list) -> None:
        for tab in tabs:
            try:
                values = self._rows_for(tab)
                self.svc.spreadsheets().values().clear(
                    spreadsheetId=self.sid, range=f"{tab}!A2:Z").execute()
                if values:
                    self.svc.spreadsheets().values().update(
                        spreadsheetId=self.sid, range=f"{tab}!A2",
                        valueInputOption="RAW",
                        body={"values": values}).execute()
            except Exception as e:  # noqa: BLE001 — never fail a run over Sheets
                log.warning("flush tab %s failed: %s", tab, e)

    def _rows_for(self, tab: str) -> list:
        header = HEADERS[tab]
        out = []
        if tab == LISTINGS:
            for r in self.data["listings"].values():
                out.append([_value_to_cell(c, r.get(c)) for c in header])
        elif tab == SEEN:
            for lid, ls in self.data["seen"].items():
                out.append([lid, _value_to_cell("last_seen", ls)])
        elif tab == SUMMARIES:
            for r in self.data["daily_summaries"].values():
                out.append([_value_to_cell(c, r.get(c)) for c in header])
        elif tab == STATE:
            for k, v in self.data["state"].items():
                out.append([k, _value_to_cell("value", v)])
        return out

    # ------------------------------------------------------------------ #
    # reads (same semantics as db.Store's fallback branch)
    # ------------------------------------------------------------------ #
    def known_listing_ids(self) -> set:
        return set(self.data["seen"].keys())

    def get_unnotified(self) -> list:
        rows = [r for r in self.data["listings"].values()
                if not r.get("notified_at")]
        return sorted(rows, key=lambda r: (r.get("price") is None,
                                           r.get("price") or 0))

    def listings_found_on(self, day: date) -> list:
        return [r for r in self.data["listings"].values()
                if str(r.get("date_found")) == str(day)]

    def avg_price_between(self, start: date, end: date):
        rows = [r for r in self.data["listings"].values()
                if r.get("price") and start <= _as_date(r.get("date_found")) <= end]
        if not rows:
            return None, 0
        days = {str(r.get("date_found")) for r in rows}
        return sum(r["price"] for r in rows) / len(rows), len(days)

    def recent_price_drops(self, since: date) -> list:
        drops = []
        for r in self.data["listings"].values():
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

    def summary_exists(self, day: date) -> bool:
        return str(day) in self.data["daily_summaries"]

    # ------------------------------------------------------------------ #
    # writes
    # ------------------------------------------------------------------ #
    def upsert_listings(self, listings: list, matched_ids: set, today: date):
        for x in listings:
            lid = x["listing_id"]
            self.data["seen"][lid] = str(today)
            if lid in self.data["listings"]:
                row = self.data["listings"][lid]
                row["last_seen"] = datetime.now(timezone.utc).isoformat()
                np = x.get("price")
                if np and np != row.get("price"):
                    ph = row.get("price_history") or []
                    ph.append({"date": str(today), "price": np})
                    row["price_history"] = ph
                    row["price"] = np
            elif lid in matched_ids:
                self.data["listings"][lid] = {
                    "listing_id": lid, "address": x.get("address"),
                    "neighborhood": x.get("neighborhood"), "city": x.get("city"),
                    "price": x.get("price"), "rooms": x.get("rooms"),
                    "sqm": x.get("sqm"), "floor": x.get("floor"),
                    "property_type": x.get("property_type"),
                    **filters.feature_flags(x.get("features"), by="label"),
                    "phone": x.get("phone"), "map_url": x.get("map_url"),
                    "features": x.get("features") or [],
                    "listing_url": x.get("listing_url"),
                    "thumbnail_url": x.get("thumbnail_url"),
                    "date_found": str(today), "notified_at": None,
                    "last_seen": datetime.now(timezone.utc).isoformat(),
                    "price_history": [{"date": str(today), "price": x.get("price")}],
                }
        self._flush([LISTINGS, SEEN])

    def mark_notified(self, listing_ids: list, ts: datetime):
        if not listing_ids:
            return
        changed = False
        for lid in listing_ids:
            if lid in self.data["listings"]:
                self.data["listings"][lid]["notified_at"] = ts.isoformat()
                changed = True
        if changed:
            self._flush([LISTINGS])

    def insert_summary(self, row: dict):
        key = str(row["summary_date"])
        if key in self.data["daily_summaries"]:
            return  # one per day (matches ON CONFLICT DO NOTHING)
        self.data["daily_summaries"][key] = dict(row)
        self._flush([SUMMARIES])

    def is_first_run_after_quiet(self, now: datetime) -> bool:
        return self.data["state"].get("last_run_quiet") == "1"

    def record_run(self, status: str, now: datetime, quiet: bool):
        self.data["state"]["last_run_at"] = now.isoformat()
        self.data["state"]["last_run_quiet"] = "1" if quiet else "0"
        self.data["state"]["last_run_status"] = status
        self._flush([STATE])

    def close(self):
        pass
