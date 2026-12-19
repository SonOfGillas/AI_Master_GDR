import re
import shutil
from pathlib import Path

from .config import settings
from .models import utcnow

SAFE_ID = re.compile(r"^[A-Za-z0-9_-]+$")
CATEGORIES = {"rules", "scenario", "characters", "other"}


class NotFoundError(Exception):
    pass


class InvalidIdError(Exception):
    pass


def check_id(value: str) -> str:
    if not SAFE_ID.match(value):
        raise InvalidIdError("Identificativo non valido")
    return value


def _read_json(path: Path, default):
    if not path.exists():
        return default
    import json

    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, data) -> None:
    import json
    import os

    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def campaigns_root() -> Path:
    path = settings.data_path / "campaigns"
    path.mkdir(parents=True, exist_ok=True)
    return path


def campaign_dir(campaign_id: str) -> Path:
    return campaigns_root() / check_id(campaign_id)


def docs_dir(campaign_id: str) -> Path:
    return campaign_dir(campaign_id) / "docs"


def chats_dir(campaign_id: str) -> Path:
    return campaign_dir(campaign_id) / "chats"


def campaign_file(campaign_id: str) -> Path:
    return campaign_dir(campaign_id) / "campaign.json"


def log_file(campaign_id: str) -> Path:
    return campaign_dir(campaign_id) / "story_log.md"


def extensions_file(campaign_id: str) -> Path:
    return campaign_dir(campaign_id) / "extensions.json"


def chat_file(campaign_id: str, chat_id: str) -> Path:
    return chats_dir(campaign_id) / f"{check_id(chat_id)}.json"


def doc_meta_file(campaign_id: str, doc_id: str) -> Path:
    return docs_dir(campaign_id) / f"{check_id(doc_id)}.meta.json"


def _summary(data: dict) -> dict:
    return {
        **data,
        "chat_count": len(list(chats_dir(data["id"]).glob("*.json"))),
        "doc_count": len(list(docs_dir(data["id"]).glob("*.meta.json"))),
        "extension_count": len(_read_json(extensions_file(data["id"]), [])),
    }


def list_campaigns() -> list[dict]:
    items = []
    for path in campaigns_root().glob("*/campaign.json"):
        items.append(_summary(_read_json(path, {})))
    return sorted(items, key=lambda x: x.get("updated_at", ""), reverse=True)


def get_campaign(campaign_id: str) -> dict | None:
    data = _read_json(campaign_file(campaign_id), None)
    return _summary(data) if data else None


def require_campaign(campaign_id: str) -> dict:
    data = get_campaign(campaign_id)
    if data is None:
        raise NotFoundError("Campagna non trovata")
    return data


def touch_campaign(campaign_id: str) -> None:
    path = campaign_file(campaign_id)
    data = _read_json(path, None)
    if data is not None:
        data["updated_at"] = utcnow()
        _write_json(path, data)


def create_campaign(name: str, description: str) -> dict:
    import uuid

    campaign_id = uuid.uuid4().hex[:12]
    now = utcnow()
    data = {
        "id": campaign_id,
        "name": name,
        "description": description,
        "model": None,
        "created_at": now,
        "updated_at": now,
    }
    _write_json(campaign_file(campaign_id), data)
    docs_dir(campaign_id).mkdir(parents=True, exist_ok=True)
    chats_dir(campaign_id).mkdir(parents=True, exist_ok=True)
    if not log_file(campaign_id).exists():
        log_file(campaign_id).write_text("# Story Log\n", encoding="utf-8")
    _write_json(extensions_file(campaign_id), [])
    return _summary(data)


def update_campaign(campaign_id: str, patch: dict) -> dict:
    path = campaign_file(campaign_id)
    data = _read_json(path, None)
    if data is None:
        raise NotFoundError("Campagna non trovata")
    for key in ("name", "description", "model"):
        if key in patch and patch[key] is not None:
            data[key] = patch[key]
    data["updated_at"] = utcnow()
    _write_json(path, data)
    return _summary(data)


def delete_campaign(campaign_id: str) -> None:
    path = campaign_dir(campaign_id)
    if not path.exists():
        raise NotFoundError("Campagna non trovata")
    shutil.rmtree(path)


def get_log(campaign_id: str) -> str:
    path = log_file(campaign_id)
    return path.read_text(encoding="utf-8") if path.exists() else ""


def save_log(campaign_id: str, content: str) -> None:
    import os

    path = log_file(campaign_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)
    touch_campaign(campaign_id)


def list_extensions(campaign_id: str) -> list[dict]:
    return _read_json(extensions_file(campaign_id), [])


def save_extensions(campaign_id: str, items: list[dict]) -> list[dict]:
    _write_json(extensions_file(campaign_id), items)
    touch_campaign(campaign_id)
    return items


def add_extensions(campaign_id: str, items: list[dict]) -> list[dict]:
    current = list_extensions(campaign_id)
    current.extend(items)
    return save_extensions(campaign_id, current)


