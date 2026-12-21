"""Handouts, maps and images out of a PDF (plan 16.8 point 1).

For each page the image boxes are grouped (handouts are often several layered images: paper,
photo, stamp), the rendered page is cropped on each group, so text printed over the image stays
with it, and saved as JPEG. Small images and images repeated on many pages (banners, frames)
are dropped. The label printed next to a handout ("LONDON HANDOUT #1") and the text inside it
travel with the crop.
"""

from __future__ import annotations

import hashlib
import re
from collections import Counter
from dataclasses import dataclass, field

import fitz  # PyMuPDF

# Two printed forms: "LONDON HANDOUT #1" (Orient Express) and "Handout: Darkness 1" (Doors to Darkness).
LABEL_RE = re.compile(r"\b([A-Za-z]+)\s+HANDOUT\s*#\s*(\d+[A-Za-z]?)\b|\bHANDOUT:\s*([A-Za-z]+)\s+(\d+[A-Za-z]?)\b", re.I)
REF_RE = re.compile(r"\bBOOK\s+([IVX]+)\s*,\s*PAGE\s*(\d+)\b", re.I)
# "London Players' Map", "Dreamlands Map": the page is a map of that place.
MAP_TITLE_RE = re.compile(r"^(?:handouts book\s+|book \d+ maps\s+)*(.{3,60}?)\s+(?:Players['’]\s+)?Map$", re.I)

# DO SQLite limits a value to 2 MB.
MAX_BYTES = 1_900_000


@dataclass
class Crop:
    page: int  # 1-based PDF page
    ord: int
    rect: fitz.Rect
    label: str | None = None
    refs: list[tuple[str, int]] = field(default_factory=list)  # (book, printed page)
    map_title: str | None = None
    inside_text: str = ""
    width: int = 0
    height: int = 0
    data: bytes = b""

    @property
    def sha256(self) -> str:
        return hashlib.sha256(self.data).hexdigest()

    @property
    def caption(self) -> str:
        parts = []
        if self.map_title:
            parts.append(f"{self.map_title} Map")
        if self.refs:
            parts.append(", ".join(f"Book {b}, p. {n}" for b, n in self.refs))
        if self.inside_text:
            parts.append(self.inside_text)
        return " · ".join(parts)[:2000]


def normalize_label(city: str | None, number: str | None, name: str | None = None, num: str | None = None) -> str:
    """The label as the scenario cites it: "London Handout #1", "Handout: Darkness 1"."""
    if name:
        return f"Handout: {name.capitalize()} {num}"
    return f"{city.capitalize()} Handout #{number}"


def _place(info: dict) -> tuple:
    return (info.get("xref"),) + tuple(round(v / 6) for v in info["bbox"])


def _repeated(doc: fitz.Document, pages: list[int], min_pages: int) -> set[tuple]:
    """Same image at the same place on many pages: a banner or a frame. A paper texture reused
    by many handouts, at different places, is part of each handout and stays."""
    seen: Counter[tuple] = Counter()
    for pno in pages:
        seen.update({_place(info) for info in doc[pno].get_image_info(xrefs=True)})
    return {k for k, n in seen.items() if n >= min_pages}


