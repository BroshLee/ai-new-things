"""Pure price-trend math over a list of snapshot dicts. No DB, no I/O."""


def analyze_price_trend(snapshots: list[dict]) -> dict:
    """snapshots: chronological (oldest first) list of {"price": float|None, ...}.

    Skips snapshots with a missing price (failed scrapes) rather than crashing on
    arithmetic with None, and compares the latest two *valid* readings — not
    necessarily the literal last two rows.
    """
    valid = [s for s in snapshots if s.get("price") is not None]

    if len(valid) < 2:
        return {
            "direction": "insufficient_data",
            "pct_change": None,
            "previous_price": None,
            "latest_price": valid[-1]["price"] if valid else None,
        }

    previous_price = valid[-2]["price"]
    latest_price = valid[-1]["price"]

    if previous_price == 0:
        pct_change = None  # can't express a meaningful percentage off a zero base
    else:
        pct_change = round((latest_price - previous_price) / previous_price * 100, 2)

    if latest_price > previous_price:
        direction = "up"
    elif latest_price < previous_price:
        direction = "down"
    else:
        direction = "unchanged"

    return {
        "direction": direction,
        "pct_change": pct_change,
        "previous_price": previous_price,
        "latest_price": latest_price,
    }


def compare_to_your_price(your_price, your_currency, latest_snapshot: dict | None) -> dict:
    """How your_price compares to the competitor's latest scraped price.

    Refuses to compute a percentage across mismatched currencies rather than
    silently producing a wrong number.
    """
    if not isinstance(your_price, (int, float)) or isinstance(your_price, bool):
        return {"comparable": False, "pct_diff": None, "reason": "invalid_input"}

    if latest_snapshot is None or latest_snapshot.get("price") is None:
        return {"comparable": False, "pct_diff": None, "reason": "missing_data"}

    snapshot_currency = latest_snapshot.get("currency")
    if your_currency and snapshot_currency and your_currency.upper() != snapshot_currency.upper():
        return {"comparable": False, "pct_diff": None, "reason": "currency_mismatch"}

    competitor_price = latest_snapshot["price"]
    if competitor_price == 0:
        return {"comparable": False, "pct_diff": None, "reason": "zero_competitor_price"}

    pct_diff = round((your_price - competitor_price) / competitor_price * 100, 2)
    return {"comparable": True, "pct_diff": pct_diff, "reason": None}
