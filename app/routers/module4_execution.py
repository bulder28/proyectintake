"""Módulo 4: Ejecución técnica (Kanban/SDLC + 5 eventos Scrum), Timesheets, alertas y Escudo formal de Control de Cambios."""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.automations import run_automations_for_event
from app.auth import get_current_user, log_audit, require_roles, verify_project_path_access
from app.database import get_db
from app.integrations import dispatch_event, get_config_value
from app.routers.jira_pro import DEFAULT_SLA_TARGETS, VALID_PRIORITIES, compute_task_sla
from app.models import (
    ChangeRequest,
    Project,
    Requirement,
    RtmLink,
    Sprint,
    SprintEvent,
    SystemAlert,
    TaskDependency,
    TimesheetEntry,
    User,
    WbsTask,
)
from app.rules import analyze_rtm_impact, check_and_emit_project_alerts

DEFAULT_WIP_LIMITS = {"READY": 6, "IN_PROGRESS": 2, "CODE_REVIEW": 2, "QA_INTERNAL": 3}

router = APIRouter(
    prefix="/api/projects/{project_id}/execution",
    tags=["Módulo 4: Ejecución y Control de Cambios"],
    dependencies=[Depends(verify_project_path_access)],
)

VALID_KANBAN = {"BACKLOG", "READY", "IN_PROGRESS", "CODE_REVIEW", "QA_INTERNAL", "DONE", "BLOCKED"}
VALID_SDLC_PHASES = {"PLANNING", "ANALYSIS", "DESIGN", "CODING", "TESTING", "DEPLOYMENT", "MAINTENANCE"}
VALID_SCRUM_EVENTS = {"SPRINT_PLANNING", "DAILY_LOG", "INCREMENT_DEV", "SPRINT_REVIEW", "RETROSPECTIVE"}


class TaskStatusUpdate(BaseModel):
    kanban_status: str


class TaskFullUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    sdlc_phase: str | None = None
    assignee_id: int | None = None
    milestone_id: int | None = None
    sprint_id: int | None = None
    start_date: date | None = None
    end_date: date | None = None
    estimated_hours: float | None = Field(default=None, gt=0)
    kanban_status: str | None = None
    priority: str | None = None
    component: str | None = None
    sla_hours: int | None = Field(default=None, ge=0, le=720)


class SprintCreate(BaseModel):
    goal: str = Field(..., min_length=3)
    start_date: date
    end_date: date


class SprintEventCreate(BaseModel):
    event_type: str  # SPRINT_PLANNING | DAILY_LOG | INCREMENT_DEV | SPRINT_REVIEW | RETROSPECTIVE
    event_date: date
    summary: str = Field(..., min_length=5)
    attendees: list[str] = Field(default_factory=list)
    action_items: list[str] = Field(default_factory=list)


class TimesheetCreate(BaseModel):
    task_id: int
    work_date: date
    hours: float = Field(..., gt=0, le=24)
    notes: str = ""


class InternalTestsConfirmation(BaseModel):
    internal_tests_passed: bool


class ChangeRequestCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5)
    justification: str = Field(..., min_length=5)
    affected_requirement_ids: list[int] = Field(default_factory=list)


class ChangeImpactAnalysis(BaseModel):
    impact_hours: float = Field(..., ge=0)
    impact_days_delay: int = Field(..., ge=0)
    technical_analysis_notes: str = Field(..., min_length=5)


class ChangeDecision(BaseModel):
    decision: str  # APPROVED_EXTEND | APPROVED_SWAP | REJECTED
    swapped_out_requirement_id: int | None = None
    decision_notes: str = Field(..., min_length=3)


def _get_proj(db: Session, project_id: int) -> Project:
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    return proj


