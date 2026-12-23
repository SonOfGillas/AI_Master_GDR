"""Portraits and family sprites, taken out of the PDF with their transparency."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pymupdf

# PyMuPDF writes no WebP. When the system Python has Pillow it converts them (about a fifth of the size);
# without it the PNG files are used as they are.
_CONVERT = """
import sys
from pathlib import Path
from PIL import Image
for p in Path(sys.argv[1]).glob("*.png"):
    Image.open(p).save(p.with_suffix(".webp"), quality=86, alpha_quality=90, method=5)
    p.unlink()
"""


def convert(out: Path) -> None:
    python = shutil.which("python3", path="/usr/bin:/usr/local/bin")
    if python and any(out.glob("*.png")):
        subprocess.run([python, "-c", _CONVERT, str(out)], check=False, stderr=subprocess.DEVNULL)


def extract(pdf: Path, wanted: set[int], out: Path) -> dict[int, Path]:
    """Writes one file per image, named after its number in the PDF. A few come out mirrored: it does not matter."""
    out.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(pdf)
    for xref in sorted(wanted):
        if any((out / f"{xref}{ext}").exists() for ext in (".png", ".webp")):
            continue
        smask = doc.extract_image(xref)["smask"]
        pix = pymupdf.Pixmap(doc, xref)
        if pix.colorspace and pix.colorspace.n != 3:
            pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
        if smask:
            mask = pymupdf.Pixmap(doc, smask)
            if (mask.width, mask.height) != (pix.width, pix.height):
                mask = pymupdf.Pixmap(mask, pix.width, pix.height, None)
            pix = pymupdf.Pixmap(pymupdf.Pixmap(pix, 0) if pix.alpha else pix, mask)
        pix.save(out / f"{xref}.png")
    convert(out)
    return {x: next(p for ext in (".webp", ".png") if (p := out / f"{x}{ext}").exists()) for x in wanted}
