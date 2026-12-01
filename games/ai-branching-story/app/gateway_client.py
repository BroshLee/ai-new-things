import os

import httpx


class GatewayClient:
    """Thin client for the existing llm_api_check LLM gateway (/ai/chat)."""

    def __init__(self):
        self.base_url = os.getenv("GATEWAY_BASE_URL", "http://127.0.0.1:8000")
        self.api_key = os.getenv("GATEWAY_API_KEY")
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            headers={"X-API-Key": self.api_key} if self.api_key else {},
            # Local quantized model w/ thinking runs ~4 tok/s; a story turn can exceed 60s.
            timeout=180.0,
        )

    async def chat(self, message: str, conversation_id: int | None) -> dict:
        response = await self._client.post(
            "/ai/chat",
            json={
                "message": message,
                "conversation_id": conversation_id,
                "task": "general",
            },
        )
        response.raise_for_status()
        return response.json()

    async def close(self):
        await self._client.aclose()
