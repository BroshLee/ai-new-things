import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app import db
from app.gateway_client import GatewayClient
from app.insight_prompt import build_insight_prompt
from app.price_analysis import analyze_price_trend, compare_to_your_price
from app.scheduler import check_competitor, start_scheduler
from app.url_safety import UnsafeURLError, validate_url

load_dotenv()

logger = logging.getLogger(__name__)

DB_PATH = os.getenv("DB_PATH", "./data/price_tracker.sqlite3")
CHECK_INTERVAL_HOURS = float(os.getenv("CHECK_INTERVAL_HOURS", "12"))
CHECK_NOW_COOLDOWN_SECONDS = 60
HISTORY_LIMIT = 100


@asynccontextmanager
async def lifespan(app: FastAPI):
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    conn = db.get_connection(DB_PATH)
    db.init_schema(conn)

    app.state.db = conn
    app.state.gateway = GatewayClient()
    app.state.scheduler = start_scheduler(conn, CHECK_INTERVAL_HOURS)

    yield

    app.state.scheduler.shutdown(wait=False)
    await app.state.gateway.close()
    conn.close()


app = FastAPI(title="Shopify Competitor Price Tracker", lifespan=lifespan)


class CompetitorCreate(BaseModel):
    label: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=1, max_length=2000)
    your_price: float | None = Field(default=None, ge=0)
    your_currency: str | None = Field(default=None, min_length=3, max_length=3)

    @field_validator("label")
    @classmethod
    def strip_label(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Label cannot be empty or whitespace.")
        return value

    @field_validator("your_currency")
    @classmethod
    def upper_currency(cls, value: str | None) -> str | None:
        return value.upper() if value else value


class CompetitorUpdate(BaseModel):
    label: str | None = Field(default=None, min_length=1, max_length=200)
    your_price: float | None = Field(default=None, ge=0)
    your_currency: str | None = Field(default=None, min_length=3, max_length=3)

    @field_validator("your_currency")
    @classmethod
    def upper_currency(cls, value: str | None) -> str | None:
        return value.upper() if value else value


def _competitor_summary(conn, competitor: dict) -> dict:
    snapshots = db.list_snapshots(conn, competitor["id"], limit=HISTORY_LIMIT)
    latest = snapshots[-1] if snapshots else None
    trend = analyze_price_trend(snapshots)
    comparison = compare_to_your_price(competitor["your_price"], competitor["your_currency"], latest)

    return {
        **competitor,
        "latest_snapshot": latest,
        "trend": trend,
        "comparison": comparison,
    }


def _sort_key_biggest_movers(summary: dict):
    pct_change = summary["trend"]["pct_change"]
    return abs(pct_change) if pct_change is not None else -1


@app.post("/competitors", status_code=201)
def create_competitor(payload: CompetitorCreate):
    try:
        validate_url(payload.url)
    except UnsafeURLError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    competitor = db.create_competitor(
        app.state.db, payload.label, payload.url, payload.your_price, payload.your_currency
    )
    return _competitor_summary(app.state.db, competitor)


@app.get("/competitors")
def list_competitors():
    summaries = [_competitor_summary(app.state.db, c) for c in db.list_competitors(app.state.db)]
    summaries.sort(key=_sort_key_biggest_movers, reverse=True)
    return summaries


@app.get("/competitors/{competitor_id}")
def get_competitor(competitor_id: int):
    competitor = db.get_competitor(app.state.db, competitor_id)
    if competitor is None:
        raise HTTPException(status_code=404, detail="Competitor not found.")
    return _competitor_summary(app.state.db, competitor)


@app.patch("/competitors/{competitor_id}")
def update_competitor(competitor_id: int, payload: CompetitorUpdate):
    existing = db.get_competitor(app.state.db, competitor_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Competitor not found.")

    updates = payload.model_dump(exclude_unset=True)
    updated = db.update_competitor(app.state.db, competitor_id, **updates)
    return _competitor_summary(app.state.db, updated)


@app.delete("/competitors/{competitor_id}", status_code=204)
def delete_competitor(competitor_id: int):
    deleted = db.delete_competitor(app.state.db, competitor_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Competitor not found.")


@app.get("/competitors/{competitor_id}/snapshots")
def get_snapshots(competitor_id: int, limit: int = 50):
    if db.get_competitor(app.state.db, competitor_id) is None:
        raise HTTPException(status_code=404, detail="Competitor not found.")
    if limit < 1 or limit > 500:
        raise HTTPException(status_code=422, detail="limit must be between 1 and 500.")
    return db.list_snapshots(app.state.db, competitor_id, limit=limit)


@app.post("/competitors/{competitor_id}/check-now")
async def check_now(competitor_id: int):
    competitor = db.get_competitor(app.state.db, competitor_id)
    if competitor is None:
        raise HTTPException(status_code=404, detail="Competitor not found.")

    latest = db.get_latest_snapshot(app.state.db, competitor_id)
    if latest is not None:
        last_checked = datetime.fromisoformat(latest["scraped_at"])
        elapsed = (datetime.now(timezone.utc) - last_checked).total_seconds()
        if elapsed < CHECK_NOW_COOLDOWN_SECONDS:
            raise HTTPException(
                status_code=429,
                detail=f"Checked too recently — wait {CHECK_NOW_COOLDOWN_SECONDS}s between manual checks.",
            )

    snapshot = await check_competitor(app.state.db, competitor)
    return snapshot


@app.get("/competitors/{competitor_id}/insight")
async def get_insight(competitor_id: int):
    competitor = db.get_competitor(app.state.db, competitor_id)
    if competitor is None:
        raise HTTPException(status_code=404, detail="Competitor not found.")

    snapshots = db.list_snapshots(app.state.db, competitor_id, limit=20)
    prompt = build_insight_prompt(
        competitor["label"], competitor["your_price"], competitor["your_currency"], snapshots
    )

    try:
        result = await app.state.gateway.generate(prompt)
    except httpx.HTTPStatusError as exc:
        logger.warning("gateway_http_error", extra={"status_code": exc.response.status_code})
        raise HTTPException(status_code=502, detail="The LLM gateway returned an unsuccessful response.") from exc
    except httpx.HTTPError as exc:
        logger.warning("gateway_unreachable", extra={"error": str(exc)})
        raise HTTPException(status_code=502, detail="Could not reach the LLM gateway.") from exc

    return {
        "insight": result["answer"],
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "model": result["model"],
        "disclaimer": "AI-generated from the stored price history above — verify before acting on it.",
    }


@app.get("/health")
def health():
    return {"status": "ok"}


app.mount("/", StaticFiles(directory="static", html=True), name="static")
