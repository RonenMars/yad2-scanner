import sys
from datetime import datetime
from unittest.mock import MagicMock
from zoneinfo import ZoneInfo

import pytest

from scan import SCAN_SETTINGS_DEFAULTS, _hhmm_to_minutes, _load_settings, is_quiet

TZ = ZoneInfo("Asia/Jerusalem")


def _dt(hour: int, minute: int) -> datetime:
    return datetime(2026, 1, 15, hour, minute, tzinfo=TZ)


# ---------------------------------------------------------------------------
# _hhmm_to_minutes
# ---------------------------------------------------------------------------

def test_hhmm_to_minutes_standard():
    assert _hhmm_to_minutes("23:30") == 1410


def test_hhmm_to_minutes_zero():
    assert _hhmm_to_minutes("00:00") == 0


def test_hhmm_to_minutes_end_of_quiet():
    assert _hhmm_to_minutes("08:30") == 510


def test_hhmm_to_minutes_noon():
    assert _hhmm_to_minutes("12:00") == 720


# ---------------------------------------------------------------------------
# is_quiet — default midnight-spanning window (23:30 – 08:30)
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("hour,minute,expected", [
    (23, 30, True),   # exactly at start — boundary is inclusive
    (23, 31, True),   # one minute past start
    (0,  0,  True),   # midnight is inside quiet window
    (8,  29, True),   # one minute before end
    (8,  30, False),  # exactly at end — boundary is exclusive
    (8,  31, False),  # one minute after end
    (12, 0,  False),  # midday is clearly outside
    (20, 0,  False),  # evening, before start
])
def test_is_quiet_default_window(hour, minute, expected):
    assert is_quiet(_dt(hour, minute)) is expected


# ---------------------------------------------------------------------------
# is_quiet — non-midnight-spanning window (02:00 – 04:00)
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("hour,minute,expected", [
    (2,  0,  True),   # exactly at start
    (3,  0,  True),   # inside window
    (3,  59, True),   # one minute before end
    (4,  0,  False),  # exactly at end
    (1,  0,  False),  # before window
    (5,  0,  False),  # after window
    (23, 0,  False),  # midnight region, outside this window
])
def test_is_quiet_non_midnight_spanning(hour, minute, expected):
    assert is_quiet(_dt(hour, minute), "02:00", "04:00") is expected


# ---------------------------------------------------------------------------
# _load_settings — DB fallback
# ---------------------------------------------------------------------------

def test_load_settings_falls_back_when_db_raises(monkeypatch):
    mock_db = MagicMock()
    mock_db.Store.side_effect = RuntimeError("connection refused")
    monkeypatch.setitem(sys.modules, "db", mock_db)

    result = _load_settings()

    assert result == dict(SCAN_SETTINGS_DEFAULTS)


def test_load_settings_merges_db_values_over_defaults(monkeypatch):
    mock_store = MagicMock()
    mock_store.get_scan_settings.return_value = {"price_min": 7000, "price_max": 10000}
    mock_db = MagicMock()
    mock_db.Store.return_value = mock_store
    monkeypatch.setitem(sys.modules, "db", mock_db)

    result = _load_settings()

    assert result["price_min"] == 7000
    assert result["price_max"] == 10000
    # Defaults for untouched keys must be preserved
    assert result["rooms_min"] == SCAN_SETTINGS_DEFAULTS["rooms_min"]
    assert result["quiet_start"] == SCAN_SETTINGS_DEFAULTS["quiet_start"]
