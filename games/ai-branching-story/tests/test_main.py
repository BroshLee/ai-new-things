from unittest.mock import AsyncMock

import httpx
import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def _gateway_reply(answer: str, conversation_id: int = 1) -> dict:
    return {
        "id": 1,
        "model": "test-model",
        "answer": answer,
        "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2},
        "performance": {
            "prompt_eval_duration_ns": 1,
            "generation_duration_ns": 1,
            "total_duration_ns": 2,
            "tokens_per_second": 1.0,
        },
        "cache_hit": False,
        "conversation_id": conversation_id,
    }


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_start_game_happy_path(client, monkeypatch):
    answer = "You wake in a forest.\n\nChoices:\n1) Walk north\n2) Walk south\n"
    mock_chat = AsyncMock(return_value=_gateway_reply(answer, conversation_id=42))
    monkeypatch.setattr(app.state.gateway, "chat", mock_chat)

    response = client.post("/game/start", json={"genre": "fantasy"})

    assert response.status_code == 200
    body = response.json()
    assert body["conversation_id"] == 42
    assert body["choices"] == ["Walk north", "Walk south"]
    assert body["game_over"] is False
    mock_chat.assert_awaited_once()
    assert mock_chat.await_args.args[1] is None  # new conversation


def test_make_choice_happy_path(client, monkeypatch):
    answer = "You reach the clearing.\n\nChoices:\n1) Rest\n2) Press on\n"
    mock_chat = AsyncMock(return_value=_gateway_reply(answer, conversation_id=42))
    monkeypatch.setattr(app.state.gateway, "chat", mock_chat)

    response = client.post(
        "/game/choice", json={"conversation_id": 42, "choice": "Walk north"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["choices"] == ["Rest", "Press on"]
    mock_chat.assert_awaited_once()
    assert mock_chat.await_args.args[1] == 42


def test_make_choice_reports_game_over(client, monkeypatch):
    answer = "You make it home safely.\n\nTHE END"
    mock_chat = AsyncMock(return_value=_gateway_reply(answer, conversation_id=42))
    monkeypatch.setattr(app.state.gateway, "chat", mock_chat)

    response = client.post(
        "/game/choice", json={"conversation_id": 42, "choice": "Go home"}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["game_over"] is True
    assert body["choices"] == []


def test_make_choice_rejects_blank_choice(client):
    response = client.post(
        "/game/choice", json={"conversation_id": 42, "choice": "   "}
    )
    assert response.status_code == 422


def test_make_choice_rejects_non_positive_conversation_id(client):
    response = client.post(
        "/game/choice", json={"conversation_id": 0, "choice": "Go home"}
    )
    assert response.status_code == 422


def test_start_game_rejects_oversized_genre(client):
    response = client.post("/game/start", json={"genre": "x" * 500})
    assert response.status_code == 422


def test_gateway_http_error_returns_502(client, monkeypatch):
    request = httpx.Request("POST", "http://gateway/ai/chat")
    error_response = httpx.Response(401, request=request)
    mock_chat = AsyncMock(
        side_effect=httpx.HTTPStatusError(
            "unauthorized", request=request, response=error_response
        )
    )
    monkeypatch.setattr(app.state.gateway, "chat", mock_chat)

    response = client.post("/game/start", json={"genre": "fantasy"})

    assert response.status_code == 502
    assert "gateway" in response.json()["detail"].lower()


def test_gateway_unreachable_returns_502(client, monkeypatch):
    mock_chat = AsyncMock(side_effect=httpx.ConnectError("refused"))
    monkeypatch.setattr(app.state.gateway, "chat", mock_chat)

    response = client.post("/game/start", json={"genre": "fantasy"})

    assert response.status_code == 502
