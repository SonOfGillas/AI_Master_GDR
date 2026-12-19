from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
WEB_DIR = BACKEND_DIR.parent
DEFAULT_DATA_DIR = WEB_DIR / "data"

DEFAULT_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    hf_token: str = ""
    llm_model: str = DEFAULT_MODEL
    llm_provider: str = "auto"
    log_model: str = ""
    tuning_model: str = ""
    api_base: str = "https://router.huggingface.co/v1"
    request_timeout: int = 240

    temperature: float = 0.8
    max_tokens: int = 4096
    log_max_tokens: int = 4096
    history_limit: int = 40

    max_doc_chars: int = 100_000
    max_total_doc_chars: int = 400_000
    auto_update_story_log: bool = True

    data_dir: Path = DEFAULT_DATA_DIR
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def has_token(self) -> bool:
        return bool(self.hf_token.strip())

    @property
    def data_path(self) -> Path:
        path = Path(self.data_dir).expanduser()
        if not path.is_absolute():
            path = BACKEND_DIR / path
        return path.resolve()

    def model_for(self, override: str | None = None, purpose: str = "main") -> str:
        model = override or {
            "log": self.log_model,
            "tuning": self.tuning_model,
        }.get(purpose) or self.llm_model
        provider = self.llm_provider.strip()
        if provider and provider != "auto" and ":" not in model:
            return f"{model}:{provider}"
        return model


settings = Settings()
