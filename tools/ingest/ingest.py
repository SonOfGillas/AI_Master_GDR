#!/usr/bin/env python3
"""Loads rulebooks and scenarios into a game (plan 8.3, 16.1, 16.7).

  python ingest.py toc      <pdf>
  python ingest.py rules    <pdf> --campaign ID --title "Core Rulebook" --lang en [--pages A-B]
  python ingest.py scenario <pdf> --campaign ID --title "Genius Loci" --pages 36-57 --lang en [--prepare]
  python ingest.py images   <pdf> --campaign ID --kind player [--scenario ID] [--pages A-B]
  python ingest.py pregens  <pdf> --campaign ID --pages 2-11 [--scenario ID] [--propose-template]
  python ingest.py sheet    <pdf> --campaign ID [--scenario ID]
  python ingest.py digest   --campaign ID
  python ingest.py status   --campaign ID

The text never goes into the repository: a readable .txt copy of what the model sees is written
next to the PDF (or in ~/gdr-materiale/testi/ if the PDF sits inside the repository).
"""

from __future__ import annotations

import argparse
import os
import re
import sys
import time
from pathlib import Path

import pymupdf

import base64

from client import REPO, ApiError, Client, admin_key
from pdfimages import extract_images
from pdftext import (
    SEP,
    chunk,
    estimate_tokens,
    extract,
    file_sha256,
    parse_exclude,
    parse_pages,
    render_txt,
    sha256_hex,
    toc_entries,
)

BATCH = 10  # plan 8.3: small batches (server limit)


def progress_bar(label: str, total: int):
    start = time.time()

    def tick(done: int):
        if sys.stderr.isatty() or done in (total,) or done % 25 == 0:
            print(f"\r{label}: {done}/{total} ({time.time() - start:.0f} s)", end="", file=sys.stderr, flush=True)
        if done >= total:
            print(file=sys.stderr)

    return tick


def txt_path(pdf: Path, suffix: str) -> Path:
    pdf = pdf.resolve()
    folder = pdf.parent
    if REPO in pdf.parents:  # never write game text inside the public repository
        folder = Path.home() / "gdr-materiale" / "testi"
        folder.mkdir(parents=True, exist_ok=True)
    return folder / f"{pdf.stem}{suffix}.txt"


def cmd_toc(args):
    doc = pymupdf.open(args.pdf)
    toc = doc.get_toc()
    if not toc:
        print("Il PDF non ha un indice: indica le pagine a mano con --pages.")
        return
    top = sorted([e for e in toc if e[0] == 1], key=lambda e: e[2])
    print(f"{len(doc)} pagine, {len(toc)} voci di indice. Capitoli di primo livello:\n")
    print(f"{'pagine':>11}  {'token~':>7}  titolo")
    for i, (_, title, start) in enumerate(top):
        end = (top[i + 1][2] - 1) if i + 1 < len(top) else len(doc)
        end = max(start, end)
        chars = sum(len(doc[p - 1].get_text()) for p in range(start, end + 1))
        print(f"{start:>5}-{end:<5}  {estimate_tokens('x' * chars, args.lang):>7}  {title.strip()}")
    print("\nPer uno scenario: python ingest.py scenario <pdf> --campaign ID --title \"…\" --pages A-B --lang en")


def parse_parts(args) -> list[tuple[str, str, str | None, str | None]]:
    """(label, pdf, pages, exclude) for every part. One PDF, or several --part for a campaign
    spread over many books: --part "II=BOOK_II.pdf:9-232" or "II=BOOK_II.pdf:9-232:47-50"."""
    if args.pdf and args.part:
        raise SystemExit("Indica un PDF oppure delle --part, non entrambi.")
    if args.pdf:
        return [("", args.pdf, args.pages, args.exclude_pages)]
    parts = []
    for spec in args.part or []:
        label, sep, rest = spec.partition("=")
        if not sep:
            raise SystemExit(f"--part {spec!r}: serve la forma ETICHETTA=file.pdf:A-B[:escluse]")
        m = re.fullmatch(r"(.+?\.pdf)(?::([\d-]+))?(?::([\d,-]+))?", rest, re.IGNORECASE)
        if not m:
            raise SystemExit(f"--part {spec!r}: serve la forma ETICHETTA=file.pdf:A-B[:escluse]")
        parts.append((label.strip(), os.path.expanduser(m.group(1)), m.group(2), m.group(3)))
    if not parts:
        raise SystemExit("Indica il PDF (o le --part).")
    return parts


