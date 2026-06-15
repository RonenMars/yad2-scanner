"""
bot.py — Telegram bot interactive menu for managing notification preferences.

Provides two modes:
  - Long-polling (default): run `python bot.py` as a long-lived process.
  - Webhook dispatch: called from api.py when Telegram pushes an update.

Menu features:
  - Mute / unmute notifications for the current chat
  - Select a personal notification schedule preset

The bot uses raw httpx calls (no python-telegram-bot library) to stay
consistent with the rest of the project's Telegram integration.
"""
from __future__ import annotations

import json
import logging
import os
import threading
from datetime import datetime

import httpx

import audit
import bot_utils
from notifier import TG_API, _tg_token, _tg_chats

log = logging.getLogger("yad2.bot")

_poll_thread: threading.Thread | None = None
_stop_event = threading.Event()


# --------------------------------------------------------------------------- #
# Low-level HTTP helper (JSON body, returns parsed response)
# --------------------------------------------------------------------------- #
def _tg_call_json(method: str, payload: dict, timeout: int = 30) -> dict | None:
    """POST to the Telegram Bot API with a JSON body. Returns the parsed
    response dict on success, None on any failure."""
    token = _tg_token()
    if not token:
        log.warning("TELEGRAM_BOT_TOKEN not set")
        return None
    try:
        r = httpx.post(TG_API.format(token=token, method=method),
                       json=payload, timeout=timeout)
        if r.status_code == 200:
            return r.json()
        log.warning("telegram %s -> %s %s", method, r.status_code, r.text[:200])
        return None
    except Exception as e:  # noqa: BLE001
        log.warning("telegram %s failed: %s", method, e)
        return None


# --------------------------------------------------------------------------- #
# Keyboard builders
# --------------------------------------------------------------------------- #
def _build_main_keyboard(settings: dict) -> dict:
    muted = settings.get("muted", False)
    mute_label = "📢 הפעל התראות" if muted else "🔕 השתק התראות"
    return {
        "inline_keyboard": [
            [
                {"text": mute_label, "callback_data": "mute:toggle"},
                {"text": "🕐 לוח זמנים", "callback_data": "schedule:show"},
            ]
        ]
    }


def _build_schedule_keyboard(current_preset: str) -> dict:
    def btn(preset: str) -> dict:
        label = ("✅ " if preset == current_preset else "") + bot_utils.PRESET_LABELS[preset]
        return {"text": label, "callback_data": f"schedule:set:{preset}"}

    return {
        "inline_keyboard": [
            [btn("always"),   btn("daytime")],
            [btn("business"), btn("evening")],
            [btn("default")],
            [{"text": "← חזרה", "callback_data": "menu:back"}],
        ]
    }


def _main_menu_text(settings: dict) -> str:
    muted = settings.get("muted", False)
    status = "🔕 מושתק" if muted else "📢 פעיל"
    preset = settings.get("schedule_preset", "default")
    preset_label = bot_utils.PRESET_LABELS.get(preset, preset)
    return (
        "⚙️ *הגדרות התראות*\n\n"
        f"מצב: {status}\n"
        f"🕐 לוח זמנים: {preset_label}"
    )


# --------------------------------------------------------------------------- #
# Menu send / edit helpers
# --------------------------------------------------------------------------- #
_PERSISTENT_KEYBOARD = {
    "keyboard": [[{"text": "⚙️ הגדרות התראות"}]],
    "resize_keyboard": True,
    "is_persistent": True,
}


def _send_main_menu(chat_id: str, store) -> None:
    settings = store.get_notification_settings(chat_id)
    _tg_call_json("sendMessage", {
        "chat_id": chat_id,
        "text": _main_menu_text(settings),
        "parse_mode": "Markdown",
        "reply_markup": _build_main_keyboard(settings),
    })


def _edit_main_menu(chat_id: str, msg_id: int, store) -> None:
    settings = store.get_notification_settings(chat_id)
    _tg_call_json("editMessageText", {
        "chat_id": chat_id,
        "message_id": msg_id,
        "text": _main_menu_text(settings),
        "parse_mode": "Markdown",
        "reply_markup": _build_main_keyboard(settings),
    })


def _edit_schedule_menu(chat_id: str, msg_id: int, store) -> None:
    settings = store.get_notification_settings(chat_id)
    preset = settings.get("schedule_preset", "default")
    _tg_call_json("editMessageText", {
        "chat_id": chat_id,
        "message_id": msg_id,
        "text": "⏰ *בחר חלון זמן לקבלת התראות:*",
        "parse_mode": "Markdown",
        "reply_markup": _build_schedule_keyboard(preset),
    })


# --------------------------------------------------------------------------- #
# Update dispatch
# --------------------------------------------------------------------------- #
def _dispatch(update: dict, store) -> None:
    """Handle one Telegram update object."""
    if "message" in update:
        msg = update["message"]
        text = (msg.get("text") or "").strip()
        chat_id = str(msg["chat"]["id"])
        if text == "/start":
            # Send the persistent keyboard button once, then open the menu
            _tg_call_json("sendMessage", {
                "chat_id": chat_id,
                "text": "👋 שלום! לחץ על הכפתור למטה להגדרות התראות.",
                "reply_markup": _PERSISTENT_KEYBOARD,
            })
            _send_main_menu(chat_id, store)
        elif text in ("/menu", "⚙️ הגדרות התראות"):
            _send_main_menu(chat_id, store)

    elif "callback_query" in update:
        cq = update["callback_query"]
        chat_id = str(cq["message"]["chat"]["id"])
        msg_id = cq["message"]["message_id"]
        cq_id = cq["id"]
        data = cq.get("data", "")
        _handle_callback(chat_id, msg_id, cq_id, data, store)


