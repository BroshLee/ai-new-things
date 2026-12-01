"""Fetches raw HTML for a competitor URL.

Validates the URL immediately before every single request (not only once when the
competitor was first added) — see app.url_safety for why. Redirects are not followed:
a validated URL could otherwise hand the real connection off to an internal address
via a 302, so an unexpected redirect is reported as its own failure mode instead of
transparently chased.
"""

from dataclasses import dataclass

import httpx

from app.url_safety import UnsafeURLError, validate_url

USER_AGENT = "price-tracker-bot/1.0 (+local tool; single operator)"
TIMEOUT_SECONDS = 10.0


@dataclass
class ScrapeResult:
    html: str | None = None
    status: str = "ok"  # "ok" | "blocked" | "fetch_error"
    error_detail: str | None = None


async def fetch_html(url: str, client: httpx.AsyncClient | None = None) -> ScrapeResult:
    """If `client` is given, it's used as-is (caller owns its lifecycle — lets the
    scheduler share one client across checks, and lets tests inject a MockTransport
    without ever touching the real network). Otherwise a short-lived client is
    created for this single request."""
    try:
        validate_url(url)
    except UnsafeURLError as exc:
        return ScrapeResult(status="blocked", error_detail=str(exc))

    try:
        if client is not None:
            response = await client.get(url, headers={"User-Agent": USER_AGENT})
        else:
            async with httpx.AsyncClient(follow_redirects=False, timeout=TIMEOUT_SECONDS) as owned_client:
                response = await owned_client.get(url, headers={"User-Agent": USER_AGENT})
    except httpx.TimeoutException as exc:
        return ScrapeResult(status="fetch_error", error_detail=f"timeout: {exc}")
    except httpx.HTTPError as exc:
        return ScrapeResult(status="fetch_error", error_detail=f"network error: {exc}")

    if response.is_redirect:
        location = response.headers.get("location", "unknown")
        return ScrapeResult(status="fetch_error", error_detail=f"unexpected redirect to {location}")

    if response.status_code != 200:
        return ScrapeResult(status="fetch_error", error_detail=f"HTTP {response.status_code}")

    return ScrapeResult(html=response.text, status="ok")
