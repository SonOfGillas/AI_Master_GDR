"""The well-known people of the setting and the trainers' sprites, from the private folder to a game.

`personaggi/` holds the sheets ([0-9]*.txt, one person a line), the trades of the unnamed (classi.txt), the
pictures (sprite/) and who drew them (sprite.json). Nothing of it is kept in the repository.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import unicodedata
from pathlib import Path

SECRET = re.compile(r"\s*Segreto:\s*(.+)$", re.I)


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFD", text).encode("ascii", "ignore").decode().lower()).strip("-")[:80]


def tag(data: dict) -> str:
    return hashlib.sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


def read_people(folder: Path, species: set[str]) -> tuple[list[dict], list[dict], dict[str, Path]]:
    """Sheets, sprites and the file of each picture by its hash."""
    drawn = json.loads((folder / "sprite.json").read_text("utf-8"))
    people, sprites, files = [], {}, {}

    def sprite(key: str, label: str, words: list[str], sex: str | None) -> str | None:
        if key not in drawn:
            return None
        path = folder / "sprite" / f"{drawn[key]['file']}.png"
        sha = hashlib.sha256(path.read_bytes()).hexdigest()
        files[sha] = path
        if key not in sprites or words:
            sprites[key] = {"key": key, "label": label, "artist": drawn[key]["artist"] or None, "words": words, "sex": sex, "sha256": sha}
        return key

    lines = [line.split("|") for f in sorted(folder.glob("[0-9]*.txt")) for line in f.read_text("utf-8").splitlines() if line.strip()]
    for face, name, source, region, places, role, team, nature, voice, lore, when in lines:
        secret = SECRET.search(lore)
        ids = [x.strip() for x in team.split(",") if x.strip()]
        if unknown := [x for x in ids if x not in species]:
            raise SystemExit(f"{name}: Pokémon sconosciuti: {', '.join(unknown)}")
        people.append({
            "id": slug(name), "name": name, "from": "".join(c for c in source if c in "GSF"), "region": None if region.strip() == "*" else region.strip(),
            "places": places, "role": role, "team": ids[:6], "nature": nature, "voice": voice, "lore": SECRET.sub("", lore).strip(),
            "secret": secret.group(1).strip() if secret else None, "when": when, "sprite": sprite(face, name[:80], [], None) if face else None,
        })
    for line in (folder / "classi.txt").read_text("utf-8").splitlines():
        if line.strip():
            key, words, sex = line.split("|")
            words = words.split(",")
            sprite(key, words[0].capitalize(), words, sex)
    if len({p["id"] for p in people}) != len(people):
        raise SystemExit("Due personaggi hanno lo stesso nome")
    return people, list(sprites.values()), files


def load_people(api, campaign: str, folder: Path, species: set[str], dry: bool, size_of) -> None:
    people, sprites, files = read_people(folder, species)
    base = f"/admin/campaigns/{campaign}/pokerole"
    images = set(api.call("GET", f"{base}/state")["images"])
    have = api.call("GET", f"{base}/people")
    todo = [(sha, path) for sha, path in files.items() if sha not in images]
    rows = [{"hash": h, "data": p} for p in people if have["people"].get(p["id"]) != (h := tag(p))]
    faces = [{"hash": h, "data": s} for s in sprites if have["sprites"].get(s["key"]) != (h := tag(s))]
    print(f"Da inviare: {len(todo)} immagini, {len(rows)} personaggi, {len(faces)} sprite")
    if dry:
        return
    for i in range(0, len(todo), 40):
        body = []
        for _, path in todo[i:i + 40]:
            w, h = size_of(path)
            body.append({"mime": "image/png", "width": w, "height": h, "data_base64": base64.b64encode(path.read_bytes()).decode()})
        api.call("POST", f"{base}/images", {"images": body})
    for i in range(0, len(faces), 100):
        api.call("POST", f"{base}/people", {"sprites": faces[i:i + 100]})
    for i in range(0, len(rows), 40):
        api.call("POST", f"{base}/people", {"people": rows[i:i + 40]})
    end = api.call("POST", f"{base}/people/finish", {"people": [p["id"] for p in people], "sprites": [s["key"] for s in sprites]})
    print(f"Nel gioco: {len(people)} personaggi e {len(sprites)} sprite. Tolti: {end['removed']['people']} e {end['removed']['sprites']}")
