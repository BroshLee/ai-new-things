import asyncio
from unittest.mock import patch

import httpx

from app.scraping import fetch_html
from app.url_safety import UnsafeURLError


def _client_for(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=False)


def test_fetch_html_happy_path_returns_body():
    def handler(request):
        return httpx.Response(200, text="<html>hello</html>")

    result = asyncio.run(fetch_html("https://example.com/product", client=_client_for(handler)))
    assert result.status == "ok"
    assert result.html == "<html>hello</html>"


def test_fetch_html_blocked_url_never_reaches_the_network():
    called = False

    def handler(request):
        nonlocal called
        called = True
        return httpx.Response(200, text="should not get here")

    with patch("app.scraping.validate_url", side_effect=UnsafeURLError("blocked")):
        result = asyncio.run(fetch_html("https://example.com", client=_client_for(handler)))

    assert result.status == "blocked"
    assert called is False


def test_fetch_html_non_200_status_is_fetch_error():
    def handler(request):
        return httpx.Response(404, text="not found")

    result = asyncio.run(fetch_html("https://example.com/missing", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "404" in result.error_detail


def test_fetch_html_cross_host_redirect_is_not_followed_and_reported():
    def handler(request):
        return httpx.Response(302, headers={"location": "http://169.254.169.254/"})

    result = asyncio.run(fetch_html("https://example.com/", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "redirect" in result.error_detail
    assert "different host" in result.error_detail


def test_fetch_html_same_host_redirect_is_followed():
    # Mirrors Amazon stripping search/tracking query params down to the canonical
    # product URL — same host, so it's safe to follow rather than treat as a failure.
    def handler(request):
        if str(request.url) == "https://example.com/search?ref=abc":
            return httpx.Response(301, headers={"location": "https://example.com/product/42"})
        return httpx.Response(200, text="<html>canonical product page</html>")

    result = asyncio.run(fetch_html("https://example.com/search?ref=abc", client=_client_for(handler)))
    assert result.status == "ok"
    assert result.html == "<html>canonical product page</html>"


def test_fetch_html_relative_location_header_is_resolved_against_current_url():
    def handler(request):
        if str(request.url) == "https://example.com/old-path":
            return httpx.Response(301, headers={"location": "/new-path"})
        return httpx.Response(200, text="<html>new path</html>")

    result = asyncio.run(fetch_html("https://example.com/old-path", client=_client_for(handler)))
    assert result.status == "ok"
    assert result.html == "<html>new path</html>"


def test_fetch_html_too_many_same_host_redirects_is_bounded():
    def handler(request):
        n = int(request.url.params.get("n", "0"))
        return httpx.Response(301, headers={"location": f"https://example.com/?n={n + 1}"})

    result = asyncio.run(fetch_html("https://example.com/?n=0", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "too many redirects" in result.error_detail


def test_fetch_html_redirect_with_no_location_header_is_fetch_error():
    def handler(request):
        return httpx.Response(302)

    result = asyncio.run(fetch_html("https://example.com/", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "Location" in result.error_detail


def test_fetch_html_network_error_is_caught_not_raised():
    def handler(request):
        raise httpx.ConnectError("connection refused")

    result = asyncio.run(fetch_html("https://example.com/", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "network error" in result.error_detail
