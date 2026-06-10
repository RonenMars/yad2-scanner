# Plan: Handle Removed Listings

## Context
When a listing owner removes their ad from Yad2, the system currently silently stops seeing it — `last_seen` stops updating but nothing else happens. Users who were notified and are planning to contact the landlord receive no signal that the listing is gone. This adds two new columns to `listings`, detects absent listings after each scrape, and sends a removal alert via Telegram/email.

---

## Schema Changes (`db.py`)

Add to the `CREATE TABLE listings` statement (lines 41–53) and run as `ALTER TABLE` on first startup:

```sql
removed_at            TIMESTAMPTZ,   -- set when listing disappears from search results
removal_notified_at   TIMESTAMPTZ    -- set once removal alert is sent
```

Add to `_ensure_schema()` (or inline in `__init__`):
```sql
ALTER TABLE listings ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS removal_notified_at TIMESTAMPTZ;
```

---

## db.py — Three New Methods on `MultiStore`

### `mark_removed_if_absent(scraped_ids: set, today: date) -> list`
Called after `upsert_listings()`. Marks any listing that:
- Is **not** in `scraped_ids` (absent from current scrape)
- Has `notified_at IS NOT NULL` (was already sent to users)
- Has `removed_at IS NULL` (not already marked)
- Has `last_seen < today` (missed at least one prior scrape — 1-day grace to avoid false positives from transient Yad2 pagination glitches)

```sql
UPDATE listings
SET removed_at = NOW()
WHERE listing_id != ALL(%(ids)s)
  AND notified_at IS NOT NULL
  AND removed_at IS NULL
  AND last_seen < %(today)s
RETURNING listing_id, address, price, neighborhood
```

Returns the list of newly-marked rows for logging. Also handles the JSON fallback (`backup["listings"]`).

### `get_removed_unnotified() -> list`
```sql
SELECT * FROM listings
WHERE removed_at IS NOT NULL AND removal_notified_at IS NULL
ORDER BY removed_at
```

### `mark_removal_notified(listing_ids: list, ts: datetime)`
```sql
UPDATE listings SET removal_notified_at = %s WHERE listing_id = ANY(%s)
```

---

## notifier.py — New `flush_removed()` Function

```python
def flush_removed(store, now: datetime) -> int:
    removed = store.get_removed_unnotified()
    if not removed:
        return 0
    chat_settings = {c: store.get_notification_settings(c) for c in _tg_chats()}
    count = len(removed)
    if count > 3:
        lines = [f"🗑️ {count} מודעות הוסרו מ-Yad2", ""]
        for x in removed:
            lines.append(
                f"• {x.get('address') or ''} | ₪{x.get('price')} | "
                f"{x.get('neighborhood') or x.get('city') or ''} — "
                f"{x.get('listing_url')}")
        tg_send_message("\n".join(lines), disable_preview=True,
                        chat_settings=chat_settings)
        gmail_send(f"🗑️ {count} מודעות הוסרו", _removed_batch_html(removed))
    else:
        for x in removed:
            msg = (f"🗑️ *מודעה הוסרה*\n"
                   f"{x.get('address') or ''} | ₪{x.get('price')} | "
                   f"{x.get('neighborhood') or x.get('city') or ''}\n"
                   f"{x.get('listing_url')}")
            tg_send_message(msg, disable_preview=True, chat_settings=chat_settings)
        gmail_send(f"🗑️ {count} מודעות הוסרו", _removed_batch_html(removed))
    store.mark_removal_notified([x["listing_id"] for x in removed], now)
    return count
```

Add `_removed_batch_html(listings)` helper (mirror the pattern of `_batch_html` but with removal framing).

`flush_removed` is **not** called during quiet hours (same gate as `flush_unnotified`).

---

## scan.py — Wire It In

In `run_full()`, after `store.upsert_listings(...)` and before the quiet-hours early return:

```python
scraped_ids = {x["listing_id"] for x in result.listings}
store.mark_removed_if_absent(scraped_ids, today)
```

After `notif.flush_unnotified(...)`:

```python
notif.flush_removed(store, now)
```

The quiet-hours guard already wraps both calls, so no extra gate needed.

---

## summarizer.py — Include Removed Count

In `send_summary()`, add a line to the summary message/HTML:
```sql
SELECT COUNT(*) FROM listings WHERE removed_at::date = %(today)s
```
Display as: `🗑️ X מודעות הוסרו היום` (only if count > 0).

---

## Verification

1. Run `python scan.py --dry-run` — should complete without error (schema columns added).
2. Manually set `last_seen = yesterday` on a notified listing in Neon, then run `python scan.py --now` — that listing should get `removed_at` stamped and a Telegram/email alert sent.
3. Check `removal_notified_at` is set after the run (no duplicate alert on next run).
4. Confirm listing that re-appears (flapping) is NOT marked removed (grace period covers it if `last_seen = today`).