@router.get("")
def get_execution_board(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _get_proj(db, project_id)
    all_users = db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.id)).all()
    users = {u.id: u.full_name for u in all_users}
    assignable_users = [
        {"id": u.id, "full_name": u.full_name, "role": u.role}
        for u in all_users
        if u.role in ("INTERNAL_DEVELOPER", "PMO_EXECUTIVE") or u.department_id == proj.department_id
    ]
    tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id).order_by(WbsTask.id)).all()
    sprints = db.scalars(select(Sprint).where(Sprint.project_id == proj.id).order_by(Sprint.sprint_number)).all()
    sprint_ids = [s.id for s in sprints]
    events = (
        db.scalars(select(SprintEvent).where(SprintEvent.sprint_id.in_(sprint_ids)).order_by(SprintEvent.event_date.desc())).all()
        if sprint_ids
        else []
    )
    timesheets = db.scalars(
        select(TimesheetEntry).where(TimesheetEntry.project_id == proj.id).order_by(TimesheetEntry.work_date.desc())
    ).all()
    crs = db.scalars(
        select(ChangeRequest).where(ChangeRequest.project_id == proj.id).order_by(ChangeRequest.created_at.desc())
    ).all()
    alerts = db.scalars(
        select(SystemAlert).where(SystemAlert.project_id == proj.id, SystemAlert.is_resolved.is_(False))
    ).all()

    # Mapeo tarea -> códigos de requisito en RTM y conteo de tareas bloqueadas aguas abajo
    req_map = {r.id: r.req_code for r in db.scalars(select(Requirement).where(Requirement.project_id == proj.id)).all()}
    rtm_task_links = db.scalars(
        select(RtmLink).where(RtmLink.project_id == proj.id, RtmLink.target_type == "WBS_TASK")
    ).all()
    reqs_by_task: dict[int, list[str]] = {}
    for lk in rtm_task_links:
        if lk.requirement_id in req_map:
            reqs_by_task.setdefault(lk.target_id, []).append(req_map[lk.requirement_id])

    task_ids = [t.id for t in tasks]
    deps = (
        db.scalars(select(TaskDependency).where(TaskDependency.predecessor_task_id.in_(task_ids))).all()
        if task_ids
        else []
    )
    blocks_count: dict[int, int] = {}
    for d in deps:
        blocks_count[d.predecessor_task_id] = blocks_count.get(d.predecessor_task_id, 0) + 1

    wip_limits = get_config_value(db, "kanban_wip_limits", DEFAULT_WIP_LIMITS)
    sla_targets = get_config_value(db, "sla_targets", DEFAULT_SLA_TARGETS) or DEFAULT_SLA_TARGETS
    now_utc = datetime.now(timezone.utc)

    total_actual_hours = round(sum(t.hours for t in timesheets), 2)
    pct_consumed = round((total_actual_hours / proj.baseline_hours) * 100, 1) if proj.baseline_hours > 0 else 0.0

    return {
        "scope_baseline_locked": proj.scope_baseline_locked,
        "plan_baseline_locked": proj.plan_baseline_locked,
        "delivery_methodology": proj.delivery_methodology,
        "feature_freeze_date": str(proj.feature_freeze_date) if proj.feature_freeze_date else None,
        "internal_tests_passed": proj.internal_tests_passed,
        "wip_limits": wip_limits,
        "time_summary": {
            "baseline_hours": proj.baseline_hours,
            "actual_hours": total_actual_hours,
            "percent_consumed": pct_consumed,
            "baseline_cost": proj.baseline_cost,
        },
        "assignable_users": assignable_users,
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "sdlc_phase": t.sdlc_phase,
                "sprint_id": t.sprint_id,
                "assignee_id": t.assignee_id,
                "assignee_name": users.get(t.assignee_id, "Sin asignar") if t.assignee_id else "Sin asignar",
                "start_date": str(t.start_date),
                "end_date": str(t.end_date),
                "estimated_hours": t.estimated_hours,
                "actual_hours": t.actual_hours,
                "kanban_status": t.kanban_status,
                "priority": t.priority or "MEDIUM",
                "component": t.component or "",
                "sla_hours": t.sla_hours or 0,
                "sla": compute_task_sla(t, sla_targets),
                "days_in_column": max(
                    0,
                    (
                        now_utc
                        - (
                            (t.status_changed_at or t.created_at)
                            if (t.status_changed_at or t.created_at).tzinfo is not None
                            else (t.status_changed_at or t.created_at).replace(tzinfo=timezone.utc)
                        )
                    ).days,
                ),
                "is_critical_bugfix": t.is_critical_bugfix,
                "change_request_id": t.change_request_id,
                "external_jira_key": t.external_jira_key,
                "external_trello_card_id": t.external_trello_card_id,
                "blocks_downstream_count": blocks_count.get(t.id, 0),
                "rtm_requirements": reqs_by_task.get(t.id, []),
            }
            for t in tasks
        ],
        "sprints": [
            {
                "id": s.id,
                "sprint_number": s.sprint_number,
                "goal": s.goal,
                "start_date": str(s.start_date),
                "end_date": str(s.end_date),
                "status": s.status,
                "events": [
                    {
                        "id": e.id,
                        "event_type": e.event_type,
                        "event_date": str(e.event_date),
                        "summary": e.summary,
                        "attendees": json.loads(e.attendees_json or "[]"),
                        "action_items": json.loads(e.action_items_json or "[]"),
                        "author_name": users.get(e.author_id, ""),
                    }
                    for e in events
                    if e.sprint_id == s.id
                ],
            }
            for s in sprints
        ],
        "timesheets": [
            {
                "id": ts.id,
                "task_id": ts.task_id,
                "user_name": users.get(ts.user_id, ""),
                "work_date": str(ts.work_date),
                "hours": ts.hours,
                "notes": ts.notes,
            }
            for ts in timesheets
        ],
        "change_requests": [
            {
                "id": cr.id,
                "cr_code": cr.cr_code,
                "title": cr.title,
                "description": cr.description,
                "justification": cr.justification,
                "requested_by": users.get(cr.requested_by, ""),
                "affected_requirement_ids": json.loads(cr.affected_requirement_ids_json or "[]"),
                "impacted_design_ids": json.loads(cr.impacted_design_ids_json or "[]"),
                "impacted_task_ids": json.loads(cr.impacted_task_ids_json or "[]"),
                "impacted_uat_ids": json.loads(cr.impacted_uat_ids_json or "[]"),
                "impact_hours": cr.impact_hours,
                "impact_cost": cr.impact_cost,
                "impact_days_delay": cr.impact_days_delay,
                "technical_analysis_notes": cr.technical_analysis_notes,
                "status": cr.status,
                "swapped_out_requirement_id": cr.swapped_out_requirement_id,
                "decided_by": users.get(cr.decided_by, "") if cr.decided_by else None,
                "decision_notes": cr.decision_notes,
                "created_at": cr.created_at.isoformat(),
            }
            for cr in crs
        ],
        "alerts": [
            {
                "id": a.id,
                "alert_type": a.alert_type,
                "severity": a.severity,
                "message": a.message,
                "created_at": a.created_at.isoformat(),
            }
            for a in alerts
        ],
    }


