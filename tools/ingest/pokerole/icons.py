"""The pictures of the moves' keywords, cut out of the pages that explain them.

They are vector drawings, not images of the PDF: each is a square of the page. Like the portraits they stay
in the private folder and are sent to the game, never kept in the repository.
"""

from __future__ import annotations

from pathlib import Path

import pymupdf

from .images import convert

SIDE = 37
# Page, left and top of each square, in points; the keys are those of `keywords` in effects.ts.
WHERE: dict[str, tuple[int, int, int]] = {
    "bloccato": (80, 139, 111), "opportunita": (80, 139, 363), "carica": (80, 432, 173),
    "copia": (81, 143, 153), "durata": (81, 319, 243), "durata_scena": (81, 319, 339), "trappola": (81, 438, 616),
    "campo_di_forza": (82, 139, 142), "cura_semplice": (82, 18, 392), "cura_completa": (82, 18, 439), "cura_minore": (82, 18, 490),
    "critico": (83, 143, 250), "letale": (83, 145, 375), "precisione_1": (83, 71, 582), "precisione_2": (83, 120, 582), "precisione_3": (83, 170, 582), "precisione_4": (86, 252, 627),
    "morso": (84, 22, 171), "taglio": (84, 22, 227), "pugno": (84, 22, 283), "proiettile": (84, 22, 335), "vento": (84, 22, 387), "ricarica": (84, 141, 567), "inevitabile": (84, 433, 137),
    "danno_continuo": (84, 432, 317), "fuori_tiro": (84, 432, 621),
    "polvere": (85, 143, 115), "frenesia": (85, 143, 320), "distanza": (85, 436, 149), "reazione_1": (85, 416, 353), "tardiva_1": (85, 456, 353), "contraccolpo": (85, 438, 490), "danno_fisso": (85, 319, 667),
    "suono": (86, 141, 171), "scudo": (86, 141, 381), "azione_doppia": (86, 313, 265), "azione_tripla": (86, 313, 307), "azioni_successive": (86, 313, 349),
    "sostituzione": (87, 24, 223), "sostituzione_avversario": (87, 25, 265), "esclusiva": (87, 436, 383), "vulnerabile": (87, 436, 563),
    # The other numbers, and who is aimed at, appear only beside the moves.
    "reazione_2": (470, 503, 791), "reazione_3": (480, 207, 791), "reazione_4": (458, 497, 791), "reazione_5": (499, 256, 663), "reazione_6": (467, 506, 497),
    "tardiva_3": (490, 546, 663), "tardiva_4": (495, 503, 831), "tardiva_5": (458, 252, 328), "tardiva_6": (504, 253, 160),
    "precisione_5": (495, 550, 161), "area": (457, 259, 287), "casuale": (466, 546, 119), "bersagli": (460, 547, 119), "alleati": (474, 255, 623),
}


def cut(pdf: Path, out: Path, size: int = 96) -> dict[str, Path]:
    """One file per keyword, twice as big as the page ever shows it."""
    out.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(pdf)
    zoom = size / SIDE
    for key, (page, x, y) in WHERE.items():
        clip = pymupdf.Rect(x, y, x + SIDE, y + SIDE)
        doc[page - 1].get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=clip).save(out / f"icona_{key}.png")
    convert(out)
    return {k: next(p for ext in (".webp", ".png") if (p := out / f"icona_{k}{ext}").exists()) for k in WHERE}