def extract_part(args, label: str, pdf: str, pages: str | None, exclude_spec: str | None, *, scenario: bool):
    doc = pymupdf.open(pdf)
    first, last = parse_pages(pages, len(doc))
    toc = toc_entries(pdf, first, last, max_level=args.toc_levels, inside_only=scenario)
    exclude = parse_exclude(exclude_spec, len(doc))
    tick = progress_bar(f"Estrazione {label or Path(pdf).name}", last - first + 1)
    paras = extract(pdf, first, last, toc=toc, tables=not args.no_tables, exclude=exclude, progress=lambda p: tick(p - first + 1))
    if scenario:
        # A heading shared by every section is the scenario's own title: drop it, so that chapters
        # are the scenario's top-level sections.
        firsts = {p.heading_path.split(SEP, 1)[0] for p in paras}
        if len(firsts) == 1 and all(SEP in p.heading_path for p in paras):
            for p in paras:
                p.heading_path = p.heading_path.split(SEP, 1)[1]
    if label:
        # Page numbers restart in every book: the book label goes in front of the chapter.
        for p in paras:
            p.heading_path = f"{label} · {p.heading_path}" if p.heading_path else label
    return doc, first, last, exclude, paras


def build_chunks(args, *, scenario: bool):
    parts = parse_parts(args) if scenario else [("", args.pdf, args.pages, args.exclude_pages)]
    paras, info = [], []
    for label, pdf, pages, exclude_spec in parts:
        doc, first, last, exclude, part_paras = extract_part(args, label, pdf, pages, exclude_spec, scenario=scenario)
        paras += part_paras
        info.append({"label": label, "pdf": pdf, "doc": doc, "first": first, "last": last, "exclude": exclude})
    chunks = chunk(paras, args.lang, target_tokens=args.chunk_tokens, overlap_tokens=0 if scenario else args.overlap_tokens)
    if len(parts) == 1:
        out = txt_path(Path(parts[0][1]), f".p{info[0]['first']}-{info[0]['last']}")
        heading = f"{args.title} (pp. {info[0]['first']}–{info[0]['last']})"
    else:
        out = txt_path(Path(parts[0][1]), "." + re.sub(r"[^a-z0-9]+", "_", args.title.lower()).strip("_"))
        heading = f"{args.title} ({', '.join(p[0] for p in parts)})"
    out.write_text(render_txt(chunks, heading), encoding="utf-8")
    tokens = sum(estimate_tokens(c.text, args.lang) for c in chunks)
    headings = len({c.heading_path for c in chunks})
    print(f"{len(chunks)} frammenti, {headings} titoli, ~{tokens} token. Copia leggibile: {out}")
    if scenario:
        chapters: list[tuple[str, int, int]] = []  # same rule as the server: first heading segment, consecutive runs
        for c in chunks:
            name = c.heading_path.split(SEP)[0] or args.title
            t = estimate_tokens(c.text, args.lang)
            if chapters and chapters[-1][0] == name:
                chapters[-1] = (name, chapters[-1][1] + 1, chapters[-1][2] + t)
            else:
                chapters.append((name, 1, t))
        if tokens > 20_000:
            print(f"Capitoli ({len(chapters)}):")
            for name, n, t in chapters:
                print(f"  ~{t:6d} token  {n:4d} sezioni  {name[:90]}")
    args.parts_info = info
    return info, chunks, tokens


def upload(client: Client, path: str, items: list[dict], body_for, label: str):
    tick = progress_bar(label, len(items))
    warned = False
    for i in range(0, len(items), BATCH):
        res = client.call("POST", path, body_for(items[i : i + BATCH]))
        if res.get("embed_error") and not warned:
            print(f"\nAttenzione: embedding non riuscito ({res['embed_error']}); verrà ritentato dal server.", file=sys.stderr)
            warned = True
        tick(min(i + BATCH, len(items)))
    return res if items else None


