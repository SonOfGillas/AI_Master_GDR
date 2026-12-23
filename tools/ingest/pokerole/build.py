"""Turns what was read from the pages into clean, linked records, and lists what does not add up.

Names that need fixing (typos, leftovers in another language, forms that share a name) come from a
corrections file kept with the rulebook, outside the repository:

  {"species": {"<page>:<order>": {...fields to replace...}},
   "moves": {"<name as printed>": {...}}, "move_names": {"<as printed in the Pokédex>": "<name of the card>"},
   "abilities": {...}, "ability_names": {...}, "items": {...}, "stage_words": {"<text>": "<text>"},
   "added_moves": [{...a move the rulebook lists but never describes, with the fields of a card...}],
   "accepted": ["<doubt already looked at>"]}
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict

from .dex import ATTRIBUTES, RANKS, TYPES, fold

STAGES = {"base": "base", "intermedio": "intermedio", "finale": "finale", "megaevoluzione": "mega", "sconosciuto": "sconosciuto"}
TIMES = ("rapido", "medio", "lento")
TRAITS = {
    "forza", "destrezza", "vitalita", "speciale", "percezione",
    "grinta", "classe", "bellezza", "acume", "grazia", "volonta",
}
SKILLS = {
    "rissa", "incanalare", "contrasto", "evasione", "allerta", "atletica", "natura", "furtivita",
    "fascino", "etichetta", "intimidire", "esibire", "empatia",
}
CATEGORIES = ("fisica", "speciale", "supporto")


def slug(text: str) -> str:
    text = fold(text).replace("♀", " f").replace("♂", " m")
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def clean(text: str) -> str:
    text = re.sub(r"[\x00-\x1f]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    # A word cut at the end of a line; "corpo-a-corpo" and the like are never followed by a space.
    return re.sub(r"\s+([.,;:!?])(?!\.)", r"\1", text)


def number(text: str) -> float | None:
    m = re.search(r"\d+(?:[.,]\d+)?", text)
    return float(m[0].replace(",", ".")) if m else None


def kilos(text: str) -> float | None:
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(kg|ks|ton)", text, re.I)
    return float(m[1].replace(",", ".")) * (1000 if m[2].lower() == "ton" else 1) if m else None


def split_stage(text: str, words: dict[str, str]) -> dict:
    """"Stadio Evolutivo: Base. Evolve con: X." into stage, time and how."""
    t = clean(text)
    for old, new in words.items():
        t = t.replace(old, new)
    t = re.sub(r"^stadio evolutivo:\s*", "", clean(t), flags=re.I)
    t = re.sub(r"^final$", "Finale.", t, flags=re.I)
    found = re.search(r"\b(base|intermedio|finale|megaevoluzione|sconosciuto)\b\.?", t, re.I)
    stage = STAGES[found[1].lower()] if found else None
    rest = (t[:found.start()] + " " + t[found.end():]).strip() if found else t
    time = None
    m = re.search(r"tempo di evoluzione:\s*(rapido|medio|lento|sconosciuto)\b\.?", rest, re.I)
    if m:
        time = m[1].lower() if m[1].lower() in TIMES else None
        rest = rest[:m.start()] + " " + rest[m.end():]
    rest = re.sub(r"^\s*(tempo di evoluzione|evol[a-z]*(?:\s+(?:con l[’']oggetto|con|per|tramite|by|with))?)\s*:\s*", "", rest.strip(), flags=re.I)
    return {"stage": stage, "evolution_time": time, "evolution_how": clean(rest).strip(" .") or None}


def pool(text: str) -> dict:
    """"Forza/Destrezza + Rissa" into its two lists; anything else stays only as text."""
    t = re.sub(r"\s*/\s*", "/", clean(text)).strip(" .")
    m = re.fullmatch(r"([^+]+?)\s*\+\s*([^+]+)", t)
    out: dict = {"text": t}
    if m:
        a, b = ([fold(x).strip(" *") for x in side.split("/")] for side in m.groups())
        if all(x in TRAITS for x in a) and all(x in SKILLS for x in b):
            out |= {"traits": a, "skills": b}
    return out


class Builder:
    def __init__(self, corrections: dict):
        self.fix = corrections
        self.doubts: list[dict] = []
        self.used: set[tuple[str, str]] = set()

    def doubt(self, kind: str, who: str, page: int, text: str) -> None:
        line = f"{kind}: {who} (p. {page}): {text}"
        if line not in self.fix.get("accepted", []):
            self.doubts.append({"kind": kind, "who": who, "page": page, "text": text})

    def patch(self, table: str, key: str) -> dict:
        value = self.fix.get(table, {}).get(key)
        if value is not None:
            self.used.add((table, key))
        return value or {}

    def rename(self, table: str, name: str) -> str:
        value = self.fix.get(table, {}).get(name)
        if value is not None:
            self.used.add((table, name))
        return value or name

    def moves(self, raw: list[dict]) -> list[dict]:
        out = []
        # Page 0: not in the rulebook.
        for m in [*raw, *({**m, "page": 0} for m in self.fix.get("added_moves", []))]:
            m = {**m, **self.patch("moves", clean(m["name"]))}
            name = clean(m["name"]).strip(" *")
            category = [c for c in re.split(r"\s*/\s*", m["category"].strip(" .-")) if c]
            power = clean(m["power"]).replace(" ", "")
            rec = {
                "id": slug(name), "name": name, "type": m["type"], "category": "/".join(category), "power": power or "-",
                "accuracy": pool(m["accuracy"]), "damage": clean(m["damage"]).strip(" ."), "effect": clean(m["effect"]),
                "flavour": clean(m["flavour"]), "maneuver": m["type"] == "neutrale", "page": m["page"],
            }
            who = name or "?"
            if rec["type"] not in (*TYPES, "neutrale"):
                self.doubt("mossa", who, m["page"], f"tipo «{rec['type']}»")
            if not category or any(c not in CATEGORIES for c in category):
                self.doubt("mossa", who, m["page"], f"categoria «{m['category']}»")
            if not power:
                self.doubt("mossa", who, m["page"], "potenza non stampata")
            elif not re.fullmatch(r"-|\d+\*?|\*", power):
                self.doubt("mossa", who, m["page"], f"potenza «{power}»")
            if "traits" not in rec["accuracy"]:
                self.doubt("mossa", who, m["page"], f"precisione «{rec['accuracy']['text']}»")
            for k, label in (("damage", "danno"), ("effect", "effetto")):
                if not rec[k]:
                    self.doubt("mossa", who, m["page"], f"{label} vuoto")
            # The printed power and the number in the damage pool say the same thing.
            d = re.search(r"\+\s*(\d+)", rec["damage"])
            if d and re.match(r"\d", power) and int(re.match(r"\d+", power)[0]) != int(d[1]):
                self.doubt("mossa", who, m["page"], f"potenza {power} ma danno «{rec['damage']}»")
            out.append(rec)
        self.unique(out, "mossa")
        return out

    def abilities(self, raw: list[dict]) -> list[dict]:
        out = []
        for a in raw:
            a = {**a, **self.patch("abilities", clean(a["name"]))}
            name = clean(a["name"])
            rec = {"id": slug(name), "name": name, "description": clean(a["description"]), "effect": clean(a["effect"]), "page": a["page"]}
            rec["exclusive"] = "abilita esclusiva" in fold(rec["effect"])
            if len(rec["effect"]) < 15 or len(rec["description"]) < 15:
                self.doubt("abilità", name, a["page"], "testo troppo corto")
            out.append(rec)
        self.unique(out, "abilità")
        return out

    def items(self, raw: list[dict]) -> list[dict]:
        out = []
        for i in raw:
            i = {**i, **self.patch("items", clean(i["name"]))}
            name = clean(i["name"])
            cols = {k: clean(v) for k, v in i["columns"].items()}
            effect = next((v for k, v in cols.items() if v and k.split()[0] in ("effetto", "dosaggi", "aumenta", "del", "potenza")), None)
            rec = {
                "id": slug(name), "name": name, "description": clean(i["description"]), "effect": effect, "price": i["price"],
                "rarity": cols.get("rarita"), "held": i["held"], "page": i["page"],
            }
            if len(rec["description"]) < 15:
                self.doubt("strumento", name, i["page"], "descrizione troppo corta")
            if not i["held"] and rec["price"] is None and not rec["rarity"] and "vendita" not in fold(cols.get("costo", "")):
                self.doubt("strumento", name, i["page"], "senza prezzo né rarità")
            out.append(rec)
        self.unique(out, "strumento")
        return out

    def species(self, raw: list[dict], moves: list[dict], abilities: list[dict], regions: list[tuple[int, str]]) -> list[dict]:
        move_of = {fold(m["name"]): m for m in moves}
        ability_of = {fold(a["name"]): a for a in abilities}
        out = []
        for s in raw:
            s = {**s, **self.patch("species", f"{s['page']}:{s['order']}")}
            name, page = clean(s["name"]), s["page"]
            form = s.get("form")
            m = re.fullmatch(r"(.+?)\s*\((.+)\)", name)
            if m:
                name, form = m[1], " ".join(x for x in (m[2], form) if x)
            full = f"{name} ({form})" if form else name
            if "family_nums" in s:
                s["family"] = [{"num": f"#{n}", "sprite": f["sprite"] if keep else None} for n, f, keep in zip(s["family_nums"], s["family"], s.get("family_sprites", [True] * 9))]
            family = [int(f["num"].strip("# ")) for f in s["family"] if f["num"].strip("# ").isdigit()]
            num = int(s["num"].strip("# ")) if s["num"] else (family[-1] if family else None)
            stage = split_stage(s["stage"], self.fix.get("stage_words", {}))
            rec = {
                "id": slug(full), "num": num, "name": name, "form": form, "full_name": full,
                "region": next(r for first, r in reversed(regions) if page >= first),
                "types": s["types"], "attributes": s["attributes"], "hp": int(s["hp"]) if s["hp"].isdigit() else None, "rank": s["rank"], **stage,
                "height_m": number(s["height"]) if re.search(r"\dm|\d m", s["height"]) else None, "weight_kg": kilos(s["weight"] or s["height"]), "category": clean(s["category"]), "description": clean(s["description"]),
                "family": list(dict.fromkeys(family)), "abilities": [], "moves": [], "page": page, "order": s["order"], "portrait": s["portrait"],
                "sprite": next((f["sprite"] for f in s["family"] if f["sprite"] and num and f["num"].strip("# ").isdigit() and int(f["num"].strip("# ")) == num), None),
            }
            if s.get("starter"):
                rec["starter"] = True
            if "mega" == rec["stage"]:
                rec["sprite"] = next((f["sprite"] for f in reversed(s["family"]) if f["sprite"]), None)
            for a in re.split(r"\s+e\s+(?=[A-ZÀ-Ý])|\s*,\s*|\s*/\s*", clean(s["abilities"])):
                if not a:
                    continue
                hit = ability_of.get(fold(self.rename("ability_names", a)))
                if hit:
                    rec["abilities"].append(hit["id"])
                else:
                    self.doubt("pokémon", full, page, f"abilità sconosciuta «{a}»")
            for t in sorted({m["type"] for m in s["moves"] if m["type"] and m["type"] not in TYPES} - {"???", "agua", "folleto"}):
                self.doubt("pokémon", full, page, f"tipo di mossa «{t}»")
            seen = set()
            fixes = s.get("move_fixes", {})
            for m in s["moves"]:
                if m["name"] in fixes:
                    if fixes[m["name"]] is None:
                        continue
                    m = {**m, **fixes[m["name"]]}
                if fold(m["name"]) == "qualsiasi mossa":
                    rec["any_move"] = True
                    continue
                # "Name|type" when the same wrong name stands for two different moves.
                printed = clean(m["name"])
                name_ = self.rename("move_names", f"{printed}|{m['type']}")
                hit = move_of.get(fold(self.rename("move_names", printed) if "|" in name_ else name_))
                if not hit:
                    self.doubt("pokémon", full, page, f"mossa sconosciuta «{m['name']}»")
                    continue
                if not m["rank"]:
                    self.doubt("pokémon", full, page, f"rango non letto per «{m['name']}»")
                if (hit["id"], m["rank"]) in seen:
                    self.doubt("pokémon", full, page, f"mossa ripetuta «{hit['name']}»")
                    continue
                seen.add((hit["id"], m["rank"]))
                rec["moves"].append([hit["id"], m["rank"]])
            for w in s.get("warnings", []):
                self.doubt("pokémon", full, page, w)
            self.check(rec)
            out.append(rec)
        self.unique(out, "pokémon")
        self.families(out)
        return out

    def check(self, s: dict) -> None:
        who, page = s["full_name"], s["page"]
        say = lambda text: self.doubt("pokémon", who, page, text)  # noqa: E731
        for a in ATTRIBUTES:
            base, limit = s["attributes"][a]
            if not 1 <= base <= limit <= 12:
                say(f"{a} {base}/{limit}")
        if not 1 <= len(s["types"]) <= 2 or any(t not in TYPES for t in s["types"]) or len(set(s["types"])) != len(s["types"]):
            say(f"tipi {s['types']}")
        if s["rank"] not in RANKS:
            say(f"rango «{s['rank']}»")
        if not s["hp"]:
            say("PS mancanti")
        if not s["stage"]:
            say("stadio evolutivo non riconosciuto")
        if not s["num"]:
            say("numero mancante")
        if not s["abilities"]:
            say("nessuna abilità stampata")
        if not s["moves"]:
            say("nessuna mossa")
        if not s["height_m"] or not s["weight_kg"]:
            say("altezza o peso mancanti")
        if len(s["description"]) < 30:
            say("descrizione mancante")
        if not s["portrait"]:
            say("ritratto mancante")

    def families(self, species: list[dict]) -> None:
        known = {s["num"] for s in species if s["num"]}
        # The rulebook numbers every species: a hole means that a box was not read.
        for n in sorted(set(range(1, max(known, default=0) + 1)) - known) if len(known) > 900 else []:
            self.doubt("pokémon", f"#{n}", 0, "numero mai incontrato")
        by_num = defaultdict(list)
        for s in species:
            by_num[s["num"]].append(s)
        for s in species:
            for n in s["family"]:
                if n not in known:
                    self.doubt("pokémon", s["full_name"], s["page"], f"la famiglia cita il numero {n}, che non c'è")
            if s["num"] and s["family"] and s["num"] not in s["family"]:
                self.doubt("pokémon", s["full_name"], s["page"], f"il numero {s['num']} non è nella sua famiglia {s['family']}")
            if s["stage"] in ("base", "intermedio") and s["family"]:
                later = [x for n in s["family"] for x in by_num[n] if x["stage"] in ("intermedio", "finale") and n != s["num"]]
                if not later and len(s["family"]) > 1:
                    self.doubt("pokémon", s["full_name"], s["page"], "si evolve, ma nella famiglia non c'è in cosa")

    def unique(self, rows: list[dict], kind: str) -> None:
        for key, n in Counter(r["id"] for r in rows).items():
            if n > 1 or not key:
                row = next(r for r in rows if r["id"] == key)
                self.doubt(kind, row.get("full_name") or row["name"], row["page"], f"nome usato {n} volte")

    def unused(self) -> list[str]:
        """Corrections that no longer match anything: a typo in the file, or a reading that changed."""
        return [f"{t}: {k}" for t in ("species", "moves", "move_names", "abilities", "ability_names", "items") for k in self.fix.get(t, {}) if (t, k) not in self.used]
