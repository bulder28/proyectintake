"""Endpoints REST del Agente IA real (estado, conversación con tool-calling y prueba de conexión)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai_agent import resolve_ai_settings, run_ai_agent_turn
from app.auth import get_current_user, log_audit, require_roles
from app.database import get_db
from app.models import User

router = APIRouter(prefix="/api/ai", tags=["Agente IA Real"])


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
    """Indica si el Agente IA real está conectado (sin exponer nunca la clave API)."""
    cfg = resolve_ai_settings(db)
    return {
        "enabled": cfg["enabled"],
        "configured": cfg["configured"],
        "provider": cfg["provider"],
        "model": cfg["model"],
        "base_url": cfg["base_url"],
        "has_api_key": bool(cfg["api_key"]),
    }


@router.post("/chat")
def ai_chat(
    payload: AiChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Ejecuta un turno real del Agente IA con contexto en vivo de la pantalla, rol y herramientas BD."""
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
        action="AI_AGENT_CONSULTED",
        actor_id=user.id,
        project_id=payload.active_project_id,
        metadata={"provider": result["provider"], "model": result["model"], "tools_used": result["tools_used"]},
    )
    db.commit()
    return result


@router.post("/test-connection")
def test_ai_connection(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Comprueba conectividad real con el proveedor configurado (Gemini, OpenAI o Ollama local)."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "probar la conexión del Agente IA")
    try:
        res = run_ai_agent_turn(
            db=db,
            user=user,
            message="Responde en una sola frase confirmando que estás operativo como Copiloto de ProyectIntake.",
            history=[],
            active_view="settings",
            active_project_id=None,
        )
        return {"ok": True, "provider": res["provider"], "model": res["model"], "sample_reply": res["reply"]}
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
