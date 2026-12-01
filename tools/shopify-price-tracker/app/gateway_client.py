import os

import httpx


class GatewayClient:
    """Thin client for the existing llm_api_check LLM gateway (/ai/generate).

    Uses /generate (one-shot, no conversation memory) rather than /chat since each
    insight is a standalone summarization of stored price data, not a multi-turn
    conversation — this also sidesteps conversation_id bookkeeping entirely.
    """

    def __init__(self):
        self.base_url = os.getenv("GATEWAY_BASE_URL", "http://127.0.0.1:8000")
        self.api_key = os.getenv("GATEWAY_API_KEY")
        self._client = httpx.AsyncClient(
            base_url=self.base_url,
            headers={"X-API-Key": self.api_key} if self.api_key else {},
            timeout=180.0,  # local models can be slow; see games/ai-branching-story for why
        )

    async def generate(self, prompt: str) -> dict:
        response = await self._client.post(
            "/ai/generate",
            json={"prompt": prompt, "task": "general"},
        )
        response.raise_for_status()
        return response.json()

    async def close(self):
        await self._client.aclose()