def update_extension(campaign_id: str, extension_id: str, patch: dict) -> dict:
    items = list_extensions(campaign_id)
    for item in items:
        if item["id"] == check_id(extension_id):
            for key in ("name", "rule", "scope", "enabled"):
                if key in patch and patch[key] is not None:
                    item[key] = patch[key]
            save_extensions(campaign_id, items)
            return item
    raise NotFoundError("Estensione non trovata")


def delete_extension(campaign_id: str, extension_id: str) -> None:
    items = list_extensions(campaign_id)
    remaining = [i for i in items if i["id"] != check_id(extension_id)]
    if len(remaining) == len(items):
        raise NotFoundError("Estensione non trovata")
    save_extensions(campaign_id, remaining)


def list_docs(campaign_id: str) -> list[dict]:
    return sorted(
        (_read_json(p, {}) for p in docs_dir(campaign_id).glob("*.meta.json")),
        key=lambda x: x.get("created_at", ""),
    )


def add_doc(campaign_id: str, filename: str, category: str, pdf_bytes: bytes, text: str) -> dict:
    import uuid

    if category not in CATEGORIES:
        category = "other"
    doc_id = uuid.uuid4().hex[:12]
    safe_name = Path(filename).name[:180] or "documento.pdf"
    meta = {
        "id": doc_id,
        "filename": safe_name,
        "category": category,
        "active": True,
        "chars": len(text),
        "created_at": utcnow(),
    }
    base = docs_dir(campaign_id) / doc_id
    base.with_suffix(".pdf").write_bytes(pdf_bytes)
    base.with_suffix(".txt").write_text(text, encoding="utf-8")
    _write_json(doc_meta_file(campaign_id, doc_id), meta)
    touch_campaign(campaign_id)
    return meta


def get_doc(campaign_id: str, doc_id: str) -> dict | None:
    return _read_json(doc_meta_file(campaign_id, doc_id), None)


def get_doc_text(campaign_id: str, doc_id: str) -> str:
    path = docs_dir(campaign_id) / f"{check_id(doc_id)}.txt"
    return path.read_text(encoding="utf-8") if path.exists() else ""


def get_doc_pdf_path(campaign_id: str, doc_id: str) -> Path:
    return docs_dir(campaign_id) / f"{check_id(doc_id)}.pdf"


def update_doc(campaign_id: str, doc_id: str, patch: dict) -> dict:
    path = doc_meta_file(campaign_id, doc_id)
    meta = _read_json(path, None)
    if meta is None:
        raise NotFoundError("Documento non trovato")
    if "category" in patch and patch["category"] is not None:
        meta["category"] = patch["category"] if patch["category"] in CATEGORIES else "other"
    if "active" in patch and patch["active"] is not None:
        meta["active"] = bool(patch["active"])
    _write_json(path, meta)
    touch_campaign(campaign_id)
    return meta


def delete_doc(campaign_id: str, doc_id: str) -> None:
    meta = get_doc(campaign_id, doc_id)
    if meta is None:
        raise NotFoundError("Documento non trovato")
    for suffix in (".pdf", ".txt", ".meta.json"):
        (docs_dir(campaign_id) / f"{doc_id}{suffix}").unlink(missing_ok=True)
    touch_campaign(campaign_id)


def list_chats(campaign_id: str) -> list[dict]:
    items = []
    for path in chats_dir(campaign_id).glob("*.json"):
        data = _read_json(path, {})
        items.append(
            {
                "id": data.get("id", path.stem),
                "name": data.get("name", path.stem),
                "created_at": data.get("created_at", ""),
                "updated_at": data.get("updated_at", ""),
                "message_count": len(data.get("messages", [])),
            }
        )
    return sorted(items, key=lambda x: x.get("updated_at", ""), reverse=True)


def create_chat(campaign_id: str, name: str) -> dict:
    import uuid

    chat_id = uuid.uuid4().hex[:12]
    now = utcnow()
    data = {"id": chat_id, "name": name, "created_at": now, "updated_at": now, "messages": []}
    _write_json(chat_file(campaign_id, chat_id), data)
    touch_campaign(campaign_id)
    return data


def get_chat(campaign_id: str, chat_id: str) -> dict | None:
    return _read_json(chat_file(campaign_id, chat_id), None)


def require_chat(campaign_id: str, chat_id: str) -> dict:
    data = get_chat(campaign_id, chat_id)
    if data is None:
        raise NotFoundError("Chat non trovata")
    return data


def save_chat(campaign_id: str, chat: dict) -> None:
    chat["updated_at"] = utcnow()
    _write_json(chat_file(campaign_id, chat["id"]), chat)
    touch_campaign(campaign_id)


def delete_chat(campaign_id: str, chat_id: str) -> None:
    path = chat_file(campaign_id, chat_id)
    if not path.exists():
        raise NotFoundError("Chat non trovata")
    path.unlink()
    touch_campaign(campaign_id)
