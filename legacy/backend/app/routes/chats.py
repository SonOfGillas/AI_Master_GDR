import uuid

from fastapi import APIRouter, HTTPException

from .. import llm, prompts, storage
from ..config import settings
from ..deps import campaign_or_404
from ..models import (
    ChatCreate,
    ChatOut,
    ChatSummary,
    ChatUpdate,
    MessageIn,
    MessageOut,
    SendResult,
    utcnow,
)

router = APIRouter(prefix="/api/campaigns/{campaign_id}/chats", tags=["chat"])

VALID_SCOPES = {"narrative", "oog", "all"}


@router.get("", response_model=list[ChatSummary])
async def list_chats(campaign_id: str):
    campaign_or_404(campaign_id)
    return storage.list_chats(campaign_id)


@router.post("", response_model=ChatOut, status_code=201)
async def create_chat(campaign_id: str, payload: ChatCreate):
    campaign_or_404(campaign_id)
    return storage.create_chat(campaign_id, payload.name.strip())


@router.get("/{chat_id}", response_model=ChatOut)
async def get_chat(campaign_id: str, chat_id: str):
    campaign_or_404(campaign_id)
    chat = storage.get_chat(campaign_id, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    return chat


@router.patch("/{chat_id}", response_model=ChatOut)
async def rename_chat(campaign_id: str, chat_id: str, payload: ChatUpdate):
    campaign_or_404(campaign_id)
    chat = storage.get_chat(campaign_id, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    chat["name"] = payload.name.strip()
    storage.save_chat(campaign_id, chat)
    return chat


@router.delete("/{chat_id}", status_code=204)
async def delete_chat(campaign_id: str, chat_id: str):
    campaign_or_404(campaign_id)
    if storage.get_chat(campaign_id, chat_id) is None:
        raise HTTPException(status_code=404, detail="Chat non trovata")
    storage.delete_chat(campaign_id, chat_id)


async def _run_tuning(
    campaign_id: str, message: str, existing: list[dict], model: str | None
) -> tuple[str, list[dict]]:
    try:
        raw = await llm.achat(
            prompts.build_tuning_prompt(message, existing),
            model=model,
            temperature=0.2,
            max_tokens=2048,
        )
        parsed = llm.parse_json_array(raw)
    except llm.LLMError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    seen = {(e.get("name", "").lower(), e.get("rule", "").lower()) for e in existing}
    created = []
    for item in parsed:
        name = str(item.get("name") or "").strip()[:160]
        rule = str(item.get("rule") or "").strip()[:4000]
        scope = str(item.get("scope") or "narrative").strip()
        if scope not in VALID_SCOPES:
            scope = "narrative"
        if not name or not rule or (name.lower(), rule.lower()) in seen:
            continue
        seen.add((name.lower(), rule.lower()))
        created.append(
            {
                "id": uuid.uuid4().hex[:12],
                "name": name,
                "rule": rule,
                "scope": scope,
                "enabled": True,
                "source": "tuning",
                "created_at": utcnow(),
            }
        )

    if created:
        extensions = storage.add_extensions(campaign_id, created)
        lines = "\n".join(
            f'- **{e["name"]}** ({prompts.SCOPE_LABELS[e["scope"]]}): {e["rule"]}'
            for e in created
        )
        reply = f"Ho registrato {len(created)} estensione/i:\n{lines}"
    else:
        extensions = existing
        reply = "Non ho trovato nuove istruzioni da registrare. Puoi ripetere la richiesta in modo più specifico."
    return reply, extensions


@router.post("/{chat_id}/messages", response_model=SendResult)
async def send_message(campaign_id: str, chat_id: str, payload: MessageIn):
    campaign = campaign_or_404(campaign_id)
    chat = storage.get_chat(campaign_id, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat non trovata")

    model = campaign.get("model")
    extensions = storage.list_extensions(campaign_id)
    warning = None
    story_log_updated = False

    if payload.mode == "tuning":
        reply, extensions = await _run_tuning(
            campaign_id, payload.content, extensions, settings.model_for(model, "tuning")
        )
    else:
        docs = [
            (meta, storage.get_doc_text(campaign_id, meta["id"]))
            for meta in storage.list_docs(campaign_id)
            if meta.get("active")
        ]
        system = prompts.build_system_prompt(
            campaign,
            docs,
            storage.get_log(campaign_id),
            extensions,
            payload.mode,
            settings.max_total_doc_chars,
        )
        history = [
            {"role": m["role"], "content": m["content"]}
            for m in chat.get("messages", [])[-settings.history_limit :]
            if m.get("mode") != "tuning"
        ]
        messages = [{"role": "system", "content": system}, *history, {"role": "user", "content": payload.content}]
        try:
            reply = await llm.achat(messages, model=settings.model_for(model))
        except llm.LLMError as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

        if payload.mode == "narrative" and settings.auto_update_story_log:
            try:
                new_log = llm.strip_fences(
                    await llm.achat(
                        prompts.build_log_prompt(
                            storage.get_log(campaign_id)[-40_000:],
                            payload.content,
                            reply,
                        ),
                        model=settings.model_for(model, "log"),
                        temperature=0.2,
                        max_tokens=settings.log_max_tokens,
                    )
                )
                if new_log and "#" in new_log:
                    storage.save_log(campaign_id, new_log)
                    story_log_updated = True
                else:
                    warning = "Lo story log non è stato aggiornato (risposta non valida)"
            except llm.LLMError as exc:
                warning = f"Lo story log non è stato aggiornato: {exc}"

    now = utcnow()
    user_message = MessageOut(
        role="user", mode=payload.mode, content=payload.content, created_at=now
    )
    assistant_message = MessageOut(
        role="assistant", mode=payload.mode, content=reply, created_at=now
    )
    chat.setdefault("messages", []).extend(
        [user_message.model_dump(), assistant_message.model_dump()]
    )
    storage.save_chat(campaign_id, chat)

    return SendResult(
        message=assistant_message,
        story_log_updated=story_log_updated,
        extensions=extensions,
        warning=warning,
    )
