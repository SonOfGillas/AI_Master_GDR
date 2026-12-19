from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from . import storage
from .config import WEB_DIR, settings
from .models import SettingsOut
from .routes import campaigns, chats, documents

app = FastAPI(title="AI Master GDR (web)", version="0.1.0")

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(storage.NotFoundError)
async def not_found_handler(_: Request, exc: storage.NotFoundError):
    return JSONResponse(status_code=404, content={"detail": str(exc)})


@app.exception_handler(storage.InvalidIdError)
async def invalid_id_handler(_: Request, exc: storage.InvalidIdError):
    return JSONResponse(status_code=400, content={"detail": str(exc)})


app.include_router(campaigns.router)
app.include_router(documents.router)
app.include_router(chats.router)


@app.get("/api/health")
async def health():
    return {"status": "ok"}


@app.get("/api/settings", response_model=SettingsOut)
async def get_settings():
    return SettingsOut(
        model=settings.llm_model,
        log_model=settings.log_model or settings.llm_model,
        tuning_model=settings.tuning_model or settings.llm_model,
        provider=settings.llm_provider,
        has_token=settings.has_token,
        auto_update_story_log=settings.auto_update_story_log,
        max_total_doc_chars=settings.max_total_doc_chars,
    )


frontend_dist = WEB_DIR / "frontend" / "dist"
if frontend_dist.is_dir():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