def _enforce_wip_limit(db: Session, project_id: int, target_status: str, moving_task_id: int) -> None:
    """Protege el foco del desarrollador aplicando límites WIP configurables por columna Kanban."""
    wip_limits = get_config_value(db, "kanban_wip_limits", DEFAULT_WIP_LIMITS)
    limit = wip_limits.get(target_status)
    if limit is None or int(limit) <= 0:
        return
    current_count = (
        db.scalar(
            select(func.count(WbsTask.id)).where(
                WbsTask.project_id == project_id,
                WbsTask.kanban_status == target_status,
                WbsTask.id != moving_task_id,
            )
        )
        or 0
    )
    if current_count >= int(limit):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"LÍMITE WIP ALCANZADO en columna {target_status} ({current_count}/{limit}): "
                "finalice o desbloquee una tarea en curso antes de iniciar otra para evitar fragmentación."
            ),
        )


@router.patch("/tasks/{task_id}/status")
def update_task_status(
    project_id: int,
    task_id: int,
    payload: TaskStatusUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "mover tareas en el tablero de ejecución")
    proj = _get_proj(db, project_id)
    task = db.get(WbsTask, task_id)
    if not task or task.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")
    if payload.kanban_status not in VALID_KANBAN:
        raise HTTPException(status_code=400, detail=f"Estado inválido. Use uno de: {', '.join(sorted(VALID_KANBAN))}")
    prev = task.kanban_status
    if payload.kanban_status != prev:
        _enforce_wip_limit(db, proj.id, payload.kanban_status, task.id)
        task.status_changed_at = datetime.now(timezone.utc)
        if payload.kanban_status == "DONE":
            task.completed_at = datetime.now(timezone.utc)
        elif prev == "DONE":
            task.completed_at = None
    task.kanban_status = payload.kanban_status
    check_and_emit_project_alerts(db, proj)
    triggered_rules = run_automations_for_event(
        db,
        trigger_event="TASK_STATUS_CHANGED",
        project_id=proj.id,
        context={
            "task_id": task.id,
            "task_title": task.title,
            "milestone_id": task.milestone_id,
            "from_status": prev,
            "to_status": task.kanban_status,
            "summary": f"Tarea {proj.project_code}-T{task.id} ({task.title}) cambió {prev} → {task.kanban_status}",
        },
    )
    log_audit(
        db,
        entity_type="WBS_TASK",
        entity_id=task.id,
        project_id=proj.id,
        action="TASK_STATUS_CHANGED",
        actor_id=user.id,
        previous_state=prev,
        new_state=task.kanban_status,
    )
    db.commit()
    return {"id": task.id, "kanban_status": task.kanban_status, "automations_triggered": triggered_rules}


