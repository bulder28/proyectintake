"""Endpoints REST del Agente IA 100% Local / On-Premise (Ollama, LM Studio, LAN vLLM — Cero Nube)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai_agent import list_installed_local_models, resolve_ai_settings, run_ai_agent_turn
from app.auth import get_current_user, log_audit, require_roles
from app.database import get_db
from app.models import User

router = APIRouter(prefix="/api/ai", tags=["Agente IA 100% Local (Privacidad On-Premise)"])


class ChatHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=6000)


class AiChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    history: list[ChatHistoryMessage] = Field(default_factory=list)
    active_view: str = "dashboard"
    active_project_id: int | None = None


@router.get("/status")
def get_ai_status(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Indica el estado del Agente IA 100% local (nunca permite proveedores en la nube)."""
    cfg = resolve_ai_settings(db)
    return {
        "enabled": cfg["enabled"],
        "configured": cfg["configured"],
        "local_only": True,
        "provider": cfg["provider"],
        "model": cfg["model"],
        "base_url": cfg["base_url"],
    }


@router.get("/local-models")
def detect_local_models(
    base_url: str | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Detecta los modelos instalados en Ollama / LM Studio en local o red interna LAN."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "detectar modelos LLM locales")
    cfg = resolve_ai_settings(db)
    target = (base_url or cfg["base_url"]).strip()
    try:
        res = list_installed_local_models(target)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"base_url": target, **res}


@router.post("/chat")
def ai_chat(
    payload: AiChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Ejecuta un turno real del Agente IA exclusivamente contra un modelo local/LAN."""
    try:
        result = run_ai_agent_turn(
            db=db,
            user=user,
            message=payload.message.strip(),
            history=[m.model_dump() for m in payload.history],
            active_view=payload.active_view,
            active_project_id=payload.active_project_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    log_audit(
        db,
        entity_type="AI_AGENT",
        entity_id=payload.active_project_id or 0,
        action="AI_LOCAL_CONSULTED",
        actor_id=user.id,
        project_id=payload.active_project_id,
        metadata={"provider": result["provider"], "model": result["model"], "local_only": True, "tools_used": result["tools_used"]},
    )
    db.commit()
    return result


@router.post("/test-connection")
def test_ai_connection(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Prueba la conectividad con el servidor LLM local (Ollama / LM Studio / LAN)."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "probar la conexión del Agente IA local")
    try:
        res = run_ai_agent_turn(
            db=db,
            user=user,
            message="Responde en una sola frase confirmando que estás operativo 100% en local dentro de STULZ ProyectIntake.",
            history=[],
            active_view="settings",
            active_project_id=None,
        )
        return {"ok": True, "local_only": True, "provider": res["provider"], "model": res["model"], "sample_reply": res["reply"]}
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
