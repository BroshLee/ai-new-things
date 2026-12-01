import logging
from contextlib import asynccontextmanager

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

from app.gateway_client import GatewayClient
from app.story_engine import build_choice_message, build_opening_message, parse_story_turn

load_dotenv()

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.gateway = GatewayClient()
    yield
    await app.state.gateway.close()


app = FastAPI(title="AI Branching Story", lifespan=lifespan)


class StartRequest(BaseModel):
    genre: str = Field(default="fantasy adventure", max_length=100)

    @field_validator("genre")
    @classmethod
    def strip_genre(cls, value: str) -> str:
        value = value.strip()
        return value or "fantasy adventure"


class ChoiceRequest(BaseModel):
    conversation_id: int = Field(gt=0)
    choice: str = Field(min_length=1, max_length=200)

    @field_validator("choice")
    @classmethod
    def strip_choice(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Choice cannot be empty or whitespace.")
        return value


async def ask_gateway(app: FastAPI, message: str, conversation_id: int | None) -> dict:
    try:
        result = await app.state.gateway.chat(message, conversation_id)
    except httpx.HTTPStatusError as exc:
        logger.warning("gateway_http_error", extra={"status_code": exc.response.status_code})
        raise HTTPException(
            status_code=502,
            detail="The LLM gateway returned an unsuccessful response.",
        ) from exc
    except httpx.HTTPError as exc:
        logger.warning("gateway_unreachable", extra={"error": str(exc)})
        raise HTTPException(
            status_code=502,
            detail="Could not reach the LLM gateway.",
        ) from exc

    turn = parse_story_turn(result["answer"])
    turn["conversation_id"] = result["conversation_id"]
    return turn


@app.post("/game/start")
async def start_game(payload: StartRequest):
    message = build_opening_message(payload.genre)
    return await ask_gateway(app, message, conversation_id=None)


@app.post("/game/choice")
async def make_choice(payload: ChoiceRequest):
    message = build_choice_message(payload.choice)
    return await ask_gateway(app, message, conversation_id=payload.conversation_id)


@app.get("/health")
async def health():
    return {"status": "ok"}


app.mount("/", StaticFiles(directory="static", html=True), name="static")
