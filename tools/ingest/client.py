"""Minimal client for the admin API (stdlib only)."""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def admin_key() -> str:
    """From AIMASTER_ADMIN_KEY, else apps/api/.dev.vars (git-ignored). Never printed."""
    key = os.environ.get("AIMASTER_ADMIN_KEY", "").strip()
    if key:
        return key
    dev_vars = REPO / "apps" / "api" / ".dev.vars"
    if dev_vars.exists():
        for line in dev_vars.read_text().splitlines():
            if line.startswith("ADMIN_KEY="):
                return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("Chiave admin non trovata: imposta AIMASTER_ADMIN_KEY o ADMIN_KEY in apps/api/.dev.vars")


class ApiError(Exception):
    def __init__(self, status: int, body: dict | str):
        self.status = status
        self.body = body
        message = body.get("message") if isinstance(body, dict) else body
        super().__init__(f"HTTP {status}: {message}")


class Client:
    def __init__(self, base: str, key: str):
        self.base = base.rstrip("/")
        self.key = key

    def call(self, method: str, path: str, body: dict | None = None, retries: int = 3):
        data = None if body is None else json.dumps(body).encode("utf-8")
        # Cloudflare refuses the default "Python-urllib" agent (error 1010, first copy to production 21/12/2026).
        headers = {"x-admin-key": self.key, "user-agent": "ai-master-gdr-tools/1.0"}
        if data is not None:
            headers["content-type"] = "application/json"
        for attempt in range(retries + 1):
            req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=180) as res:
                    text = res.read().decode("utf-8")
                    return json.loads(text) if text else None
            except urllib.error.HTTPError as e:
                text = e.read().decode("utf-8", "replace")
                try:
                    payload = json.loads(text)
                except ValueError:
                    payload = text[:300]
                if e.code >= 500 and attempt < retries:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise ApiError(e.code, payload) from None
            except urllib.error.URLError as e:
                if attempt < retries:
                    time.sleep(2 * (attempt + 1))
                    continue
                raise SystemExit(f"API non raggiungibile su {self.base}: {e.reason}. È avviato `npm run dev:api`?") from None
