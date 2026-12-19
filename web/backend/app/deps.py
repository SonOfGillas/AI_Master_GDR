from fastapi import HTTPException

from . import storage


def campaign_or_404(campaign_id: str) -> dict:
    storage.check_id(campaign_id)
    data = storage.get_campaign(campaign_id)
    if data is None:
        raise HTTPException(status_code=404, detail="Campagna non trovata")
    return data


def extension_or_404(campaign_id: str, extension_id: str) -> dict:
    for item in storage.list_extensions(campaign_id):
        if item.get("id") == extension_id:
            return item
    raise HTTPException(status_code=404, detail="Estensione non trovata")
