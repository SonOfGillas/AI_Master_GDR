"""An adventure and its ready-made characters, from a private folder to a game (docs/PIANO_POKEROLE.md, chapter 18).

  <folder>/avventura.json      {"title", "intro", "notes"}   intro is for the players, notes for the Master
  <folder>/copione.md (.txt)   the adventure itself
  <folder>/personaggi/*.json   {"blurb", "face", "trainer": {...}, "team": [...], "box": [...], "bag": [...]}

Species, moves, abilities and items by name or by id. Points are those spent on top of the starting values; a sheet
that prints final values says "valori": true, on the trainer or on a Pokémon, and they are worked out here.
Loading again updates what has the same title or name. Nothing of it is kept in the repository.
"""

from __future__ import annotations

import json
from pathlib import Path

from .people import slug

START = 1  # attributes and social attributes of a person; skills start from 0


def points(values: dict, base: dict | int) -> dict:
    """From the printed value to the points spent; those left at the start are not written."""
    out = {}
    for k, v in values.items():
        k = slug(k).replace("-", "")
        spent = v - (base if isinstance(base, int) else base.get(k, 0))
        if spent < 0:
            raise ValueError(f"{k}: {v} è sotto il valore di partenza")
        if spent:
            out[k] = spent
    return out


def spread(sheet: dict, attributes: dict | int) -> dict:
    out = {k: v for k, v in sheet.items() if k != "valori"}
    if sheet.get("valori"):
        out["attributes"] = points(sheet.get("attributes", {}), attributes)
        out["social"] = points(sheet.get("social", {}), START)
        out["skills"] = points(sheet.get("skills", {}), 0)
    return out


def character(raw: dict, species: dict[str, dict]) -> dict:
    """`species` by slug of the name and by id."""
    def mon(m: dict) -> dict:
        s = species.get(slug(m["species"]))
        if not s:
            raise ValueError(f"Pokémon sconosciuto: {m['species']}")
        return {"attributes": {}, "social": {}, "skills": {}, "moves": [], **spread(m, {k: v[0] for k, v in s["attributes"].items()}), "species": s["id"]}

    trainer = {"attributes": {}, "social": {}, "skills": {}, **spread(raw["trainer"], START)}
    return {**raw, "trainer": trainer, "team": [mon(m) for m in raw["team"]], "box": [mon(m) for m in raw.get("box", [])]}


def load_campaign(api, campaign: str, folder: Path, species: list[dict], dry: bool) -> None:
    known = {**{slug(s["full_name"]): s for s in species}, **{s["id"]: s for s in species}}
    about = json.loads((folder / "avventura.json").read_text("utf-8"))
    script = next((folder / f"copione{x}" for x in (".md", ".txt") if (folder / f"copione{x}").exists()), None)
    body = {"title": about["title"], "intro": about.get("intro", ""), "notes": about.get("notes", ""), "script": script.read_text("utf-8").strip() if script else ""}
    cast = []
    for path in sorted((folder / "personaggi").glob("*.json")):
        try:
            cast.append(character(json.loads(path.read_text("utf-8")), known))
        except (KeyError, ValueError) as e:
            raise SystemExit(f"{path.name}: {e}") from e
    print(f"«{body['title']}»: copione di {len(body['script'])} caratteri, {len(cast)} personaggi: {', '.join(c['trainer']['name'] for c in cast) or 'nessuno'}")
    if dry:
        return
    base = f"/admin/campaigns/{campaign}/pokerole"
    have = api.call("GET", f"{base}/adventures")
    old = next((a["id"] for a in have["adventures"] if a["title"] == body["title"]), None)
    adventure = api.call("PUT" if old else "POST", f"{base}/adventures{f'/{old}' if old else ''}", body)["id"]
    mine = {p["name"]: p["id"] for p in have["premades"] if p["adventure"] == adventure}
    for c in cast:
        name = c["trainer"]["name"]
        at = mine.get(name)
        r = api.call("PUT" if at else "POST", f"{base}/premades{f'/{at}' if at else ''}", {**c, "adventure": adventure})
        print(f"  {name}: {'aggiornato' if at else 'caricato'}" + (f". Fuori dalle regole di creazione: {'; '.join(r['warnings'])}" if r["warnings"] else ""))
    print("Fatto: ora scegli l'avventura nella partita, prima di cominciare la storia")
