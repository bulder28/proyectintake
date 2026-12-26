"""Mejoras Jira Pro (2, 3, 5 y 6):
- Mejora 2: Colas SLA visuales con cuenta atrás y semáforo (Admisión M1 + Tareas M4)
- Mejora 3: Constructor de Formularios Dinámicos y Portal de Autoservicio por Departamento
- Mejora 5: Base de Conocimiento / Wiki interna vinculable a tareas (mini-Confluence)
- Mejora 6: Objetivos Estratégicos (OKRs) y Roadmap Trimestral de Cartera (Jira Align)
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import can_access_intake, can_access_project, get_current_user, log_audit, require_roles
from app.database import get_db
from app.integrations import get_config_value, set_config_value
from app.models import (
    CustomForm,
    CustomFormSubmission,
    Department,
    KnowledgeArticle,
    OkrProjectLink,
    Project,
    ProjectIntake,
    StrategicOkr,
    User,
    WbsTask,
)

router = APIRouter(prefix="/api", tags=["Jira Pro: Colas SLA, Formularios, Wiki y OKRs"])

DEFAULT_SLA_TARGETS = {
    "TASK_CRITICAL": 8,
    "TASK_HIGH": 24,
    "TASK_MEDIUM": 72,
    "TASK_LOW": 120,
    "INTAKE_URGENT": 24,
    "INTAKE_STANDARD": 72,
}

VALID_PRIORITIES = {"CRITICAL", "HIGH", "MEDIUM", "LOW"}
VALID_WIKI_CATEGORIES = {"PROCEDIMIENTO", "MANUAL_EQUIPO", "ARQUITECTURA", "ACTA_REUNION", "FAQ", "PRL_SEGURIDAD"}


def _as_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def compute_task_sla(task: WbsTask, sla_targets: dict[str, Any] | None = None) -> dict[str, Any]:
    """Calcula el estado SLA en tiempo real de una tarea (en horas restantes y semáforo)."""
    targets = sla_targets or DEFAULT_SLA_TARGETS
    prio = (task.priority or "MEDIUM").upper()
    target_h = int(task.sla_hours or 0) or int(targets.get(f"TASK_{prio}", 72))
    now = datetime.now(timezone.utc)
    start_ts = _as_utc(task.created_at)

    if task.kanban_status == "DONE":
        end_ts = _as_utc(task.completed_at or now)
        elapsed_h = round(max(0.0, (end_ts - start_ts).total_seconds() / 3600.0), 1)
        return {
            "target_hours": target_h,
            "elapsed_hours": elapsed_h,
            "remaining_hours": round(target_h - elapsed_h, 1),
            "pct_used": min(100, round((elapsed_h / max(1, target_h)) * 100)),
            "status": "COMPLETED",
            "met": elapsed_h <= target_h,
        }

    elapsed_h = round(max(0.0, (now - start_ts).total_seconds() / 3600.0), 1)
    # También considera la fecha fin comprometida si ya está vencida
    today = date.today()
    remaining_h = round(target_h - elapsed_h, 1)
    if task.end_date < today and remaining_h > 0:
        overdue_days = (today - task.end_date).days
        remaining_h = round(-overdue_days * 24.0, 1)

    pct_used = min(100, max(0, round((elapsed_h / max(1, target_h)) * 100)))
    if remaining_h <= 0:
        st = "BREACHED"
        pct_used = 100
    elif remaining_h <= target_h * 0.25 or task.end_date <= today + timedelta(days=1):
        st = "AT_RISK"
    else:
        st = "ON_TRACK"

    return {
        "target_hours": target_h,
        "elapsed_hours": elapsed_h,
        "remaining_hours": remaining_h,
        "pct_used": pct_used,
        "status": st,
        "met": st != "BREACHED",
    }


def compute_intake_sla(intake: ProjectIntake, sla_targets: dict[str, Any] | None = None) -> dict[str, Any]:
    """Calcula el SLA de respuesta de una solicitud en Módulo 1 (Admisión)."""
    targets = sla_targets or DEFAULT_SLA_TARGETS
    target_h = int(targets.get("INTAKE_URGENT", 24) if intake.is_urgent else targets.get("INTAKE_STANDARD", 72))
    now = datetime.now(timezone.utc)
    start_ts = _as_utc(intake.created_at)
    closed_states = {"APPROVED_IN_PORTFOLIO", "REJECTED"}
    elapsed_h = round(max(0.0, (now - start_ts).total_seconds() / 3600.0), 1)

    if intake.status in closed_states:
        return {
            "target_hours": target_h,
            "elapsed_hours": elapsed_h,
            "remaining_hours": round(target_h - elapsed_h, 1),
            "pct_used": min(100, round((elapsed_h / max(1, target_h)) * 100)),
            "status": "COMPLETED",
            "met": True,
        }

    remaining_h = round(target_h - elapsed_h, 1)
    pct_used = min(100, max(0, round((elapsed_h / max(1, target_h)) * 100)))
    if remaining_h <= 0:
        st = "BREACHED"
        pct_used = 100
    elif remaining_h <= target_h * 0.25:
        st = "AT_RISK"
    else:
        st = "ON_TRACK"

    return {
        "target_hours": target_h,
        "elapsed_hours": elapsed_h,
        "remaining_hours": remaining_h,
        "pct_used": pct_used,
        "status": st,
        "met": st != "BREACHED",
    }


# ==============================================================================
# MEJORA 2 · COLAS SLA VISUALES CON CUENTA ATRÁS
# ==============================================================================

class SlaTargetsUpdate(BaseModel):
    TASK_CRITICAL: int = Field(default=8, ge=1, le=720)
    TASK_HIGH: int = Field(default=24, ge=1, le=720)
    TASK_MEDIUM: int = Field(default=72, ge=1, le=720)
    TASK_LOW: int = Field(default=120, ge=1, le=720)
    INTAKE_URGENT: int = Field(default=24, ge=1, le=720)
    INTAKE_STANDARD: int = Field(default=72, ge=1, le=720)


@router.get("/sla/queues")
def get_sla_queues(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Cola consolidada de SLA (Solicitudes Admisión M1 + Tareas Activas M4) filtrada por espacio del usuario."""
    targets = get_config_value(db, "sla_targets", DEFAULT_SLA_TARGETS) or DEFAULT_SLA_TARGETS
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}

    projects = [p for p in db.scalars(select(Project)).all() if can_access_project(user, p)]
    proj_map = {p.id: p for p in projects}

    # Tareas activas accesibles
    task_items = []
    if proj_map:
        tasks = db.scalars(select(WbsTask).where(WbsTask.project_id.in_(list(proj_map.keys())))).all()
        for t in tasks:
            if t.kanban_status == "DONE":
                continue
            p = proj_map[t.project_id]
            sla = compute_task_sla(t, targets)
            task_items.append(
                {
                    "kind": "TASK",
                    "id": t.id,
                    "project_id": p.id,
                    "code": f"{p.project_code}-T{t.id}",
                    "title": t.title,
                    "department_name": depts.get(p.department_id, ""),
                    "assignee_name": users.get(t.assignee_id, "Sin asignar") if t.assignee_id else "Sin asignar",
                    "priority": t.priority or "MEDIUM",
                    "component": t.component or "",
                    "kanban_status": t.kanban_status,
                    "due_date": str(t.end_date),
                    "sla": sla,
                }
            )

    # Solicitudes de admisión pendientes accesibles
    intakes = [i for i in db.scalars(select(ProjectIntake)).all() if can_access_intake(user, i)]
    intake_items = []
    for i in intakes:
        if i.status in ("APPROVED_IN_PORTFOLIO", "REJECTED"):
            continue
        sla = compute_intake_sla(i, targets)
        intake_items.append(
            {
                "kind": "INTAKE",
                "id": i.id,
                "code": f"INT-{i.id:03d}",
                "title": i.title,
                "department_name": depts.get(i.department_id, ""),
                "initiator_name": users.get(i.initiator_id, ""),
                "is_urgent": i.is_urgent,
                "status": i.status,
                "required_deadline": str(i.required_deadline) if i.required_deadline else None,
                "sla": sla,
            }
        )

    task_items.sort(key=lambda x: x["sla"]["remaining_hours"])
    intake_items.sort(key=lambda x: x["sla"]["remaining_hours"])
    all_active = task_items + intake_items
    breached = sum(1 for x in all_active if x["sla"]["status"] == "BREACHED")
    at_risk = sum(1 for x in all_active if x["sla"]["status"] == "AT_RISK")
    on_track = sum(1 for x in all_active if x["sla"]["status"] == "ON_TRACK")
    compliance = round(((len(all_active) - breached) / len(all_active)) * 100, 1) if all_active else 100.0

    return {
        "targets": targets,
        "summary": {
            "total_active": len(all_active),
            "breached": breached,
            "at_risk": at_risk,
            "on_track": on_track,
            "compliance_pct": compliance,
        },
        "tasks": task_items,
        "intakes": intake_items,
    }


