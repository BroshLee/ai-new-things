from app.price_analysis import analyze_price_trend, compare_to_your_price


def test_analyze_price_trend_detects_a_drop():
    snapshots = [{"price": 100.0}, {"price": 88.0}]
    result = analyze_price_trend(snapshots)
    assert result["direction"] == "down"
    assert result["pct_change"] == -12.0
    assert result["previous_price"] == 100.0
    assert result["latest_price"] == 88.0


def test_analyze_price_trend_detects_a_rise():
    snapshots = [{"price": 50.0}, {"price": 60.0}]
    result = analyze_price_trend(snapshots)
    assert result["direction"] == "up"
    assert result["pct_change"] == 20.0


def test_analyze_price_trend_single_snapshot_is_insufficient_data():
    result = analyze_price_trend([{"price": 42.0}])
    assert result["direction"] == "insufficient_data"
    assert result["pct_change"] is None
    assert result["latest_price"] == 42.0


def test_analyze_price_trend_no_snapshots_is_insufficient_data():
    result = analyze_price_trend([])
    assert result["direction"] == "insufficient_data"
    assert result["latest_price"] is None


def test_analyze_price_trend_equal_prices_is_unchanged():
    result = analyze_price_trend([{"price": 10.0}, {"price": 10.0}])
    assert result["direction"] == "unchanged"
    assert result["pct_change"] == 0


def test_analyze_price_trend_skips_failed_scrapes_with_none_price():
    snapshots = [{"price": 100.0}, {"price": None}, {"price": None}, {"price": 90.0}]
    result = analyze_price_trend(snapshots)
    assert result["direction"] == "down"
    assert result["previous_price"] == 100.0
    assert result["latest_price"] == 90.0


def test_analyze_price_trend_zero_previous_price_does_not_crash():
    result = analyze_price_trend([{"price": 0.0}, {"price": 10.0}])
    assert result["pct_change"] is None
    assert result["direction"] == "up"


def test_compare_to_your_price_happy_path():
    result = compare_to_your_price(120.0, "USD", {"price": 100.0, "currency": "USD"})
    assert result == {"comparable": True, "pct_diff": 20.0, "reason": None}


def test_compare_to_your_price_rejects_currency_mismatch():
    result = compare_to_your_price(100.0, "USD", {"price": 90.0, "currency": "EUR"})
    assert result["comparable"] is False
    assert result["reason"] == "currency_mismatch"
    assert result["pct_diff"] is None


def test_compare_to_your_price_missing_snapshot_data():
    assert compare_to_your_price(100.0, "USD", None)["reason"] == "missing_data"
    assert compare_to_your_price(100.0, "USD", {"price": None})["reason"] == "missing_data"


def test_compare_to_your_price_rejects_non_numeric_your_price():
    result = compare_to_your_price("not-a-number", "USD", {"price": 10.0, "currency": "USD"})
    assert result["comparable"] is False
    assert result["reason"] == "invalid_input"


def test_compare_to_your_price_zero_competitor_price_does_not_crash():
    result = compare_to_your_price(50.0, "USD", {"price": 0.0, "currency": "USD"})
    assert result["comparable"] is False
    assert result["reason"] == "zero_competitor_price"