def cmd_rules(args):
    info, chunks, tokens = build_chunks(args, scenario=False)
    doc, first, last, args.excluded = info[0]["doc"], info[0]["first"], info[0]["last"], info[0]["exclude"]
    if args.dry_run:
        return
    client = Client(args.api, admin_key())
    sha = file_sha256(args.pdf)
    if (first, last) != (1, len(doc)) or args.excluded:
        # The same PDF loaded with other pages is another document.
        sha = sha256_hex(f"{sha}|{first}-{last}|-{args.exclude_pages or ''}")
    res = client.call(
        "POST", f"/admin/campaigns/{args.campaign}/documents",
        {"kind": args.kind, "title": args.title, "source_name": Path(args.pdf).name, "pages": last - first + 1 - len(args.excluded),
         "sha256": sha, "lang": args.lang},
    )
    doc_id = res["document"]["id"]
    print(("Documento già presente: riprendo" if res["existing"] else "Documento creato") + f" ({doc_id}).")
    have = set(client.call("GET", f"/admin/campaigns/{args.campaign}/documents/{doc_id}/chunk-hashes")["hashes"])
    missing = [c for c in chunks if sha256_hex(f"{doc_id}\n{c.heading_path}\n{c.text}") not in have]
    print(f"Da caricare: {len(missing)} frammenti su {len(chunks)}.")
    upload(
        client, f"/admin/campaigns/{args.campaign}/rules/chunks", [c.as_json() for c in missing],
        lambda batch: {"doc_id": doc_id, "chunks": batch}, "Caricamento",
    )
    print("Fatto. Per il riassunto delle regole: python ingest.py digest --campaign", args.campaign)


def cmd_scenario(args):
    if args.pdf and not args.pages:
        raise SystemExit("Per uno scenario --pages è obbligatorio (vedi il comando toc).")
    info, chunks, tokens = build_chunks(args, scenario=True)
    mode = "intero nel prompt" if tokens <= 20_000 else "campagna lunga: indice, schede e capitolo in corso"
    print(f"Modalità prevista: {mode} (16.7).")
    if args.dry_run:
        return
    client = Client(args.api, admin_key())
    docs = []
    for part in info:
        docs.append(client.call(
            "POST", f"/admin/campaigns/{args.campaign}/documents",
            {"kind": "scenario", "title": (args.book_title or Path(part["pdf"]).stem) + (f" {part['label']}" if part["label"] else ""),
             "source_name": Path(part["pdf"]).name, "pages": len(part["doc"]), "sha256": file_sha256(part["pdf"]), "lang": args.lang},
        )["document"])
    single = len(info) == 1
    shas = [sha256_hex(f"{c.heading_path}\n{c.text}") for c in chunks]
    content = sha256_hex("\n".join(f"{c.ord}\t{s}" for c, s in zip(chunks, shas)))
    res = client.call(
        "POST", f"/admin/campaigns/{args.campaign}/scenarios",
        {"title": args.title, "doc_id": docs[0]["id"],
         "page_from": info[0]["first"] if single else None, "page_to": info[0]["last"] if single else None,
         "lang": args.lang, "content_sha256": content, "expected_sections": len(chunks),
         **({"rules_edition": args.rules_edition} if args.rules_edition else {})},
    )
    sid, version = res["scenario"]["id"], res["version"]
    print(f"Scenario {sid}, versione {version}" + (" (già presente)" if res["existing"] else "") + ".")
    if not res["complete"]:
        have = set(client.call("GET", f"/admin/campaigns/{args.campaign}/scenarios/{sid}/versions/{version}/ords")["ords"])
        missing = [c.as_json() for c in chunks if c.ord not in have]
        print(f"Da caricare: {len(missing)} sezioni su {len(chunks)}.")
        last_res = upload(
            client, f"/admin/campaigns/{args.campaign}/scenarios/{sid}/sections", missing,
            lambda batch: {"version": version, "sections": batch}, "Caricamento",
        )
        if last_res and not last_res.get("complete"):
            raise SystemExit("Caricamento incompleto: rilancia lo stesso comando per riprendere.")
    if args.prepare:
        job = client.call("POST", f"/admin/campaigns/{args.campaign}/scenarios/{sid}/prepare")
        print(f"Preparazione avviata (job {job['job_id']}): estratto per il narratore"
              + (" e indice/schede per capitolo." if tokens > 20_000 else "."))