def _handle_callback(chat_id: str, msg_id: int, cq_id: str,
                     data: str, store) -> None:
    parts = data.split(":")

    if parts[0] == "menu" and len(parts) >= 2 and parts[1] in ("show", "back"):
        _edit_main_menu(chat_id, msg_id, store)

    elif parts[0] == "mute" and len(parts) >= 2 and parts[1] == "toggle":
        current = store.get_notification_settings(chat_id)
        new_muted = not current.get("muted", False)
        updated = store.upsert_notification_settings(chat_id, muted=new_muted)
        audit.log_event(store, audit.SETTINGS_NOTIFICATION_UPDATED,
                        {"chat_id": chat_id, "old": current, "new": updated},
                        actor="bot")
        _edit_main_menu(chat_id, msg_id, store)

    elif parts[0] == "schedule" and len(parts) >= 2:
        if parts[1] == "show":
            _edit_schedule_menu(chat_id, msg_id, store)
        elif parts[1] == "set" and len(parts) >= 3:
            preset = parts[2]
            if preset in bot_utils.VALID_PRESETS:
                current = store.get_notification_settings(chat_id)
                updated = store.upsert_notification_settings(chat_id, schedule_preset=preset)
                audit.log_event(store, audit.SETTINGS_NOTIFICATION_UPDATED,
                                {"chat_id": chat_id, "old": current, "new": updated},
                                actor="bot")
            _edit_main_menu(chat_id, msg_id, store)

    # Always acknowledge the callback to dismiss the loading spinner
    _tg_call_json("answerCallbackQuery", {"callback_query_id": cq_id})


# --------------------------------------------------------------------------- #
# Bot provisioning
# --------------------------------------------------------------------------- #
def setup_menu_button() -> None:
    """Register /menu and /start commands for all known chats.
    Call once at startup. Failures are logged but non-fatal."""
    commands = json.dumps([
        {"command": "menu",  "description": "הגדרות התראות"},
        {"command": "start", "description": "פתח תפריט הגדרות"},
    ])
    _tg_call_json("setMyCommands", {"commands": commands})

    for chat_id in _tg_chats():
        result = _tg_call_json("setChatMenuButton", {
            "chat_id": chat_id,
            "menu_button": json.dumps({"type": "commands"}),
        })
        if result and result.get("ok"):
            log.info("menu button set for chat %s", chat_id)
        else:
            log.warning("setChatMenuButton failed for chat %s (may be a group)", chat_id)


# --------------------------------------------------------------------------- #
# Long-polling loop
# --------------------------------------------------------------------------- #
def _polling_loop(store) -> None:
    log.info("bot polling loop started")
    offset = 0
    while not _stop_event.is_set():
        resp = _tg_call_json("getUpdates", {
            "offset": offset,
            "timeout": 30,
            "allowed_updates": ["message", "callback_query"],
        }, timeout=35)
        if resp is None or not resp.get("ok"):
            continue
        for upd in resp.get("result", []):
            offset = upd["update_id"] + 1
            try:
                _dispatch(upd, store)
            except Exception as e:  # noqa: BLE001
                log.warning("bot dispatch error: %s", e)
    log.info("bot polling loop stopped")


def start_polling(store) -> None:
    """Start the long-polling loop in a daemon thread."""
    global _poll_thread
    _stop_event.clear()
    _poll_thread = threading.Thread(
        target=_polling_loop,
        args=(store,),
        daemon=True,
        name="tg-poller",
    )
    _poll_thread.start()
    log.info("bot polling thread started")


def stop_polling() -> None:
    """Signal the polling thread to stop and wait for it."""
    _stop_event.set()
    if _poll_thread and _poll_thread.is_alive():
        _poll_thread.join(timeout=10)
    log.info("bot polling thread stopped")


# --------------------------------------------------------------------------- #
# Standalone entry point
# --------------------------------------------------------------------------- #
if __name__ == "__main__":
    import logging as _logging
    from pathlib import Path

    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent / ".env")

    _logging.basicConfig(
        level=_logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    import sys as _sys
    import db as _db
    from log_db import add_neon_log_handler
    _store = _db.get_store()
    add_neon_log_handler(_store)

    def _excepthook(exc_type, exc_value, exc_tb):
        if not issubclass(exc_type, KeyboardInterrupt):
            log.critical("uncaught exception", exc_info=(exc_type, exc_value, exc_tb))
            for _h in _logging.getLogger("yad2").handlers:
                try:
                    _h.close()
                except Exception:  # noqa: BLE001
                    pass
        _sys.__excepthook__(exc_type, exc_value, exc_tb)

    _sys.excepthook = _excepthook

    setup_menu_button()
    start_polling(_store)

    log.info("bot running — Ctrl-C to stop")
    try:
        _poll_thread.join()
    except KeyboardInterrupt:
        stop_polling()
        _store.close()
        raise SystemExit(0)

    # If we get here without _stop_event set, the polling loop crashed unexpectedly.
    if not _stop_event.is_set():
        import notifier as _notifier
        log.error("bot polling loop died unexpectedly — sending alert")
        _notifier.tg_send_message("⚠️ Yad2 Bot קרס — מופעל מחדש אוטומטית", primary_only=True)
        _notifier.gmail_send(
            "⚠️ Yad2 Bot crashed",
            "<p dir='rtl'>הבוט קרס ויופעל מחדש אוטומטית על ידי Task Scheduler.</p>",
            primary_only=True,
        )
    _store.close()
