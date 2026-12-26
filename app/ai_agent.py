"""Motor de Agente IA 100% LOCAL / ON-PREMISE (Privacidad Estricta — Cero Nube).

Política de privacidad corporativa STULZ:
  - PROHIBIDO enviar datos de proyectos, mantenimiento, ingeniería o presupuestos a APIs en la nube.
  - Solo permite servidores LLM ejecutándose en local (`127.0.0.1`, `localhost`, `host.docker.internal`)
    o en la red privada corporativa LAN (RFC 1918: `10.x.x.x`, `172.16-31.x.x`, `192.168.x.x`, `.local`, `.internal`).
  - Motores soportados con Tool-Calling real sobre la BD:
      * `ollama`: Ollama local / VM (`http://127.0.0.1:11434/v1`, ej. `qwen2.5:7b`, `llama3.1:8b`, `mistral`)
      * `lmstudio`: LM Studio local (`http://127.0.0.1:1234/v1`)
      * `lan_llm`: Servidor privado en red corporativa (vLLM / LocalAI / Ollama en VM interna)
"""

from __future__ import annotations

import ipaddress
import json
import os
from typing import Any
from urllib.parse import urlparse

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import can_access_intake, can_access_project
from app.integrations import get_config_value
from app.models import (
    ChangeRequest,
    Department,
    Project,
    ProjectIntake,
    ProjectRisk,
    Requirement,
    SystemAlert,
    User,
    WbsTask,
)
from app.rules import (
    compute_developer_weekly_load,
    detect_ambiguous_terms,
    evaluate_project_next_gate,
)

ALLOWED_LOCAL_PROVIDERS = {"ollama", "lmstudio", "lan_llm"}

DEFAULT_LOCAL_MODELS = {
    "ollama": "qwen2.5:7b",
    "lmstudio": "local-model",
    "lan_llm": "qwen2.5:7b",
}

DEFAULT_LOCAL_BASE_URLS = {
    "ollama": "http://127.0.0.1:11434/v1",
    "lmstudio": "http://127.0.0.1:1234/v1",
    "lan_llm": "http://192.168.1.100:11434/v1",
}

ROLE_NAMES_ES = {
    "DEPARTMENT_REQUESTER": "Departamento Solicitante (Propietario de negocio / Usuario UAT)",
    "INTERNAL_DEVELOPER": "Desarrollador Interno (Líder técnico y ejecución)",
    "PMO_EXECUTIVE": "PMO / Dirección Ejecutiva",
}

VIEW_DESCRIPTIONS_ES = {
    "dashboard": "Inicio adaptado al perfil (alertas, KPIs y resumen de cartera)",
    "intake": "Módulo 1 · Recepción de peticiones (Project Intake) y enrutamiento en 2 carriles",
    "capacity": "Capacidad semanal consolidada del equipo de desarrollo",
    "settings": "Configuración de umbrales, conectores Jira/Trello/SMTP, Agente IA Local y Postura de Seguridad",
    "summary": "Resumen general del proyecto activo y estado de su puerta de revisión (Gate)",
    "timeline": "Módulo 3 · Cronograma Gantt interactivo, hitos SDLC y Feature Freeze",
    "board": "Módulo 4 · Tablero Kanban con límites WIP y confirmación de pruebas internas",
    "backlog": "Módulo 4 · Backlog, Sprints Scrum y los 5 eventos de Agile Academy",
    "list": "Lista operativa de tareas con filtros, acciones en lote y vistas guardadas",
    "m2": "Módulo 2 · Acta de Proyecto (Charter), Requisitos (6 criterios), MoSCoW y Matriz RTM",
    "costs": "Módulo 3 · Costes internos, Plan de Riesgos 5×5, Comunicación asincrónica y Calidad",
    "changes": "Módulo 4 · Escudo formal de Control de Cambios e intercambio equilibrado de requisitos",
    "uat": "Módulo 5 · Pruebas de Aceptación de Usuario (UAT) en 6 pasos, Sign-Off y exportación Excel/Word",
    "releases": "Módulo 5 · Despliegue seguro, Sala de Datos SHA-256, Handoff en 6 ejes, Acta y Adopción/DORA",
}


