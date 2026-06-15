"""
api.py — FastAPI server for the yad2-scanner.

Endpoints:
  GET  /health                    — liveness check
  GET  /api/settings              — list all notification_settings rows
  GET  /api/settings/{chat_id}    — get settings for one Telegram chat
  PUT  /api/settings/{chat_id}    — update muted / schedule_preset
  POST /webhook/telegram          — Telegram bot webhook (validated via secret token)

Run:
  uvicorn api:app --host 0.0.0.0 --port 8000

Environment variables:
  BOT_WEBHOOK_SECRET   — expected X-Telegram-Bot-Api-Secret-Token header value
  BOT_POLLING=1        — also start long-polling thread on startup (dev mode)
  DATABASE_URL         — Neon PostgreSQL connection string
"""
from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, HTTPException, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import audit
import bot
import bot_utils
import db as _db

log = logging.getLogger("yad2.api")

_store = None


def _get_store():
    global _store
    if _store is None:
        _store = _db.get_store()
    return _store


# --------------------------------------------------------------------------- #
# Lifespan
# --------------------------------------------------------------------------- #
@asynccontextmanager
async def lifespan(app: FastAPI):
    store = _get_store()
    bot.setup_menu_button()
    if os.environ.get("BOT_POLLING") == "1":
        log.info("BOT_POLLING=1 — starting polling thread")
        bot.start_polling(store)
    yield
    bot.stop_polling()
    store.close()


app = FastAPI(title="Yad2 Scanner API", lifespan=lifespan)


# --------------------------------------------------------------------------- #
# Models
# --------------------------------------------------------------------------- #
class SettingsUpdate(BaseModel):
    muted: Optional[bool] = None
    schedule_preset: Optional[str] = None


# --------------------------------------------------------------------------- #
# Routes
# --------------------------------------------------------------------------- #
@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/api/settings")
async def list_settings():
    return _get_store().list_notification_settings()


@app.get("/api/settings/{chat_id}")
async def get_settings(chat_id: str):
    store = _get_store()
    rows = store.list_notification_settings()
    for row in rows:
        if str(row.get("chat_id")) == chat_id:
            return row
    # chat_id exists in env but has never been configured — return defaults
    # but only if it's a known chat; otherwise 404
    from notifier import _tg_chats
    if chat_id in _tg_chats():
        return store.get_notification_settings(chat_id)
    raise HTTPException(status_code=404, detail="chat_id not found")


@app.put("/api/settings/{chat_id}")
async def update_settings(chat_id: str, body: SettingsUpdate):
    if body.schedule_preset is not None and body.schedule_preset not in bot_utils.VALID_PRESETS:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid schedule_preset. Valid values: {sorted(bot_utils.VALID_PRESETS)}"
        )
    store = _get_store()
    old = store.get_notification_settings(chat_id)
    updated = store.upsert_notification_settings(
        chat_id,
        muted=body.muted,
        schedule_preset=body.schedule_preset,
    )
    audit.log_event(store, audit.SETTINGS_NOTIFICATION_UPDATED,
                    {"chat_id": chat_id, "old": old, "new": updated},
                    actor="api")
    return updated


@app.get("/api/audit")
async def list_audit(
    event_type: Optional[str] = None,
    listing_id: Optional[str] = None,
    limit: int = 50,
    since: Optional[str] = None,
):
    return _get_store().get_audit_events(
        event_type=event_type, listing_id=listing_id,
        limit=min(limit, 200), since=since)


@app.get("/api/logs")
async def list_logs(
    level: Optional[str] = None,
    run_id: Optional[str] = None,
    logger_name: Optional[str] = None,
    limit: int = 100,
    since: Optional[str] = None,
):
    return _get_store().get_log_records(
        level=level, run_id=run_id, logger_name=logger_name,
        limit=min(limit, 500), since=since)


@app.post("/webhook/telegram")
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: Optional[str] = Header(default=None),
):
    expected = os.environ.get("BOT_WEBHOOK_SECRET")
    if expected and x_telegram_bot_api_secret_token != expected:
        raise HTTPException(status_code=403, detail="Invalid secret token")

    update = await request.json()
    try:
        bot._dispatch(update, _get_store())
    except Exception as e:  # noqa: BLE001
        log.warning("webhook dispatch error: %s", e)
    return {"ok": True}
