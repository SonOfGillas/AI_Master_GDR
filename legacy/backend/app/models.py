from datetime import datetime, timezone

from pydantic import BaseModel, Field


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class CampaignCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)


class CampaignUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    model: str | None = Field(default=None, max_length=200)


class CampaignOut(BaseModel):
    id: str
    name: str
    description: str
    model: str | None
    created_at: str
    updated_at: str
    chat_count: int
    doc_count: int
    extension_count: int


class ChatCreate(BaseModel):
    name: str = Field(default="Nuova conversazione", min_length=1, max_length=120)


class ChatUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class MessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=50_000)
    mode: str = Field(default="narrative", pattern="^(narrative|oog|tuning)$")


class MessageOut(BaseModel):
    role: str
    mode: str
    content: str
    created_at: str


class ChatOut(BaseModel):
    id: str
    name: str
    created_at: str
    updated_at: str
    messages: list[MessageOut]


class ChatSummary(BaseModel):
    id: str
    name: str
    created_at: str
    updated_at: str
    message_count: int


class DocOut(BaseModel):
    id: str
    filename: str
    category: str
    active: bool
    chars: int
    created_at: str


class DocUpdate(BaseModel):
    category: str | None = None
    active: bool | None = None


class ExtensionBase(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    rule: str = Field(min_length=1, max_length=4000)
    scope: str = Field(default="narrative", pattern="^(narrative|oog|all)$")


class ExtensionCreate(ExtensionBase):
    pass


class ExtensionUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    rule: str | None = Field(default=None, min_length=1, max_length=4000)
    scope: str | None = Field(default=None, pattern="^(narrative|oog|all)$")
    enabled: bool | None = None


class ExtensionOut(ExtensionBase):
    id: str
    enabled: bool
    source: str
    created_at: str


class StoryLogUpdate(BaseModel):
    content: str = Field(max_length=2_000_000)


class SendResult(BaseModel):
    message: MessageOut
    story_log_updated: bool
    extensions: list[ExtensionOut]
    warning: str | None = None


class SettingsOut(BaseModel):
    model: str
    log_model: str
    tuning_model: str
    provider: str
    has_token: bool
    auto_update_story_log: bool
    max_total_doc_chars: int