@router.put("/sla/targets")
def update_sla_targets(
    payload: SlaTargetsUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "configurar objetivos SLA")
    data = payload.model_dump()
    set_config_value(db, "sla_targets", data)
    log_audit(db, entity_type="SLA_CONFIG", entity_id=0, action="SLA_TARGETS_UPDATED", actor_id=user.id, metadata=data)
    db.commit()
    return {"status": "ok", "targets": data}


# ==============================================================================
# MEJORA 3 · CONSTRUCTOR DE FORMULARIOS DINÁMICOS Y PORTAL DE AUTOSERVICIO
# ==============================================================================

class FormFieldSpec(BaseModel):
    key: str = Field(..., min_length=1, max_length=60)
    label: str = Field(..., min_length=2, max_length=140)
    type: str = "text"  # text | textarea | select | number | checkbox | date
    required: bool = True
    options: list[str] = Field(default_factory=list)


class CustomFormCreate(BaseModel):
    department_id: int
    project_id: int | None = None
    name: str = Field(..., min_length=3, max_length=160)
    description: str = ""
    default_component: str = ""
    default_priority: str = "MEDIUM"
    sla_hours: int = Field(default=24, ge=1, le=720)
    fields: list[FormFieldSpec] = Field(..., min_length=1)


class CustomFormSubmit(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    answers: dict[str, Any] = Field(default_factory=dict)
    is_urgent: bool = False


def _can_access_form(user: User, form: CustomForm) -> bool:
    if user.role in ("PMO_EXECUTIVE", "INTERNAL_DEVELOPER"):
        return True
    return user.department_id == form.department_id


@router.get("/forms")
def list_custom_forms(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    projs = {p.id: p.project_code for p in db.scalars(select(Project)).all()}
    forms = [f for f in db.scalars(select(CustomForm).order_by(CustomForm.id.desc())).all() if _can_access_form(user, f)]
    return [
        {
            "id": f.id,
            "department_id": f.department_id,
            "department_name": depts.get(f.department_id, ""),
            "project_id": f.project_id,
            "project_code": projs.get(f.project_id, "") if f.project_id else "",
            "name": f.name,
            "description": f.description,
            "default_component": f.default_component,
            "default_priority": f.default_priority,
            "sla_hours": f.sla_hours,
            "fields": json.loads(f.fields_json or "[]"),
            "is_active": f.is_active,
            "submissions_count": f.submissions_count,
            "created_at": f.created_at.isoformat(),
        }
        for f in forms
    ]


@router.post("/forms", status_code=status.HTTP_201_CREATED)
def create_custom_form(
    payload: CustomFormCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user.role == "DEPARTMENT_REQUESTER" and user.department_id != payload.department_id:
        raise HTTPException(status_code=403, detail="Solo puede crear formularios para su propio departamento.")
    if payload.default_priority not in VALID_PRIORITIES:
        raise HTTPException(status_code=400, detail="Prioridad inválida.")
    if not db.get(Department, payload.department_id):
        raise HTTPException(status_code=404, detail="Departamento no encontrado.")
    if payload.project_id is not None:
        proj = db.get(Project, payload.project_id)
        if not proj or not can_access_project(user, proj):
            raise HTTPException(status_code=403, detail="Sin acceso al proyecto destino.")

    form = CustomForm(
        department_id=payload.department_id,
        project_id=payload.project_id,
        name=payload.name.strip(),
        description=payload.description.strip(),
        default_component=payload.default_component.strip(),
        default_priority=payload.default_priority,
        sla_hours=payload.sla_hours,
        fields_json=json.dumps([f.model_dump() for f in payload.fields], ensure_ascii=False),
        created_by=user.id,
    )
    db.add(form)
    db.flush()
    log_audit(db, entity_type="CUSTOM_FORM", entity_id=form.id, action="FORM_CREATED", actor_id=user.id, project_id=form.project_id)
    db.commit()
    db.refresh(form)
    return {"id": form.id, "name": form.name, "department_id": form.department_id}


@router.delete("/forms/{form_id}")
def delete_custom_form(form_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    form = db.get(CustomForm, form_id)
    if not form:
        raise HTTPException(status_code=404, detail="Formulario no encontrado")
    if not _can_access_form(user, form):
        raise HTTPException(status_code=403, detail="Sin permiso para eliminar este formulario.")
    db.delete(form)
    db.commit()
    return {"status": "deleted", "id": form_id}


@router.post("/forms/{form_id}/submit", status_code=status.HTTP_201_CREATED)
def submit_custom_form(
    form_id: int,
    payload: CustomFormSubmit,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Recibe una petición del portal departamental y crea automáticamente la tarea en el tablero del proyecto destino."""
    form = db.get(CustomForm, form_id)
    if not form or not form.is_active:
        raise HTTPException(status_code=404, detail="Formulario no encontrado o inactivo.")
    if not _can_access_form(user, form):
        raise HTTPException(status_code=403, detail="Este formulario pertenece a otro departamento.")

    fields = json.loads(form.fields_json or "[]")
    for f in fields:
        if f.get("required") and f.get("type") != "checkbox":
            val = payload.answers.get(f["key"])
            if val is None or str(val).strip() == "":
                raise HTTPException(status_code=400, detail=f"El campo obligatorio '{f['label']}' está vacío.")

    summary_lines = [f"Formulario: {form.name}"]
    for f in fields:
        v = payload.answers.get(f["key"], "")
        if isinstance(v, bool):
            v = "Sí" if v else "No"
        summary_lines.append(f"- {f['label']}: {v}")
    desc_text = "\n".join(summary_lines)

    # Buscar proyecto destino (el configurado o el primero activo del departamento)
    target_proj = db.get(Project, form.project_id) if form.project_id else None
    if not target_proj:
        target_proj = db.scalar(select(Project).where(Project.department_id == form.department_id).order_by(Project.id))

    created_task_id = None
    created_intake_id = None
    created_ref = ""

    if target_proj:
        today = date.today()
        prio = "CRITICAL" if payload.is_urgent else (form.default_priority or "MEDIUM")
        sla_days = max(1, round((form.sla_hours or 24) / 24))
        task = WbsTask(
            project_id=target_proj.id,
            title=payload.title.strip(),
            description=desc_text,
            sdlc_phase="MAINTENANCE" if prio == "CRITICAL" else "CODING",
            assignee_id=target_proj.assigned_developer_id or target_proj.business_owner_id,
            start_date=today,
            end_date=today + timedelta(days=sla_days),
            estimated_hours=4.0,
            kanban_status="READY",
            priority=prio,
            component=form.default_component or "Portal Servicio",
            sla_hours=8 if payload.is_urgent else (form.sla_hours or 24),
            status_changed_at=datetime.now(timezone.utc),
            is_critical_bugfix=payload.is_urgent,
        )
        db.add(task)
        db.flush()
        created_task_id = task.id
        created_ref = f"{target_proj.project_code}-T{task.id}"
    else:
        intake = ProjectIntake(
            department_id=form.department_id,
            initiator_id=user.id,
            title=payload.title.strip(),
            problem_description=desc_text,
            business_case_time_saved="Petición vía Portal de Autoservicio",
            business_case_value_added="Atención estructurada con SLA",
            expected_end_users_json=json.dumps([user.full_name]),
            is_urgent=payload.is_urgent,
            required_deadline=date.today() + timedelta(days=3) if payload.is_urgent else None,
            status="DRAFT_PRELIMINARY",
        )
        db.add(intake)
        db.flush()
        created_intake_id = intake.id
        created_ref = f"INT-{intake.id:03d}"

    sub = CustomFormSubmission(
        form_id=form.id,
        submitted_by=user.id,
        answers_json=json.dumps(payload.answers, ensure_ascii=False),
        created_task_id=created_task_id,
        created_intake_id=created_intake_id,
    )
    form.submissions_count = (form.submissions_count or 0) + 1
    db.add(sub)
    log_audit(
        db,
        entity_type="CUSTOM_FORM_SUBMISSION",
        entity_id=form.id,
        project_id=target_proj.id if target_proj else None,
        action="FORM_SUBMITTED",
        actor_id=user.id,
        metadata={"created_ref": created_ref},
    )
    db.commit()
    db.refresh(sub)
    return {
        "submission_id": sub.id,
        "created_task_id": created_task_id,
        "created_intake_id": created_intake_id,
        "created_ref": created_ref,
        "project_id": target_proj.id if target_proj else None,
    }


@router.get("/forms/{form_id}/submissions")
def list_form_submissions(form_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    form = db.get(CustomForm, form_id)
    if not form or not _can_access_form(user, form):
        raise HTTPException(status_code=403, detail="Sin acceso a las respuestas de este formulario.")
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    rows = db.scalars(
        select(CustomFormSubmission).where(CustomFormSubmission.form_id == form_id).order_by(CustomFormSubmission.created_at.desc()).limit(30)
    ).all()
    return [
        {
            "id": r.id,
            "submitted_by_name": users.get(r.submitted_by, ""),
            "answers": json.loads(r.answers_json or "{}"),
            "created_task_id": r.created_task_id,
            "created_intake_id": r.created_intake_id,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


# ==============================================================================
# MEJORA 5 · BASE DE CONOCIMIENTO / WIKI INTERNA POR ESPACIO (MINI-CONFLUENCE)
# ==============================================================================

class WikiArticlePayload(BaseModel):
    project_id: int | None = None
    department_id: int | None = None
    title: str = Field(..., min_length=3, max_length=200)
    category: str = "PROCEDIMIENTO"
    tags: list[str] = Field(default_factory=list)
    content_md: str = Field(..., min_length=5)
    linked_task_ids: list[int] = Field(default_factory=list)


def _can_access_article(user: User, art: KnowledgeArticle, proj_map: dict[int, Project]) -> bool:
    if user.role in ("PMO_EXECUTIVE", "INTERNAL_DEVELOPER"):
        return True
    if art.project_id is None and art.department_id is None:
        return True  # Guía corporativa global
    if art.project_id and art.project_id in proj_map:
        return can_access_project(user, proj_map[art.project_id])
    return art.department_id == user.department_id


@router.get("/wiki")
def list_wiki_articles(
    project_id: int | None = None,
    category: str | None = None,
    q: str = "",
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    projs = {p.id: p for p in db.scalars(select(Project)).all()}
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}

    stmt = select(KnowledgeArticle).order_by(KnowledgeArticle.updated_at.desc())
    if project_id is not None:
        stmt = stmt.where((KnowledgeArticle.project_id == project_id) | (KnowledgeArticle.project_id.is_(None)))
    if category and category != "ALL":
        stmt = stmt.where(KnowledgeArticle.category == category)

    rows = [a for a in db.scalars(stmt).all() if _can_access_article(user, a, projs)]
    ql = q.strip().lower()
    if ql:
        rows = [
            a
            for a in rows
            if ql in a.title.lower() or ql in a.content_md.lower() or ql in (a.tags_json or "").lower()
        ]

    return [
        {
            "id": a.id,
            "project_id": a.project_id,
            "project_code": projs[a.project_id].project_code if (a.project_id and a.project_id in projs) else "GLOBAL",
            "department_id": a.department_id,
            "department_name": depts.get(a.department_id, "Corporativo STULZ") if a.department_id else "Corporativo STULZ",
            "title": a.title,
            "category": a.category,
            "tags": json.loads(a.tags_json or "[]"),
            "content_md": a.content_md,
            "linked_task_ids": json.loads(a.linked_task_ids_json or "[]"),
            "author_name": users.get(a.author_id, ""),
            "updated_at": a.updated_at.isoformat(),
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


@router.post("/wiki", status_code=status.HTTP_201_CREATED)
def create_wiki_article(
    payload: WikiArticlePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.category not in VALID_WIKI_CATEGORIES:
        raise HTTPException(status_code=400, detail="Categoría de documento inválida.")
    dept_id = payload.department_id
    if payload.project_id is not None:
        proj = db.get(Project, payload.project_id)
        if not proj or not can_access_project(user, proj):
            raise HTTPException(status_code=403, detail="Sin acceso al proyecto seleccionado.")
        dept_id = proj.department_id
    elif user.role == "DEPARTMENT_REQUESTER":
        dept_id = user.department_id

    art = KnowledgeArticle(
        project_id=payload.project_id,
        department_id=dept_id,
        title=payload.title.strip(),
        category=payload.category,
        tags_json=json.dumps([t.strip() for t in payload.tags if t.strip()], ensure_ascii=False),
        content_md=payload.content_md.strip(),
        linked_task_ids_json=json.dumps(payload.linked_task_ids),
        author_id=user.id,
    )
    db.add(art)
    db.flush()
    log_audit(db, entity_type="WIKI_ARTICLE", entity_id=art.id, project_id=art.project_id, action="WIKI_CREATED", actor_id=user.id)
    db.commit()
    db.refresh(art)
    return {"id": art.id, "title": art.title, "category": art.category}


@router.put("/wiki/{article_id}")
def update_wiki_article(
    article_id: int,
    payload: WikiArticlePayload,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    art = db.get(KnowledgeArticle, article_id)
    if not art:
        raise HTTPException(status_code=404, detail="Artículo no encontrado.")
    projs = {p.id: p for p in db.scalars(select(Project)).all()}
    if not _can_access_article(user, art, projs):
        raise HTTPException(status_code=403, detail="Sin acceso para editar este documento.")
    if user.role == "DEPARTMENT_REQUESTER" and art.department_id is None and art.project_id is None:
        raise HTTPException(status_code=403, detail="Solo PMO o Desarrollo pueden editar guías corporativas globales.")
    if payload.category not in VALID_WIKI_CATEGORIES:
        raise HTTPException(status_code=400, detail="Categoría inválida.")

    art.title = payload.title.strip()
    art.category = payload.category
    art.tags_json = json.dumps([t.strip() for t in payload.tags if t.strip()], ensure_ascii=False)
    art.content_md = payload.content_md.strip()
    art.linked_task_ids_json = json.dumps(payload.linked_task_ids)
    art.updated_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": art.id, "title": art.title, "updated_at": art.updated_at.isoformat()}


@router.delete("/wiki/{article_id}")
def delete_wiki_article(article_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    art = db.get(KnowledgeArticle, article_id)
    if not art:
        raise HTTPException(status_code=404, detail="Artículo no encontrado.")
    projs = {p.id: p for p in db.scalars(select(Project)).all()}
    if not _can_access_article(user, art, projs):
        raise HTTPException(status_code=403, detail="Sin acceso a este artículo.")
    if user.role == "DEPARTMENT_REQUESTER" and art.author_id != user.id:
        raise HTTPException(status_code=403, detail="Solo el autor, PMO o Desarrollo pueden eliminar este artículo.")
    db.delete(art)
    db.commit()
    return {"status": "deleted", "id": article_id}


# ==============================================================================
# MEJORA 6 · OBJETIVOS ESTRATÉGICOS (OKRs) Y ROADMAP DE CARTERA (JIRA ALIGN)
# ==============================================================================

class OkrCreate(BaseModel):
    title: str = Field(..., min_length=4, max_length=200)
    description: str = ""
    quarter: str = "2026-Q2"
    owner_name: str = "Dirección / PMO"
    target_metric: str = "Cumplimiento del objetivo"
    target_value: float = Field(default=100.0, gt=0)
    current_value: float = Field(default=0.0, ge=0)
    unit: str = "%"
    project_ids: list[int] = Field(default_factory=list)


class OkrUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    quarter: str | None = None
    current_value: float | None = Field(default=None, ge=0)
    target_value: float | None = Field(default=None, gt=0)
    status: str | None = None


class OkrLinkPayload(BaseModel):
    project_id: int
    weight: float = Field(default=1.0, gt=0)


def _compute_project_completion_pct(db: Session, project_id: int) -> float:
    tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == project_id)).all()
    if not tasks:
        return 0.0
    weights = {"DONE": 1.0, "QA_INTERNAL": 0.85, "CODE_REVIEW": 0.75, "IN_PROGRESS": 0.45, "BLOCKED": 0.2, "READY": 0.0, "BACKLOG": 0.0}
    total_h = sum(float(t.estimated_hours or 1.0) for t in tasks)
    done_h = sum(float(t.estimated_hours or 1.0) * weights.get(t.kanban_status, 0.0) for t in tasks)
    return round((done_h / max(1.0, total_h)) * 100, 1)


@router.get("/okrs")
def list_okrs_and_roadmap(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Devuelve Objetivos Estratégicos (OKRs) con progreso calculado + Roadmap de cartera accesible."""
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    accessible_projs = [p for p in db.scalars(select(Project).order_by(Project.id)).all() if can_access_project(user, p)]
    proj_map = {p.id: p for p in accessible_projs}
    proj_pct = {p.id: _compute_project_completion_pct(db, p.id) for p in accessible_projs}

    okrs = db.scalars(select(StrategicOkr).order_by(StrategicOkr.quarter, StrategicOkr.id)).all()
    links = db.scalars(select(OkrProjectLink)).all()
    links_by_okr: dict[int, list[OkrProjectLink]] = {}
    for lk in links:
        links_by_okr.setdefault(lk.okr_id, []).append(lk)

    out_okrs = []
    for okr in okrs:
        linked_rows = []
        for lk in links_by_okr.get(okr.id, []):
            if lk.project_id in proj_map:
                p = proj_map[lk.project_id]
                linked_rows.append(
                    {
                        "project_id": p.id,
                        "project_code": p.project_code,
                        "title": p.title,
                        "department_name": depts.get(p.department_id, ""),
                        "lifecycle_phase": p.lifecycle_phase,
                        "target_go_live_date": str(p.target_go_live_date) if p.target_go_live_date else None,
                        "completion_pct": proj_pct.get(p.id, 0.0),
                        "weight": lk.weight,
                    }
                )
        # Si es usuario de departamento, solo muestra OKRs que tengan algún proyecto suyo (o sin proyectos vinculados)
        if user.role == "DEPARTMENT_REQUESTER" and links_by_okr.get(okr.id) and not linked_rows:
            continue

        kr_pct = min(100.0, round((okr.current_value / max(0.01, okr.target_value)) * 100, 1))
        if linked_rows:
            w_sum = sum(r["weight"] for r in linked_rows)
            proj_avg = round(sum(r["completion_pct"] * r["weight"] for r in linked_rows) / max(0.01, w_sum), 1)
            blended_pct = round(kr_pct * 0.5 + proj_avg * 0.5, 1) if okr.current_value > 0 else proj_avg
        else:
            proj_avg = 0.0
            blended_pct = kr_pct

        out_okrs.append(
            {
                "id": okr.id,
                "code": okr.code,
                "title": okr.title,
                "description": okr.description,
                "quarter": okr.quarter,
                "owner_name": okr.owner_name,
                "target_metric": okr.target_metric,
                "target_value": okr.target_value,
                "current_value": okr.current_value,
                "unit": okr.unit,
                "status": okr.status,
                "kr_progress_pct": kr_pct,
                "projects_progress_pct": proj_avg,
                "overall_progress_pct": blended_pct,
                "linked_projects": linked_rows,
            }
        )

    roadmap = [
        {
            "id": p.id,
            "project_code": p.project_code,
            "title": p.title,
            "department_name": depts.get(p.department_id, ""),
            "lifecycle_phase": p.lifecycle_phase,
            "flow_track": p.flow_track,
            "start_date": p.created_at.date().isoformat() if p.created_at else date.today().isoformat(),
            "feature_freeze_date": str(p.feature_freeze_date) if p.feature_freeze_date else None,
            "target_go_live_date": str(p.target_go_live_date) if p.target_go_live_date else None,
            "completion_pct": proj_pct.get(p.id, 0.0),
            "baseline_hours": p.baseline_hours,
        }
        for p in accessible_projs
    ]

    return {"okrs": out_okrs, "portfolio_roadmap": roadmap}


@router.post("/okrs", status_code=status.HTTP_201_CREATED)
def create_okr(payload: OkrCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "crear objetivos estratégicos OKR")
    existing_cnt = db.scalars(select(StrategicOkr)).all()
    code = f"OKR-{date.today().year}-{len(existing_cnt) + 1:02d}"
    while db.scalar(select(StrategicOkr).where(StrategicOkr.code == code)):
        code = f"OKR-{date.today().year}-{len(existing_cnt) + 2:02d}"

    okr = StrategicOkr(
        code=code,
        title=payload.title.strip(),
        description=payload.description.strip(),
        quarter=payload.quarter.strip(),
        owner_name=payload.owner_name.strip(),
        target_metric=payload.target_metric.strip(),
        target_value=payload.target_value,
        current_value=payload.current_value,
        unit=payload.unit.strip() or "%",
        status="ACHIEVED" if payload.current_value >= payload.target_value else "ON_TRACK",
    )
    db.add(okr)
    db.flush()
    for pid in payload.project_ids:
        if db.get(Project, pid):
            db.add(OkrProjectLink(okr_id=okr.id, project_id=pid, weight=1.0))
    log_audit(db, entity_type="STRATEGIC_OKR", entity_id=okr.id, action="OKR_CREATED", actor_id=user.id)
    db.commit()
    db.refresh(okr)
    return {"id": okr.id, "code": okr.code, "title": okr.title}


@router.put("/okrs/{okr_id}")
def update_okr(okr_id: int, payload: OkrUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "actualizar objetivos OKR")
    okr = db.get(StrategicOkr, okr_id)
    if not okr:
        raise HTTPException(status_code=404, detail="OKR no encontrado.")
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(okr, k, v)
    if "status" not in data and okr.current_value >= okr.target_value:
        okr.status = "ACHIEVED"
    db.commit()
    return {"id": okr.id, "code": okr.code, "current_value": okr.current_value, "status": okr.status}


@router.post("/okrs/{okr_id}/link-project", status_code=status.HTTP_201_CREATED)
def link_project_to_okr(okr_id: int, payload: OkrLinkPayload, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "vincular proyectos a OKRs")
    if not db.get(StrategicOkr, okr_id) or not db.get(Project, payload.project_id):
        raise HTTPException(status_code=404, detail="OKR o Proyecto no encontrado.")
    exists = db.scalar(
        select(OkrProjectLink).where(OkrProjectLink.okr_id == okr_id, OkrProjectLink.project_id == payload.project_id)
    )
    if not exists:
        db.add(OkrProjectLink(okr_id=okr_id, project_id=payload.project_id, weight=payload.weight))
        db.commit()
    return {"status": "linked", "okr_id": okr_id, "project_id": payload.project_id}


@router.delete("/okrs/{okr_id}")
def delete_okr(okr_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "eliminar objetivos OKR")
    okr = db.get(StrategicOkr, okr_id)
    if not okr:
        raise HTTPException(status_code=404, detail="OKR no encontrado.")
    db.delete(okr)
    db.commit()
    return {"status": "deleted", "id": okr_id}
