"""Conectores bidireccionales reales (y modo simulado local) para Jira Cloud REST API v3 y Trello REST API v1."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, log_audit, require_roles
from app.database import get_db
from app.integrations import get_config_value
from app.models import IntegrationOutbox, Project, User, WbsTask

router = APIRouter(tags=["Integración Bidireccional Jira Cloud v3 y Trello v1"])

DEFAULT_JIRA_STATUS_MAP = {
    "BACKLOG": "To Do",
    "READY": "To Do",
    "IN_PROGRESS": "In Progress",
    "CODE_REVIEW": "In Review",
    "QA_INTERNAL": "QA",
    "DONE": "Done",
    "BLOCKED": "Blocked",
}

REVERSE_JIRA_STATUS_MAP = {
    "to do": "BACKLOG",
    "backlog": "BACKLOG",
    "ready": "READY",
    "in progress": "IN_PROGRESS",
    "en curso": "IN_PROGRESS",
    "in review": "CODE_REVIEW",
    "code review": "CODE_REVIEW",
    "qa": "QA_INTERNAL",
    "testing": "QA_INTERNAL",
    "done": "DONE",
    "hecho": "DONE",
    "blocked": "BLOCKED",
    "bloqueada": "BLOCKED",
}


def _get_integ_cfg(db: Session) -> dict[str, Any]:
    return get_config_value(
        db,
        "integrations_settings",
        {
            "mode": "SIMULATED",
            "jira_base_url": "",
            "jira_email": "",
            "jira_api_token": "",
            "jira_project_key": "DIG",
            "jira_webhook_secret": "",
            "trello_api_key": "",
            "trello_token": "",
            "trello_api_secret": "",
            "trello_callback_url": "",
            "trello_list_map": {
                "BACKLOG": "list_backlog",
                "READY": "list_ready",
                "IN_PROGRESS": "list_in_progress",
                "CODE_REVIEW": "list_review",
                "QA_INTERNAL": "list_qa",
                "DONE": "list_done",
                "BLOCKED": "list_blocked",
            },
        },
    )


def _jira_adf_doc(text: str) -> dict[str, Any]:
    """Construye el formato oficial Atlassian Document Format (ADF) requerido por Jira REST API v3."""
    return {
        "type": "doc",
        "version": 1,
        "content": [
            {
                "type": "paragraph",
                "content": [{"type": "text", "text": text or "Sincronizado desde ProyectIntake."}],
            }
        ],
    }


@router.post("/api/integrations/tasks/{task_id}/sync/jira")
def sync_task_to_jira(
    task_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Sincroniza una tarea EDT con Jira Cloud REST API v3 (crea Issue con ADF o transiciona su estado)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "sincronizar tareas con Jira Cloud")
    task = db.get(WbsTask, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    proj = db.get(Project, task.project_id)
    cfg = _get_integ_cfg(db)
    mode = cfg.get("mode", "SIMULATED")

    base_url = (cfg.get("jira_base_url") or "").rstrip("/")
    email = cfg.get("jira_email") or ""
    token = cfg.get("jira_api_token") or ""
    jira_proj_key = (cfg.get("jira_project_key") or "DIG").upper()

    is_create = not bool(task.external_jira_key)
    target_jira_status = DEFAULT_JIRA_STATUS_MAP.get(task.kanban_status, "To Do")

    payload: dict[str, Any]
    if is_create:
        payload = {
            "fields": {
                "project": {"key": jira_proj_key},
                "summary": f"[{proj.project_code if proj else 'PRJ'}] {task.title}",
                "description": _jira_adf_doc(
                    f"{task.description}\n\nFase SDLC: {task.sdlc_phase} | Estimación: {task.estimated_hours}h | Fechas: {task.start_date} → {task.end_date}"
                ),
                "issuetype": {"name": "Bug" if task.is_critical_bugfix else "Task"},
            }
        }
        endpoint = f"{base_url or 'https://tu-dominio.atlassian.net'}/rest/api/3/issue"
    else:
        payload = {"target_status": target_jira_status, "issue_key": task.external_jira_key}
        endpoint = f"{base_url or 'https://tu-dominio.atlassian.net'}/rest/api/3/issue/{task.external_jira_key}/transitions"

    status_out = "SIMULATED"
    detail = "Sincronización simulada en modo local (configure Jira Base URL, email y API Token en modo LIVE para envío real)."

    if mode == "LIVE" and base_url and email and token:
        auth_b64 = base64.b64encode(f"{email}:{token}".encode("utf-8")).decode("ascii")
        headers = {
            "Authorization": f"Basic {auth_b64}",
            "Accept": "application/json",
            "Content-Type": "application/json",
        }
        try:
            if is_create:
                resp = httpx.post(endpoint, headers=headers, json=payload, timeout=10.0)
                if resp.is_success:
                    created_key = resp.json().get("key")
                    task.external_jira_key = created_key
                    status_out = "SENT"
                    detail = f"Issue creado en Jira Cloud: {created_key} (HTTP {resp.status_code})"
                else:
                    status_out = "FAILED"
                    detail = f"Jira HTTP {resp.status_code}: {resp.text[:250]}"
            else:
                # 1. Consultar transiciones disponibles; 2. Ejecutar transición coincidente
                t_resp = httpx.get(endpoint, headers=headers, timeout=10.0)
                if t_resp.is_success:
                    transitions = t_resp.json().get("transitions", [])
                    match = next(
                        (tr for tr in transitions if tr.get("name", "").lower() == target_jira_status.lower() or tr.get("to", {}).get("name", "").lower() == target_jira_status.lower()),
                        None,
                    )
                    if match:
                        p_resp = httpx.post(endpoint, headers=headers, json={"transition": {"id": match["id"]}}, timeout=10.0)
                        status_out = "SENT" if p_resp.is_success else "FAILED"
                        detail = f"Transición Jira '{match['name']}' (id={match['id']}) → HTTP {p_resp.status_code}"
                    else:
                        status_out = "FAILED"
                        detail = f"No se encontró transición hacia '{target_jira_status}' en Jira."
                else:
                    status_out = "FAILED"
                    detail = f"Error consultando transiciones Jira: HTTP {t_resp.status_code}"
        except Exception as exc:  # pragma: no cover
            status_out = "FAILED"
            detail = str(exc)
    else:
        if is_create:
            task.external_jira_key = f"{jira_proj_key}-{100 + task.id}"

    db.add(
        IntegrationOutbox(
            channel="JIRA_REST_V3",
            event_type="JIRA_ISSUE_CREATED" if is_create else "JIRA_ISSUE_TRANSITIONED",
            recipient_or_target=endpoint,
            subject=f"[{task.external_jira_key}] {task.title} ({target_jira_status})",
            payload_json=json.dumps(payload, ensure_ascii=False),
            status=status_out,
            response_detail=detail,
            project_id=task.project_id,
        )
    )
    log_audit(
        db,
        entity_type="WBS_TASK",
        entity_id=task.id,
        project_id=task.project_id,
        action="SYNCED_TO_JIRA",
        actor_id=user.id,
        metadata={"jira_key": task.external_jira_key, "status": status_out},
    )
    db.commit()
    return {
        "task_id": task.id,
        "external_jira_key": task.external_jira_key,
        "sync_status": status_out,
        "detail": detail,
    }


@router.post("/api/integrations/tasks/{task_id}/sync/trello")
def sync_task_to_trello(
    task_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Sincroniza una tarea EDT con Trello REST API v1 (POST /1/cards o PUT /1/cards/{id} moviendo idList)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "sincronizar tareas con Trello")
    task = db.get(WbsTask, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    proj = db.get(Project, task.project_id)
    cfg = _get_integ_cfg(db)
    mode = cfg.get("mode", "SIMULATED")

    api_key = cfg.get("trello_api_key") or ""
    token = cfg.get("trello_token") or ""
    list_map = cfg.get("trello_list_map") or {}
    target_list_id = list_map.get(task.kanban_status, f"list_{task.kanban_status.lower()}")

    is_create = not bool(task.external_trello_card_id)
    params = {
        "name": f"[{proj.project_code if proj else 'PRJ'}-T{task.id}] {task.title}",
        "desc": f"{task.description}\n\nFase: {task.sdlc_phase} | Est: {task.estimated_hours}h | {task.start_date} → {task.end_date}",
        "idList": target_list_id,
    }
    endpoint = (
        "https://api.trello.com/1/cards"
        if is_create
        else f"https://api.trello.com/1/cards/{task.external_trello_card_id}"
    )

    status_out = "SIMULATED"
    detail = "Sincronización Trello simulada en modo local (configure API Key, Token e idList en modo LIVE para envío real)."

    if mode == "LIVE" and api_key and token:
        query = {**params, "key": api_key, "token": token}
        try:
            resp = (
                httpx.post(endpoint, params=query, headers={"Accept": "application/json"}, timeout=10.0)
                if is_create
                else httpx.put(endpoint, params=query, headers={"Accept": "application/json"}, timeout=10.0)
            )
            if resp.is_success:
                if is_create:
                    task.external_trello_card_id = resp.json().get("id")
                status_out = "SENT"
                detail = f"Trello card {'creada' if is_create else 'movida'} (id={task.external_trello_card_id}, idList={target_list_id})"
            else:
                status_out = "FAILED"
                detail = f"Trello HTTP {resp.status_code}: {resp.text[:250]}"
        except Exception as exc:  # pragma: no cover
            status_out = "FAILED"
            detail = str(exc)
    else:
        if is_create:
            task.external_trello_card_id = hashlib.sha256(f"trello-card-{task.id}".encode()).hexdigest()[:24]

    db.add(
        IntegrationOutbox(
            channel="TRELLO_REST_V1",
            event_type="TRELLO_CARD_CREATED" if is_create else "TRELLO_CARD_UPDATED",
            recipient_or_target=endpoint,
            subject=f"[Trello {task.external_trello_card_id}] {task.title} → {target_list_id}",
            payload_json=json.dumps(params, ensure_ascii=False),
            status=status_out,
            response_detail=detail,
            project_id=task.project_id,
        )
    )
    log_audit(
        db,
        entity_type="WBS_TASK",
        entity_id=task.id,
        project_id=task.project_id,
        action="SYNCED_TO_TRELLO",
        actor_id=user.id,
        metadata={"trello_card_id": task.external_trello_card_id, "idList": target_list_id, "status": status_out},
    )
    db.commit()
    return {
        "task_id": task.id,
        "external_trello_card_id": task.external_trello_card_id,
        "target_list_id": target_list_id,
        "sync_status": status_out,
        "detail": detail,
    }


@router.post("/api/webhooks/jira")
async def receive_jira_webhook(
    request: Request,
    x_jira_webhook_secret: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    """Receptor entrante de Webhooks de Jira Cloud (jira:issue_updated) para sincronización bidireccional de estado."""
    cfg = _get_integ_cfg(db)
    expected_secret = cfg.get("jira_webhook_secret") or ""
    if expected_secret and not hmac.compare_digest(x_jira_webhook_secret or "", expected_secret):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Secreto de webhook Jira inválido")

    body = await request.json()
    issue = body.get("issue") or {}
    issue_key = issue.get("key") or body.get("issue_key")
    jira_status_name = ((issue.get("fields") or {}).get("status") or {}).get("name") or body.get("status_name") or ""

    if not issue_key:
        raise HTTPException(status_code=400, detail="Payload Jira sin 'issue.key'")

    task = db.scalar(select(WbsTask).where(WbsTask.external_jira_key == issue_key))
    if not task:
        return {"status": "ignored", "reason": f"Ninguna tarea vinculada a {issue_key}"}

    mapped = REVERSE_JIRA_STATUS_MAP.get(jira_status_name.strip().lower())
    prev = task.kanban_status
    if mapped and mapped != prev:
        task.kanban_status = mapped
        log_audit(
            db,
            entity_type="WBS_TASK",
            entity_id=task.id,
            project_id=task.project_id,
            action="JIRA_WEBHOOK_SYNC",
            actor_id=None,
            previous_state=prev,
            new_state=mapped,
            metadata={"jira_key": issue_key, "jira_status": jira_status_name},
        )
        db.add(
            IntegrationOutbox(
                channel="JIRA_WEBHOOK_IN",
                event_type=body.get("webhookEvent", "jira:issue_updated"),
                recipient_or_target=f"WbsTask #{task.id} ({issue_key})",
                subject=f"Sincronización entrante Jira {issue_key}: {prev} → {mapped}",
                payload_json=json.dumps(body, ensure_ascii=False),
                status="SENT",
                response_detail=f"Estado actualizado a {mapped}",
                project_id=task.project_id,
            )
        )
        db.commit()
        return {"status": "updated", "task_id": task.id, "previous_status": prev, "new_status": mapped}

    return {"status": "no_change", "task_id": task.id, "kanban_status": task.kanban_status}


@router.head("/api/webhooks/trello")
def trello_webhook_handshake():
    """Trello exige un HTTP HEAD con respuesta 200 OK al registrar cualquier webhook en /1/tokens/{token}/webhooks."""
    return Response(status_code=status.HTTP_200_OK)


@router.post("/api/webhooks/trello")
async def receive_trello_webhook(
    request: Request,
    x_trello_webhook: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    """Receptor entrante de Webhooks de Trello con verificación HMAC-SHA1 opcional y sincronización de lista (idList)."""
    raw_body = await request.body()
    cfg = _get_integ_cfg(db)
    api_secret = cfg.get("trello_api_secret") or ""
    callback_url = cfg.get("trello_callback_url") or ""

    if api_secret and callback_url:
        digest = hmac.new(api_secret.encode("utf-8"), raw_body + callback_url.encode("utf-8"), hashlib.sha1).digest()
        expected_sig = base64.b64encode(digest).decode("ascii")
        if not hmac.compare_digest(x_trello_webhook or "", expected_sig):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Firma x-trello-webhook HMAC-SHA1 inválida")

    body = json.loads(raw_body.decode("utf-8"))
    action_data = (body.get("action") or {}).get("data") or {}
    card_id = (action_data.get("card") or {}).get("id") or body.get("card_id")
    list_after_id = (action_data.get("listAfter") or {}).get("id") or body.get("idList")
    list_after_name = (action_data.get("listAfter") or {}).get("name") or ""

    if not card_id:
        raise HTTPException(status_code=400, detail="Payload Trello sin 'action.data.card.id'")

    task = db.scalar(select(WbsTask).where(WbsTask.external_trello_card_id == card_id))
    if not task:
        return {"status": "ignored", "reason": f"Ninguna tarea vinculada a tarjeta Trello {card_id}"}

    # Invertir el mapa estado -> idList configurado (o usar nombre de lista)
    list_map = cfg.get("trello_list_map") or {}
    inv_map = {str(v): k for k, v in list_map.items()}
    mapped = inv_map.get(str(list_after_id)) or REVERSE_JIRA_STATUS_MAP.get(list_after_name.strip().lower())

    prev = task.kanban_status
    if mapped and mapped != prev:
        task.kanban_status = mapped
        log_audit(
            db,
            entity_type="WBS_TASK",
            entity_id=task.id,
            project_id=task.project_id,
            action="TRELLO_WEBHOOK_SYNC",
            actor_id=None,
            previous_state=prev,
            new_state=mapped,
            metadata={"trello_card_id": card_id, "idList": list_after_id},
        )
        db.add(
            IntegrationOutbox(
                channel="TRELLO_WEBHOOK_IN",
                event_type=(body.get("action") or {}).get("type", "updateCard"),
                recipient_or_target=f"WbsTask #{task.id} ({card_id})",
                subject=f"Sincronización entrante Trello {card_id}: {prev} → {mapped}",
                payload_json=json.dumps(body, ensure_ascii=False),
                status="SENT",
                response_detail=f"Estado actualizado a {mapped}",
                project_id=task.project_id,
            )
        )
        db.commit()
        return {"status": "updated", "task_id": task.id, "previous_status": prev, "new_status": mapped}

    return {"status": "no_change", "task_id": task.id, "kanban_status": task.kanban_status}
