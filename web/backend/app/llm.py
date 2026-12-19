import json
import re

import httpx

from .config import settings


class LLMError(Exception):
    pass


def strip_fences(text: str) -> str:
    text = text.strip()
    match = re.match(r"^```(?:markdown|md|json)?\s*\n(.*?)\n?```$", text, re.DOTALL)
    return match.group(1).strip() if match else text


def parse_json_array(text: str) -> list[dict]:
    text = strip_fences(text)
    start, end = text.find("["), text.rfind("]")
    if start != -1 and end > start:
        try:
            data = json.loads(text[start : end + 1])
            if isinstance(data, list):
                return [item for item in data if isinstance(item, dict)]
        except json.JSONDecodeError:
            pass
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        try:
            data = json.loads(text[start : end + 1])
            if isinstance(data, dict) and isinstance(data.get("extensions"), list):
                return [i for i in data["extensions"] if isinstance(i, dict)]
            if isinstance(data, dict):
                return [data]
        except json.JSONDecodeError:
            pass
    raise LLMError("Risposta TUNING non interpretabile come JSON")


async def achat(
    messages: list[dict],
    model: str | None = None,
    temperature: float | None = None,
    max_tokens: int | None = None,
) -> str:
    if not settings.has_token:
        raise LLMError(
            "Token Hugging Face mancante: imposta HF_TOKEN nel file web/backend/.env"
        )
    payload = {
        "model": model or settings.model_for(),
        "messages": messages,
        "temperature": settings.temperature if temperature is None else temperature,
        "max_tokens": settings.max_tokens if max_tokens is None else max_tokens,
    }
    url = f"{settings.api_base.rstrip('/')}/chat/completions"
    try:
        async with httpx.AsyncClient(timeout=settings.request_timeout) as client:
            response = await client.post(
                url,
                headers={
                    "Authorization": f"Bearer {settings.hf_token}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise LLMError(f"Errore di rete verso l'API HF: {exc}") from exc

    if response.status_code >= 400:
        raise LLMError(f"API HF {response.status_code}: {response.text[:800]}")
    try:
        data = response.json()
        return data["choices"][0]["message"]["content"].strip()
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise LLMError(f"Risposta API HF non valida: {response.text[:800]}") from exc
