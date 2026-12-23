"""Copies a whole campaign from one server to another, usually from local to production (docs/DEPLOY.md).

What moves: documents, rules index with embeddings, digest, scenarios and their preparation, glossary,
images with their approvals, characters and sheet templates, settings. Same ids inside the campaign.
What does not: matches, players, invites, jobs, LLM usage. In production you make new matches and invites.

Keys are never printed: the source one comes from apps/api/.dev.vars (or AIMASTER_FROM_KEY), the
destination one from AIMASTER_TO_KEY or is asked without echo.

  .venv/bin/python copy_campaign.py --campaign ID_LOCALE --to https://ai-master-gdr-api.<sub>.workers.dev
  # interrupted? run it again with --into ID_PRODUZIONE (printed at the start): it starts over, harmlessly.
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
import time
import urllib.error
import urllib.request

from client import admin_key


class Server:
    def __init__(self, base: str, key: str):
        self.base = base.rstrip("/")
        self.key = key

    def call(self, method: str, path: str, body: bytes | None = None, json_body: dict | None = None) -> str:
        # Cloudflare refuses the default "Python-urllib" agent (error 1010, first copy to production 21/12/2026).
        headers = {"x-admin-key": self.key, "user-agent": "ai-master-gdr-tools/1.0"}
        if json_body is not None:
            body = json.dumps(json_body).encode("utf-8")
            headers["content-type"] = "application/json"
        elif body is not None:
            headers["content-type"] = "application/json"
        for attempt in range(5):
            req = urllib.request.Request(self.base + path, data=body, method=method, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=300) as res:
                    return res.read().decode("utf-8")
            except urllib.error.HTTPError as e:
                text = e.read().decode("utf-8", "replace")
                if e.code >= 500 and attempt < 4:
                    time.sleep(3 * (attempt + 1))
                    continue
                try:
                    message = json.loads(text).get("message", text)
                except ValueError:
                    message = text[:300]
                raise SystemExit(f"{self.base}: HTTP {e.code} su {method} {path.split('?')[0]}: {message}") from None
            except urllib.error.URLError as e:
                if attempt < 4:
                    time.sleep(3 * (attempt + 1))
                    continue
                raise SystemExit(f"{self.base} non raggiungibile: {e.reason}") from None
        raise AssertionError("unreachable")

    def get(self, path: str) -> dict:
        return json.loads(self.call("GET", path))


def main() -> None:
    p = argparse.ArgumentParser(description="Copia una campagna da un server a un altro (locale → produzione)")
    p.add_argument("--from", dest="src", default="http://localhost:8787", help="server di partenza (default: locale)")
    p.add_argument("--to", dest="dst", required=True, help="server di arrivo, per esempio l'URL del Worker di produzione")
    p.add_argument("--campaign", required=True, help="ID della campagna da copiare, sul server di partenza")
    p.add_argument("--into", help="ID di una campagna vuota sul server di arrivo (per riprendere); se manca se ne crea una")
    args = p.parse_args()

    src_key = os.environ.get("AIMASTER_FROM_KEY", "").strip() or admin_key()
    dst_key = os.environ.get("AIMASTER_TO_KEY", "").strip() or getpass.getpass("Chiave admin del server di arrivo (non si vede): ").strip()
    src, dst = Server(args.src, src_key), Server(args.dst, dst_key)
    if src.base == dst.base:
        raise SystemExit("Partenza e arrivo sono lo stesso server")

    manifest = src.get(f"/admin/campaigns/{args.campaign}/copy")
    total = sum(t["rows"] for t in manifest["tables"])
    print(f"Campagna «{manifest['title']}»: {len(manifest['tables'])} tabelle, {total} righe.")
    if manifest["pending_jobs"]:
        print(f"Attenzione: {manifest['pending_jobs']} lavori (preparazioni, riassunti) non ancora finiti in partenza: "
              "non vengono copiati. Meglio aspettare che finiscano.")

    into = args.into
    if not into:
        created = json.loads(dst.call("POST", "/admin/campaigns", json_body={"title": manifest["title"], "game": manifest["game"]}))
        into = created["campaign"]["id"]
        print(f"Creata la campagna di arrivo {into}. Se la copia si interrompe, rilancia con --into {into}")
    dst.call("POST", f"/admin/campaigns/{into}/copy/begin", json_body={"schema_version": manifest["schema_version"], "game": manifest["game"]})

    done = 0
    for t in manifest["tables"]:
        if not t["rows"]:
            continue
        after, written = 0, 0
        while True:
            page = src.call("GET", f"/admin/campaigns/{args.campaign}/copy/tables/{t['name']}?after={after}")
            written += json.loads(dst.call("POST", f"/admin/campaigns/{into}/copy/tables/{t['name']}", body=page.encode("utf-8")))["written"]
            nxt = json.loads(page)["next"]
            print(f"\r  {t['name']}: {written}/{t['rows']}", end="", flush=True)
            if nxt is None:
                break
            after = nxt
        done += written
        print()

    dst.call("POST", f"/admin/campaigns/{into}/copy/end")
    check = dst.get(f"/admin/campaigns/{into}/copy")
    want = {t["name"]: t["rows"] for t in manifest["tables"]}
    got = {t["name"]: t["rows"] for t in check["tables"]}
    diff = [f"{k}: {got.get(k, 0)} invece di {v}" for k, v in want.items() if got.get(k, 0) != v]
    if diff:
        print("Righe diverse all'arrivo:\n  " + "\n  ".join(diff), file=sys.stderr)
        raise SystemExit(1)
    print(f"Fatto: {done} righe copiate. Campagna di arrivo: {into}")


if __name__ == "__main__":
    main()
