import pymupdf


class PdfError(Exception):
    pass


def extract_text(data: bytes) -> str:
    if not data.startswith(b"%PDF"):
        raise PdfError("Il file non sembra un PDF valido")
    try:
        document = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:
        raise PdfError(f"Impossibile leggere il PDF: {exc}") from exc

    pages = []
    try:
        for number, page in enumerate(document, start=1):
            text = page.get_text("text").strip()
            if text:
                pages.append(f"[Pagina {number}]\n{text}")
    finally:
        document.close()

    if not pages:
        raise PdfError(
            "Nessun testo estratto: il PDF potrebbe essere scannerizzato (serve OCR)"
        )
    return "\n\n".join(pages)
