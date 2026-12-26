"""Aplicación principal FastAPI: montaje de routers de los 5 módulos, seed inicial y SPA frontend."""

from __future__ import annotations

from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.automations import ensure_default_automation_rules
from app.database import Base, SessionLocal, engine, ensure_sqlite_migrations
from app.routers import (
    auth_config,
    enterprise_plus,
    integrations_sync,
    jira_pro,
    module1_intake,
    module2_scope,
    module3_planning,
    module4_execution,
    module5_closure,
)
from app.seed import ensure_jira_pro_seed_data, ensure_multi_department_workspaces, seed_initial_data

FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_sqlite_migrations(engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
        ensure_multi_department_workspaces(db)
        ensure_default_automation_rules(db)
        ensure_jira_pro_seed_data(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="ProyectIntake — Gestión de Proyectos de Digitalización Internos",
    version="1.0.0",
    description=(
        "Plataforma integral de gobernanza y ejecución de proyectos de digitalización internos: "
        "Admisión en dos carriles, Ingeniería de Requisitos y RTM, Planificación con bloqueo de capacidad, "
        "Ejecución SDLC/Scrum con Escudo de Control de Cambios, UAT con Sign-Off, Despliegue seguro, "
        "Handoff en 6 ejes, Acta SHA-256 y Adopción."
    ),
    lifespan=lifespan,
)

_cors_raw = os.getenv("CORS_ORIGINS", "http://127.0.0.1:8000,http://localhost:8000")
_cors_origins = [o.strip() for o in _cors_raw.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Demo-User-Id", "X-Jira-Webhook-Secret", "X-CICD-Token", "x-trello-webhook"],
)


_API_DOC_PATHS = {"/docs", "/docs/oauth2-redirect", "/redoc", "/openapi.json"}


def is_api_docs_enabled() -> bool:
    """En modo producción, Swagger/ReDoc/OpenAPI quedan deshabilitados por defecto (OWASP API8/API9)."""
    if os.getenv("ENABLE_API_DOCS", "false").strip().lower() in ("1", "true", "yes"):
        return True
    return os.getenv("APP_ENV", "production").strip().lower() != "production"


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    """Cabeceras de seguridad HTTP (OWASP / Hardening On-Premise) y bloqueo de /docs en producción."""
    if request.url.path in _API_DOC_PATHS and not is_api_docs_enabled():
        response = JSONResponse(status_code=404, content={"detail": "Not Found"})
    else:
        response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=()")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response

app.include_router(auth_config.router)
app.include_router(enterprise_plus.router)
app.include_router(jira_pro.router)
app.include_router(integrations_sync.router)
app.include_router(module1_intake.router)
app.include_router(module2_scope.router)
app.include_router(module3_planning.router)
app.include_router(module4_execution.router)
app.include_router(module5_closure.router)
app.include_router(module5_closure.cicd_router)

if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/", include_in_schema=False)
def serve_spa():
    index_file = FRONTEND_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return {"message": "API ProyectIntake activa. Visite /docs para Swagger/OpenAPI."}


@app.get("/api/health", tags=["Salud"])
def health_check():
    return {"status": "ok", "service": "proyectintake", "version": "1.0.0"}
