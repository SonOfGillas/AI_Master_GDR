import uuid

from fastapi import APIRouter, HTTPException

from .. import storage
from ..deps import campaign_or_404, extension_or_404
from ..models import (
    CampaignCreate,
    CampaignOut,
    CampaignUpdate,
    DocOut,
    ExtensionCreate,
    ExtensionOut,
    ExtensionUpdate,
    StoryLogUpdate,
    utcnow,
)

router = APIRouter(prefix="/api/campaigns", tags=["campagne"])


@router.get("", response_model=list[CampaignOut])
async def list_campaigns():
    return storage.list_campaigns()


@router.post("", response_model=CampaignOut, status_code=201)
async def create_campaign(payload: CampaignCreate):
    return storage.create_campaign(payload.name.strip(), payload.description.strip())


@router.get("/{campaign_id}", response_model=CampaignOut)
async def get_campaign(campaign_id: str):
    return campaign_or_404(campaign_id)


@router.patch("/{campaign_id}", response_model=CampaignOut)
async def update_campaign(campaign_id: str, payload: CampaignUpdate):
    campaign_or_404(campaign_id)
    return storage.update_campaign(campaign_id, payload.model_dump(exclude_unset=True))


@router.delete("/{campaign_id}", status_code=204)
async def delete_campaign(campaign_id: str):
    campaign_or_404(campaign_id)
    storage.delete_campaign(campaign_id)


@router.get("/{campaign_id}/story-log")
async def get_story_log(campaign_id: str):
    campaign_or_404(campaign_id)
    return {"content": storage.get_log(campaign_id)}


@router.put("/{campaign_id}/story-log")
async def put_story_log(campaign_id: str, payload: StoryLogUpdate):
    campaign_or_404(campaign_id)
    storage.save_log(campaign_id, payload.content)
    return {"content": payload.content}


@router.get("/{campaign_id}/extensions", response_model=list[ExtensionOut])
async def list_extensions(campaign_id: str):
    campaign_or_404(campaign_id)
    return storage.list_extensions(campaign_id)


@router.post("/{campaign_id}/extensions", response_model=ExtensionOut, status_code=201)
async def create_extension(campaign_id: str, payload: ExtensionCreate):
    campaign_or_404(campaign_id)
    item = {
        "id": uuid.uuid4().hex[:12],
        "name": payload.name.strip(),
        "rule": payload.rule.strip(),
        "scope": payload.scope,
        "enabled": True,
        "source": "manuale",
        "created_at": utcnow(),
    }
    storage.add_extensions(campaign_id, [item])
    return item


@router.patch("/{campaign_id}/extensions/{extension_id}", response_model=ExtensionOut)
async def update_extension(campaign_id: str, extension_id: str, payload: ExtensionUpdate):
    campaign_or_404(campaign_id)
    extension_or_404(campaign_id, extension_id)
    return storage.update_extension(
        campaign_id, extension_id, payload.model_dump(exclude_unset=True)
    )


@router.delete("/{campaign_id}/extensions/{extension_id}", status_code=204)
async def delete_extension(campaign_id: str, extension_id: str):
    campaign_or_404(campaign_id)
    extension_or_404(campaign_id, extension_id)
    storage.delete_extension(campaign_id, extension_id)


@router.get("/{campaign_id}/docs", response_model=list[DocOut])
async def list_docs(campaign_id: str):
    campaign_or_404(campaign_id)
    return storage.list_docs(campaign_id)


@router.get("/{campaign_id}/docs/{doc_id}/file")
async def download_doc(campaign_id: str, doc_id: str):
    from fastapi.responses import FileResponse

    campaign_or_404(campaign_id)
    meta = storage.get_doc(campaign_id, doc_id)
    if meta is None:
        raise HTTPException(status_code=404, detail="Documento non trovato")
    return FileResponse(
        storage.get_doc_pdf_path(campaign_id, doc_id),
        filename=meta["filename"],
        media_type="application/pdf",
    )