def is_local_private_url(url: str) -> bool:
    """Valida estrictamente que la URL apunta a localhost o a una dirección privada LAN (nunca Internet/Nube)."""
    if not url:
        return False
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").strip().lower()
    if not host:
        return False
    if host in ("localhost", "127.0.0.1", "::1", "host.docker.internal", "ollama"):
        return True
    if host.endswith(".local") or host.endswith(".internal") or host.endswith(".lan"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        # Bloquear explícitamente metadatos cloud link-local (169.254.169.254), 0.0.0.0 y multicast (SSRF)
        if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
            return False
        return ip.is_loopback or ip.is_private
    except ValueError:
        return False


def validate_local_ai_config(cfg: dict[str, Any]) -> None:
    """Bloquea cualquier intento de configurar un proveedor externo o URL pública."""
    provider = str(cfg.get("provider") or "ollama").strip().lower()
    if provider not in ALLOWED_LOCAL_PROVIDERS:
        raise ValueError(
            f"Modo Privacidad Local Activo: el proveedor '{provider}' está bloqueado porque envía datos a la nube. "
            "Solo se permiten motores locales/LAN: 'ollama', 'lmstudio' o 'lan_llm'."
        )
    base_url = str(cfg.get("base_url") or DEFAULT_LOCAL_BASE_URLS[provider]).strip()
    if not is_local_private_url(base_url):
        raise ValueError(
            f"Modo Privacidad Local Activo: la URL '{base_url}' no pertenece a localhost ni a la red privada LAN. "
            "No se permite enviar información de proyectos fuera de la red corporativa."
        )


def resolve_ai_settings(db: Session) -> dict[str, Any]:
    """Resuelve exclusivamente configuración de IA local/LAN (ignora siempre claves de nube externas)."""
    stored = get_config_value(db, "ai_agent_settings", {}) or {}
    raw_provider = str(stored.get("provider") or os.getenv("AI_LOCAL_PROVIDER") or "ollama").strip().lower()
    provider = raw_provider if raw_provider in ALLOWED_LOCAL_PROVIDERS else "ollama"

    env_base = os.getenv("OLLAMA_BASE_URL", "").strip() or os.getenv("AI_LOCAL_BASE_URL", "").strip()
    base_url = (str(stored.get("base_url") or "").strip() or env_base or DEFAULT_LOCAL_BASE_URLS[provider]).rstrip("/")
    model = (str(stored.get("model") or "").strip() or os.getenv("AI_LOCAL_MODEL", "").strip() or DEFAULT_LOCAL_MODELS[provider]).strip()
    api_key = str(stored.get("api_key") or "").strip()  # Opcional solo para proxies LAN internos
    enabled = bool(stored.get("enabled", False)) or bool(env_base)

    is_private = is_local_private_url(base_url)
    configured = bool(enabled and is_private and model and provider in ALLOWED_LOCAL_PROVIDERS)

    return {
        "enabled": enabled,
        "configured": configured,
        "local_only": True,
        "is_private_url": is_private,
        "provider": provider,
        "model": model,
        "base_url": base_url,
        "api_key": api_key,
    }


def list_installed_local_models(base_url: str) -> dict[str, Any]:
    """Consulta de forma segura el servidor local (Ollama / LM Studio) para detectar modelos instalados."""
    if not is_local_private_url(base_url):
        raise ValueError("Solo se permite consultar modelos en direcciones locales o de red privada LAN.")
    root = base_url.rstrip("/")
    ollama_root = root[:-3] if root.endswith("/v1") else root
    models: list[str] = []

    with httpx.Client(timeout=2.5) as client:
        # 1. Intentar Ollama nativo (/api/tags)
        try:
            r = client.get(f"{ollama_root}/api/tags")
            if r.status_code == 200:
                data = r.json()
                models = [m.get("name", "") for m in (data.get("models") or []) if m.get("name")]
                return {"reachable": True, "engine": "ollama", "models": models}
        except (httpx.HTTPError, ValueError):
            models = []

        # 2. Intentar OpenAI-compatible local (/v1/models — LM Studio / vLLM / LocalAI)
        try:
            v1_url = root if root.endswith("/v1") else f"{root}/v1"
            r = client.get(f"{v1_url}/models")
            if r.status_code == 200:
                data = r.json()
                models = [m.get("id", "") for m in (data.get("data") or []) if m.get("id")]
                return {"reachable": True, "engine": "openai_local", "models": models}
        except (httpx.HTTPError, ValueError):
            models = []

    return {"reachable": False, "engine": "offline", "models": []}


def _tool_definitions() -> list[dict[str, Any]]:
    """Herramientas reales que el LLM local invoca para leer el proyecto y proponer acciones."""
    return [
        {
            "name": "get_portfolio_summary",
            "description": "Obtiene el estado en vivo de los proyectos, solicitudes pendientes y alertas del espacio de trabajo del usuario.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
        {
            "name": "get_project_diagnostics",
            "description": "Diagnostica un proyecto concreto del espacio del usuario: fase actual, bloqueos exactos del próximo Gate, tareas y riesgos abiertos.",
            "parameters": {
                "type": "object",
                "properties": {
                    "project_id": {"type": "integer", "description": "ID numérico del proyecto."}
                },
                "required": ["project_id"],
            },
        },
        {
            "name": "check_requirement_quality",
            "description": "Valida un requisito con el detector oficial de ambigüedades de ProyectIntake.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "description": {"type": "string"},
                    "acceptance_criteria": {"type": "string"},
                },
                "required": ["title", "description"],
            },
        },
        {
            "name": "get_developer_capacity",
            "description": "Consulta la carga semanal consolidada del equipo técnico frente al límite semanal.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
        {
            "name": "suggest_navigation",
            "description": "Añade un botón interactivo para llevar al usuario a la pantalla exacta donde debe actuar.",
            "parameters": {
                "type": "object",
                "properties": {
                    "view": {"type": "string"},
                    "label": {"type": "string"},
                    "project_id": {"type": "integer"},
                },
                "required": ["view", "label"],
            },
        },
        {
            "name": "prepare_intake_draft",
            "description": "Prepara un borrador estructurado de Solicitud de Proyecto (Módulo 1) pre-rellenado en 1 clic.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "problem_description": {"type": "string"},
                    "business_case_time_saved": {"type": "string"},
                    "business_case_value_added": {"type": "string"},
                    "business_case_risk_mitigation": {"type": "string"},
                },
                "required": ["title", "problem_description", "business_case_time_saved", "business_case_value_added", "business_case_risk_mitigation"],
            },
        },
    ]


