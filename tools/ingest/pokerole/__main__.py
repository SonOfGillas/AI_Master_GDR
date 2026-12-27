"""Pokérole data: from the rulebook's PDF to a game of the app (docs/PIANO_POKEROLE.md, 6).

  .venv/bin/python -m pokerole leggi                        # PDF -> ~/gdr-materiale/pokerole/dati.json + images
  .venv/bin/python -m pokerole carica --campaign ID         # -> local server; --api and AIMASTER_ADMIN_KEY for another
  .venv/bin/python -m pokerole carica --campaign ID --prova # what would be sent, sending nothing
  .venv/bin/python -m pokerole personaggi --campaign ID     # the people of the setting and the sprites (people.py)
  .venv/bin/python -m pokerole mappa --campaign ID          # the tiles the map is drawn with (mappa/tessere.png)
  .venv/bin/python -m pokerole campagna CARTELLA --campaign ID  # an adventure with its ready-made characters (campaign.py)

Everything read stays in the private folder, never in the repository. Loading again sends only what changed,
so an interrupted load goes on by running the same command.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import struct
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from client import Client, admin_key

from .build import Builder
from .campaign import load_campaign
from .dex import read_species
from .icons import cut
from .images import extract
from .moves import read_moves
from .pages import read_pages
from .people import load_people
from .tables import read_abilities, read_items

HOME = Path.home() / "gdr-materiale" / "pokerole"
# Pages of the Italian rulebook v3.0.
ITEMS, DEX, MOVES, ABILITIES = (120, 133), (138, 449), (453, 544), (552, 597)
REGIONS = [(138, "Kanto"), (190, "Johto"), (218, "Hoenn"), (259, "Sinnoh"), (291, "Unima"), (338, "Kalos"), (361, "Alola"), (387, "Galar"), (412, "Hisui"), (415, "Paldea"), (443, "Nordivia")]
KINDS = ("moves", "abilities", "items", "species")  # species last: they point to the others


def grouped(doubts: list[dict]) -> list[dict]:
    """The same doubt on many Pokémon is one decision, not many."""
    by_text = defaultdict(list)
    for d in doubts:
        by_text[d["kind"], d["text"]].append(d)
    out = []
    for (kind, text), ds in by_text.items():
        if len(ds) > 3:
            names = ", ".join(d["who"] for d in ds)
            out.append({"kind": kind, "who": f"{len(ds)} voci", "page": ds[0]["page"], "text": f"{text}: {names}"[:400]})
        else:
            out += ds
    return out


def size_of(path: Path) -> tuple[int, int]:
    """Width and height of a PNG or WebP file, from its header."""
    b = path.read_bytes()[:32]
    if b[:4] == b"\x89PNG":
        return struct.unpack(">II", b[16:24])
    kind = b[12:16]
    if kind == b"VP8X":
        return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
    if kind == b"VP8L":
        v = int.from_bytes(b[21:25], "little")
        return (v & 0x3FFF) + 1, (v >> 14 & 0x3FFF) + 1
    w, h = struct.unpack("<HH", b[26:30])
    return w & 0x3FFF, h & 0x3FFF


def read(args: argparse.Namespace) -> None:
    home: Path = args.home
    pdf = args.pdf or next(iter(sorted(home.glob("*.pdf"))), None)
    if not pdf:
        raise SystemExit(f"Nessun PDF in {home}: indicalo con --pdf")
    cache = home / "pagine"
    fixes = home / "correzioni.json"
    t = time.time()
    pages = {name: read_pages(pdf, *span, cache) for name, span in (("items", ITEMS), ("dex", DEX), ("moves", MOVES), ("abilities", ABILITIES))}
    b = Builder(json.loads(fixes.read_text("utf-8")) if fixes.exists() else {})
    moves = b.moves([m for p in pages["moves"] for m in read_moves(p)])
    abilities = b.abilities([a for p in pages["abilities"] for a in read_abilities(p)])
    items = b.items([i for p in pages["items"] for i in read_items(p)])
    species = b.species([s for p in pages["dex"] for s in read_species(p)], moves, abilities, REGIONS)
    print(f"Lette {len(pages['dex'])} pagine di Pokédex in {time.time() - t:.0f} s; ora le immagini…")
    files = extract(pdf, {x for s in species for x in (s["portrait"], s["sprite"]) if x}, home / "immagini")
    images = {}
    for xref, path in files.items():
        images[xref] = hashlib.sha256(path.read_bytes()).hexdigest()
    for s in species:
        s.pop("order")
        for k in ("portrait", "sprite"):
            s[k] = images.get(s[k])
    doubts = grouped(b.doubts)
    data = {"moves": moves, "abilities": abilities, "items": items, "species": species, "images": {sha: files[x].name for x, sha in images.items()}, "doubts": doubts}
    (home / "dati.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), "utf-8")
    print(f"{len(species)} Pokémon, {len(moves)} mosse, {len(abilities)} abilità, {len(items)} strumenti, {len(data['images'])} immagini, in {time.time() - t:.0f} s")
    print(f"{len(doubts)} dubbi da guardare" + (":" if doubts else ""))
    for d in doubts:
        print(f"  p. {d['page']} {d['who']}: {d['text']}")
    if left := b.unused():
        print("Correzioni che non servono più:", "; ".join(left))


def with_icons(moves: list[dict], home: Path) -> None:
    """The drawings beside each move, in the order of the page: read once from the manual, kept apart from the text."""
    path = home / "icone_mosse.json"
    known = json.loads(path.read_text("utf-8")) if path.exists() else {}
    for m in moves:
        if keys := known.get(m["id"]):
            m["icons"] = keys


def load(args: argparse.Namespace) -> None:
    data = json.loads((args.home / "dati.json").read_text("utf-8"))
    with_icons(data["moves"], args.home)
    # Cut out of the PDF when they are not there yet: data read before they existed need not be read again.
    pdf = next(iter(sorted(args.home.glob("*.pdf"))), None)
    folder = args.home / "immagini"
    pictures = {hashlib.sha256(p.read_bytes()).hexdigest(): (k, p.name) for k, p in (cut(pdf, folder) if pdf else {}).items()}
    api = Client(args.api, admin_key())
    base = f"/admin/campaigns/{args.campaign}/pokerole"
    have = api.call("GET", f"{base}/state")
    t = time.time()

    todo = [(sha, name) for sha, name in data["images"].items() if sha not in set(have["images"])]
    todo += [(sha, name) for sha, (_, name) in pictures.items() if sha not in set(have["images"])]
    keys = {name: k for k, name in pictures.values()}
    # Small batches by size: the server's free plan gives a request 10 ms of CPU.
    batches, size = [[]], 0
    for sha, name in todo:
        n = (args.home / "immagini" / name).stat().st_size
        if batches[-1] and (len(batches[-1]) == 40 or size + n > 150_000):
            batches.append([])
            size = 0
        batches[-1].append(name)
        size += n
    entries = {k: [{"hash": h, "data": e} for e in data[k] if have["entries"][k].get(e["id"]) != (h := hashlib.sha256(json.dumps(e, sort_keys=True).encode()).hexdigest()[:16])] for k in KINDS}
    print(f"Da inviare: {len(todo)} immagini, " + ", ".join(f"{len(v)} {k}" for k, v in entries.items()))
    if args.prova:
        return

    def send_images(names: list[str]) -> None:
        body = []
        for name in names:
            path = args.home / "immagini" / name
            w, h = size_of(path)
            body.append({"mime": f"image/{path.suffix[1:]}", "width": w, "height": h, "data_base64": base64.b64encode(path.read_bytes()).decode(), **({"icon": keys[name]} if name in keys else {})})
        api.call("POST", f"{base}/images", {"images": body})

    if todo:
        with ThreadPoolExecutor(3) as pool:
            for i, _ in enumerate(pool.map(send_images, batches), 1):
                print(f"\r  immagini: gruppo {i} di {len(batches)}", end="", flush=True)
        print()
    for kind in KINDS:
        rows = entries[kind]
        for i in range(0, len(rows), 40):
            api.call("POST", f"{base}/entries", {"kind": kind, "entries": rows[i:i + 40]})
    end = api.call("POST", f"{base}/finish", {"ids": {k: [e["id"] for e in data[k]] for k in KINDS}, "doubts": data["doubts"]})
    c = end["counts"]
    print(f"Nel gioco: {c['species']} Pokémon, {c['moves']} mosse, {c['abilities']} abilità, {c['items']} strumenti, {end['images']['n']} immagini ({end['images']['bytes'] / 1e6:.1f} MB), in {time.time() - t:.0f} s")
    for k, ids in end["removed"].items():
        if ids:
            print(f"Tolti perché non più nei dati ({k}): {', '.join(ids)}")
    if end["missing_images"] or end["broken_links"]:
        raise SystemExit(f"Qualcosa non torna: {end['missing_images']} immagini mancanti, collegamenti a vuoto: {', '.join(end['broken_links']) or 'nessuno'}")


def people(args: argparse.Namespace) -> None:
    load_people(Client(args.api, admin_key()), args.campaign, args.home / "personaggi", {s["id"] for s in json.loads((args.home / "dati.json").read_text("utf-8"))["species"]}, args.prova, size_of)


def campaign(args: argparse.Namespace) -> None:
    folder = args.cartella if args.cartella.exists() else args.home / "campagne" / args.cartella
    load_campaign(Client(args.api, admin_key()), args.campaign, folder, json.loads((args.home / "dati.json").read_text("utf-8"))["species"], args.prova)


def map_tiles(args: argparse.Namespace) -> None:
    """One sheet of tiles, laid out as apps/web/src/pages/pokerole/mapart.js says."""
    path = args.home / "mappa" / "tessere.png"
    w, h = size_of(path)
    api = Client(args.api, admin_key())
    base = f"/admin/campaigns/{args.campaign}/pokerole"
    if hashlib.sha256(path.read_bytes()).hexdigest() in api.call("GET", f"{base}/state")["images"]:
        print("Le tessere della mappa ci sono già")
        return
    print(f"Da inviare: tessere della mappa, {w}x{h}, {path.stat().st_size / 1000:.0f} KB")
    if not args.prova:
        api.call("POST", f"{base}/images", {"images": [{"mime": "image/png", "width": w, "height": h, "data_base64": base64.b64encode(path.read_bytes()).decode(), "icon": "mappa_tessere"}]})
        print("Inviate")


def main() -> None:
    p = argparse.ArgumentParser(prog="pokerole", description="Dati di Pokérole: dal PDF del manuale al gioco")
    p.add_argument("--home", type=Path, default=HOME, help="cartella privata del materiale (default: ~/gdr-materiale/pokerole)")
    sub = p.add_subparsers(required=True)
    r = sub.add_parser("leggi", help="legge il PDF, controlla i dati e li salva nella cartella privata")
    r.add_argument("--pdf", type=Path)
    r.set_defaults(run=read)
    c = sub.add_parser("carica", help="invia i dati letti a un gioco di Pokérole")
    c.add_argument("--campaign", required=True, help="ID del gioco")
    c.add_argument("--api", default="http://localhost:8787")
    c.add_argument("--prova", action="store_true", help="dice cosa invierebbe, senza inviare")
    c.set_defaults(run=load)
    g = sub.add_parser("personaggi", help="invia i personaggi del mondo e gli sprite a un gioco di Pokérole")
    g.add_argument("--campaign", required=True, help="ID del gioco")
    g.add_argument("--api", default="http://localhost:8787")
    g.add_argument("--prova", action="store_true", help="dice cosa invierebbe, senza inviare")
    g.set_defaults(run=people)
    m = sub.add_parser("mappa", help="invia a un gioco di Pokérole le tessere con cui si disegna la mappa")
    m.add_argument("--campaign", required=True, help="ID del gioco")
    m.add_argument("--api", default="http://localhost:8787")
    m.add_argument("--prova", action="store_true", help="dice cosa invierebbe, senza inviare")
    m.set_defaults(run=map_tiles)
    a = sub.add_parser("campagna", help="invia un'avventura e i suoi personaggi pronti a un gioco di Pokérole")
    a.add_argument("cartella", type=Path, help="la cartella, o il suo nome dentro campagne/ della cartella privata")
    a.add_argument("--campaign", required=True, help="ID del gioco")
    a.add_argument("--api", default="http://localhost:8787")
    a.add_argument("--prova", action="store_true", help="dice cosa invierebbe, senza inviare")
    a.set_defaults(run=campaign)
    args = p.parse_args()
    args.run(args)


if __name__ == "__main__":
    main()
