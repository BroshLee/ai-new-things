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


def test_fetch_html_redirect_is_not_followed_and_reported():
    def handler(request):
        return httpx.Response(302, headers={"location": "http://169.254.169.254/"})

    result = asyncio.run(fetch_html("https://example.com/", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "redirect" in result.error_detail


def test_fetch_html_network_error_is_caught_not_raised():
    def handler(request):
        raise httpx.ConnectError("connection refused")

    result = asyncio.run(fetch_html("https://example.com/", client=_client_for(handler)))
    assert result.status == "fetch_error"
    assert "network error" in result.error_detail
