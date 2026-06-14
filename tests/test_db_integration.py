"""
Integration tests for db.Store scan_settings methods.

Requires DATABASE_URL in the environment pointing at a real Neon instance.
Skipped automatically in CI (no DATABASE_URL there); run locally with:

    pytest tests/test_db_integration.py
"""

import os
import time

import pytest

import db as dbm
from scraper import SCAN_SETTINGS_DEFAULTS

pytestmark = pytest.mark.integration

SKIP_REASON = "DATABASE_URL not set"
needs_db = pytest.mark.skipif(not os.environ.get("DATABASE_URL"), reason=SKIP_REASON)


@pytest.fixture
def fresh_store():
    """Opens a store, restores original scan_settings on teardown."""
    url = os.environ.get("DATABASE_URL")
    if not url:
        pytest.skip(SKIP_REASON)
    s = dbm.Store(database_url=url)
    original = s.get_scan_settings()
    yield s
    # restore
    if original:
        s.save_scan_settings({**SCAN_SETTINGS_DEFAULTS, **original})
    s.close()


@needs_db
def test_get_scan_settings_returns_expected_keys(fresh_store):
    settings = fresh_store.get_scan_settings()
    expected_keys = {
        "price_min", "price_max", "rooms_min", "rooms_max", "area",
        "require_balcony", "require_shelter", "require_warehouse",
        "required_features", "quiet_start", "quiet_end",
        "scan_interval_minutes",
    }
    assert expected_keys.issubset(settings.keys())


@needs_db
def test_save_scan_settings_upserts_and_reflects(fresh_store):
    patch = {**SCAN_SETTINGS_DEFAULTS, "price_min": 7777, "price_max": 11111}
    fresh_store.save_scan_settings(patch)
    result = fresh_store.get_scan_settings()
    assert result["price_min"] == 7777
    assert result["price_max"] == 11111


@needs_db
def test_save_scan_settings_updates_updated_at(fresh_store):
    first = fresh_store.get_scan_settings()
    first_ts = first.get("updated_at")

    # Brief pause so timestamps are distinguishable
    time.sleep(0.05)

    fresh_store.save_scan_settings({**SCAN_SETTINGS_DEFAULTS, "price_min": 8888})
    second = fresh_store.get_scan_settings()
    second_ts = second.get("updated_at")

    assert second_ts is not None
    assert str(second_ts) != str(first_ts)


@needs_db
def test_save_partial_patch_does_not_reset_other_fields(fresh_store):
    # Establish a known baseline
    baseline = {**SCAN_SETTINGS_DEFAULTS, "price_min": 6500, "price_max": 9500}
    fresh_store.save_scan_settings(baseline)

    # Update only price_min; the rest must survive
    updated = {**baseline, "price_min": 7000}
    fresh_store.save_scan_settings(updated)

    result = fresh_store.get_scan_settings()
    assert result["price_min"] == 7000
    assert result["price_max"] == 9500       # must not revert to default
    assert result["rooms_min"] == SCAN_SETTINGS_DEFAULTS["rooms_min"]
