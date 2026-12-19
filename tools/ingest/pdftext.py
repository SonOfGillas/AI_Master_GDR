"""PDF -> clean paragraphs with heading path and PDF page numbers -> chunks (plan 8.3, 16.7).

Page numbers are PDF page numbers (1-based), not the numbers printed on the page: the two can
differ (in Doors to Darkness the printed number is one less).
"""

from __future__ import annotations

import collections
import hashlib
import math
import re
from dataclasses import dataclass, field

import pymupdf

SEP = " › "
HEADER_BAND = 0.09  # top and bottom share of the page where running headers and page numbers live


@dataclass
class Para:
    text: str
    page: int
    heading_path: str
    is_table: bool = False


@dataclass
class Chunk:
    ord: int
    heading_path: str
    page_from: int
    page_to: int
    text: str

    def as_json(self) -> dict:
        return {
            "ord": self.ord,
            "heading_path": self.heading_path,
            "page_from": self.page_from,
            "page_to": self.page_to,
            "text": self.text,
        }


def estimate_tokens(text: str, lang: str) -> int:
    """Same estimate as the API (apps/api/src/text/normalize.ts): 3.5 chars/token Italian, 4 English."""
    return math.ceil(len(text) / (3.5 if lang == "it" else 4))


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def parse_exclude(spec: str | None, count: int) -> set[int]:
    """"1-9,344-383" -> {1..9, 344..383}."""
    out: set[int] = set()
    for part in (spec or "").split(","):
        if part.strip():
            a, b = parse_pages(part if "-" in part else f"{part}-{part}", count)
            out.update(range(a, b + 1))
    return out


def parse_pages(spec: str | None, count: int) -> tuple[int, int]:
    if not spec:
        return 1, count
    m = re.fullmatch(r"(\d+)-(\d+)", spec.strip())
    if not m:
        raise SystemExit(f"--pages deve essere nella forma A-B, non {spec!r}")
    a, b = int(m.group(1)), int(m.group(2))
    if not (1 <= a <= b <= count):
        raise SystemExit(f"--pages {spec}: il PDF ha {count} pagine")
    return a, b


# ---------------------------------------------------------------- extraction


@dataclass
class _Line:
    text: str
    font: str
    size: float
    bold: bool
    italic: bool
    y: float
    bbox: tuple[float, float, float, float]
    block: int


def _norm_margin(text: str) -> str:
    return re.sub(r"\d+", "#", text.strip().lower())


def _reading_order(blocks: list[dict], width: float) -> list[dict]:
    """Magazine layout: horizontal bands separated by full-width blocks; inside a band, columns
    left to right (clusters of block x0 more than 50 pt apart), each from top to bottom."""
    text_blocks = [b for b in blocks if b.get("lines")]
    full = sorted((b for b in text_blocks if b["bbox"][2] - b["bbox"][0] > width * 0.6), key=lambda b: b["bbox"][1])
    starts = sorted({round(b["bbox"][0]) for b in text_blocks if b not in full})
    clusters: list[int] = []
    for x in starts:
        if not clusters or x - clusters[-1] > 50:
            clusters.append(x)
    clusters_last = {}
    for x in starts:  # every x0 maps to the cluster it was merged into
        clusters_last[x] = max(c for c in clusters if c <= x)

    def key(b):
        y = b["bbox"][1]
        if any(b is f for f in full):
            return (full.index(b) + 1, 0, 0, y)
        band = sum(1 for f in full if f["bbox"][1] < y)
        return (band, 1, clusters.index(clusters_last[round(b["bbox"][0])]), y)

    return sorted(text_blocks, key=key)


def _page_lines(page: pymupdf.Page) -> list[_Line]:
    out: list[_Line] = []
    for bi, b in enumerate(_reading_order(page.get_text("dict")["blocks"], page.rect.width)):
        for l in b.get("lines", []):
            spans = [s for s in l["spans"] if s["text"].strip()]
            if not spans:
                continue
            text = "".join(s["text"] for s in l["spans"]).strip()
            text = re.sub(r"[\t\u00a0]+", " ", text)
            main = max(spans, key=lambda s: len(s["text"]))
            font = main["font"].lower()
            out.append(
                _Line(
                    text=text,
                    font=re.sub(r"[-,].*$", "", main["font"]),  # family: "Minion-Bold" -> "Minion"
                    size=round(max(s["size"] for s in spans), 1),
                    bold="bold" in font or "semibold" in font or "black" in font or bool(main["flags"] & 16),
                    italic="italic" in font or bool(main["flags"] & 2),
                    y=l["bbox"][1],
                    bbox=tuple(l["bbox"]),
                    block=bi,
                )
            )
    return out


