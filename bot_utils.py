"""
bot_utils.py — Shared preset constants and schedule-window logic.

No project imports — safe to import from bot.py and notifier.py without
introducing circular dependencies.
"""
from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Jerusalem")

VALID_PRESETS = frozenset({"always", "daytime", "business", "evening", "default"})

PRESET_LABELS = {
    "always":   "תמיד",
    "daytime":  "שעות יום (08–22)",
    "business": "שעות עבודה (09–18)",
    "evening":  "ערב (18–23)",
    "default":  "ברירת מחדל",
}

# (start_hour_inclusive, end_hour_exclusive); None = no restriction
SCHEDULE_WINDOWS: dict[str, tuple[int, int] | None] = {
    "always":   None,
    "daytime":  (8,  22),
    "business": (9,  18),
    "evening":  (18, 23),
    "default":  None,   # global quiet hours enforced at scan.py level
}


def is_in_window(preset: str, now: datetime | None = None) -> bool:
    """True if now (Asia/Jerusalem) falls within the preset's allowed window.
    'always' and 'default' always return True; caller enforces global quiet
    hours for 'default'."""
    window = SCHEDULE_WINDOWS.get(preset)
    if window is None:
        return True
    now = now or datetime.now(TZ)
    start_h, end_h = window
    return start_h <= now.hour < end_h
