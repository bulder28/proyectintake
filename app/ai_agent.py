"""Motor de Agente IA Real con Tool-Calling en vivo sobre ProyectIntake.

Soporta 3 proveedores reales (sin bots simulados):
  - `gemini`: Google Gemini REST API (generateContent + functionDeclarations)
  - `openai`: OpenAI y compatibles (OpenAI, Groq, OpenRouter, Azure, vLLM) vía /chat/completions + tools
  - `ollama`: Modelos locales On-Premise en tu VM/red local vía Ollama OpenAI-compatible (/v1/chat/completions)
"""

from __future__ import annotations

import json
import os
from typing import Any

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

ROLE_NAMES_ES = {
    "DEPARTMENT_REQUESTER": "Departamento Solicitante (Propietario de negocio / Usuario UAT)",
    "INTERNAL_DEVELOPER": "Desarrollador Interno (Líder técnico y ejecución)",
    "PMO_EXECUTIVE": "PMO / Dirección Ejecutiva",
}

VIEW_DESCRIPTIONS_ES = {
    "dashboard": "Inicio adaptado al perfil (alertas, KPIs y resumen de cartera)",
    "intake": "Módulo 1 · Recepción de peticiones (Project Intake) y enrutamiento en 2 carriles",
    "capacity": "Capacidad semanal consolidada del equipo de desarrollo",
    "settings": "Configuración de umbrales, conectores Jira/Trello/SMTP, Agente IA y Postura de Seguridad",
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

DEFAULT_MODELS = {
    "gemini": "gemini-3.5-flash-lite",
    "openai": "gpt-4o-mini",
    "ollama": "qwen2.5:7b",
}

DEFAULT_BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "openai": "https://api.openai.com/v1",
    "ollama": "http://127.0.0.1:11434/v1",
}


def resolve_ai_settings(db: Session) -> dict[str, Any]:
    """Combina configuración guardada en system_config['ai_agent_settings'] con variables de entorno."""
    stored = get_config_value(db, "ai_agent_settings", {}) or {}
    provider = (stored.get("provider") or os.getenv("AI_PROVIDER") or "").strip().lower()

    env_gemini = os.getenv("GEMINI_API_KEY", "").strip()
    env_openai = os.getenv("OPENAI_API_KEY", "").strip()
    env_generic = os.getenv("AI_API_KEY", "").strip()
    env_ollama = os.getenv("OLLAMA_BASE_URL", "").strip()

    if not provider:
        if env_gemini:
            provider = "gemini"
        elif env_openai:
            provider = "openai"
        elif env_ollama:
            provider = "ollama"
        else:
            provider = "gemini"

    api_key = (stored.get("api_key") or "").strip()
    if not api_key:
        if provider == "gemini":
            api_key = env_gemini or env_generic
        elif provider == "openai":
            api_key = env_openai or env_generic
        else:
            api_key = env_generic

    base_url = (stored.get("base_url") or os.getenv("AI_BASE_URL") or (env_ollama if provider == "ollama" else "") or DEFAULT_BASE_URLS.get(provider, "")).strip().rstrip("/")
    raw_model = (stored.get("model") or os.getenv("AI_MODEL") or DEFAULT_MODELS.get(provider, "gemini-3.5-flash-lite")).strip()
    # Migración automática de modelos Gemini retirados
    if provider == "gemini" and raw_model in ("gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"):
        model = "gemini-3.5-flash-lite"
    else:
        model = raw_model
    enabled = stored.get("enabled", True)

    configured = bool(enabled) and (
        (provider == "ollama" and bool(base_url) and bool(model))
        or (provider in ("gemini", "openai") and bool(api_key) and bool(model))
    )

    return {
        "enabled": bool(enabled),
        "configured": configured,
        "provider": provider,
        "model": model,
        "base_url": base_url,
        "api_key": api_key,
    }


