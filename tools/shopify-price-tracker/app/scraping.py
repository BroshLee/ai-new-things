"""Fetches raw HTML for a competitor URL.

Validates the URL immediately before every single request, and before following
each redirect hop (not only once when the competitor was first added) — see
app.url_safety for why. A same-host redirect is followed (e.g. Amazon stripping
search/tracking query params down to the canonical product URL is extremely
common and harmless); a redirect to a *different* host is not — that's the
actual SSRF-relevant case, where a validated URL could otherwise hand the real
connection off to an internal address via a 302.
"""

from dataclasses import dataclass
from urllib.parse import urljoin, urlparse

import httpx

from app.url_safety import UnsafeURLError, validate_url

USER_AGENT = "price-tracker-bot/1.0 (+local tool; single operator)"
TIMEOUT_SECONDS = 10.0
MAX_REDIRECT_HOPS = 3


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
    owned_client = None
    if client is None:
        owned_client = httpx.AsyncClient(follow_redirects=False, timeout=TIMEOUT_SECONDS)
        client = owned_client

    try:
        current_url = url
        for _ in range(MAX_REDIRECT_HOPS + 1):
            try:
                validate_url(current_url)
            except UnsafeURLError as exc:
                return ScrapeResult(status="blocked", error_detail=str(exc))

            try:
                response = await client.get(current_url, headers={"User-Agent": USER_AGENT})
            except httpx.TimeoutException as exc:
                return ScrapeResult(status="fetch_error", error_detail=f"timeout: {exc}")
            except httpx.HTTPError as exc:
                return ScrapeResult(status="fetch_error", error_detail=f"network error: {exc}")

            if not response.is_redirect:
                if response.status_code != 200:
                    return ScrapeResult(status="fetch_error", error_detail=f"HTTP {response.status_code}")
                return ScrapeResult(html=response.text, status="ok")

            location = response.headers.get("location")
            if not location:
                return ScrapeResult(status="fetch_error", error_detail="redirect with no Location header")

            next_url = urljoin(current_url, location)
            if urlparse(next_url).hostname != urlparse(current_url).hostname:
                return ScrapeResult(
                    status="fetch_error",
                    error_detail=f"redirected to a different host, not followed: {next_url}",
                )
            current_url = next_url

        return ScrapeResult(status="fetch_error", error_detail="too many redirects")
    finally:
        if owned_client is not None:
            await owned_client.aclose()