def cmd_images(args):
    """16.8: crops handouts and maps, uploads them as not showable until the admin approves them."""
    pdf = Path(args.pdf)
    with pymupdf.open(pdf) as doc:
        count = len(doc)
    first, last = parse_pages(args.pages, count)
    pages = list(range(first, last + 1))
    exclude = parse_exclude(args.exclude_pages, count)
    t0 = time.time()
    # Book illustrations sit in the body text: only handouts and maps take the text around them.
    crops = extract_images(str(pdf), pages=pages, exclude=exclude, dpi=args.dpi, min_px=args.min_px,
                           absorb_text=args.kind != "illustration")
    labelled = sum(1 for c in crops if c.label)
    size = sum(len(c.data) for c in crops)
    print(f"{len(crops)} immagini ({labelled} con etichetta), {size / 1e6:.1f} MB, in {time.time() - t0:.0f} s.")
    if args.dry_run:
        folder = Path(args.save_dir).expanduser() if args.save_dir else Path.home() / "gdr-materiale" / "immagini" / pdf.stem
        if REPO in folder.resolve().parents or folder.resolve() == REPO:
            raise SystemExit("Le immagini non vanno nel repository: scegli una cartella fuori.")
        folder.mkdir(parents=True, exist_ok=True)
        for c in crops:
            name = f"p{c.page:03d}_{c.ord}{'_' + re.sub(r'[^A-Za-z0-9]+', '_', c.label) if c.label else ''}.jpg"
            (folder / name).write_bytes(c.data)
        print(f"Prova: ritagli salvati in {folder}, nulla caricato.")
        return
    client = Client(args.api, admin_key())
    tick = progress_bar("Caricamento", len(crops))
    new = 0
    for i, c in enumerate(crops, 1):
        category = args.category if args.category != "auto" else ("map" if c.map_title else "handout")
        refs = [{"part": book, "page": printed + args.printed_offset} for book, printed in c.refs]
        scenario = args.scenario
        if args.scenario_by_label:
            pairs = dict(x.split("=", 1) for x in args.scenario_by_label.split(","))
            scenario = next((sid for word, sid in pairs.items() if c.label and re.search(rf"\b{re.escape(word)}\b", c.label, re.I)), None)
        res = client.call("POST", f"/admin/campaigns/{args.campaign}/images", {
            "source_name": pdf.name, "page": c.page, "ord": c.ord, "kind": args.kind, "label": c.label,
            "category": category, "place": c.map_title, "refs": refs,
            "caption": c.caption or None, "scenario_id": scenario, "mime": "image/jpeg",
            "width": c.width, "height": c.height, "data_base64": base64.b64encode(c.data).decode("ascii"),
        })
        new += 0 if res["existing"] else 1
        tick(i)
    print(f"Caricate {new} immagini nuove ({len(crops) - new} già presenti). Nessuna è mostrabile finché non la approvi "
          f"nella pagina «Manuali e scenari» › Immagini.")


_VERTICAL = re.compile(r"(?:^.{1,2}\n){4,}", re.M)


def sheet_page_text(page: pymupdf.Page) -> str:
    """Text of a character sheet page. Vertical decorations (one letter per line) are dropped."""
    text = page.get_text("text")
    text = _VERTICAL.sub("", text)
    return re.sub(r"[ \t]+\n", "\n", text).strip()


def sheet_form_fields(page: pymupdf.Page) -> dict[str, str]:
    """Filled PDF form fields: exact values, they win over the LLM on the server (7.2)."""
    out = {}
    for w in page.widgets() or []:
        value = w.field_value
        if w.field_name and value not in (None, "", "Off"):
            out[w.field_name] = str(value)
    return out


def import_sheet(client: Client, args, pdf: Path, text: str, forms: dict[str, str], where: str, origin: str) -> None:
    res = client.call("POST", f"/admin/campaigns/{args.campaign}/characters", {
        "source_text": text, "form_fields": forms, "scenario_id": args.scenario,
        "source_name": f"{pdf.name} {where}", "origin": origin,
    })
    ch = res["character"]
    detail = client.call("GET", f"/admin/campaigns/{args.campaign}/characters/{ch['id']}")
    issues = detail["sheet"]["report"]["issues"] if detail["sheet"]["report"] else []
    state = "già presente" if res["existing"] else (f"{len(issues)} campi da controllare" if issues else "nessun problema")
    print(f"{where}: {ch['name']} ({ch.get('concept') or '-'}) — {state}")