@router.patch("/tasks/{task_id}")
def update_task_details(
    project_id: int,
    task_id: int,
    payload: TaskFullUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Edición completa o inline tipo Excel de una tarea (con validación de capacidad semanal, WIP y automatizaciones)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "editar detalles y fechas de tareas")
    proj = _get_proj(db, project_id)
    task = db.get(WbsTask, task_id)
    if not task or task.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")

    data = payload.model_dump(exclude_unset=True)
    if "title" in data:
        cleaned_title = (data["title"] or "").strip()
        if len(cleaned_title) < 2:
            raise HTTPException(status_code=400, detail="El título de la tarea debe tener al menos 2 caracteres.")
        data["title"] = cleaned_title

    if "sdlc_phase" in data and data["sdlc_phase"] not in VALID_SDLC_PHASES:
        raise HTTPException(status_code=400, detail="Fase SDLC inválida.")
    if "priority" in data:
        p_norm = (data["priority"] or "MEDIUM").upper()
        if p_norm not in VALID_PRIORITIES:
            raise HTTPException(status_code=400, detail="Prioridad inválida (use CRITICAL, HIGH, MEDIUM o LOW).")
        data["priority"] = p_norm
    if "component" in data:
        data["component"] = (data["component"] or "").strip()[:80]

    if "assignee_id" in data and data["assignee_id"] is not None:
        assignee_obj = db.get(User, data["assignee_id"])
        if not assignee_obj or not assignee_obj.is_active:
            raise HTTPException(status_code=400, detail="El responsable seleccionado no existe o está inactivo.")

    new_start = data.get("start_date", task.start_date)
    new_end = data.get("end_date", task.end_date)
    new_hours = data.get("estimated_hours", task.estimated_hours)
    new_assignee_id = data.get("assignee_id", task.assignee_id)
    if new_end < new_start:
        raise HTTPException(status_code=400, detail="La fecha de fin no puede ser anterior a la de inicio.")

    prev_status = task.kanban_status
    if "kanban_status" in data and data["kanban_status"] not in VALID_KANBAN:
        raise HTTPException(status_code=400, detail="Estado Kanban inválido.")
    if "kanban_status" in data and data["kanban_status"] != task.kanban_status:
        _enforce_wip_limit(db, proj.id, data["kanban_status"], task.id)

    # Revalida capacidad semanal si cambian fechas, horas o responsable (cuando el responsable es desarrollador)
    assignee_user = db.get(User, new_assignee_id) if new_assignee_id else None
    if (
        assignee_user
        and assignee_user.role == "INTERNAL_DEVELOPER"
        and any(k in data for k in ("start_date", "end_date", "estimated_hours", "assignee_id"))
    ):
        from app.rules import compute_developer_weekly_load

        cap = compute_developer_weekly_load(
            db,
            new_assignee_id,
            exclude_task_id=task.id,
            extra_task={
                "project_code": proj.project_code,
                "project_title": proj.title,
                "title": data.get("title", task.title),
                "start_date": new_start,
                "end_date": new_end,
                "estimated_hours": new_hours,
            },
        )
        if cap["has_overload"]:
            overloaded = ", ".join(
                f"{w['week']}: {w['allocated_hours']}h / {w['capacity_hours']}h" for w in cap["overloaded_weeks"]
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"BLOQUEO DE CAPACIDAD: El ajuste supera la capacidad semanal disponible ({overloaded}).",
            )

    for k, v in data.items():
        setattr(task, k, v)
    if "kanban_status" in data and data["kanban_status"] != prev_status:
        task.status_changed_at = datetime.now(timezone.utc)
        if data["kanban_status"] == "DONE":
            task.completed_at = datetime.now(timezone.utc)
        elif prev_status == "DONE":
            task.completed_at = None

    check_and_emit_project_alerts(db, proj)
    triggered_rules: list[str] = []
    if "kanban_status" in data and data["kanban_status"] != prev_status:
        triggered_rules = run_automations_for_event(
            db,
            trigger_event="TASK_STATUS_CHANGED",
            project_id=proj.id,
            context={
                "task_id": task.id,
                "task_title": task.title,
                "milestone_id": task.milestone_id,
                "from_status": prev_status,
                "to_status": task.kanban_status,
                "summary": f"Tarea {proj.project_code}-T{task.id} ({task.title}) cambió {prev_status} → {task.kanban_status}",
            },
        )
    log_audit(
        db,
        entity_type="WBS_TASK",
        entity_id=task.id,
        project_id=proj.id,
        action="TASK_UPDATED",
        actor_id=user.id,
        metadata={"fields": list(data.keys())},
    )
    db.commit()
    db.refresh(task)
    assignee_name = assignee_user.full_name if assignee_user else "Sin asignar"
    return {
        "id": task.id,
        "title": task.title,
        "sdlc_phase": task.sdlc_phase,
        "assignee_id": task.assignee_id,
        "assignee_name": assignee_name,
        "start_date": str(task.start_date),
        "end_date": str(task.end_date),
        "estimated_hours": task.estimated_hours,
        "actual_hours": task.actual_hours,
        "kanban_status": task.kanban_status,
        "priority": task.priority or "MEDIUM",
        "component": task.component or "",
        "sla_hours": task.sla_hours or 0,
        "sprint_id": task.sprint_id,
        "automations_triggered": triggered_rules,
    }


