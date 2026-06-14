import pytest
from filters import filter_listings, matches, missing_features


# ---------------------------------------------------------------------------
# matches
# ---------------------------------------------------------------------------

def test_matches_empty_required_always_true():
    assert matches([], required=()) is True
    assert matches(["מרפסת"], required=()) is True


def test_matches_single_feature_exact():
    assert matches(["מרפסת"], required=("מרפסת",)) is True


def test_matches_single_feature_missing():
    assert matches(["חניה"], required=("מרפסת",)) is False


def test_matches_synonym_satisfies_requirement():
    assert matches(["מרפסות"], required=("מרפסת",)) is True   # synonym
    assert matches(["חנייה"], required=("חניה",)) is True     # synonym
    assert matches(["חניון"], required=("חניה",)) is True     # synonym


def test_matches_all_required_present():
    assert matches(["מרפסת", "חניה"], required=("מרפסת", "חניה")) is True


def test_matches_partial_required_fails():
    assert matches(["מרפסת"], required=("מרפסת", "חניה")) is False


def test_matches_empty_features_with_required_fails():
    assert matches([], required=("מרפסת",)) is False


# ---------------------------------------------------------------------------
# missing_features
# ---------------------------------------------------------------------------

def test_missing_features_none_missing():
    assert missing_features(["מרפסת", "חניה"], required=("מרפסת", "חניה")) == []


def test_missing_features_one_missing():
    result = missing_features(["מרפסת"], required=("מרפסת", "חניה"))
    assert result == ["חניה"]


def test_missing_features_all_missing():
    result = missing_features([], required=("מרפסת", "חניה"))
    assert set(result) == {"מרפסת", "חניה"}


def test_missing_features_empty_required():
    assert missing_features(["מרפסת"], required=()) == []


def test_missing_features_synonym_satisfies():
    result = missing_features(["מרפסות"], required=("מרפסת",))
    assert result == []


# ---------------------------------------------------------------------------
# filter_listings
# ---------------------------------------------------------------------------

def test_filter_listings_excludes_without_detail_scraped():
    listings = [
        {"listing_id": "1", "features": ["מרפסת"], "_detail_scraped": True},
        {"listing_id": "2", "features": ["מרפסת"]},  # missing _detail_scraped
        {"listing_id": "3", "features": ["מרפסת"], "_detail_scraped": False},
    ]
    result = filter_listings(listings, required=("מרפסת",))
    assert len(result) == 1
    assert result[0]["listing_id"] == "1"


def test_filter_listings_filters_by_feature():
    listings = [
        {"listing_id": "1", "features": ["מרפסת", "חניה"], "_detail_scraped": True},
        {"listing_id": "2", "features": ["מרפסת"], "_detail_scraped": True},
    ]
    result = filter_listings(listings, required=("חניה",))
    assert len(result) == 1
    assert result[0]["listing_id"] == "1"


def test_filter_listings_empty_required_keeps_all_with_detail():
    listings = [
        {"listing_id": "1", "features": [], "_detail_scraped": True},
        {"listing_id": "2", "features": [], "_detail_scraped": False},
    ]
    result = filter_listings(listings, required=())
    assert len(result) == 1
    assert result[0]["listing_id"] == "1"


def test_filter_listings_empty_input():
    assert filter_listings([], required=("מרפסת",)) == []


def test_filter_listings_synonym_match():
    listings = [
        {"listing_id": "1", "features": ["מרפסות"], "_detail_scraped": True},
    ]
    result = filter_listings(listings, required=("מרפסת",))
    assert len(result) == 1