def _body_size(doc: pymupdf.Document, first: int, last: int) -> float:
    sizes: collections.Counter[float] = collections.Counter()
    step = max(1, (last - first + 1) // 60)
    for p in range(first - 1, last, step):
        for line in _page_lines(doc[p]):
            sizes[line.size] += len(line.text)
    return sizes.most_common(1)[0][0] if sizes else 10.0


def _margin_repeats(doc: pymupdf.Document, first: int, last: int) -> set[str]:
    """Texts that repeat in the header/footer band on many pages: running headers."""
    seen: collections.Counter[str] = collections.Counter()
    pages = 0
    for p in range(first - 1, last):
        page = doc[p]
        h = page.rect.height
        pages += 1
        for line in set(
            _norm_margin(l.text) for l in _page_lines(page) if l.y < h * HEADER_BAND or l.y > h * (1 - HEADER_BAND)
        ):
            seen[line] += 1
    threshold = max(2, pages // 10)
    return {t for t, n in seen.items() if n >= threshold}


def _table_markdown(table) -> str:
    rows = [[(c or "").replace("\n", " ").strip() for c in row] for row in table.extract()]
    rows = [r for r in rows if any(r)]
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    lines = ["| " + " | ".join(rows[0]) + " |", "|" + "---|" * width]
    lines += ["| " + " | ".join(r) + " |" for r in rows[1:]]
    return "\n".join(lines)


def toc_path_at(toc: list[list], page: int, max_level: int) -> list[str]:
    """Titles of the TOC entries that contain `page`, up to `max_level`."""
    path: list[str] = []
    for level, title, start in toc:
        if level > max_level or start > page:
            continue
        del path[level - 1 :]
        while len(path) < level - 1:
            path.append("")
        path.append(title.strip())
    return [p for p in path if p]


def toc_entries(path: str, first: int, last: int, *, max_level: int, inside_only: bool) -> list[list]:
    """TOC entries usable as heading prefix. inside_only (scenarios): only entries strictly inside the
    range and deeper than the entry that opens it, so the path is relative to the scenario."""
    # TOC titles may contain line breaks or no space at all ("Society\non the Orient Express").
    toc = [[lvl, " ".join(t.split()), p] for lvl, t, p in pymupdf.open(path).get_toc()]
    if inside_only:
        # A range that is one TOC entry (one scenario of a book): drop that entry and rebase, so the
        # path starts inside the scenario. A range with several sibling entries (the episodes of a
        # campaign book) keeps them: they are the chapters.
        opening = [e for e in toc if e[2] == first]
        base = min((e[0] for e in opening), default=0)
        siblings = [e for e in toc if e[0] == base and first < e[2] <= last]
        if opening and not siblings:
            entries = [[lvl - base, t, p] for lvl, t, p in toc if first < p <= last and lvl > base]
        else:
            top = min((e[0] for e in toc if first <= e[2] <= last), default=1)
            entries = [[lvl - top + 1, t, p] for lvl, t, p in toc if first <= p <= last]
    else:
        entries = [[lvl, t, p] for lvl, t, p in toc if first <= p <= last]
    # Some TOCs are not in page order (the CoC rulebook lists p. 40 before p. 38).
    entries.sort(key=lambda e: (e[2], e[0]))
    return [e for e in entries if 1 <= e[0] <= max_level]


def extract(
    path: str,
    first: int,
    last: int,
    *,
    toc: list[list],
    tables: bool = True,
    exclude: set[int] | None = None,
    progress=None,
) -> list[Para]:
    """Paragraphs of pages first..last with heading path = TOC prefix + font-size headings."""
    doc = pymupdf.open(path)
    toc_levels = max((e[0] for e in toc), default=0)
    body = _body_size(doc, first, last)
    margins = _margin_repeats(doc, first, last)
    # Pass 1: events in reading order. ("h", size, title, page) | ("p", text, page, is_table)
    events: list[tuple] = []

    for pno in range(first, last + 1):
        if progress:
            progress(pno)
        if exclude and pno in exclude:
            continue
        page = doc[pno - 1]
        h = page.rect.height
        table_boxes: list[tuple[pymupdf.Rect, str]] = []
        if tables:
            try:
                for t in page.find_tables().tables:
                    md = _table_markdown(t)
                    if md.count("\n") >= 2:  # header, rule and at least one row
                        table_boxes.append((pymupdf.Rect(t.bbox), md))
            except Exception:  # noqa: BLE001 - table detection is best effort
                table_boxes = []
        emitted_tables: set[int] = set()
        current: list[str] = []
        current_block = -1
        drop_cap = ""

        def flush():
            nonlocal current
            text = " ".join(current).strip()
            text = re.sub(r"(\w)- (\w)", lambda m: m.group(1) + m.group(2) if m.group(2).islower() else m.group(0), text)
            text = re.sub(r"\s+", " ", text)
            if len(text) > 1:
                events.append(("p", text, pno, False))
            current = []

        lines = _page_lines(page)
        i = 0
        while i < len(lines):
            line = lines[i]
            i += 1
            in_margin = line.y < h * HEADER_BAND or line.y > h * (1 - HEADER_BAND)
            if in_margin and (_norm_margin(line.text) in margins or re.fullmatch(r"\d{1,4}", line.text)):
                continue
            if len(line.text) <= 2 and not line.text.isdigit():
                # A big capital alone is a drop cap: it belongs to the next word. Anything else
                # this short is decoration (ornamental letters, lone bullets).
                if len(line.text) == 1 and line.text.isupper() and line.size >= body * 1.8:
                    drop_cap = line.text
                continue
            center = pymupdf.Point((line.bbox[0] + line.bbox[2]) / 2, (line.bbox[1] + line.bbox[3]) / 2)
            hit = next((k for k, (r, _) in enumerate(table_boxes) if r.contains(center)), None)
            if hit is not None:
                if hit not in emitted_tables:
                    flush()
                    emitted_tables.add(hit)
                    events.append(("p", table_boxes[hit][1], pno, True))
                continue

            is_heading = (
                not line.italic
                and len(line.text) <= 90
                and (line.size >= body * 1.3 or (line.bold and line.size >= body * 1.15 and not line.text.endswith(".")))
            )
            if is_heading:
                flush()
                title = line.text
                # Multi-line headings: following lines of the same size in the same block.
                while i < len(lines) and lines[i].block == line.block and abs(lines[i].size - line.size) < 0.3:
                    title += " " + lines[i].text
                    i += 1
                events.append(("h", line.size, re.sub(r"\s+", " ", title).strip(" :"), pno, line.font))
                current_block = -1
                continue

            if line.block != current_block:
                flush()
                current_block = line.block
            text = line.text
            if drop_cap:
                text = drop_cap + text if text[:1].islower() else text
                drop_cap = ""
            current.append(text)
        flush()

    # Pass 2: heading paths. A heading prefix that repeats with a colon ("KEEPER SUGGESTION: …")
    # titles a box: it does not stay open as a parent of the headings that follow.
    prefixes = collections.Counter(
        e[2].split(":", 1)[0].strip().lower() for e in events if e[0] == "h" and ":" in e[2]
    )
    boxes = {p for p, n in prefixes.items() if n >= 2}
    # Likewise a heading in a font family rarely used for headings (sidebars set in a display face).
    fonts = collections.Counter(e[4] for e in events if e[0] == "h")
    total = sum(fonts.values()) or 1
    rare_fonts = {f for f, n in fonts.items() if n / total < 0.15}

    def is_box(head: tuple[float, str, str]) -> bool:
        _, title, font = head
        return font in rare_fonts or (":" in title and title.split(":", 1)[0].strip().lower() in boxes)

    paras: list[Para] = []
    stack: list[tuple[float, str, str]] = []  # (size, title, font family)
    toc_prefix: list[str] = []

    def heading_path() -> str:
        names = list(toc_prefix)
        for _, t, _f in stack[-3:]:  # TOC prefix + at most 3 font headings: shorter paths
            if not names or names[-1].lower() != t.lower():
                names.append(t)
        return SEP.join(names)

    for e in events:
        page = e[3] if e[0] == "h" else e[2]
        if toc_levels:
            new_prefix = toc_path_at(toc, page, toc_levels)
            if new_prefix != toc_prefix:
                toc_prefix = new_prefix
                stack.clear()
        if e[0] == "h":
            _, size, title, _, font = e
            if stack and is_box(stack[-1]):
                stack.pop()
            while stack and stack[-1][0] <= size + 0.2:
                stack.pop()
            stack.append((size, title, font))
        else:
            paras.append(Para(text=e[1], page=page, heading_path=heading_path(), is_table=e[3]))
    return paras


# ---------------------------------------------------------------- chunking


def _split_long(text: str, max_chars: int) -> list[str]:
    """Splits a paragraph longer than max_chars at sentence ends."""
    if len(text) <= max_chars:
        return [text]
    sentences = re.split(r"(?<=[.!?…])\s+", text)
    out: list[str] = []
    cur = ""
    for s in sentences:
        while len(s) > max_chars:  # no sentence end: hard cut at a space
            cut = s.rfind(" ", 0, max_chars)
            cut = cut if cut > max_chars // 2 else max_chars
            if cur:
                out.append(cur)
                cur = ""
            out.append(s[:cut].strip())
            s = s[cut:].strip()
        if cur and len(cur) + 1 + len(s) > max_chars:
            out.append(cur)
            cur = s
        else:
            cur = f"{cur} {s}".strip()
    if cur:
        out.append(cur)
    return out


def chunk(paras: list[Para], lang: str, *, target_tokens: int = 500, overlap_tokens: int = 0) -> list[Chunk]:
    """Groups paragraphs of the same heading path into ~target_tokens chunks.

    overlap_tokens > 0 (rules) repeats the tail of the previous chunk; 0 (scenarios) keeps the
    chunks disjoint, so that joining them gives back the original text (16.7).
    """
    chars_per_token = 3.5 if lang == "it" else 4
    max_chars = int(target_tokens * chars_per_token)
    overlap_chars = int(overlap_tokens * chars_per_token)
    chunks: list[Chunk] = []
    buf: list[Para] = []

    def emit():
        if not buf:
            return
        text = "\n\n".join(p.text for p in buf)
        if overlap_chars and chunks and chunks[-1].heading_path == buf[0].heading_path:
            prev = chunks[-1].text
            tail = prev[-overlap_chars:]
            cut = tail.find(" ")
            tail = tail[cut + 1 :] if 0 <= cut < len(tail) - 1 else tail
            text = f"…{tail}\n\n{text}"
        chunks.append(Chunk(len(chunks), buf[0].heading_path, buf[0].page, buf[-1].page, text))
        buf.clear()

    for para in paras:
        pieces = [para.text] if para.is_table else _split_long(para.text, max_chars)
        for piece in pieces:
            size = sum(len(p.text) + 2 for p in buf)
            if buf and (buf[0].heading_path != para.heading_path or size + len(piece) > max_chars):
                emit()
            buf.append(Para(piece, para.page, para.heading_path, para.is_table))
    emit()
    # The server limit for one chunk is 12,000 characters (a very large table, for example).
    for c in chunks:
        if len(c.text) > 12_000:
            c.text = c.text[:11_990] + " […]"
    return chunks


def render_txt(chunks: list[Chunk], title: str) -> str:
    """Readable copy of what the model can see, in the format of the prompts."""
    out = [f"# {title}", ""]
    last = None
    for c in chunks:
        if c.heading_path != last:
            pages = f"p. {c.page_from}" if c.page_from == c.page_to else f"pp. {c.page_from}–{c.page_to}"
            out += [f"### {c.heading_path or '(senza titolo)'} [{pages}]", ""]
            last = c.heading_path
        out += [c.text, ""]
    return "\n".join(out)
