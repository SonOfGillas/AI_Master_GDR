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
    # What each move raises, lowers or brings: "io" is who uses it (blue), "lui" the target (red); a number is points, or
    # dice of chance. Every other drawing found beside the moves is here too.
    "aggiunge_tipo_erba": (481, 255, 329), "aggiunge_tipo_spettro": (532, 250, 665), "attributi_fermi": (495, 212, 330), "cambia_abilita": (480, 208, 665), "cambia_tipo": (481, 259, 665),
    "campo": (460, 171, 494), "campo_alleato": (481, 262, 455), "campo_avversario": (471, 255, 453), "confusione_giu": (499, 507, 790), "cura_mai": (522, 209, 329), "cura_stato": (480, 544, 329),
    "danno_fisso_1": (530, 210, 497), "danno_fisso_2": (465, 550, 664), "durata_1": (470, 503, 833), "durata_2": (527, 256, 666), "durata_4": (460, 253, 494), "durata_sempre": (517, 549, 495),
    "immune_terra": (478, 252, 328), "io_attributi_su_1": (472, 253, 831), "io_attributi_su_2": (524, 545, 331), "io_casuale_su_1": (502, 547, 325), "io_danno_2": (502, 501, 621),
    "io_danno_meno_1": (469, 259, 329), "io_danno_meno_2_dadi": (541, 256, 664), "io_danno_meno_4_dadi": (519, 550, 329), "io_danno_meno_5_dadi": (458, 546, 160),
    "io_danno_piu_1_dadi": (475, 511, 624), "io_danno_piu_2_dadi": (457, 552, 664), "io_danno_piu_3_dadi": (459, 549, 664), "io_danno_piu_4_dadi": (457, 259, 161),
    "io_danno_piu_5_dadi": (459, 549, 162), "io_danno_piu_7_dadi": (467, 258, 329), "io_danno_piu_8_dadi": (503, 209, 329), "io_danno_piu_9_dadi": (517, 259, 498),
    "io_destrezza_giu_1": (462, 548, 666), "io_destrezza_giu_2": (459, 259, 329), "io_destrezza_su_1": (461, 259, 834), "io_destrezza_su_2": (456, 544, 328), "io_difesa_giu_1": (468, 506, 498),
    "io_difesa_giu_2": (509, 215, 287), "io_difesa_speciale_giu_1": (489, 258, 833), "io_difesa_speciale_giu_2": (509, 175, 287), "io_difesa_speciale_su_1": (456, 205, 834),
    "io_difesa_speciale_su_2": (487, 258, 665), "io_difesa_su_1": (456, 252, 496), "io_difesa_su_2": (457, 549, 328), "io_difesa_su_3": (481, 548, 159), "io_forza_giu_1": (501, 506, 327),
    "io_forza_su_1": (456, 499, 328), "io_forza_su_2": (471, 258, 326), "io_forza_su_3": (513, 551, 327), "io_precisione_dadi_2": (502, 502, 833), "io_precisione_su_1": (468, 546, 161),
    "io_speciale_giu_2": (457, 259, 329), "io_speciale_su_1": (458, 251, 159), "io_speciale_su_2": (465, 258, 158), "io_speciale_su_3": (469, 549, 495), "lui_attributi_giu_2": (466, 252, 329),
    "lui_danno_1_dadi": (492, 252, 664), "lui_danno_2_dadi": (480, 252, 831), "lui_destrezza_giu_1": (460, 254, 664), "lui_destrezza_giu_2": (472, 253, 665), "lui_difesa_giu_1": (456, 544, 664),
    "lui_difesa_giu_2": (467, 551, 329), "lui_difesa_speciale_giu_1": (456, 544, 496), "lui_difesa_speciale_giu_2": (457, 549, 496), "lui_difesa_su_1": (487, 214, 161),
    "lui_difese_giu_2": (488, 257, 664), "lui_forza_giu_1": (461, 258, 160), "lui_forza_giu_2": (458, 544, 833), "lui_forza_su_1": (534, 510, 790), "lui_forza_su_2": (482, 209, 161),
    "lui_precisione_giu_1": (456, 250, 834), "lui_precisione_giu_5": (474, 212, 329), "lui_speciale_giu_1": (466, 252, 496), "lui_speciale_giu_2": (476, 546, 159),
    "lui_speciale_su_1": (464, 545, 159), "lui_volonta_giu_3": (525, 215, 833), "meteo_bufera": (494, 502, 498), "meteo_neve": (494, 208, 161), "meteo_pioggia": (462, 502, 832),
    "meteo_sabbia": (531, 211, 665), "meteo_sole": (490, 500, 495), "mossa_drago": (486, 176, 623), "mossa_elettro": (475, 470, 624), "mossa_erba": (481, 182, 455), "mossa_fuoco": (461, 179, 286),
    "mossa_psico": (523, 180, 286), "nega_abilita": (538, 502, 831), "opportunita_1": (456, 208, 496), "opportunita_2": (458, 174, 664), "opportunita_3": (456, 501, 664),
    "opportunita_4": (483, 217, 161), "opportunita_5": (462, 507, 496), "opportunita_piu_2": (460, 212, 494), "peso_meta": (459, 213, 160), "potenza_0": (461, 219, 286),
    "reazione_no": (523, 180, 328), "schivata_no": (514, 544, 161), "se_stesso": (456, 250, 791), "singolo": (456, 252, 454), "stato_bruciatura1_1": (489, 258, 160),
    "stato_bruciatura1_2": (520, 505, 289), "stato_bruciatura1_3": (462, 253, 496), "stato_bruciatura1_si": (489, 551, 160), "stato_bruciatura2_1": (492, 257, 497),
    "stato_bruciatura2_2": (531, 505, 497), "stato_bruciatura2_3": (464, 255, 161), "stato_bruciatura2_si": (542, 257, 832), "stato_bruciatura3_1": (490, 253, 663),
    "stato_bruciatura3_2": (490, 256, 329), "stato_bruciatura3_3": (490, 253, 495), "stato_bruciatura3_5": (491, 552, 330), "stato_bruciatura3_si": (491, 549, 831),
    "stato_bruciatura_mai": (460, 502, 497), "stato_confusione_1": (471, 550, 830), "stato_confusione_2": (517, 255, 663), "stato_confusione_3": (457, 256, 495),
    "stato_confusione_si": (464, 504, 159), "stato_congelamento_1": (493, 555, 664), "stato_congelamento_2": (520, 505, 330), "stato_congelamento_3": (494, 255, 329),
    "stato_infatuazione_si": (503, 256, 832), "stato_inibizione_si": (510, 254, 497), "stato_intossicazione_1": (538, 544, 328), "stato_intossicazione_5": (539, 259, 329),
    "stato_intossicazione_si": (539, 549, 832), "stato_paralisi_1": (477, 551, 159), "stato_paralisi_2": (477, 261, 832), "stato_paralisi_3": (463, 552, 328), "stato_paralisi_si": (476, 254, 496),
    "stato_qualsiasi_3": (508, 544, 498), "stato_qualsiasi_mai": (486, 175, 665), "stato_qualsiasi_si": (527, 550, 497), "stato_sonno_1": (468, 252, 834), "stato_sonno_2": (538, 255, 496),
    "stato_sonno_mai": (475, 511, 666), "stato_sonno_si": (469, 260, 161), "stato_tentennamento_1": (510, 544, 664), "stato_tentennamento_2": (465, 256, 834), "stato_tentennamento_3": (458, 251, 496),
    "stato_tentennamento_si": (498, 208, 497), "stato_veleno_1": (538, 544, 160), "stato_veleno_2": (470, 254, 495), "stato_veleno_3": (538, 252, 664), "stato_veleno_4": (539, 549, 496),
    "stato_veleno_si": (538, 501, 328), "tardiva_no": (523, 220, 328), "un_alleato": (458, 252, 118), "uno_o_altro": (543, 257, 793),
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