def _execute_tool(
    name: str,
    args: dict[str, Any],
    db: Session,
    user: User,
    suggested_actions: list[dict[str, Any]],
) -> dict[str, Any]:
    if name == "get_portfolio_summary":
        projects = [
            p for p in db.scalars(select(Project).order_by(Project.portfolio_priority_rank, Project.id)).all()
            if can_access_project(user, p)
        ]
        allowed_pids = {p.id for p in projects}
        intakes = [
            i for i in db.scalars(select(ProjectIntake).order_by(ProjectIntake.created_at.desc())).all()
            if can_access_intake(user, i)
        ]
        alerts = [
            a for a in db.scalars(select(SystemAlert).where(SystemAlert.is_resolved.is_(False))).all()
            if a.project_id is None or a.project_id in allowed_pids
        ]
        depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
        return {
            "active_projects": [
                {
                    "id": p.id,
                    "code": p.project_code,
                    "title": p.title,
                    "department": depts.get(p.department_id, ""),
                    "phase": p.lifecycle_phase,
                    "flow_track": p.flow_track,
                    "next_gate_ready": evaluate_project_next_gate(db, p)["can_advance"],
                    "blockers_count": len(evaluate_project_next_gate(db, p)["blockers"]),
                }
                for p in projects
            ],
            "pending_intakes": [
                {"id": i.id, "title": i.title, "status": i.status, "is_urgent": i.is_urgent}
                for i in intakes
                if i.status not in ("APPROVED_IN_PORTFOLIO", "REJECTED")
            ],
            "open_alerts": [{"type": a.alert_type, "severity": a.severity, "message": a.message} for a in alerts[:10]],
        }

    if name == "get_project_diagnostics":
        pid = int(args.get("project_id") or 0)
        p = db.get(Project, pid)
        if not p or not can_access_project(user, p):
            return {"error": f"No tienes acceso o no existe ningún proyecto con ID {pid} en tu espacio de trabajo."}
        gate = evaluate_project_next_gate(db, p)
        reqs = db.scalars(select(Requirement).where(Requirement.project_id == p.id)).all()
        tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == p.id)).all()
        risks = db.scalars(select(ProjectRisk).where(ProjectRisk.project_id == p.id, ProjectRisk.status != "CLOSED")).all()
        crs = db.scalars(select(ChangeRequest).where(ChangeRequest.project_id == p.id)).all()
        return {
            "project_code": p.project_code,
            "title": p.title,
            "lifecycle_phase": p.lifecycle_phase,
            "delivery_methodology": p.delivery_methodology,
            "scope_baseline_locked": p.scope_baseline_locked,
            "baseline_hours": p.baseline_hours,
            "next_gate": gate,
            "requirements_total": len(reqs),
            "tasks_summary": {
                "total": len(tasks),
                "done": sum(1 for t in tasks if t.kanban_status == "DONE"),
                "in_progress": sum(1 for t in tasks if t.kanban_status == "IN_PROGRESS"),
                "blocked": sum(1 for t in tasks if t.kanban_status == "BLOCKED"),
            },
            "open_risks": [
                {
                    "title": r.title,
                    "score": int(r.probability) * int(r.impact),
                    "level": (
                        "CRITICAL" if int(r.probability) * int(r.impact) >= 15
                        else "HIGH" if int(r.probability) * int(r.impact) >= 10
                        else "MODERATE" if int(r.probability) * int(r.impact) >= 5
                        else "LOW"
                    ),
                }
                for r in risks[:6]
            ],
            "change_requests_open": sum(1 for c in crs if c.status in ("REQUESTED", "IMPACT_ANALYZED")),
        }

    if name == "check_requirement_quality":
        text = f"{args.get('title', '')} {args.get('description', '')} {args.get('acceptance_criteria', '')}"
        warnings = detect_ambiguous_terms(db, text)
        return {
            "has_ambiguity": len(warnings) > 0,
            "warnings": warnings,
            "advice": "Sustituye los términos subjetivos por métricas comprobables." if warnings else "Texto claro y libre de ambigüedades.",
        }

    if name == "get_developer_capacity":
        devs = db.scalars(select(User).where(User.role == "INTERNAL_DEVELOPER")).all()
        return {"developers": [compute_developer_weekly_load(db, d.id) for d in devs]}

    if name == "suggest_navigation":
        view = str(args.get("view") or "dashboard")
        label = str(args.get("label") or f"Ir a {view} →")
        pid = args.get("project_id")
        suggested_actions.append({"type": "navigate", "view": view, "label": label, "project_id": pid})
        return {"status": "action_button_added", "view": view, "label": label}

    if name == "prepare_intake_draft":
        suggested_actions.append({
            "type": "prefill_intake",
            "label": f"📝 Abrir borrador M1: {str(args.get('title', ''))[:42]}",
            "draft": {
                "title": str(args.get("title", "")),
                "problem_description": str(args.get("problem_description", "")),
                "business_case_time_saved": str(args.get("business_case_time_saved", "")),
                "business_case_value_added": str(args.get("business_case_value_added", "")),
                "business_case_risk_mitigation": str(args.get("business_case_risk_mitigation", "")),
            },
        })
        return {"status": "draft_action_added"}

    return {"error": f"Herramienta desconocida: {name}"}