def cmd_pregens(args):
    """16.2: pre-generated characters, one per page. Every sheet goes to the admin's two-column check."""
    pdf = Path(args.pdf)
    client = Client(args.api, admin_key())
    with pymupdf.open(pdf) as doc:
        first, last = parse_pages(args.pages, len(doc))
        pages = [(n, sheet_page_text(doc[n - 1]), sheet_form_fields(doc[n - 1])) for n in range(first, last + 1)]
    pages = [p for p in pages if len(p[1]) >= 200 or p[2]]
    if not pages:
        raise SystemExit("Nessuna scheda nelle pagine indicate.")
    if args.propose_template:
        draft = client.call("POST", f"/admin/campaigns/{args.campaign}/sheet-template/propose", {"source_text": pages[0][1]})["draft"]
        print("Bozza del modello di scheda salvata: correggila e salvala in «Manuali e scenari» › Personaggi."
              + (f"\nProblemi da sistemare: {draft['error']}" if draft["error"] else ""))
        return
    print(f"{len(pages)} schede. Una chiamata LLM ciascuna (temperatura 0).")
    for n, text, forms in pages:
        import_sheet(client, args, pdf, text, forms, f"p. {n}", "pregen")
    print("Verifica le schede in «Manuali e scenari» › Personaggi: testo a sinistra, campi a destra.")


def cmd_sheet(args):
    """7.2: one character sheet, all pages of the PDF together."""
    pdf = Path(args.pdf)
    client = Client(args.api, admin_key())
    with pymupdf.open(pdf) as doc:
        text = "\n\n".join(sheet_page_text(p) for p in doc)
        forms = {k: v for p in doc for k, v in sheet_form_fields(p).items()}
    import_sheet(client, args, pdf, text, forms, "scheda", "custom")


def cmd_digest(args):
    client = Client(args.api, admin_key())
    job = client.call("POST", f"/admin/campaigns/{args.campaign}/digest")
    print(f"Riassunto delle regole avviato (job {job['job_id']}). Controlla con: python ingest.py status --campaign {args.campaign}")


def cmd_status(args):
    client = Client(args.api, admin_key())
    c = args.campaign
    for d in client.call("GET", f"/admin/campaigns/{c}/documents")["documents"]:
        print(f"documento {d['id']}  {d['kind']:8} {d['lang']}  frammenti {d['chunks']} (embedding {d['embedded']})  ~{d['tokens']} token  {d['title']}")
    for s in client.call("GET", f"/admin/campaigns/{c}/scenarios")["scenarios"]:
        print(f"scenario  {s['id']}  pp. {s['page_from']}-{s['page_to']}  {s['mode']:10} ~{s['full_tokens']} token  "
              f"{'giocabile' if s['playable'] else 'da approvare'}  {s['title']}")
    for j in client.call("GET", f"/admin/campaigns/{c}/jobs")["jobs"][:10]:
        err = f"  errore: {j['last_error'][:120]}" if j.get("last_error") else ""
        print(f"job {j['id']:>3}  {j['kind']:17} {j['status']:7} tentativi {j['attempts']}{err}")
    for u in client.call("GET", f"/admin/campaigns/{c}/usage")["usage"]:
        print(f"uso LLM  {u['role']:17} chiamate {u['calls']}  in {u['prompt_tokens']}  out {u['completion_tokens']}  ${u['cost_usd']}")


