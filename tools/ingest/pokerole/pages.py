"""Reads the pages of the Pokérole rulebook as positioned pieces: text spans, filled shapes, images.

The rulebook draws its data: attribute dots and rank icons are vector shapes, columns overlap in reading
order. Everything downstream works on positions, never on the order of the text.
"""

from __future__ import annotations

import json
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path


@dataclass(slots=True)
class Span:
    x0: float
    y0: float
    x1: float
    y1: float
    font: str
    size: float
    color: int
    text: str

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2


@dataclass(slots=True)
class Shape:
    x0: float
    y0: float
    x1: float
    y1: float
    fill: str | None

    @property
    def w(self) -> float:
        return self.x1 - self.x0

    @property
    def h(self) -> float:
        return self.y1 - self.y0

    @property
    def cx(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2


@dataclass(slots=True)
class Image:
    x0: float
    y0: float
    x1: float
    y1: float
    xref: int
    width: int
    height: int

    @property
    def w(self) -> float:
        return self.x1 - self.x0

    @property
    def h(self) -> float:
        return self.y1 - self.y0


@dataclass(slots=True)
class Page:
    number: int
    spans: list[Span]
    shapes: list[Shape]
    images: list[Image]


def _hex(c) -> str | None:
    return None if c is None else "%02x%02x%02x" % tuple(round(v * 255) for v in c)


def _dump(args: tuple[str, list[int], str]) -> None:
    import pymupdf

    pdf, numbers, out = args
    doc = pymupdf.open(pdf)
    for n in numbers:
        page = doc[n - 1]
        spans = [
            [*(round(v, 1) for v in s["bbox"]), s["font"], round(s["size"], 1), s["color"], s["text"]]
            for b in page.get_text("dict")["blocks"] if b["type"] == 0
            for line in b["lines"] for s in line["spans"] if s["text"].strip()
        ]
        shapes = [[*(round(v, 1) for v in d["rect"]), _hex(d["fill"])] for d in page.get_drawings() if d["fill"] is not None]
        images = [[*(round(v, 1) for v in i["bbox"]), i["xref"], i["width"], i["height"]] for i in page.get_image_info(xrefs=True)]
        (Path(out) / f"{n}.json").write_text(json.dumps([spans, shapes, images], ensure_ascii=False), "utf-8")


def read_pages(pdf: Path, first: int, last: int, cache: Path, workers: int = 6) -> list[Page]:
    """The pages first..last (1-based), read once and kept in `cache`."""
    cache.mkdir(parents=True, exist_ok=True)
    missing = [n for n in range(first, last + 1) if not (cache / f"{n}.json").exists()]
    if missing:
        jobs = [(str(pdf), missing[i::workers], str(cache)) for i in range(workers) if missing[i::workers]]
        with ProcessPoolExecutor(workers) as pool:
            list(pool.map(_dump, jobs))
    out = []
    for n in range(first, last + 1):
        spans, shapes, images = json.loads((cache / f"{n}.json").read_text("utf-8"))
        out.append(Page(n, [Span(*s) for s in spans], [Shape(*s) for s in shapes], [Image(*i) for i in images]))
    return out


def join_text(spans: list[Span], line_gap: float = 4.0) -> str:
    """Text of a column, line by line; a word broken by a hyphen at the end of a line is put back together."""
    lines: list[list[Span]] = []
    for s in sorted(spans, key=lambda s: (s.cy, s.x0)):
        if lines and abs(s.cy - lines[-1][0].cy) < line_gap:
            lines[-1].append(s)
        else:
            lines.append([s])
    out = ""
    for line in lines:
        text = ""
        for s in sorted(line, key=lambda s: s.x0):
            text += s.text if not text or text.endswith(" ") or s.text.startswith(" ") else (s.text if s.x0 - prev < 1.2 else " " + s.text)
            prev = s.x1
        text = " ".join(text.replace("\u00ad", "-").split())
        if out.endswith("-") and text[:1].islower():
            out = out[:-1] + text
        else:
            out = f"{out} {text}" if out else text
    return out.strip()


def visible(spans: list[Span]) -> list[Span]:
    """What is left after dropping the texts that a later one covers."""
    out = []
    for i, s in enumerate(spans):
        area = max((s.x1 - s.x0) * (s.y1 - s.y0), 0.1)
        for t in spans[i + 1:]:
            w = min(s.x1, t.x1) - max(s.x0, t.x0)
            h = min(s.y1, t.y1) - max(s.y0, t.y0)
            if w > 0 and h > 0 and w * h > 0.45 * min(area, max((t.x1 - t.x0) * (t.y1 - t.y0), 0.1)) and h > 0.6 * min(s.y1 - s.y0, t.y1 - t.y0):
                break
        else:
            out.append(s)
    return out
