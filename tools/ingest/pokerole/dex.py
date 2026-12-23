"""The Pokédex pages: one box per species, told apart by its "PS:" label.

A box is 476 px wide on a page of 612: portrait and description on the left of the numbers, the moves on
the other side. Boxes alternate, so the moves are left or right of the pair.
"""

from __future__ import annotations

import re
from dataclasses import replace

from .pages import Page, Shape, Span, join_text, visible

ATTRIBUTES = ("forza", "destrezza", "vitalita", "speciale", "percezione")
# Labels left in English in some boxes.
ENGLISH = {"forza": "strength", "altezza": "height", "peso": "weight"}
RANKS = ("iniziale", "principiante", "standard", "avanzato", "esperto", "asso", "maestro", "campione")
TYPES = (
    "normale", "fuoco", "acqua", "erba", "elettro", "ghiaccio", "lotta", "veleno", "terra",
    "volante", "psico", "coleottero", "roccia", "spettro", "drago", "buio", "acciaio", "folletto",
)

# From the "Abilità:" label to the "PS:" one, the same in every box.
ABILITY_DX, ABILITY_DY = 5, 24

_RGB = lambda h: tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))  # noqa: E731


def _tone(fill: str) -> str:
    """The colours of the rank icons, which vary a little from chapter to chapter."""
    r, g, b = _RGB(fill)
    if max(r, g, b) < 80:
        return "dark"
    if min(r, g, b) > 200:
        return "white"
    if r > 220 and g > 180 and b < 90:
        return "yellow"
    if r > 200 and g < 75 and b < 75:
        return "red"
    if r > 200 and 75 <= g < 130 and b < 60:
        return "orange"
    if r < 80 and g > 130 and 180 < b:
        return "teal" if g > b - 12 else "blue"
    if r < 140 and g > 180 and b < 180:
        return "green"
    if r > 120 and g < 100 and b > 130:
        return "purple"
    return "other"


def rank_of_icon(shapes: list[Shape]) -> str | None:
    """The rank drawn by the little ball beside a move."""
    tones = {_tone(s.fill) for s in shapes if s.fill}
    if "purple" in tones:
        return "maestro"
    if "teal" in tones:
        return "campione"
    if "green" in tones or "orange" in tones:
        return "esperto"
    if "yellow" in tones:
        return "avanzato"
    if "blue" in tones:
        return "standard"
    if "red" in tones:
        # Half red: Principiante. Both halves red: Asso.
        halves = {round(s.cy) for s in shapes if _tone(s.fill) == "red" and s.w > 6 and s.h > 3}
        return "asso" if max(halves) - min(halves) >= 3 else "principiante"
    if "white" in tones:
        return "iniziale"
    return None


def fold(text: str) -> str:
    import unicodedata

    t = unicodedata.normalize("NFD", text.lower().replace("’", "'"))
    return "".join(c for c in t if not unicodedata.combining(c)).strip()


def joined(spans: list[Span]) -> list[Span]:
    """Words cut in two by the typesetting, put back together."""
    out: list[Span] = []
    for s in sorted(spans, key=lambda s: (round(s.cy), s.x0)):
        last = out[-1] if out else None
        if last and abs(last.cy - s.cy) < 1.5 and -2.5 < s.x0 - last.x1 < 1.2 and last.color == s.color and last.font == s.font:
            out[-1] = replace(last, x1=s.x1, text=last.text + s.text)
        elif len(s.text.strip()) > 1:
            out.append(s)
    return out


def _dots(page: Page, x: float, y: float) -> tuple[int, int]:
    """Filled and total dots of the attribute whose label sits at (x, y)."""
    seen: dict[float, bool] = {}
    for s in page.shapes:
        if not (4.5 < s.w < 8.2 and abs(s.w - s.h) < 0.6 and abs(s.cy - y) < 4 and x + 45 < s.cx < x + 137):
            continue
        tone = _tone(s.fill)
        if tone not in ("dark", "white"):
            continue
        # The same circle may be drawn twice: the last one is on top.
        key = next((k for k in seen if abs(k - s.cx) < 2.5), s.cx)
        seen[key] = tone == "dark"
    return sum(seen.values()), len(seen)


def is_starter(shapes: list[Shape], x: float, top: float) -> bool:
    """The rulebook marks the species fit to begin with by a big dark ball, over the portrait's left corner."""
    halves = [s for s in shapes if 22 < s.w < 30 and 10 < s.h < 16 and x - 150 < s.cx < x - 90 and top - 2 < s.cy < top + 66 and _tone(s.fill) == "dark"]
    return len(halves) >= 2


def _label(spans: list[Span], start: str) -> Span | None:
    return next((s for s in spans if s.font.startswith("SquareFont") and fold(s.text).startswith((start, ENGLISH.get(start, start)))), None)


def _anchors(page: Page) -> list[Span]:
    """The "PS:" labels; where one is missing, its place worked out from the "Abilità:" label."""
    found = [s for s in page.spans if s.font.startswith("SquareFont") and s.size > 12 and fold(s.text) == "ps:"]
    for a in page.spans:
        if a.font.startswith("SquareFont") and fold(a.text) == "abilita:" and not any(abs(p.x0 - a.x0) < 40 and abs(p.y0 - a.y0) < 60 for p in found):
            found.append(replace(a, x0=a.x0 + ABILITY_DX, y0=a.y0 - ABILITY_DY))
    return found