def _build_system_prompt(user: User, active_view: str, active_project_id: int | None, db: Session) -> str:
    proj_ctx = "Ningún proyecto seleccionado actualmente."
    if active_project_id:
        p = db.get(Project, active_project_id)
        if p and can_access_project(user, p):
            gate = evaluate_project_next_gate(db, p)
            proj_ctx = (
                f"Proyecto activo: {p.project_code} — '{p.title}' (ID={p.id}), fase={p.lifecycle_phase}, "
                f"carril={p.flow_track}, metodología={p.delivery_methodology}, alcance_bloqueado={p.scope_baseline_locked}. "
                f"Próximo Gate: {gate['gate_name']} (listo={gate['can_advance']}, bloqueos={gate['blockers']})."
            )

    return (
        "Eres el Copiloto IA 100% Local y Privado de STULZ ProyectIntake (ningún dato sale de la red interna).\n"
        "Tu misión es hacer SENCILLA, CLARA Y ACCIONABLE la gestión de proyectos para cualquier jefe de departamento, técnico o PMO.\n\n"
        f"CONTEXTO ACTUAL DEL USUARIO:\n"
        f"- Nombre: {user.full_name}\n"
        f"- Rol RBAC: {user.role} — {ROLE_NAMES_ES.get(user.role, user.role)}\n"
        f"- Pantalla actual: {active_view} ({VIEW_DESCRIPTIONS_ES.get(active_view, active_view)})\n"
        f"- {proj_ctx}\n\n"
        "REGLAS:\n"
        "1. Responde en español claro, directo y sin jerga innecesaria.\n"
        "2. Usa las herramientas reales (get_project_diagnostics, get_portfolio_summary, check_requirement_quality, get_developer_capacity) para responder con datos reales de la BD.\n"
        "3. Si recomiendas visitar una pantalla, invoca `suggest_navigation`.\n"
        "4. Si el usuario describe una necesidad nueva, invoca `prepare_intake_draft` para pre-rellenar el formulario del Módulo 1."
    )


