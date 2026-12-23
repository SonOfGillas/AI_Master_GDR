"""Abilities (seven cards a page) and items (price tables)."""

from __future__ import annotations

import re

from .dex import fold
from .pages import Page, Span, join_text, visible


def read_abilities(page: Page) -> list[dict]:
    titles = sorted((s for s in page.spans if s.font.startswith("Bliss") and s.size > 15 and s.color > 0xF00000 and s.x1 < 312), key=lambda s: s.y0)
    # A long name may be set in two pieces on the same line.
    rows: list[list[Span]] = []
    for s in titles:
        if rows and abs(rows[-1][0].cy - s.cy) < 8:
            rows[-1].append(s)
        else:
            rows.append([s])
    out = []
    for row in rows:
        top = row[0].y0
        body = visible([s for s in page.spans if s.x0 < 408 and s.font.startswith("Bliss") and top + 22 < s.cy < top + 125 and s.color < 0x600000])
        # The rules sit on a darker band under the description.
        bands = [b for b in page.shapes if b.w > 340 and 25 < b.h < 90 and b.x0 < 40 and top + 40 < b.y0 < top + 85]
        split = min((b.y0 for b in bands), default=top + 62)
        out.append({
            "page": page.number, "name": join_text(row, line_gap=8), "description": join_text([s for s in body if s.cy < split]),
            "effect": join_text([s for s in body if s.cy >= split]), "warnings": [] if bands else ["fascia non trovata"],
        })
    return out


def read_items(page: Page) -> list[dict]:
    """Rows of the tables: a name in size 16 (or a little less), its columns on the same line, the text below."""
    heads = [s for s in page.spans if s.font.startswith("Bliss") and s.color > 0xF00000 and fold(s.text) in ("oggetto", "strumento tenuto")]
    out = []
    for h in heads:
        left, right = (12, 303) if h.cx < 306 else (304, 600)
        held = fold(h.text) == "strumento tenuto"
        end = min((o.y0 for o in heads if o.y0 > h.y0 + 20 and (o.cx < 306) == (h.cx < 306)), default=2000)
        cols = sorted((s for s in page.spans if s.font.startswith("Bliss") and s.color > 0xF00000 and abs(s.cy - h.cy) < 14 and left < s.cx < right and s is not h), key=lambda s: s.x0)
        titles: dict[str, float] = {}
        for c in cols:
            key = next((k for k, x in titles.items() if abs(x - c.cx) < 25), None)
            if key:
                titles[f"{key} {fold(c.text)}"] = titles.pop(key)
            else:
                titles[fold(c.text)] = c.cx
        # Where the first column ends: the held items have a wide second column, with its title centred.
        edge = min((c.x0 for c in cols), default=right) - (30 if held else 8)
        # Small print of the columns may start a little before them.
        narrow = 0 if held else 20
        rows = visible([s for s in page.spans if left < s.cx < right and h.y1 < s.cy < end - 6 and s.font.startswith(("Bliss", "Myriad", "Coolv")) and s.color < 0x600000])
        names = sorted((s for s in rows if s.font.startswith("Bliss") and s.size > 12.5 and s.x0 < edge - 5 and s.x0 > left + 12), key=lambda s: s.y0)
        for i, n in enumerate(names):
            bottom = names[i + 1].y0 - 1 if i + 1 < len(names) else n.y0 + (62 if held else 66)
            below = [s for s in rows if n.y1 - 3 < s.cy < bottom and s.size < 12.5 and s.x0 < edge and not (s.x0 > edge - narrow and s.cy < n.cy + 17)]
            item = {"page": page.number, "name": n.text.strip(), "description": join_text(below), "held": held, "columns": {}}
            for title, x in titles.items():
                reach = (-18, 54, 60) if held else (-17, 17, 34)
                cell = [s for s in rows if abs(s.cx - x) < reach[2] and s.x0 >= edge - narrow and s is not n and reach[0] < s.cy - n.cy < reach[1]]
                item["columns"][title] = join_text(cell, line_gap=3)
            price = re.sub(r"[^\d]", "", item["columns"].get("costo", ""))
            item["price"] = int(price) if price else None
            out.append(item)
    return out