def read_species(page: Page) -> list[dict]:
    out = []
    for ps in _anchors(page):
        top, bottom, x = ps.y0 - 124, ps.y0 + 106, ps.x0
        x -= 5  # left edge of the numbers' column
        rows = [s for s in page.spans if top < s.cy < bottom]
        numbers = [s for s in rows if x - 3 <= s.cx < x + 141]
        left = [s for s in rows if x - 145 <= s.cx < x - 3]
        warn: list[str] = []

        head = [s for s in left if s.cy < top + 26 and s.color > 0xF00000]
        number = next((m[0] for s in head if (m := re.search(r"#\s*(\d+)", s.text))), None)
        name = join_text([s for s in head if s.font.startswith(("Bliss", "Arial"))], line_gap=6)

        header = visible([s for s in numbers if s.cy < top + 26 and s.font.startswith("Bliss") and s.color > 0xF00000])
        types = [fold(s.text) for s in sorted(header, key=lambda s: s.x0)]

        attributes = {}
        for a in ATTRIBUTES:
            lab = next((s for s in numbers if s.font.startswith("SquareFont") and fold(s.text) in (a, ENGLISH.get(a))), None)
            attributes[a] = list(_dots(page, lab.x0, lab.cy)) if lab else [0, 0]

        hp = next((s.text.strip() for s in numbers if s.font == "MyriadPro-Bold" and s.size > 20), "")
        lab_rank = _label(numbers, "rango suggerito")
        rank = join_text([s for s in numbers if s.font.startswith("Bliss") and lab_rank and 3 < s.cy - lab_rank.cy < 18 and s.cx > x + 70])
        lab_ab, lab_stage = (_label(numbers, k) for k in ("abilita", "stadio"))
        lab_stage = lab_stage or _label([s for s in numbers if s.cy > ps.y0 + 40], "evolution")
        end_ab = (lab_stage.y0 if lab_stage else ps.y0 + 53) - 0.5
        abilities = join_text([s for s in numbers if s.font.startswith("Bliss") and lab_ab and lab_ab.y1 - 4 < s.cy < end_ab and s.color < 0x500000 and s is not lab_ab])
        # Everything between the "Stadio" label and the sprites, labels included: some boxes add a line.
        tail = [s for s in numbers if lab_stage and s.cy > lab_stage.y0 - 2 and s.size > 7.4]
        stage_text = join_text(tail, line_gap=3)

        # By position and not by label: a few boxes have lost theirs.
        size = join_text([s for s in left if s.font.startswith("Myriad") and ps.y0 + 4 < s.cy < ps.y0 + 22])
        cut = re.match(r"(.*?[”\"'’]{1,2}|\S*m\b)\s+(\d.*)", size)
        height, weight = (cut[1], cut[2]) if cut else (size, "")
        text = [s for s in left if s.font.startswith("Bliss") and s.cy > ps.y0 + 24 and s.color < 0x500000]
        text.sort(key=lambda s: (s.cy, s.x0))
        category = text[0].text.strip() if text else ""
        description = join_text(text[1:])

        family = []
        for s in sorted((s for s in numbers if s.font.startswith("SquareFont") and s.size < 7.8 and s.text.strip().startswith("#")), key=lambda s: (round(s.cy / 8), s.x0)):
            sprite = min((i for i in page.images if i.w < 60 and abs((i.x0 + i.x1) / 2 - s.cx) < 14 and -6 < s.y0 - i.y1 < 12), key=lambda i: abs((i.x0 + i.x1) / 2 - s.cx), default=None)
            family.append({"num": s.text.strip(), "sprite": sprite.xref if sprite else None})

        portraits = [i for i in page.images if x - 150 < (i.x0 + i.x1) / 2 < x and top + 10 < (i.y0 + i.y1) / 2 < ps.y0 + 10 and i.w < 200 and (i.w > 40 or i.h > 40)]
        portrait = max(portraits, key=lambda i: i.w * i.h, default=None)

        lo, hi = (x + 141, 600) if x < 300 else (10, x - 141)
        moves = []
        for s in joined(rows):
            if not (lo < s.cx < hi and s.font.startswith("Bliss") and s.color < 0x500000 and s.cy > top + 26):
                continue
            kind = [t for t in joined(rows) if t.color > 0xF00000 and abs(t.cy - s.cy) < 4 and 0 < s.x0 - t.x0 < 62 and t.font.startswith("Bliss")]
            icon = [d for d in page.shapes if d.w < 14 and d.h < 14 and abs(d.cy - s.cy) < 5.5 and s.x0 - 74 < d.cx < s.x0 - 40]
            moves.append({"name": s.text.strip(), "type": fold(kind[0].text) if kind else None, "rank": rank_of_icon(icon), "at": [s.cy, s.x0]})
        moves.sort(key=lambda m: (round(m["at"][0] / 6), m["at"][1]))
        for m in moves:
            del m["at"]
        # Every row has its coloured type: a different count means that a row was lost.
        kinds = [s for s in joined(rows) if lo < s.cx < hi and s.cy > top + 26 and s.color > 0xF00000 and s.font.startswith("Bliss") and len(s.text.strip()) > 2]
        if len(kinds) != len(moves):
            warn.append(f"{len(moves)} mosse lette su {len(kinds)} righe")

        # A leftover "PS:" label under another box, with nothing around it.
        if not name and not hp:
            continue
        out.append({
            "page": page.number, "order": round(ps.y0), "num": number, "name": name, "types": types, "attributes": attributes, "hp": hp, "rank": {"champion": "campione"}.get(fold(rank), fold(rank)),
            "abilities": abilities, "stage": stage_text, "height": height, "weight": weight, "category": category, "description": description,
            "family": family, "portrait": portrait.xref if portrait else None, "starter": is_starter(page.shapes, x, top), "moves": moves, "warnings": warn,
        })
    out.sort(key=lambda s: s["order"])
    return out