@router.delete("/tasks/{task_id}")
def delete_wbs_task(
    project_id: int,
    task_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Elimina una tarea EDT y sus vínculos dependientes (dependencias, timesheets, enlaces RTM)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "eliminar tareas del proyecto")
    proj = _get_proj(db, project_id)
    task = db.get(WbsTask, task_id)
    if not task or task.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada")

    title_snap = task.title
    # Limpiar vínculos manuales antes de borrar la tarea
    for dep in db.scalars(
        select(TaskDependency).where((TaskDependency.predecessor_task_id == task.id) | (TaskDependency.successor_task_id == task.id))
    ).all():
        db.delete(dep)
    for lk in db.scalars(
        select(RtmLink).where(RtmLink.project_id == proj.id, RtmLink.target_type == "WBS_TASK", RtmLink.target_id == task.id)
    ).all():
        db.delete(lk)
    for ts in db.scalars(select(TimesheetEntry).where(TimesheetEntry.task_id == task.id)).all():
        db.delete(ts)

    db.delete(task)
    log_audit(
        db,
        entity_type="WBS_TASK",
        entity_id=task_id,
        project_id=proj.id,
        action="TASK_DELETED",
        actor_id=user.id,
        metadata={"title": title_snap},
    )
    db.commit()
    return {"status": "deleted", "id": task_id}


@router.post("/sprints", status_code=status.HTTP_201_CREATED)
def create_sprint(
    project_id: int,
    payload: SprintCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER"], "crear sprints Scrum")
    proj = _get_proj(db, project_id)
    if payload.end_date <= payload.start_date:
        raise HTTPException(status_code=400, detail="La fecha de fin del sprint debe ser posterior a la de inicio.")
    count = db.scalar(select(func.count(Sprint.id)).where(Sprint.project_id == proj.id)) or 0
    sprint = Sprint(
        project_id=proj.id,
        sprint_number=count + 1,
        goal=payload.goal.strip(),
        start_date=payload.start_date,
        end_date=payload.end_date,
        status="ACTIVE",
    )
    db.add(sprint)
    db.commit()
    db.refresh(sprint)
    return {"id": sprint.id, "sprint_number": sprint.sprint_number}


@router.post("/sprints/{sprint_id}/events", status_code=status.HTTP_201_CREATED)
def add_sprint_event(
    project_id: int,
    sprint_id: int,
    payload: SprintEventCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "DEPARTMENT_REQUESTER"], "registrar eventos Scrum")
    sprint = db.get(Sprint, sprint_id)
    if not sprint or sprint.project_id != project_id:
        raise HTTPException(status_code=404, detail="Sprint no encontrado")
    if payload.event_type not in VALID_SCRUM_EVENTS:
        raise HTTPException(status_code=400, detail=f"Evento Scrum inválido. Use: {', '.join(sorted(VALID_SCRUM_EVENTS))}")
    ev = SprintEvent(
        sprint_id=sprint.id,
        event_type=payload.event_type,
        event_date=payload.event_date,
        summary=payload.summary.strip(),
        attendees_json=json.dumps(payload.attendees, ensure_ascii=False),
        action_items_json=json.dumps(payload.action_items, ensure_ascii=False),
        author_id=user.id,
    )
    db.add(ev)
    db.commit()
    db.refresh(ev)
    return {"id": ev.id, "event_type": ev.event_type}