def main(argv=None):
    p = argparse.ArgumentParser(description="Carica manuali e scenari in un gioco di AI Master GDR.")
    p.add_argument("--api", default="http://localhost:8787", help="URL dell'API (default: locale)")
    sub = p.add_subparsers(dest="cmd", required=True)

    t = sub.add_parser("toc", help="mostra i capitoli del PDF, per scegliere le pagine degli scenari")
    t.add_argument("pdf")
    t.add_argument("--lang", default="en", choices=["it", "en"])
    t.set_defaults(fn=cmd_toc)

    for name, fn, help_ in [("rules", cmd_rules, "carica un manuale di regole"), ("scenario", cmd_scenario, "carica uno scenario")]:
        s = sub.add_parser(name, help=help_)
        s.add_argument("pdf", nargs="?" if name == "scenario" else None)
        s.add_argument("--campaign", required=True)
        s.add_argument("--title", required=True)
        s.add_argument("--lang", required=True, choices=["it", "en"])
        s.add_argument("--pages", help="pagine del PDF, per esempio 36-57")
        s.add_argument("--exclude-pages", help="pagine da saltare, per esempio 1-9,344-383 (indice, scenari dentro il manuale)")
        s.add_argument("--no-tables", action="store_true", help="non cercare tabelle (più veloce)")
        s.add_argument("--chunk-tokens", type=int, default=500)
        s.add_argument("--overlap-tokens", type=int, default=60)
        s.add_argument("--toc-levels", type=int, default=1 if name == "rules" else 2,
                       help="livelli dell'indice del PDF usati come titoli (gli altri vengono dalla grandezza dei caratteri)")
        s.add_argument("--dry-run", action="store_true", help="estrai e scrivi il .txt, senza caricare")
        if name == "rules":
            s.add_argument("--kind", default="rules", choices=["rules", "other"],
                           help="other: materiale di supporto ricercabile (supplementi, note di conversione), escluso dal digest")
        if name == "scenario":
            s.add_argument("--book-title", help="titolo del libro che contiene lo scenario")
            s.add_argument("--rules-edition", help='edizione per cui è scritto, se diversa dal manuale: "CoC 5.5" (16.9)')
            s.add_argument("--part", action="append",
                           help='campagna su più PDF, in ordine: --part "II=BOOK_II.pdf:9-232" (ripetibile)')
            s.add_argument("--prepare", action="store_true", help="avvia subito la preparazione (chiamate LLM)")
        s.set_defaults(fn=fn)

    im = sub.add_parser("images", help="ritaglia handout e mappe da un PDF e li carica, da approvare (16.8)")
    im.add_argument("pdf")
    im.add_argument("--campaign", required=True)
    im.add_argument("--kind", required=True, choices=["player", "keeper", "illustration"],
                    help="player: handout e mappe per i giocatori; keeper: solo per il Master; illustration: immagini dei libri")
    im.add_argument("--scenario", help="ID dello scenario: le etichette citate nel testo collegano l'immagine al capitolo")
    im.add_argument("--scenario-by-label", help="un PDF di handout per più scenari: parola dell'etichetta=ID dello "
                    "scenario, per esempio «Darkness=ID1,Genius=ID2»; le immagini senza etichetta restano senza scenario")
    im.add_argument("--pages", help="pagine del PDF, per esempio 9-196")
    im.add_argument("--exclude-pages", help="pagine da saltare, per esempio 1-3 (copertine)")
    im.add_argument("--category", default="auto", choices=["auto", "handout", "map", "prop"],
                    help="come si usa al tavolo; auto: mappa se la pagina ha un titolo «… Map», altrimenti handout")
    im.add_argument("--printed-offset", type=int, default=0,
                    help="pagina del PDF meno pagina stampata nei libri dello scenario (Orient Express: 2), "
                         "per tradurre i rimandi «BOOK II, PAGE 12»")
    im.add_argument("--dpi", type=int, default=150)
    im.add_argument("--min-px", type=int, default=150, help="lato minimo, in pixel, di un'immagine da tenere")
    im.add_argument("--dry-run", action="store_true", help="salva i ritagli in una cartella, senza caricare")
    im.add_argument("--save-dir", help="cartella per --dry-run (default ~/gdr-materiale/immagini/<pdf>)")
    im.set_defaults(fn=cmd_images)

    pg = sub.add_parser("pregens", help="importa i personaggi pregenerati, uno per pagina (16.2)")
    pg.add_argument("pdf")
    pg.add_argument("--campaign", required=True)
    pg.add_argument("--pages", help="pagine del PDF con le schede, per esempio 2-11")
    pg.add_argument("--scenario", help="ID dello scenario, se i personaggi valgono solo per quello")
    pg.add_argument("--propose-template", action="store_true",
                    help="non importa: chiede all'LLM una bozza del modello di scheda dalla prima pagina")
    pg.set_defaults(fn=cmd_pregens)

    sh = sub.add_parser("sheet", help="importa una scheda personaggio (tutte le pagine del PDF)")
    sh.add_argument("pdf")
    sh.add_argument("--campaign", required=True)
    sh.add_argument("--scenario")
    sh.set_defaults(fn=cmd_sheet)

    for name, fn in [("digest", cmd_digest), ("status", cmd_status)]:
        s = sub.add_parser(name)
        s.add_argument("--campaign", required=True)
        s.set_defaults(fn=fn)

    args = p.parse_args(argv)
    try:
        args.fn(args)
    except ApiError as e:
        raise SystemExit(f"Errore dell'API: {e}") from None


if __name__ == "__main__":
    main()
