"""The move pages: ten cards a page, each found by its "Potenza" label.

Under some cards an older, empty card is still in the file: when two texts sit on the same spot, the one
drawn later is the one on the page.
"""

from __future__ import annotations

import re

from .dex import fold
from .pages import Page, Span, join_text, visible

LABELS = {
    "tipo": "type", "categoria": "category", "precisione": "accuracy", "tiro azione": "accuracy", "tiro di azione": "accuracy",
    "riserva di danno": "damage", "effetto aggiuntivo": "effect", "added effect": "effect", "added effec": "effect",
}


def read_moves(page: Page) -> list[dict]:
    anchors: list[Span] = []
    for s in page.spans:
        if fold(s.text) == "potenza" and s.size < 11 and not any(abs(a.x0 - s.x0) < 30 and abs(a.y0 - s.y0) < 20 for a in anchors):
            anchors.append(s)
    out = []
    for a in anchors:
        left = 12 if a.cx < 306 else 304
        x_max = 303 if left == 12 else 600
        cell = [s for s in page.spans if left <= s.x0 < x_max and a.y0 - 4 < s.cy < a.y0 + 162]
        cell = visible([s for s in cell if fold(s.text) not in ("power", "potenza")])
        title = [s for s in cell if s.font.startswith("Bliss") and s.size > 12.5 and s.cy < a.y0 + 22 and s.x1 < a.x0 + 12]
        power = [s for s in cell if s.x0 > a.x0 - 6 and s.cy < a.y0 + 26 and s not in title and s.size > 10]
        body = [s for s in cell if s.cy > a.y0 + 20 and (s.font.startswith(("Prototype", "CafeNero")) or s.text.strip() == "*" and s.size < 9.5)]

        fields: dict[str, list[Span]] = {}
        labels = sorted(
            ((s, LABELS[k]) for s in body if s.font.startswith("CafeNero") and (k := fold(s.text).strip(" :-")) in LABELS),
            key=lambda p: (round(p[0].cy / 4), p[0].x0),
        )
        # The flavour text is set larger than the rules, in its own band at the bottom.
        effect = next((s for s, k in labels if k == "effect"), None)
        flavour = [s for s in body if s.font.startswith("Prototype") and s.cy > a.y0 + 112 and s.x0 < left + 14 or s.size > 9.2 and s.cy > a.y0 + 100]
        first = min((s.cy for s in flavour if s.size > 9), default=a.y0 + 128)
        flavour = [s for s in body if s.cy > first - 3]
        rules = [s for s in body if s.cy <= first - 3]
        for i, (lab, key) in enumerate(labels):
            nxt = next((l for l, _ in labels[i + 1:] if l.cy > lab.cy + 4), None)
            same = next((l for l, _ in labels[i + 1:] if abs(l.cy - lab.cy) <= 4), None)
            fields[key] = [
                s for s in rules
                if s is not lab and (abs(s.cy - lab.cy) <= 4.5 and s.x0 >= lab.x1 - 3 and (same is None or s.x0 < same.x0 - 1)
                                     or lab.cy + 4.5 < s.cy < (nxt.cy - 4.5 if nxt else 1e9))
                and not any(s is l for l, _ in labels)
            ]
        text = {k: join_text(v, line_gap=3.2).lstrip(" :").strip() for k, v in fields.items()}
        # An empty card left under another one.
        if not title and not text.get("type"):
            continue
        out.append({
            "page": page.number, "at": [round(a.y0), left], "name": join_text(title, line_gap=6), "power": join_text(power),
            "type": fold(text.get("type", "")), "category": fold(text.get("category", "")), "accuracy": text.get("accuracy", ""),
            "damage": text.get("damage", ""), "effect": text.get("effect", ""), "flavour": join_text(flavour),
            "warnings": [] if effect else ["effetto senza etichetta"],
        })
        # The effect label may be set as plain text: it then ends up at the tail of the damage.
        m = out[-1]
        if not m["effect"] and (cut := re.split(r"\s*(?:effetto aggiuntivo|added effect)\s*:\s*", m["damage"], maxsplit=1, flags=re.I))[1:]:
            m["damage"], m["effect"] = cut
        # The same card found twice, from a label left under it.
        twin = next((x for x in out[:-1] if x["at"] == m["at"]), None)
        if twin:
            out.remove(m if twin["power"] else twin)
    out.sort(key=lambda m: (m["at"][1], m["at"][0]))
    return out