@router.post("/timesheets", status_code=status.HTTP_201_CREATED)
def log_timesheet(
    project_id: int,
    payload: TimesheetCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER"], "imputar horas en timesheets")
    proj = _get_proj(db, project_id)
    task = db.get(WbsTask, payload.task_id)
    if not task or task.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada en este proyecto")

    entry = TimesheetEntry(
        project_id=proj.id,
        task_id=task.id,
        user_id=user.id,
        work_date=payload.work_date,
        hours=payload.hours,
        notes=payload.notes.strip(),
    )
    db.add(entry)
    task.actual_hours = round(task.actual_hours + payload.hours, 2)
    db.flush()

    alerts = check_and_emit_project_alerts(db, proj)
    db.commit()
    return {
        "id": entry.id,
        "task_actual_hours": task.actual_hours,
        "alerts_triggered": [a.message for a in alerts],
    }


@router.put("/internal-tests")
def set_internal_tests_status(
    project_id: int,
    payload: InternalTestsConfirmation,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER"], "confirmar pruebas técnicas internas (unitarias, integración y seguridad)")
    proj = _get_proj(db, project_id)
    proj.internal_tests_passed = payload.internal_tests_passed
    log_audit(
        db,
        entity_type="PROJECT",
        entity_id=proj.id,
        project_id=proj.id,
        action="INTERNAL_TESTS_UPDATED",
        actor_id=user.id,
        metadata={"internal_tests_passed": proj.internal_tests_passed},
    )
    db.commit()
    return {"internal_tests_passed": proj.internal_tests_passed}


@router.post("/change-requests", status_code=status.HTTP_201_CREATED)
def create_change_request(
    project_id: int,
    payload: ChangeRequestCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Escudo de Control de Cambios: crea solicitud y consulta automáticamente la RTM para pre-calcular el grafo de impacto."""
    require_roles(
        user,
        ["DEPARTMENT_REQUESTER", "INTERNAL_DEVELOPER", "PMO_EXECUTIVE"],
        "registrar una Solicitud de Cambio",
    )
    proj = _get_proj(db, project_id)
    count = db.scalar(select(func.count(ChangeRequest.id)).where(ChangeRequest.project_id == proj.id)) or 0
    cr_code = f"CR-{count + 1:03d}"

    rtm_impact = analyze_rtm_impact(db, proj.id, payload.affected_requirement_ids)

    cr = ChangeRequest(
        project_id=proj.id,
        cr_code=cr_code,
        requested_by=user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        justification=payload.justification.strip(),
        affected_requirement_ids_json=json.dumps(payload.affected_requirement_ids),
        impacted_design_ids_json=json.dumps(rtm_impact["design_ids"]),
        impacted_task_ids_json=json.dumps(rtm_impact["task_ids"]),
        impacted_uat_ids_json=json.dumps(rtm_impact["uat_ids"]),
        status="SUBMITTED",
    )
    db.add(cr)
    db.flush()
    for req_id in payload.affected_requirement_ids:
        db.add(RtmLink(project_id=proj.id, requirement_id=req_id, target_type="CHANGE_REQUEST", target_id=cr.id))

    log_audit(
        db,
        entity_type="CHANGE_REQUEST",
        entity_id=cr.id,
        project_id=proj.id,
        action="CHANGE_REQUEST_SUBMITTED",
        actor_id=user.id,
        new_state="SUBMITTED",
        metadata={"cr_code": cr_code, "rtm_impact": rtm_impact},
    )
    dispatch_event(
        db,
        event_type="CHANGE_REQUEST_SUBMITTED",
        subject=f"[{proj.project_code}] Nueva Solicitud de Cambio {cr_code}: {cr.title}",
        payload={"project_code": proj.project_code, "cr_code": cr_code, "rtm_impact": rtm_impact},
        project_id=proj.id,
    )
    db.commit()
    db.refresh(cr)
    return {"id": cr.id, "cr_code": cr.cr_code, "status": cr.status, "rtm_impact": rtm_impact}


@router.post("/change-requests/{cr_id}/analyze")
def analyze_change_request(
    project_id: int,
    cr_id: int,
    payload: ChangeImpactAnalysis,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """El desarrollador interno cuantifica horas, coste interno y días de impacto consultando la RTM."""
    require_roles(user, ["INTERNAL_DEVELOPER"], "ejecutar análisis de impacto técnico de Solicitud de Cambio")
    proj = _get_proj(db, project_id)
    cr = db.get(ChangeRequest, cr_id)
    if not cr or cr.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Solicitud de Cambio no encontrada")
    if cr.status not in ("SUBMITTED", "UNDER_IMPACT_ANALYSIS"):
        raise HTTPException(status_code=400, detail=f"Estado no analizable: {cr.status}")

    req_ids = json.loads(cr.affected_requirement_ids_json or "[]")
    rtm_impact = analyze_rtm_impact(db, proj.id, req_ids)
    cr.impacted_design_ids_json = json.dumps(rtm_impact["design_ids"])
    cr.impacted_task_ids_json = json.dumps(rtm_impact["task_ids"])
    cr.impacted_uat_ids_json = json.dumps(rtm_impact["uat_ids"])

    cr.impact_hours = payload.impact_hours
    cr.impact_cost = round(payload.impact_hours * (user.hourly_internal_rate or 65.0), 2)
    cr.impact_days_delay = payload.impact_days_delay
    cr.technical_analysis_notes = payload.technical_analysis_notes.strip()
    cr.analyzed_by = user.id
    cr.status = "PENDING_APPROVAL"

    log_audit(
        db,
        entity_type="CHANGE_REQUEST",
        entity_id=cr.id,
        project_id=proj.id,
        action="CHANGE_REQUEST_ANALYZED",
        actor_id=user.id,
        new_state="PENDING_APPROVAL",
        metadata={"impact_hours": cr.impact_hours, "impact_cost": cr.impact_cost, "impact_days": cr.impact_days_delay},
    )
    db.commit()
    return {
        "id": cr.id,
        "cr_code": cr.cr_code,
        "status": cr.status,
        "impact_hours": cr.impact_hours,
        "impact_cost": cr.impact_cost,
        "impact_days_delay": cr.impact_days_delay,
        "rtm_impact": rtm_impact,
    }


@router.get("/change-requests/{cr_id}/swap-candidates")
def get_swap_candidates(
    project_id: int,
    cr_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Evalúa criterios exactos de intercambio de requisitos (MoSCoW, horas liberadas vs CR, estado y bloqueo de dependencias)."""
    proj = _get_proj(db, project_id)
    cr = db.get(ChangeRequest, cr_id)
    if not cr or cr.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Solicitud de Cambio no encontrada")

    reqs = db.scalars(
        select(Requirement).where(
            Requirement.project_id == proj.id,
            Requirement.status.notin_(["DEFERRED", "SWAPPED_OUT", "VERIFIED"]),
        )
    ).all()
    links = db.scalars(
        select(RtmLink).where(RtmLink.project_id == proj.id, RtmLink.target_type == "WBS_TASK")
    ).all()
    tasks = {t.id: t for t in db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id)).all()}
    deps = db.scalars(select(TaskDependency)).all()
    predecessors = {d.predecessor_task_id for d in deps}

    moscow_rank = {"COULD": 1, "SHOULD": 2, "MUST": 3, "WONT": 0}
    candidates = []
    for r in reqs:
        linked_tasks = [tasks[lk.target_id] for lk in links if lk.requirement_id == r.id and lk.target_id in tasks]
        pending_tasks = [t for t in linked_tasks if t.kanban_status != "DONE"]
        freed_hours = round(sum(t.estimated_hours for t in pending_tasks), 2)
        blocks_others = any(t.id in predecessors for t in pending_tasks)
        all_done = len(linked_tasks) > 0 and len(pending_tasks) == 0
        net_delta = round(cr.impact_hours - freed_hours, 2)

        eligible = not all_done
        reasons = []
        if r.moscow_priority == "MUST":
            reasons.append("Prioridad MUST: requiere autorización PMO")
        if blocks_others:
            reasons.append("Bloquea tareas posteriores (dependencia)")
        if all_done:
            reasons.append("Ya implementado al 100% (no intercambiable)")
        if freed_hours < cr.impact_hours:
            reasons.append(f"Libera {freed_hours}h frente a {cr.impact_hours}h del cambio (+{net_delta}h netas)")
        else:
            reasons.append(f"Equilibrio de capacidad óptimo (libera {freed_hours}h >= {cr.impact_hours}h)")

        candidates.append(
            {
                "requirement_id": r.id,
                "req_code": r.req_code,
                "title": r.title,
                "moscow_priority": r.moscow_priority,
                "impact_score": r.impact_score,
                "effort_score": r.effort_score,
                "freed_hours": freed_hours,
                "cr_impact_hours": cr.impact_hours,
                "net_hours_delta": net_delta,
                "capacity_balanced": freed_hours >= cr.impact_hours,
                "blocks_downstream": blocks_others,
                "eligible": eligible,
                "requires_pmo": r.moscow_priority == "MUST",
                "recommendation_notes": reasons,
            }
        )

    candidates.sort(key=lambda x: (not x["eligible"], x["blocks_downstream"], moscow_rank.get(x["moscow_priority"], 9), x["net_hours_delta"]))
    return {"cr_code": cr.cr_code, "cr_impact_hours": cr.impact_hours, "candidates": candidates}


@router.post("/change-requests/{cr_id}/decide")
def decide_change_request(
    project_id: int,
    cr_id: int,
    payload: ChangeDecision,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Aprobación formal (SoD: Departamento Solicitante o PMO; nunca auto-aprobación del desarrollador)."""
    require_roles(
        user,
        ["DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"],
        "aprobar o rechazar una Solicitud de Cambio (Separación de Funciones)",
    )
    proj = _get_proj(db, project_id)
    cr = db.get(ChangeRequest, cr_id)
    if not cr or cr.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Solicitud de Cambio no encontrada")
    if cr.status != "PENDING_APPROVAL":
        raise HTTPException(
            status_code=400,
            detail="Toda Solicitud de Cambio exige primero el análisis técnico de impacto antes de aprobarse.",
        )
    if payload.decision not in ("APPROVED_EXTEND", "APPROVED_SWAP", "REJECTED"):
        raise HTTPException(status_code=400, detail="Decisión inválida. Use APPROVED_EXTEND, APPROVED_SWAP o REJECTED.")

    if payload.decision == "APPROVED_SWAP":
        if not payload.swapped_out_requirement_id:
            raise HTTPException(
                status_code=400,
                detail="Al aprobar por intercambio de alcance (APPROVED_SWAP), indique el requisito de menor prioridad a diferir.",
            )
        swap_req = db.get(Requirement, payload.swapped_out_requirement_id)
        if not swap_req or swap_req.project_id != proj.id:
            raise HTTPException(status_code=404, detail="Requisito a intercambiar no encontrado en este proyecto.")
        if swap_req.status in ("VERIFIED", "SWAPPED_OUT"):
            raise HTTPException(
                status_code=400,
                detail=f"El requisito {swap_req.req_code} ya está {swap_req.status} y no puede usarse para intercambio.",
            )
        if swap_req.moscow_priority == "MUST" and user.role != "PMO_EXECUTIVE":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Criterio de intercambio: diferir un requisito MUST del MVP exige aprobación de PMO / Dirección.",
            )
        # Calcular horas liberadas de tareas no terminadas ligadas al requisito intercambiado
        swap_task_ids = db.scalars(
            select(RtmLink.target_id).where(
                RtmLink.project_id == proj.id,
                RtmLink.requirement_id == swap_req.id,
                RtmLink.target_type == "WBS_TASK",
            )
        ).all()
        freed_hours = 0.0
        if swap_task_ids:
            for st in db.scalars(select(WbsTask).where(WbsTask.id.in_(swap_task_ids), WbsTask.kanban_status != "DONE")).all():
                freed_hours += st.estimated_hours
                st.kanban_status = "BACKLOG"
                st.sprint_id = None
        net_extra = max(0.0, round(cr.impact_hours - freed_hours, 2))
        proj.baseline_hours = round(proj.baseline_hours + net_extra, 2)

        swap_req.status = "SWAPPED_OUT"
        swap_req.moscow_priority = "WONT"
        cr.swapped_out_requirement_id = swap_req.id
    elif payload.decision == "APPROVED_EXTEND":
        proj.baseline_hours = round(proj.baseline_hours + cr.impact_hours, 2)
        proj.baseline_cost = round(proj.baseline_cost + cr.impact_cost, 2)
        if proj.target_go_live_date and cr.impact_days_delay > 0:
            proj.target_go_live_date = proj.target_go_live_date + timedelta(days=cr.impact_days_delay)

    cr.status = payload.decision
    cr.decided_by = user.id
    cr.decided_at = datetime.now(timezone.utc)
    cr.decision_notes = payload.decision_notes.strip()

    log_audit(
        db,
        entity_type="CHANGE_REQUEST",
        entity_id=cr.id,
        project_id=proj.id,
        action=f"CHANGE_REQUEST_{payload.decision}",
        actor_id=user.id,
        previous_state="PENDING_APPROVAL",
        new_state=payload.decision,
        metadata={"decision_notes": cr.decision_notes},
    )
    dispatch_event(
        db,
        event_type=f"CHANGE_REQUEST_{payload.decision}",
        subject=f"[{proj.project_code}] Resolución {cr.cr_code}: {payload.decision}",
        payload={"project_code": proj.project_code, "cr_code": cr.cr_code, "decision": payload.decision},
        project_id=proj.id,
    )
    db.commit()
    return {
        "id": cr.id,
        "cr_code": cr.cr_code,
        "status": cr.status,
        "new_baseline_hours": proj.baseline_hours,
        "new_target_go_live_date": str(proj.target_go_live_date) if proj.target_go_live_date else None,
    }
