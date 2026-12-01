from app.insight_prompt import build_insight_prompt


def test_build_insight_prompt_includes_your_price_and_history():
    snapshots = [
        {"price": 100.0, "currency": "USD", "in_stock": True, "scraped_at": "2026-11-01"},
        {"price": 88.0, "currency": "USD", "in_stock": True, "scraped_at": "2026-11-08"},
    ]
    prompt = build_insight_prompt("Acme Co", 95.0, "USD", snapshots)
    assert "Acme Co" in prompt
    assert "95.0 USD" in prompt
    assert "2026-11-01" in prompt
    assert "88.0" in prompt


def test_build_insight_prompt_omits_your_price_section_when_none():
    prompt = build_insight_prompt("Acme Co", None, None, [{"price": 10.0, "scraped_at": "now"}])
    assert "Your current price" not in prompt
    assert "None" not in prompt


def test_build_insight_prompt_handles_zero_snapshots_without_raising():
    prompt = build_insight_prompt("Acme Co", 10.0, "USD", [])
    assert "No price history has been collected yet" in prompt
    assert "Acme Co" in prompt


def test_build_insight_prompt_notes_failed_scrapes_distinctly():
    snapshots = [{"price": None, "status": "fetch_error", "scraped_at": "2026-11-01"}]
    prompt = build_insight_prompt("Acme Co", None, None, snapshots)
    assert "no price captured" in prompt
    assert "fetch_error" in prompt
