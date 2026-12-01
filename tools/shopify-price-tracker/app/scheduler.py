"""Periodic competitor checks. check_competitor() is the single shared path used by
both the scheduled job and the manual "check now" API endpoint, so there's exactly
one place that does fetch -> extract -> store.
"""

import logging
from datetime import datetime

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from app import db
from app.price_extraction import extract_product_info
from app.scraping import fetch_html

logger = logging.getLogger(__name__)


async def check_competitor(conn, competitor: dict) -> dict:
    result = await fetch_html(competitor["url"])

    if result.status != "ok":
        return db.create_snapshot(
            conn, competitor["id"], None, None, None, None, result.status, result.error_detail
        )

    info = extract_product_info(result.html)
    status = "ok" if info["price"] is not None else "parse_empty"
    return db.create_snapshot(
        conn, competitor["id"], info["price"], info["currency"], info["in_stock"], info["title"], status
    )


async def check_all_competitors(conn) -> None:
    for competitor in db.list_competitors(conn):
        try:
            await check_competitor(conn, competitor)
        except Exception:
            logger.exception("scheduled_check_failed", extra={"competitor_id": competitor["id"]})


def start_scheduler(conn, interval_hours: float) -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler()
    scheduler.add_job(
        check_all_competitors,
        "interval",
        hours=interval_hours,
        args=[conn],
        id="check_all_competitors",
        next_run_time=datetime.now(),  # run once immediately so new users see data right away
    )
    scheduler.start()
    return scheduler
