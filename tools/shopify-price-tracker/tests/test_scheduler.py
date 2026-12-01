import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app import db
from app.scheduler import check_all_competitors, check_competitor
from app.scraping import ScrapeResult


@pytest.fixture
def conn():
    connection = db.get_connection(":memory:")
    db.init_schema(connection)
    yield connection
    connection.close()


def test_check_competitor_happy_path_stores_extracted_price(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    html = """
    <script type="application/ld+json">
    {"@type": "Product", "name": "Widget", "offers": {"price": 42, "priceCurrency": "USD"}}
    </script>
    """
    with patch("app.scheduler.fetch_html", AsyncMock(return_value=ScrapeResult(html=html, status="ok"))):
        snapshot = asyncio.run(check_competitor(conn, competitor))

    assert snapshot["status"] == "ok"
    assert snapshot["price"] == 42.0


def test_check_competitor_fetch_error_is_stored_with_no_extraction_attempted(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    scrape_result = ScrapeResult(html=None, status="fetch_error", error_detail="timeout: 10s")

    with patch("app.scheduler.fetch_html", AsyncMock(return_value=scrape_result)):
        snapshot = asyncio.run(check_competitor(conn, competitor))

    assert snapshot["status"] == "fetch_error"
    assert snapshot["price"] is None
    assert snapshot["error_detail"] == "timeout: 10s"


def test_check_competitor_ok_fetch_but_nothing_extracted_is_parse_empty(conn):
    competitor = db.create_competitor(conn, "Acme", "https://acme.example")
    with patch("app.scheduler.fetch_html", AsyncMock(return_value=ScrapeResult(html="<p>no data</p>", status="ok"))):
        snapshot = asyncio.run(check_competitor(conn, competitor))

    assert snapshot["status"] == "parse_empty"
    assert snapshot["price"] is None


def test_check_all_competitors_continues_past_one_failure(conn):
    first = db.create_competitor(conn, "First", "https://a.example")
    second = db.create_competitor(conn, "Second", "https://b.example")

    async def fake_check(conn_arg, competitor):
        if competitor["id"] == first["id"]:
            raise RuntimeError("boom")
        return db.create_snapshot(conn_arg, competitor["id"], 10.0, "USD", True, "x", "ok")

    with patch("app.scheduler.check_competitor", fake_check):
        asyncio.run(check_all_competitors(conn))

    assert db.get_latest_snapshot(conn, first["id"]) is None
    assert db.get_latest_snapshot(conn, second["id"])["price"] == 10.0