def _tool_definitions() -> list[dict[str, Any]]:
    """Herramientas reales que el LLM puede invocar para consultar datos en vivo y proponer acciones guiadas."""
    return [
        {
            "name": "get_portfolio_summary",
            "description": "Obtiene el estado en vivo de toda la cartera: proyectos activos, fase actual, solicitudes pendientes de admisión y alertas críticas abiertas.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
        {
            "name": "get_project_diagnostics",
            "description": "Analiza en profundidad un proyecto concreto: fase actual, bloqueos exactos del próximo Gate, requisitos, tareas pendientes, riesgos abiertos y estado de UAT/cierre.",
            "parameters": {
                "type": "object",
                "properties": {
                    "project_id": {"type": "integer", "description": "ID numérico del proyecto a diagnosticar."}
                },
                "required": ["project_id"],
            },
        },
        {
            "name": "check_requirement_quality",
            "description": "Analiza el texto de un requisito con el validador oficial de ambigüedad de ProyectIntake para detectar términos subjetivos sin métrica numérica.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Título del requisito"},
                    "description": {"type": "string", "description": "Descripción detallada del requisito"},
                    "acceptance_criteria": {"type": "string", "description": "Criterios de aceptación comprobables"},
                },
                "required": ["title", "description"],
            },
        },
        {
            "name": "get_developer_capacity",
            "description": "Consulta la carga semanal real consolidada de cada desarrollador interno frente a su límite semanal para recomendar fechas realistas sin provocar bloqueos HTTP 409.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
        {
            "name": "suggest_navigation",
            "description": "Añade un botón directo interactivo en la respuesta para llevar al usuario a la pantalla exacta donde debe actuar.",
            "parameters": {
                "type": "object",
                "properties": {
                    "view": {
                        "type": "string",
                        "description": "Identificador de vista: dashboard, intake, capacity, settings, summary, timeline, board, backlog, list, m2, costs, changes, uat, releases",
                    },
                    "label": {"type": "string", "description": "Texto claro del botón, p. ej. 'Ir a Pruebas UAT →'"},
                    "project_id": {"type": "integer", "description": "Opcional: ID del proyecto a seleccionar"},
                },
                "required": ["view", "label"],
            },
        },
        {
            "name": "prepare_intake_draft",
            "description": "Prepara un borrador estructurado de Solicitud de Proyecto (Módulo 1) para que el usuario pueda abrir el formulario ya pre-rellenado con un clic.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Título concreto de la aplicación o mejora"},
                    "problem_description": {"type": "string", "description": "Descripción clara del problema operativo actual"},
                    "business_case_time_saved": {"type": "string", "description": "Ahorro de tiempo estimado"},
                    "business_case_value_added": {"type": "string", "description": "Valor añadido para el negocio"},
                    "business_case_risk_mitigation": {"type": "string", "description": "Riesgos operativos que mitiga"},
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
            "advice": "Sustituye los términos subjetivos por métricas comprobables (ej. '< 500 ms', 'en ≤ 3 clics', '99,9% disponibilidad')." if warnings else "Texto claro y libre de términos ambiguos del diccionario.",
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
        "Eres el Copiloto IA experto integrado dentro de ProyectIntake (plataforma interna de gestión de proyectos de digitalización en 5 módulos).\n"
        "Tu misión principal es hacer SENCILLA, CLARA Y ACCIONABLE una plataforma empresarial completa para cualquier persona de la empresa.\n\n"
        f"CONTEXTO ACTUAL DEL USUARIO:\n"
        f"- Nombre: {user.full_name}\n"
        f"- Rol RBAC activo: {user.role} — {ROLE_NAMES_ES.get(user.role, user.role)}\n"
        f"- Pantalla actual: {active_view} ({VIEW_DESCRIPTIONS_ES.get(active_view, active_view)})\n"
        f"- {proj_ctx}\n\n"
        "REGLAS DE COMPORTAMIENTO:\n"
        "1. Habla siempre en español claro, cercano y sin jerga innecesaria. Si mencionas un término técnico (RTM, MoSCoW, SoD, Gate, WIP, SHA-256, Feature Freeze), explícalo brevemente en lenguaje cotidiano.\n"
        "2. Usa tus herramientas reales (get_project_diagnostics, get_portfolio_summary, check_requirement_quality, get_developer_capacity) siempre que te pregunten por datos reales, bloqueos, fechas o calidad de textos. NUNCA inventes datos del proyecto.\n"
        "3. Adapta tus instrucciones al rol del usuario (por ejemplo, recuerda al Desarrollador qué firmas corresponden al Departamento por Separación de Funciones, y guía al Departamento paso a paso).\n"
        "4. Cuando recomiendes ir a otra pantalla, llama a `suggest_navigation` para dar un botón directo.\n"
        "5. Si el usuario describe una idea o problema para pedir una nueva app, puedes usar `prepare_intake_draft` para generarle un borrador estructurado listo en 1 clic.\n"
        "6. Sé conciso y estructurado (viñetas cortas o pasos numerados de máximo 3–5 puntos)."
    )


