import os

os.environ["DB_PATH"] = ":memory:"
os.environ.setdefault("CHECK_INTERVAL_HOURS", "9999")

from unittest.mock import AsyncMock  # noqa: E402

import httpx  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_create_competitor_happy_path(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    response = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example/product"})
    assert response.status_code == 201
    body = response.json()
    assert body["label"] == "Acme"
    assert body["latest_snapshot"] is None
    assert body["trend"]["direction"] == "insufficient_data"


def test_create_competitor_rejects_bad_scheme(client):
    response = client.post("/competitors", json={"label": "Bad", "url": "ftp://example.com/x"})
    assert response.status_code == 422


def test_create_competitor_rejects_private_ip_target(client):
    response = client.post("/competitors", json={"label": "Internal", "url": "http://127.0.0.1:9999/secret"})
    assert response.status_code == 422
    assert "disallowed" in response.json()["detail"].lower()


def test_create_competitor_rejects_blank_label(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    response = client.post("/competitors", json={"label": "   ", "url": "https://acme.example"})
    assert response.status_code == 422


def test_get_and_list_competitors(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    listed = client.get("/competitors").json()
    assert len(listed) == 1
    assert listed[0]["id"] == created["id"]

    detail = client.get(f"/competitors/{created['id']}")
    assert detail.status_code == 200
    assert detail.json()["id"] == created["id"]


def test_get_competitor_404_for_unknown_id(client):
    response = client.get("/competitors/9999")
    assert response.status_code == 404


def test_update_competitor_partial_fields(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post(
        "/competitors", json={"label": "Acme", "url": "https://acme.example", "your_price": 10}
    ).json()

    response = client.patch(f"/competitors/{created['id']}", json={"your_price": 15})
    assert response.status_code == 200
    assert response.json()["your_price"] == 15
    assert response.json()["label"] == "Acme"


def test_update_competitor_404_for_unknown_id(client):
    response = client.patch("/competitors/9999", json={"label": "x"})
    assert response.status_code == 404


def test_delete_competitor_happy_then_404_on_repeat(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    response = client.delete(f"/competitors/{created['id']}")
    assert response.status_code == 204

    response = client.delete(f"/competitors/{created['id']}")
    assert response.status_code == 404


def test_check_now_happy_path(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    async def fake_check(conn, competitor):
        from app import db

        return db.create_snapshot(conn, competitor["id"], 50.0, "USD", True, "Widget", "ok")

    monkeypatch.setattr("app.main.check_competitor", fake_check)

    response = client.post(f"/competitors/{created['id']}/check-now")
    assert response.status_code == 200
    assert response.json()["price"] == 50.0


def test_check_now_404_for_unknown_competitor(client):
    response = client.post("/competitors/9999/check-now")
    assert response.status_code == 404


def test_check_now_cooldown_returns_429(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    async def fake_check(conn, competitor):
        from app import db

        return db.create_snapshot(conn, competitor["id"], 50.0, "USD", True, "Widget", "ok")

    monkeypatch.setattr("app.main.check_competitor", fake_check)

    first = client.post(f"/competitors/{created['id']}/check-now")
    assert first.status_code == 200

    second = client.post(f"/competitors/{created['id']}/check-now")
    assert second.status_code == 429


def test_insight_happy_path(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    mock_generate = AsyncMock(
        return_value={
            "id": 1,
            "model": "test-model",
            "answer": "Prices are stable.",
            "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2},
            "performance": {
                "prompt_eval_duration_ns": 1,
                "generation_duration_ns": 1,
                "total_duration_ns": 2,
                "tokens_per_second": 1.0,
            },
            "cache_hit": False,
        }
    )
    monkeypatch.setattr(app.state.gateway, "generate", mock_generate)

    response = client.get(f"/competitors/{created['id']}/insight")
    assert response.status_code == 200
    body = response.json()
    assert body["insight"] == "Prices are stable."
    assert "disclaimer" in body
    mock_generate.assert_awaited_once()


def test_insight_404_for_unknown_competitor(client):
    response = client.get("/competitors/9999/insight")
    assert response.status_code == 404


def test_insight_gateway_unreachable_returns_502(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    mock_generate = AsyncMock(side_effect=httpx.ConnectError("refused"))
    monkeypatch.setattr(app.state.gateway, "generate", mock_generate)

    response = client.get(f"/competitors/{created['id']}/insight")
    assert response.status_code == 502


def test_insight_gateway_http_error_returns_502(client, monkeypatch):
    monkeypatch.setattr("app.main.validate_url", lambda url: None)
    created = client.post("/competitors", json={"label": "Acme", "url": "https://acme.example"}).json()

    request = httpx.Request("POST", "http://gateway/ai/generate")
    error_response = httpx.Response(401, request=request)
    mock_generate = AsyncMock(
        side_effect=httpx.HTTPStatusError("unauthorized", request=request, response=error_response)
    )
    monkeypatch.setattr(app.state.gateway, "generate", mock_generate)

    response = client.get(f"/competitors/{created['id']}/insight")
    assert response.status_code == 502
