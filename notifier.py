"""
notifier.py — Telegram + Gmail delivery.

Core rule (single source of truth): a listing is eligible iff notified_at IS
NULL. flush_unnotified() selects those, sends them, and stamps notified_at=now.
- >5 eligible  -> ONE consolidated Telegram message + ONE HTML email.
- <=5 eligible -> individual messages (throttled to <=1 msg/sec).
Every alert/summary goes to BOTH Telegram recipients; if one fails we log and
continue to the other. Errors never propagate — delivery is best-effort.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import time
from datetime import datetime
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

import httpx

import audit
import bot_utils

log = logging.getLogger("yad2.notifier")

TG_API = "https://api.telegram.org/bot{token}/{method}"
GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send"]
BASE_WEB_URL = "https://bobik-bait.vercel.app"


# --------------------------------------------------------------------------- #
# Telegram
# --------------------------------------------------------------------------- #
def _tg_token() -> str | None:
    return os.environ.get("TELEGRAM_BOT_TOKEN")


def _test_mode() -> bool:
    return os.environ.get("YAD2_NOTIFY_TEST") == "1"


def _tg_chats() -> list[str]:
    if _test_mode():
        c = os.environ.get("TEST_TELEGRAM_CHAT_ID")
        if not c:
            log.warning("YAD2_NOTIFY_TEST=1 but TEST_TELEGRAM_CHAT_ID not set "
                        "— skipping Telegram")
        return [c] if c else []
    chats, i = [], 1
    while True:
        c = os.environ.get(f"TELEGRAM_CHAT_ID_{i}")
        if not c:
            break
        chats.append(c)
        i += 1
    return chats


def _tg_call(method: str, payload: dict) -> bool:
    token = _tg_token()
    if not token:
        log.warning("TELEGRAM_BOT_TOKEN not set — skipping Telegram")
        return False
    chat = payload.get("chat_id", "?")
    log.debug("tg %s -> chat=%s text_len=%s", method, chat,
              len(str(payload.get("text") or payload.get("caption") or "")))
    try:
        r = httpx.post(TG_API.format(token=token, method=method),
                       data=payload, timeout=30)
        if r.status_code != 200:
            log.warning("telegram %s -> %s %s", method, r.status_code, r.text[:200])
            return False
        log.debug("tg %s -> chat=%s OK (status=%d)", method, chat, r.status_code)
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("telegram %s failed: %s", method, e)
        return False


def _should_send_tg(chat: str, chat_settings: dict | None) -> bool:
    """Return False if this chat is muted or currently outside its personal
    schedule window. `chat_settings` is a pre-snapshotted dict keyed by chat_id."""
    if not chat_settings:
        return True
    s = chat_settings.get(chat, {})
    if s.get("muted"):
        log.info("skipping tg chat %s — muted", chat)
        return False
    preset = s.get("schedule_preset", "default")
    if preset != "default" and not bot_utils.is_in_window(preset):
        log.info("skipping tg chat %s — outside window (%s)", chat, preset)
        return False
    return True


def tg_send_message(text: str, disable_preview: bool = False,
                    primary_only: bool = False,
                    chat_settings: dict | None = None) -> None:
    chats = _tg_chats()[:1] if primary_only else _tg_chats()
    for chat in chats:
        if not _should_send_tg(chat, chat_settings):
            continue
        ok = _tg_call("sendMessage", {
            "chat_id": chat, "text": text, "parse_mode": "Markdown",
            "disable_web_page_preview": disable_preview,
        })
        if not ok:
            log.warning("telegram message to %s failed — continuing", chat)
        time.sleep(1)  # <=1 msg/sec


def tg_send_photo(photo_url: str, caption: str,
                  chat_settings: dict | None = None) -> None:
    for chat in _tg_chats():
        if not _should_send_tg(chat, chat_settings):
            continue
        ok = _tg_call("sendPhoto", {
            "chat_id": chat, "photo": photo_url,
            "caption": caption, "parse_mode": "Markdown",
        })
        if not ok:
            # fall back to a text message so the alert is never lost
            _tg_call("sendMessage", {"chat_id": chat, "text": caption,
                                     "parse_mode": "Markdown"})
        time.sleep(1)


# --------------------------------------------------------------------------- #
# Gmail (OAuth2)
# --------------------------------------------------------------------------- #
_gmail_service = None


def _get_gmail_service():
    """Cached Gmail client. Auth goes through gauth so Gmail + Sheets share one
    token.json covering both scopes (see gauth.py)."""
    global _gmail_service
    if _gmail_service is not None:
        return _gmail_service
    import gauth
    _gmail_service = gauth.get_service("gmail", "v1")
    if _gmail_service is None:
        log.warning("Gmail unavailable — skipping email")
    return _gmail_service


def _gmail_recipients() -> list[str]:
    if _test_mode():
        r = os.environ.get("TEST_GMAIL_USER")
        if not r:
            log.warning("YAD2_NOTIFY_TEST=1 but TEST_GMAIL_USER not set "
                        "— skipping email")
        return [r] if r else []
    sender = os.environ.get("GMAIL_USER", "")
    extras, i = [], 2
    while True:
        r = os.environ.get(f"GMAIL_USER_{i}")
        if not r:
            break
        extras.append(r)
        i += 1
    return [sender] + extras if sender else extras


def gmail_send(subject: str, html: str, thumbnail_url: str | None = None,
               primary_only: bool = False) -> None:
    service = _get_gmail_service()
    if not service:
        return
    sender = os.environ.get("GMAIL_USER")
    recipients = _gmail_recipients()[:1] if primary_only else _gmail_recipients()
    try:
        if thumbnail_url:
            msg = MIMEMultipart("related")
            msg.attach(MIMEText(html.replace("{cid}", "cid:thumb"), "html", "utf-8"))
            try:
                img_bytes = httpx.get(thumbnail_url, timeout=20).content
                img = MIMEImage(img_bytes)
                img.add_header("Content-ID", "<thumb>")
                img.add_header("Content-Disposition", "inline", filename="thumb.jpg")
                msg.attach(img)
            except Exception as e:  # noqa: BLE001 — never let the image block the email
                log.warning("inline image failed (%s) — sending without CID", e)
                msg = MIMEText(html.replace("{cid}", thumbnail_url), "html", "utf-8")
        else:
            msg = MIMEText(html.replace("{cid}", ""), "html", "utf-8")
        msg["To"] = ", ".join(recipients)
        msg["From"] = sender
        msg["Subject"] = subject
        raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
        service.users().messages().send(userId="me", body={"raw": raw}).execute()
        log.info("email sent to %d recipient(s): %s", len(recipients), subject)
    except Exception as e:  # noqa: BLE001
        log.warning("gmail send failed: %s", e)


# --------------------------------------------------------------------------- #
# Formatting
# --------------------------------------------------------------------------- #
def _web_url(x: dict) -> str:
    lid = x.get("listing_id") or x.get("id") or ""
    return f"{BASE_WEB_URL}/listings/{lid}"


def _features(x) -> list:
    f = x.get("features")
    if isinstance(f, str):
        try:
            return json.loads(f)
        except Exception:  # noqa: BLE001
            return [f]
    return f or []


def format_listing_tg(x: dict) -> str:
    feats = ", ".join(_features(x))
    addr = x.get("address") or ""
    hood = x.get("neighborhood") or x.get("city") or ""
    return (
        "🏠 *דירה חדשה נמצאה*\n"
        f"📍 {addr}, {hood}\n"
        f"💰 ₪{x.get('price')} לחודש\n"
        f"🛏 {x.get('rooms')} חדרים | 📐 {x.get('sqm')} מ\"ר | "
        f"🏢 קומה {x.get('floor')}\n"
        f"🛗 {x.get('elevator') or ''}\n"
        f"✅ {feats}\n"
        f"🌐 [צפייה בפלטפורמה]({_web_url(x)})\n"
        f"—————————————\n"
        f"🔗 [פתח באתר יד2]({x.get('listing_url')})"
        + (f"\n🗺 [על המפה]({x.get('map_url')})" if x.get('map_url') else "")
        + (f"\n📞 {x.get('phone')}" if x.get('phone') else "")
    )


def format_listing_html(x: dict) -> str:
    feats = ", ".join(_features(x))
    return (
        f"<tr>"
        f"<td style='padding:8px;border-bottom:1px solid #eee'>"
        f"<b>{x.get('address') or ''}</b>, {x.get('neighborhood') or ''}<br>"
        f"₪{x.get('price')} | {x.get('rooms')} חד' | {x.get('sqm')} מ\"ר | "
        f"קומה {x.get('floor')} | 🛗 {x.get('elevator') or ''}<br>"
        f"<span style='color:#555'>{feats}</span><br>"
        f"<a href='{_web_url(x)}'>🌐 צפייה בפלטפורמה</a><br>"
        f"<hr style='border:none;border-top:1px solid #ddd;margin:6px 0'>"
        f"<a href='{x.get('listing_url')}'>🔗 פתח באתר יד2</a>"
        + (f" &nbsp;|&nbsp; <a href='{x.get('map_url')}'>🗺 על המפה</a>"
           if x.get('map_url') else "")
        + f"</td></tr>"
    )


def _single_html(x: dict) -> str:
    img = ("<img src='{cid}' style='max-width:480px;display:block;margin:12px 0'>"
           if x.get("thumbnail_url") else "")
    return (
        "<div dir='rtl' style='font-family:Arial,sans-serif'>"
        "<h2>🏠 דירה חדשה נמצאה</h2>"
        f"<p>📍 <b>{x.get('address') or ''}</b>, {x.get('neighborhood') or ''}</p>"
        f"<p>💰 ₪{x.get('price')} לחודש</p>"
        f"<p>🛏 {x.get('rooms')} חדרים | 📐 {x.get('sqm')} מ\"ר | "
        f"🏢 קומה {x.get('floor')} | 🛗 {x.get('elevator') or ''}</p>"
        f"<p>✅ {', '.join(_features(x))}</p>"
        f"{img}"
        f"<p>🌐 <a href='{_web_url(x)}'>צפייה בפלטפורמה</a></p>"
        f"<hr style='border:none;border-top:1px solid #ddd;margin:8px 0'>"
        f"<p>🔗 <a href='{x.get('listing_url')}'>פתח באתר יד2</a>"
        + (f" &nbsp;|&nbsp; 🗺 <a href='{x.get('map_url')}'>על המפה</a>"
           if x.get('map_url') else "")
        + "</p>"
        + (f"<p>📞 {x.get('phone')}</p>" if x.get('phone') else "")
        + f"<p style='margin-top:16px;color:#888;font-size:12px'>"
          f"<a href='{BASE_WEB_URL}/listings'>כל הדירות בפלטפורמה ←</a></p>"
        + "</div>"
    )


def _removed_batch_html(listings: list) -> str:
    rows = "".join(
        f"<tr><td style='padding:8px;border-bottom:1px solid #eee'>"
        f"<b>{x.get('address') or ''}</b>, "
        f"{x.get('neighborhood') or x.get('city') or ''}<br>"
        f"₪{x.get('price')}<br>"
        f"<a href='{x.get('listing_url')}'>🔗 המודעה ביד2 (הוסרה)</a>"
        f"</td></tr>"
        for x in listings)
    return (
        f"<div dir='rtl' style='font-family:Arial,sans-serif'>"
        f"<h2>🗑️ מודעות שהוסרו מ-Yad2</h2>"
        f"<p>המודעות הבאות נשלחו אליך בעבר אך כבר אינן מופיעות באתר:</p>"
        f"<table style='border-collapse:collapse;width:100%'>{rows}</table>"
        f"</div>"
    )


def _batch_html(listings: list, title: str) -> str:
    rows = "".join(format_listing_html(x) for x in listings)
    return (
        f"<div dir='rtl' style='font-family:Arial,sans-serif'>"
        f"<h2>{title}</h2>"
        f"<table style='border-collapse:collapse;width:100%'>{rows}</table>"
        f"<p style='margin-top:16px'>🌐 <a href='{BASE_WEB_URL}/listings'>"
        f"צפייה בכל הדירות בפלטפורמה</a></p>"
        f"</div>"
    )


# --------------------------------------------------------------------------- #
# Public actions
# --------------------------------------------------------------------------- #
def send_block_alert() -> None:
    """Outside quiet hours only (caller enforces quiet). Primary recipient only."""
    tg_send_message("⚠️ סריקה נכשלה — יד2 חסם את הבקשה", primary_only=True)
    gmail_send("⚠️ Yad2 scan blocked",
               "<p dir='rtl'>סריקה נכשלה — יד2 חסם את הבקשה</p>",
               primary_only=True)


def flush_unnotified(store, now: datetime, morning: bool = False,
                     night_summary: bool = False) -> int:
    """Notify every listing with notified_at IS NULL, then stamp them. Returns
    the number notified. `night_summary` titles the first post-quiet batch."""
    eligible = store.get_unnotified()
    log.debug("flush_unnotified: eligible=%d morning=%s night_summary=%s",
              len(eligible), morning, night_summary)
    if not eligible:
        log.info("no unnotified listings to flush")
        return 0

    for x in eligible:
        log.debug("eligible listing: id=%s price=%s addr=%s city=%s",
                  x.get("listing_id"), x.get("price"),
                  x.get("address"), x.get("city"))

    # Snapshot per-chat settings once so they can't change mid-batch.
    chats = _tg_chats()
    chat_settings = {c: store.get_notification_settings(c) for c in chats}
    log.debug("tg chats: %s; test_mode=%s", chats, _test_mode())

    count = len(eligible)
    date_str = now.strftime("%d/%m/%Y")
    if night_summary:
        title = f"🌅 סיכום לילה — {date_str}: נמצאו {count} דירות חדשות"
    elif morning:
        title = f"☀️ דירות חדשות שהצטברו — {date_str}: {count}"
    else:
        title = f"🆕 {count} דירות חדשות נמצאו — {date_str}"

    log.info("flushing %s unnotified listings (consolidated=%s)",
             count, count > 5)

    if count > 5:
        # ONE consolidated Telegram message + ONE email.
        lines = [title, ""]
        for x in eligible:
            lines.append(
                f"• ₪{x.get('price')} | {x.get('rooms')} חד' | "
                f"קומה {x.get('floor')} 🛗 {x.get('elevator') or ''} | "
                f"{x.get('neighborhood') or x.get('city') or ''} — "
                f"{x.get('listing_url')} | [פלטפורמה]({_web_url(x)})")
        lines.append("")
        lines.append(f"🌐 [כל הדירות בפלטפורמה]({BASE_WEB_URL}/listings)")
        tg_send_message("\n".join(lines), disable_preview=True,
                        chat_settings=chat_settings)
        gmail_send(title, _batch_html(eligible, title))
    else:
        # individual messages, throttled
        if night_summary or morning:
            tg_send_message(title, chat_settings=chat_settings)
        for x in eligible:
            if x.get("thumbnail_url"):
                tg_send_photo(x["thumbnail_url"], format_listing_tg(x),
                              chat_settings=chat_settings)
            else:
                tg_send_message(format_listing_tg(x), chat_settings=chat_settings)
            subject = (f"🏠 דירה חדשה — {x.get('address') or ''} | "
                       f"₪{x.get('price')}")
            gmail_send(subject, _single_html(x), x.get("thumbnail_url"))

    store.mark_notified([x["listing_id"] for x in eligible], now)
    log.info("marked %s listings notified", count)
    audit.log_event(store, audit.NOTIFICATION_SENT,
                    {"type": "new", "count": count,
                     "listing_ids": [x["listing_id"] for x in eligible]},
                    actor="notifier")
    return count


def _listing_still_live(url: str) -> bool:
    """Return True if the listing URL is still accessible on Yad2.
    A 404 means genuinely removed; anything else (200, 403 Cloudflare block,
    network error) is treated as still-live to avoid false-positive notifications.
    """
    if not url:
        return False
    try:
        resp = httpx.get(
            url, timeout=10, follow_redirects=True,
            headers={"User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/137.0.0.0 Safari/537.36")})
        still_live = resp.status_code != 404
        log.debug("listing_still_live: url=%s status=%d -> %s",
                  url, resp.status_code, "LIVE" if still_live else "GONE")
        return still_live
    except Exception as e:
        log.debug("listing_still_live: url=%s network error=%s -> assume LIVE", url, e)
        return True  # network error → assume still live


def flush_removed(store, now: datetime) -> int:
    """Alert that previously-notified listings disappeared from Yad2, then
    stamp removal_notified_at. Caller enforces the quiet-hours gate (same as
    flush_unnotified). Returns the number alerted."""
    removed = store.get_removed_unnotified()
    if not removed:
        return 0

    # Verify each listing is actually gone — Yad2 sometimes hides listings
    # from search results without removing them (owner pausing/boosting).
    # Check the direct URL: 404 = truly removed; anything else = still live.
    confirmed, false_positives = [], []
    for x in removed:
        if _listing_still_live(x.get("listing_url")):
            false_positives.append(x)
        else:
            confirmed.append(x)

    if false_positives:
        fp_ids = [x["listing_id"] for x in false_positives]
        log.info("removal false-positive for %s listing(s) still live on Yad2 "
                 "— clearing removed_at: %s", len(false_positives), fp_ids)
        store.clear_removed(fp_ids)

    log.debug("removal check: %d candidates, %d confirmed gone, %d false-positives",
              len(removed), len(confirmed), len(false_positives))
    if not confirmed:
        return 0

    removed = confirmed
    chat_settings = {c: store.get_notification_settings(c) for c in _tg_chats()}
    count = len(removed)
    log.info("flushing %s removal alerts (consolidated=%s)", count, count > 3)
    if count > 3:
        lines = [f"🗑️ {count} מודעות הוסרו מ-Yad2", ""]
        for x in removed:
            lines.append(
                f"• {x.get('address') or ''} | ₪{x.get('price')} | "
                f"{x.get('neighborhood') or x.get('city') or ''} — "
                f"{x.get('listing_url')}")
        tg_send_message("\n".join(lines), disable_preview=True,
                        chat_settings=chat_settings)
    else:
        for x in removed:
            msg = (f"🗑️ *מודעה הוסרה*\n"
                   f"{x.get('address') or ''} | ₪{x.get('price')} | "
                   f"{x.get('neighborhood') or x.get('city') or ''}\n"
                   f"{x.get('listing_url')}")
            tg_send_message(msg, disable_preview=True,
                            chat_settings=chat_settings)
    gmail_send(f"🗑️ {count} מודעות הוסרו", _removed_batch_html(removed))
    store.mark_removal_notified([x["listing_id"] for x in removed], now)
    log.info("marked %s removal alerts notified", count)
    audit.log_event(store, audit.NOTIFICATION_SENT,
                    {"type": "removed", "count": count,
                     "listing_ids": [x["listing_id"] for x in removed]},
                    actor="notifier")
    return count


def flush_reopened(store, now: datetime) -> int:
    """Alert that a previously-removed listing reappeared on Yad2, then stamp
    reopened_notified_at. Returns the number alerted."""
    reopened = store.get_reopened_unnotified()
    if not reopened:
        return 0
    chat_settings = {c: store.get_notification_settings(c) for c in _tg_chats()}
    count = len(reopened)
    log.info("flushing %s relisted alerts", count)
    for x in reopened:
        msg = (f"📢 *מודעה חזרה לשוק*\n"
               f"{x.get('address') or ''} | ₪{x.get('price')} | "
               f"{x.get('neighborhood') or x.get('city') or ''}\n"
               f"{x.get('listing_url')}")
        tg_send_message(msg, disable_preview=True, chat_settings=chat_settings)
    html_rows = "".join(
        f"<tr><td style='padding:8px;border-bottom:1px solid #eee'>"
        f"<b>{x.get('address') or ''}</b>, "
        f"{x.get('neighborhood') or x.get('city') or ''}<br>"
        f"₪{x.get('price')}<br>"
        f"<a href='{x.get('listing_url')}'>🔗 פתח ביד2</a>"
        f"</td></tr>"
        for x in reopened)
    gmail_send(
        f"📢 {count} מודעות חזרו לשוק",
        f"<div dir='rtl' style='font-family:Arial,sans-serif'>"
        f"<h2>📢 מודעות שחזרו לשוק</h2>"
        f"<table style='border-collapse:collapse;width:100%'>{html_rows}</table>"
        f"</div>")
    store.mark_reopened_notified([x["listing_id"] for x in reopened], now)
    log.info("marked %s relisted alerts notified", count)
    audit.log_event(store, audit.NOTIFICATION_SENT,
                    {"type": "reopened", "count": count,
                     "listing_ids": [x["listing_id"] for x in reopened]},
                    actor="notifier")
    return count


def flush_price_changes(store, now: datetime) -> int:
    """Alert price changes on already-notified listings, then stamp
    price_change_notified_at. Returns the number alerted."""
    changed = store.get_price_change_unnotified()
    if not changed:
        return 0
    chat_settings = {c: store.get_notification_settings(c) for c in _tg_chats()}
    count = len(changed)
    log.info("flushing %s price-change alerts", count)
    for x in changed:
        ph = x.get("price_history") or []
        prev_price = ph[-2]["price"] if len(ph) >= 2 else "?"
        direction = "⬇️" if x.get("price", 0) < (prev_price or 0) else "⬆️"
        msg = (f"{direction} *שינוי מחיר*\n"
               f"{x.get('address') or ''} | "
               f"₪{prev_price} ← ₪{x.get('price')} | "
               f"{x.get('neighborhood') or x.get('city') or ''}\n"
               f"{x.get('listing_url')}")
        tg_send_message(msg, disable_preview=True, chat_settings=chat_settings)
    html_rows = "".join(
        f"<tr><td style='padding:8px;border-bottom:1px solid #eee'>"
        f"<b>{x.get('address') or ''}</b>, "
        f"{x.get('neighborhood') or x.get('city') or ''}<br>"
        f"₪{(x.get('price_history') or [{}])[-2].get('price', '?')} ← ₪{x.get('price')}<br>"
        f"<a href='{x.get('listing_url')}'>🔗 פתח ביד2</a>"
        f"</td></tr>"
        for x in changed)
    gmail_send(
        f"💰 {count} שינויי מחיר",
        f"<div dir='rtl' style='font-family:Arial,sans-serif'>"
        f"<h2>💰 שינויי מחיר בדירות</h2>"
        f"<table style='border-collapse:collapse;width:100%'>{html_rows}</table>"
        f"</div>")
    store.mark_price_change_notified([x["listing_id"] for x in changed], now)
    log.info("marked %s price-change alerts notified", count)
    audit.log_event(store, audit.NOTIFICATION_SENT,
                    {"type": "price_change", "count": count,
                     "listing_ids": [x["listing_id"] for x in changed]},
                    actor="notifier")
    return count


def send_summary_message(subject: str, tg_text: str, html: str) -> None:
    """Used by summarizer to fan a built summary out to both channels."""
    tg_send_message(tg_text, disable_preview=True)
    gmail_send(subject, html)
