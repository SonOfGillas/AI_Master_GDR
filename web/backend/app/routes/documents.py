from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from .. import pdf, storage
from ..deps import campaign_or_404
from ..models import DocOut, DocUpdate

router = APIRouter(prefix="/api/campaigns/{campaign_id}/docs", tags=["documenti"])

MAX_PDF_BYTES = 40 * 1024 * 1024


@router.post("", response_model=DocOut, status_code=201)
async def upload_doc(
    campaign_id: str,
    file: UploadFile = File(...),
    category: str = Form("other"),
):
    campaign_or_404(campaign_id)
    data = await file.read()
    if len(data) > MAX_PDF_BYTES:
        raise HTTPException(status_code=413, detail="PDF troppo grande (max 40 MB)")
    try:
        text = pdf.extract_text(data)
    except pdf.PdfError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return storage.add_doc(
        campaign_id, file.filename or "documento.pdf", category, data, text
    )


@router.patch("/{doc_id}", response_model=DocOut)
async def update_doc(campaign_id: str, doc_id: str, payload: DocUpdate):
    campaign_or_404(campaign_id)
    if storage.get_doc(campaign_id, doc_id) is None:
        raise HTTPException(status_code=404, detail="Documento non trovato")
    return storage.update_doc(campaign_id, doc_id, payload.model_dump(exclude_unset=True))


@router.delete("/{doc_id}", status_code=204)
async def delete_doc(campaign_id: str, doc_id: str):
    campaign_or_404(campaign_id)
    if storage.get_doc(campaign_id, doc_id) is None:
        raise HTTPException(status_code=404, detail="Documento non trovato")
    storage.delete_doc(campaign_id, doc_id)
