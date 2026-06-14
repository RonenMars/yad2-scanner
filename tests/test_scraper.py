from scraper import SCAN_SETTINGS_DEFAULTS, SEARCH_URL_BASE, build_search_url


def _url(overrides=None):
    return build_search_url({**SCAN_SETTINGS_DEFAULTS, **(overrides or {})})


def test_full_defaults_produce_expected_url():
    url = build_search_url(SCAN_SETTINGS_DEFAULTS)
    expected = (
        SEARCH_URL_BASE
        + "?area=8&price=6000-9000&rooms=4-5&balcony=1&shelter=1&warehouse=1"
    )
    assert url == expected


def test_override_price_min_changes_only_that_segment():
    url = _url({"price_min": 7000})
    assert "&price=7000-9000&" in url
    assert "&rooms=4-5&" in url  # other segments unchanged
    assert "?area=8&" in url     # area is the first param, preceded by ?


def test_require_balcony_false_omits_balcony_param():
    url = _url({"require_balcony": False})
    assert "balcony" not in url
    assert "shelter=1" in url      # other flags still present
    assert "warehouse=1" in url


def test_require_shelter_false_omits_shelter_param():
    url = _url({"require_shelter": False})
    assert "shelter" not in url
    assert "balcony=1" in url


def test_require_warehouse_false_omits_warehouse_param():
    url = _url({"require_warehouse": False})
    assert "warehouse" not in url


def test_all_boolean_flags_false_omits_all():
    url = _url({
        "require_balcony": False,
        "require_shelter": False,
        "require_warehouse": False,
    })
    assert "balcony" not in url
    assert "shelter" not in url
    assert "warehouse" not in url
    assert url.endswith("&rooms=4-5")


def test_rooms_half_format_no_trailing_zero():
    url = _url({"rooms_min": 4.5, "rooms_max": 5.0})
    assert "&rooms=4.5-5&" in url or url.endswith("&rooms=4.5-5")


def test_rooms_both_half_values():
    url = _url({"rooms_min": 3.5, "rooms_max": 4.5})
    assert "&rooms=3.5-4.5&" in url or url.endswith("&rooms=3.5-4.5")


def test_integer_rooms_have_no_decimal():
    url = _url({"rooms_min": 4.0, "rooms_max": 5.0})
    assert "&rooms=4-5&" in url or url.endswith("&rooms=4-5")


def test_override_area():
    url = _url({"area": 3})
    assert "?area=3&" in url


def test_empty_settings_falls_back_to_defaults():
    url = build_search_url({})
    assert url == build_search_url(SCAN_SETTINGS_DEFAULTS)