def _clusters(rects: list[fitz.Rect], gap: float = 4.0) -> list[list[int]]:
    """Groups of overlapping (or almost touching) rectangles."""
    parent = list(range(len(rects)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, a in enumerate(rects):
        grown = fitz.Rect(a.x0 - gap, a.y0 - gap, a.x1 + gap, a.y1 + gap)
        for j in range(i + 1, len(rects)):
            if grown.intersects(rects[j]):
                parent[find(i)] = find(j)
    groups: dict[int, list[int]] = {}
    for i in range(len(rects)):
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def _union(rects: list[fitz.Rect]) -> fitz.Rect:
    out = fitz.Rect(rects[0])
    for r in rects[1:]:
        out |= r
    return out


def _lines(page: fitz.Page) -> list[tuple[fitz.Rect, str]]:
    out = []
    for b in page.get_text("dict")["blocks"]:
        for line in b.get("lines", []):
            text = " ".join("".join(s["text"] for s in line["spans"]).split())
            if text:
                out.append((fitz.Rect(line["bbox"]), text))
    return out


def _absorb_text(page: fitz.Page, groups: list[list[fitz.Rect]], gap: float = 6.0) -> list[list[fitz.Rect]]:
    """Many handouts are text framed by small ornaments: the text touching a group belongs to it.
    Groups that end up overlapping are one handout. Labels, page references and the running
    header and footer are never absorbed."""
    h = page.rect.height
    blocks = []
    for b in page.get_text("blocks"):
        r, text = fitz.Rect(b[:4]), " ".join(str(b[4]).split())
        if not text or r.y1 < 0.08 * h or r.y0 > 0.93 * h or LABEL_RE.search(text) or REF_RE.search(text):
            continue
        blocks.append(r)
    out = []
    for g in groups:
        members = list(g)
        box = _union(members)
        changed = True
        while changed:
            changed = False
            grown = fitz.Rect(box.x0 - gap, box.y0 - gap, box.x1 + gap, box.y1 + gap)
            for r in blocks:
                if r not in members and grown.intersects(r):
                    members.append(r)
                    box |= r
                    changed = True
        out.append(members)
    # Merge groups whose boxes now overlap (top and bottom ornaments of the same text).
    boxes = [_union(m) for m in out]
    merged = []
    for idx in _clusters(boxes, gap=0.0):
        merged.append([r for i in idx for r in out[i]])
    return merged


def _label_target(label: fitz.Rect, boxes: list[fitz.Rect]) -> int | None:
    """The box just below the label (same column), else the one containing it, else the nearest."""
    best, best_d = None, 1e9
    for i, r in enumerate(boxes):
        h_overlap = min(label.x1, r.x1) - max(label.x0, r.x0)
        below = r.y0 - label.y1
        if h_overlap > 0 and -12 <= below <= 60:
            d = abs(below) + abs(label.x0 - r.x0) * 0.2
        elif r.contains(label):
            d = 30
        else:
            cx, cy = (label.x0 + label.x1) / 2, (label.y0 + label.y1) / 2
            dx = max(r.x0 - cx, 0, cx - r.x1)
            dy = max(r.y0 - cy, 0, cy - r.y1)
            d = 100 + (dx * dx + dy * dy) ** 0.5
            if d > 200:
                continue
        if d < best_d:
            best, best_d = i, d
    return best


def _render(page: fitz.Page, rect: fitz.Rect, dpi: int, max_side: int) -> tuple[bytes, int, int]:
    side_pt = max(rect.width, rect.height)
    dpi = min(dpi, int(max_side * 72 / side_pt)) if side_pt else dpi
    for quality in (82, 72, 62):
        pix = page.get_pixmap(dpi=dpi, clip=rect, alpha=False)
        data = pix.tobytes("jpg", jpg_quality=quality)
        if len(data) <= MAX_BYTES:
            return data, pix.width, pix.height
    while len(data) > MAX_BYTES and dpi > 50:
        dpi = int(dpi * 0.8)
        pix = page.get_pixmap(dpi=dpi, clip=rect, alpha=False)
        data = pix.tobytes("jpg", jpg_quality=62)
    return data, pix.width, pix.height


def extract_images(
    path: str,
    pages: list[int] | None = None,
    exclude: set[int] | None = None,
    dpi: int = 150,
    min_px: int = 150,
    max_side: int = 2400,
    repeated_on: int = 3,
    render: bool = True,
    absorb_text: bool = True,
) -> list[Crop]:
    """pages/exclude are 1-based. Returns crops in reading order (page, top to bottom, left to right)."""
    doc = fitz.open(path)
    exclude = exclude or set()
    page_ids = [p - 1 for p in (pages or range(1, len(doc) + 1)) if p not in exclude and 1 <= p <= len(doc)]
    repeated = _repeated(doc, page_ids, repeated_on) if len(page_ids) >= repeated_on * 2 else set()
    min_pt = min_px * 72 / dpi
    crops: list[Crop] = []

    for pno in page_ids:
        page = doc[pno]
        area = page.rect
        rects = []
        for info in page.get_image_info(xrefs=True):
            if _place(info) in repeated:
                continue
            r = fitz.Rect(info["bbox"]) & area
            if r.is_empty or r.width < min_pt or r.height < min_pt:
                continue
            rects.append(r)
        if not rects:
            continue
        groups = [[rects[i] for i in g] for g in _clusters(rects)]
        lines = _lines(page)
        labels = [(r, normalize_label(*m.groups())) for r, t in lines for m in LABEL_RE.finditer(t)]
        refs = [(r, (m.group(1).upper(), int(m.group(2)))) for r, t in lines for m in REF_RE.finditer(t)]
        titles = [m.group(1).strip() for _, t in lines if (m := MAP_TITLE_RE.match(t))]
        if absorb_text:
            groups = _absorb_text(page, groups)

        # Two labels on one group: two handouts touching each other. Split the group by label.
        boxes = [_union(g) for g in groups]
        by_box: dict[int, list[tuple[fitz.Rect, str]]] = {}
        for lr, name in labels:
            t = _label_target(lr, boxes)
            if t is not None:
                by_box.setdefault(t, []).append((lr, name))
        items: list[tuple[fitz.Rect, str | None]] = []
        for i, g in enumerate(groups):
            named = by_box.get(i, [])
            if len(named) <= 1 or len(g) == 1:
                items.append((boxes[i], named[0][1] if named else None))
                continue
            parts: dict[int, list[fitz.Rect]] = {}
            for r in g:
                cx, cy = (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2
                k = min(range(len(named)), key=lambda n: abs(cx - named[n][0].x0) + 0.5 * abs(cy - named[n][0].y1))
                parts.setdefault(k, []).append(r)
            for k, rs in parts.items():
                items.append((_union(rs), named[k][1]))

        # An unlabelled piece right below a labelled handout, in the same column, is its continuation.
        for i, (rect, label) in enumerate(items):
            if label or rect is None:
                continue
            for j, (other, other_label) in enumerate(items):
                if j == i or not other_label or other is None:
                    continue
                overlap = min(rect.x1, other.x1) - max(rect.x0, other.x0)
                if overlap >= 0.7 * min(rect.width, other.width) and 0 <= rect.y0 - other.y1 <= 80:
                    items[j] = (other | rect, other_label)
                    items[i] = (None, None)
                    break
        items = [it for it in items if it[0] is not None]
        items.sort(key=lambda it: (round(it[0].y0 / 20), it[0].x0))
        for ord_, (rect, label) in enumerate(items):
            crop = Crop(page=pno + 1, ord=ord_, rect=rect, label=label)
            crop.inside_text = " ".join(t for r, t in lines if rect.contains(r) and not LABEL_RE.search(t))[:600]
            crop.refs = [ref for r, ref in refs if rect.x0 - 10 <= (r.x0 + r.x1) / 2 <= rect.x1 + 10 and -15 <= r.y0 - rect.y1 <= 40]
            if titles and not label:
                # A map page: its title is the place; the page references are the map's.
                crop.map_title = titles[0]
                crop.refs = crop.refs or [ref for _, ref in refs]
            if render:
                crop.data, crop.width, crop.height = _render(page, rect, dpi, max_side)
            crops.append(crop)
    return crops