def _call_local_openai_compatible(
    settings: dict[str, Any],
    system_prompt: str,
    history: list[dict[str, str]],
    user_message: str,
    db: Session,
    user: User,
    suggested_actions: list[dict[str, Any]],
) -> tuple[str, list[str]]:
    base = settings["base_url"].rstrip("/")
    url = f"{base}/chat/completions" if base.endswith("/v1") else f"{base}/v1/chat/completions"
    headers = {"Content-Type": "application/json"}
    if settings["api_key"]:
        headers["Authorization"] = f"Bearer {settings['api_key']}"

    openai_tools = [{"type": "function", "function": t} for t in _tool_definitions()]
    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for h in history[-10:]:
        messages.append({"role": "assistant" if h.get("role") == "assistant" else "user", "content": str(h.get("content", ""))})
    messages.append({"role": "user", "content": user_message})

    tools_used: list[str] = []
    try:
        with httpx.Client(timeout=60.0) as client:
            for _ in range(4):
                payload: dict[str, Any] = {
                    "model": settings["model"],
                    "messages": messages,
                    "tools": openai_tools,
                    "tool_choice": "auto",
                    "temperature": 0.3,
                }
                resp = client.post(url, headers=headers, json=payload)
                if resp.status_code == 400 and "tools" in payload:
                    # Fallback limpio para modelos locales que no soportan tool-calling nativo
                    resp = client.post(
                        url,
                        headers=headers,
                        json={"model": settings["model"], "messages": messages, "temperature": 0.3},
                    )
                if resp.status_code >= 400:
                    raise RuntimeError(f"El servidor LLM local respondió {resp.status_code}: {resp.text[:350]}")

                data = resp.json()
                msg = (data.get("choices") or [{}])[0].get("message") or {}
                tool_calls = msg.get("tool_calls") or []
                if not tool_calls:
                    return (msg.get("content") or "").strip() or "Sin respuesta del modelo local.", tools_used

                messages.append(msg)
                for tc in tool_calls:
                    fn = tc.get("function") or {}
                    fname = fn.get("name", "")
                    try:
                        fargs = json.loads(fn.get("arguments") or "{}")
                    except json.JSONDecodeError:
                        fargs = {}
                    tools_used.append(fname)
                    result = _execute_tool(fname, fargs, db, user, suggested_actions)
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc.get("id", fname),
                        "content": json.dumps(result, ensure_ascii=False),
                    })
    except httpx.ConnectError as exc:
        raise RuntimeError(
            f"No se pudo conectar al servidor LLM local en {settings['base_url']}. "
            "Asegúrate de tener Ollama (ej. `ollama run qwen2.5:7b`) o LM Studio arrancado en tu PC o VM interna."
        ) from exc

    return "Completé las consultas locales al proyecto, pero alcancé el máximo de pasos. Pídeme un dato más concreto.", tools_used


def run_ai_agent_turn(
    db: Session,
    user: User,
    message: str,
    history: list[dict[str, str]],
    active_view: str,
    active_project_id: int | None,
) -> dict[str, Any]:
    settings = resolve_ai_settings(db)
    if not settings["configured"]:
        raise ValueError(
            "Modo Privacidad Local Activo (Cero Nube): activa y conecta tu servidor local Ollama o LM Studio "
            "en ⚙️ Configuración → Agente IA 100% Local. Ningún dato de STULZ se envía a servidores externos."
        )
    if not is_local_private_url(settings["base_url"]):
        raise ValueError("Bloqueado por privacidad: la URL configurada no es local ni de red interna LAN.")

    system_prompt = _build_system_prompt(user, active_view, active_project_id, db)
    suggested_actions: list[dict[str, Any]] = []

    reply, tools_used = _call_local_openai_compatible(
        settings, system_prompt, history, message, db, user, suggested_actions
    )

    return {
        "reply": reply,
        "provider": settings["provider"],
        "model": settings["model"],
        "local_only": True,
        "tools_used": tools_used,
        "suggested_actions": suggested_actions,
    }
