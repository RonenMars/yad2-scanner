"""
summarizer.py — daily summary (21:00 Asia/Jerusalem, once per day).

Triggered by scan.py on the first run at/after 21:00 when no daily_summaries
row exists for today (or forced via --summary). Sends to both Telegram IDs +
Gmail, then records the row to prevent duplicates.

Trend rule: needs >=7 distinct days of history. With less, we print
"אין מספיק נתונים עדיין" rather than a misleading percentage.
"""

from __future__ import annotations

import json
import logging
from datetime import date, datetime, timedelta

log = logging.getLogger("yad2.summarizer")

_EPOCH = date(2000, 1, 1)


def _price(x):
    return x.get("price")


def _features(x):
    f = x.get("features")
    if isinstance(f, str):
        try:
            return json.loads(f)
        except Exception:  # noqa: BLE001
            return [f]
    return f or []


def send_summary(store, notifier, now: datetime, force: bool = False) -> bool:
    day = now.date()
    if not force and store.summary_exists(day):
        log.info("daily summary already exists for %s — skipping", day)
        return False

    today_listings = store.listings_found_on(day)
    prices = [p for p in (_price(x) for x in today_listings) if p]
    new_count = len(today_listings)
    date_str = now.strftime("%d/%m/%Y")

    removed_today = store.count_removed_on(day)
    removed_tg = (f"\n🗑️ {removed_today} מודעות הוסרו היום"
                  if removed_today else "")
    removed_html = (f"<p>🗑️ {removed_today} מודעות הוסרו היום</p>"
                    if removed_today else "")

    if new_count == 0:
        tg_text = (f"📊 *סיכום יומי — {date_str}*\n"
                   "לא נמצאו דירות חדשות היום התואמות את הקריטריונים"
                   + removed_tg)
        html = (f"<div dir='rtl' style='font-family:Arial'>"
                f"<h2>📊 סיכום יומי — {date_str}</h2>"
                f"<p>לא נמצאו דירות חדשות היום התואמות את הקריטריונים</p>"
                f"{removed_html}</div>")
        notifier.send_summary_message(f"📊 סיכום יומי — {date_str}", tg_text, html)
        _insert(store, day, 0, None, None, None, None, [], [], now)
        return True

    avg_price = round(sum(prices) / len(prices)) if prices else None
    min_price = min(prices) if prices else None
    max_price = max(prices) if prices else None

    # --- trend vs previous 7 days ---
    _, total_days = store.avg_price_between(_EPOCH, day)
    if total_days < 7:
        trend = None
        trend_str = "אין מספיק נתונים עדיין"
    else:
        prev_avg, _ = store.avg_price_between(day - timedelta(days=7),
                                              day - timedelta(days=1))
        if prev_avg and avg_price:
            trend = round((avg_price - prev_avg) / prev_avg * 100, 1)
            trend_str = f"{'+' if trend >= 0 else ''}{trend}%"
        else:
            trend = None
            trend_str = "אין מספיק נתונים עדיין"

    # --- top 3 cheapest today ---
    cheapest = sorted([x for x in today_listings if _price(x)],
                      key=_price)[:3]
    top_lines = [f"₪{_price(x)} — {x.get('neighborhood') or x.get('city') or ''} "
                 f"{x.get('listing_url')}" for x in cheapest]

    # --- price drops in the last week ---
    drops = store.recent_price_drops(day - timedelta(days=7))
    drop_lines = [f"₪{x.get('price')} ({x.get('delta')}) — {x.get('listing_url')}"
                  for x in drops]

    tg_text = (
        f"📊 *סיכום יומי — {date_str}*\n"
        f"🆕 דירות חדשות היום: {new_count}\n"
        f"💰 טווח: ₪{min_price}–₪{max_price} | ממוצע: ₪{avg_price}\n"
        f"📈 מגמה מול 7 ימים: {trend_str}\n"
        f"🏆 3 הזולות ביותר:\n" + ("\n".join(top_lines) or "—") + "\n"
        f"📉 ירידות מחיר:\n" + ("\n".join(drop_lines) or "אין")
        + removed_tg
    )

    html = (
        f"<div dir='rtl' style='font-family:Arial'>"
        f"<h2>📊 סיכום יומי — {date_str}</h2>"
        f"<p>🆕 דירות חדשות היום: <b>{new_count}</b></p>"
        f"<p>💰 טווח: ₪{min_price}–₪{max_price} | ממוצע: ₪{avg_price}</p>"
        f"<p>📈 מגמה מול 7 ימים: {trend_str}</p>"
        f"<p>🏆 3 הזולות ביותר:</p><ul>" +
        "".join(f"<li>₪{_price(x)} — {x.get('neighborhood') or ''} "
                f"<a href='{x.get('listing_url')}'>קישור</a></li>"
                for x in cheapest) +
        "</ul>"
        f"<p>📉 ירידות מחיר:</p><ul>" +
        ("".join(f"<li>₪{x.get('price')} ({x.get('delta')}) "
                 f"<a href='{x.get('listing_url')}'>קישור</a></li>" for x in drops)
         or "<li>אין</li>") +
        f"</ul>{removed_html}</div>"
    )

    notifier.send_summary_message(f"📊 סיכום יומי — {date_str}", tg_text, html)
    _insert(store, day, new_count, avg_price, min_price, max_price, trend,
            cheapest, drops, now)
    log.info("daily summary sent for %s (new=%s)", day, new_count)
    return True


def _insert(store, day: date, new_count, avg_price, min_price, max_price,
            trend, top_listings, price_drops, now: datetime):
    def slim(x):
        return {"listing_id": x.get("listing_id"), "price": x.get("price"),
                "neighborhood": x.get("neighborhood"),
                "listing_url": x.get("listing_url"), "delta": x.get("delta")}
    store.insert_summary({
        "summary_date": str(day),
        "new_count": new_count,
        "avg_price": avg_price,
        "min_price": min_price,
        "max_price": max_price,
        "price_trend_vs_7d": trend,
        "top_listings": [slim(x) for x in top_listings],
        "price_drops": [slim(x) for x in price_drops],
        "created_at": now.isoformat(),
    })