def _call_gemini(
    settings: dict[str, Any],
    system_prompt: str,
    history: list[dict[str, str]],
    user_message: str,
    db: Session,
    user: User,
    suggested_actions: list[dict[str, Any]],
) -> tuple[str, list[str]]:
    active_model = settings["model"]
    url = f"{settings['base_url']}/models/{active_model}:generateContent"
    params = {"key": settings["api_key"]}
    tools_payload = [{"functionDeclarations": _tool_definitions()}]

    contents: list[dict[str, Any]] = []
    for h in history[-10:]:
        role = "model" if h.get("role") == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": str(h.get("content", ""))}]})
    contents.append({"role": "user", "parts": [{"text": user_message}]})

    tools_used: list[str] = []
    with httpx.Client(timeout=45.0) as client:
        for _ in range(4):
            body = {
                "system_instruction": {"parts": [{"text": system_prompt}]},
                "contents": contents,
                "tools": tools_payload,
                "generationConfig": {"temperature": 0.35},
            }
            resp = client.post(url, params=params, json=body)
            if resp.status_code == 404 and active_model != "gemini-3.5-flash-lite":
                active_model = "gemini-3.5-flash-lite"
                settings["model"] = active_model
                url = f"{settings['base_url']}/models/{active_model}:generateContent"
                resp = client.post(url, params=params, json=body)
            if resp.status_code >= 400:
                detail = resp.text[:400]
                raise RuntimeError(f"Error de Google Gemini ({resp.status_code}): {detail}")
            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                raise RuntimeError("Google Gemini no devolvió candidatos de respuesta.")
            content = candidates[0].get("content") or {}
            parts = content.get("parts") or []
            fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]
            if not fn_calls:
                text = "\n".join(p.get("text", "") for p in parts if p.get("text")).strip()
                return text or "No pude redactar una respuesta en este momento.", tools_used

            contents.append({"role": "model", "parts": parts})
            response_parts = []
            for fc in fn_calls:
                fname = fc["name"]
                fargs = fc.get("args") or {}
                tools_used.append(fname)
                result = _execute_tool(fname, fargs, db, user, suggested_actions)
                response_parts.append({"functionResponse": {"name": fname, "response": {"result": result}}})
            contents.append({"role": "user", "parts": response_parts})

    return "He recopilado el contexto del proyecto, pero alcancé el límite de pasos de análisis. Formula una pregunta más concreta.", tools_used


def _call_openai_compatible(
    settings: dict[str, Any],
    system_prompt: str,
    history: list[dict[str, str]],
    user_message: str,
    db: Session,
    user: User,
    suggested_actions: list[dict[str, Any]],
) -> tuple[str, list[str]]:
    url = f"{settings['base_url']}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if settings["api_key"]:
        headers["Authorization"] = f"Bearer {settings['api_key']}"

    openai_tools = [
        {"type": "function", "function": t}
        for t in _tool_definitions()
    ]
    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for h in history[-10:]:
        messages.append({"role": "assistant" if h.get("role") == "assistant" else "user", "content": str(h.get("content", ""))})
    messages.append({"role": "user", "content": user_message})

    tools_used: list[str] = []
    with httpx.Client(timeout=45.0) as client:
        for _ in range(4):
            payload: dict[str, Any] = {
                "model": settings["model"],
                "messages": messages,
                "tools": openai_tools,
                "tool_choice": "auto",
                "temperature": 0.35,
            }
            resp = client.post(url, headers=headers, json=payload)
            if resp.status_code >= 400:
                # Algunos modelos Ollama ligeros no soportan tool_choice; reintento limpio sin tools si es 400
                if settings["provider"] == "ollama" and resp.status_code == 400 and "tools" in payload:
                    resp = client.post(
                        url,
                        headers=headers,
                        json={"model": settings["model"], "messages": messages, "temperature": 0.35},
                    )
                if resp.status_code >= 400:
                    raise RuntimeError(f"Error del proveedor {settings['provider']} ({resp.status_code}): {resp.text[:400]}")

            data = resp.json()
            msg = (data.get("choices") or [{}])[0].get("message") or {}
            tool_calls = msg.get("tool_calls") or []
            if not tool_calls:
                return (msg.get("content") or "").strip() or "Sin respuesta del modelo.", tools_used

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

    return "Completé las consultas al proyecto, pero alcancé el máximo de iteraciones. Pídeme el detalle concreto que necesitas.", tools_used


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
            "El Agente IA real aún no tiene un proveedor conectado. "
            "Configura tu clave de Google Gemini, OpenAI/Groq o tu servidor local Ollama en Configuración → Agente IA."
        )

    system_prompt = _build_system_prompt(user, active_view, active_project_id, db)
    suggested_actions: list[dict[str, Any]] = []

    if settings["provider"] == "gemini":
        reply, tools_used = _call_gemini(settings, system_prompt, history, message, db, user, suggested_actions)
    else:
        reply, tools_used = _call_openai_compatible(settings, system_prompt, history, message, db, user, suggested_actions)

    return {
        "reply": reply,
        "provider": settings["provider"],
        "model": settings["model"],
        "tools_used": tools_used,
        "suggested_actions": suggested_actions,
    }
