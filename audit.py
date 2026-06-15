"""audit.py — structured audit log helper."""
from __future__ import annotations

import logging

log = logging.getLogger("yad2.audit")

# Event-type constants
SCAN_RUN = "scan.run"
LISTING_NEW = "listing.new"
LISTING_REMOVED = "listing.removed"
LISTING_REOPENED = "listing.reopened"
LISTING_PRICE_CHANGED = "listing.price_changed"
NOTIFICATION_SENT = "notification.sent"
SETTINGS_SCAN_UPDATED = "settings.scan_updated"
SETTINGS_NOTIFICATION_UPDATED = "settings.notification_updated"
SCRAPER_BLOCKED = "scraper.blocked"
DB_FALLBACK = "db.fallback"


def log_event(store, event_type: str, payload: dict, *,
              actor: str = "scanner", listing_id: str | None = None) -> None:
    """Append one audit event. Never raises."""
    try:
        store.insert_audit_event(event_type, actor, listing_id, payload)
    except Exception as e:  # noqa: BLE001
        log.debug("audit log_event failed silently: %s %s", event_type, e)
