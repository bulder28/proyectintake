"""Módulo 3: Planificación de fases (7 fases SDLC), EDT/Gantt, cadencia (Cascada/Scrum + Feature Freeze), costes, capacidad y planes operativos."""

from __future__ import annotations

import json
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user, log_audit, require_roles, verify_project_path_access
from app.database import get_db
from app.models import (
    AsyncUpdate,
    BudgetLine,
    ChangeRequest,
    CommunicationPlan,
    Milestone,
    Project,
    ProjectRisk,
    QualityPlan,
    RtmLink,
    TaskDependency,
    User,
    WbsTask,
)
from app.rules import (
    RECURRENT_RISK_TEMPLATES,
    SDLC_PHASES,
    classify_dependency_risk,
    classify_inherited_risk,
    compute_critical_path,
    compute_developer_weekly_load,
    simulate_schedule_shift,
)

router = APIRouter(
    prefix="/api/projects/{project_id}/planning",
    tags=["Módulo 3: Planificación"],
    dependencies=[Depends(verify_project_path_access)],
)


class MethodologyConfig(BaseModel):
    delivery_methodology: str  # WATERFALL | SCRUM
    sprint_length_weeks: int = Field(default=2, ge=2, le=4)
    feature_freeze_date: date | None = None
    target_go_live_date: date | None = None


class MilestoneCreate(BaseModel):
    name: str = Field(..., min_length=3)
    sdlc_phase: str
    due_date: date
    is_phase_gate: bool = True


class MilestoneGateAction(BaseModel):
    gate_status: str  # PASSED | FAILED | PENDING
    gate_notes: str = ""


class WbsTaskCreate(BaseModel):
    title: str = Field(..., min_length=3)
    description: str = ""
    parent_task_id: int | None = None
    milestone_id: int | None = None
    sprint_id: int | None = None
    sdlc_phase: str = "CODING"
    assignee_id: int | None = None
    start_date: date
    end_date: date
    estimated_hours: float = Field(..., gt=0)
    requirement_ids: list[int] = Field(default_factory=list)
    is_critical_bugfix: bool = False
    change_request_id: int | None = None
    priority: str = "MEDIUM"
    component: str = ""
    sla_hours: int = Field(default=0, ge=0, le=720)


class DependencyCreate(BaseModel):
    predecessor_task_id: int
    successor_task_id: int
    dependency_type: str = "FS"


class WhatIfSimulationRequest(BaseModel):
    task_id: int
    shift_days: int = Field(..., ge=-90, le=180)


class BudgetLineCreate(BaseModel):
    line_type: str  # DEVELOPER | DEPT_REFERENT | SYSADMIN_SECURITY | INFRASTRUCTURE
    description: str = Field(..., min_length=3)
    estimated_hours: float = Field(default=0.0, ge=0)
    unit_rate: float = Field(..., ge=0)


class RiskCreate(BaseModel):
    category: str = "OPERATIONAL"  # OPERATIONAL | TECHNICAL_DEBT | SECURITY | DEPENDENCY | SINGLE_POINT_OF_FAILURE | DOCUMENTATION
    sdlc_phase: str = "PLANNING"
    title: str = Field(..., min_length=3)
    description: str = ""
    owner_name: str = Field(..., min_length=2)
    probability: int = Field(..., ge=1, le=5)
    impact: int = Field(..., ge=1, le=5)
    dependent_components_count: int = Field(default=0, ge=0)
    sop_procedure: str = ""
    response_protocol: str = Field(..., min_length=5)


class RiskUpdate(BaseModel):
    category: str | None = None
    sdlc_phase: str | None = None
    owner_name: str | None = None
    probability: int | None = Field(default=None, ge=1, le=5)
    impact: int | None = Field(default=None, ge=1, le=5)
    dependent_components_count: int | None = Field(default=None, ge=0)
    sop_procedure: str | None = None
    response_protocol: str | None = None
    status: str | None = None  # OPEN | MITIGATED | MATERIALIZED | CLOSED
    post_impl_verified: bool | None = None
    post_impl_unexpected_impact: str | None = None
    post_impl_action_plan: str | None = None


class CommunicationPlanUpsert(BaseModel):
    single_channel_name: str = Field(..., min_length=2)
    single_channel_url: str = ""
    async_cadence: str = "Semanal (video asincrónico 5 min)"
    escalation_protocol: str = ""


class AsyncUpdateCreate(BaseModel):
    title: str = Field(..., min_length=3)
    summary: str = Field(..., min_length=5)
    screen_recording_url: str = Field(..., min_length=5)


class QualityPlanUpsert(BaseModel):
    kpis: list[dict] = Field(default_factory=list)
    internal_testing_strategy: str = Field(..., min_length=5)
    acceptance_thresholds_summary: str = ""


def _get_proj(db: Session, project_id: int) -> Project:
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    return proj


@router.get("")
def get_planning_package(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _get_proj(db, project_id)
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    milestones = db.scalars(select(Milestone).where(Milestone.project_id == proj.id).order_by(Milestone.due_date)).all()
    tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id).order_by(WbsTask.start_date, WbsTask.id)).all()
    task_ids = [t.id for t in tasks]
    deps = (
        db.scalars(select(TaskDependency).where(TaskDependency.successor_task_id.in_(task_ids))).all()
        if task_ids
        else []
    )
    budget = db.scalars(select(BudgetLine).where(BudgetLine.project_id == proj.id)).all()
    risks = db.scalars(select(ProjectRisk).where(ProjectRisk.project_id == proj.id)).all()
    comm = db.scalar(select(CommunicationPlan).where(CommunicationPlan.project_id == proj.id))
    qual = db.scalar(select(QualityPlan).where(QualityPlan.project_id == proj.id))

    capacity = (
        compute_developer_weekly_load(db, proj.assigned_developer_id) if proj.assigned_developer_id else None
    )

    total_budget_cost = round(sum(b.estimated_subtotal for b in budget), 2)
    total_budget_hours = round(sum(b.estimated_hours for b in budget if b.line_type != "INFRASTRUCTURE"), 2)
    cpm = compute_critical_path(tasks, deps)

    return {
        "cpm": cpm,
        "methodology": {
            "delivery_methodology": proj.delivery_methodology,
            "sprint_length_weeks": proj.sprint_length_weeks,
            "feature_freeze_date": str(proj.feature_freeze_date) if proj.feature_freeze_date else None,
            "target_go_live_date": str(proj.target_go_live_date) if proj.target_go_live_date else None,
            "plan_baseline_locked": proj.plan_baseline_locked,
        },
        "milestones": [
            {
                "id": m.id,
                "name": m.name,
                "sdlc_phase": m.sdlc_phase,
                "due_date": str(m.due_date),
                "is_phase_gate": m.is_phase_gate,
                "gate_status": m.gate_status,
                "gate_notes": m.gate_notes,
            }
            for m in milestones
        ],
        "tasks": [
            {
                "id": t.id,
                "parent_task_id": t.parent_task_id,
                "milestone_id": t.milestone_id,
                "sprint_id": t.sprint_id,
                "title": t.title,
                "description": t.description,
                "sdlc_phase": t.sdlc_phase,
                "assignee_id": t.assignee_id,
                "assignee_name": users.get(t.assignee_id, "Sin asignar") if t.assignee_id else "Sin asignar",
                "start_date": str(t.start_date),
                "end_date": str(t.end_date),
                "estimated_hours": t.estimated_hours,
                "actual_hours": t.actual_hours,
                "kanban_status": t.kanban_status,
                "is_critical_bugfix": t.is_critical_bugfix,
                "change_request_id": t.change_request_id,
            }
            for t in tasks
        ],
        "dependencies": [
            {
                "id": d.id,
                "predecessor_task_id": d.predecessor_task_id,
                "successor_task_id": d.successor_task_id,
                "dependency_type": d.dependency_type,
            }
            for d in deps
        ],
        "budget": {
            "lines": [
                {
                    "id": b.id,
                    "line_type": b.line_type,
                    "description": b.description,
                    "estimated_hours": b.estimated_hours,
                    "unit_rate": b.unit_rate,
                    "estimated_subtotal": b.estimated_subtotal,
                }
                for b in budget
            ],
            "total_hours": total_budget_hours,
            "total_cost": total_budget_cost,
            "baseline_hours": proj.baseline_hours,
            "baseline_cost": proj.baseline_cost,
        },
        "capacity": capacity,
        "risks": [
            {
                "id": r.id,
                "category": r.category,
                "sdlc_phase": r.sdlc_phase,
                "title": r.title,
                "description": r.description,
                "owner_name": r.owner_name,
                "probability": r.probability,
                "impact": r.impact,
                "score": classify_inherited_risk(r.probability, r.impact)[0],
                "classification": classify_inherited_risk(r.probability, r.impact)[1],
                "dependent_components_count": r.dependent_components_count,
                "dependency_risk_level": classify_dependency_risk(r.dependent_components_count)[0],
                "deployment_channel_recommendation": classify_dependency_risk(r.dependent_components_count)[1],
                "sop_procedure": r.sop_procedure,
                "response_protocol": r.response_protocol,
                "status": r.status,
                "last_reviewed_at": r.last_reviewed_at.isoformat() if r.last_reviewed_at else None,
                "post_impl_verified": r.post_impl_verified,
                "post_impl_unexpected_impact": r.post_impl_unexpected_impact,
                "post_impl_action_plan": r.post_impl_action_plan,
            }
            for r in risks
        ],
        "communication_plan": (
            {
                "id": comm.id,
                "single_channel_name": comm.single_channel_name,
                "single_channel_url": comm.single_channel_url,
                "async_cadence": comm.async_cadence,
                "escalation_protocol": comm.escalation_protocol,
                "async_updates": [
                    {
                        "id": u.id,
                        "title": u.title,
                        "summary": u.summary,
                        "screen_recording_url": u.screen_recording_url,
                        "author_name": users.get(u.author_id, ""),
                        "created_at": u.created_at.isoformat(),
                    }
                    for u in sorted(comm.async_updates, key=lambda x: x.created_at, reverse=True)
                ],
            }
            if comm
            else None
        ),
        "quality_plan": (
            {
                "id": qual.id,
                "kpis": json.loads(qual.kpis_json or "[]"),
                "internal_testing_strategy": qual.internal_testing_strategy,
                "acceptance_thresholds_summary": qual.acceptance_thresholds_summary,
            }
            if qual
            else None
        ),
    }


@router.put("/methodology")
def configure_methodology(
    project_id: int,
    payload: MethodologyConfig,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "configurar metodología y cadencia")
    proj = _get_proj(db, project_id)
    if payload.delivery_methodology not in ("WATERFALL", "SCRUM"):
        raise HTTPException(status_code=400, detail="Metodología inválida. Use WATERFALL o SCRUM.")
    proj.delivery_methodology = payload.delivery_methodology
    proj.sprint_length_weeks = payload.sprint_length_weeks
    proj.feature_freeze_date = payload.feature_freeze_date
    proj.target_go_live_date = payload.target_go_live_date
    db.commit()
    return {"status": "ok", "delivery_methodology": proj.delivery_methodology}


@router.post("/milestones", status_code=status.HTTP_201_CREATED)
def create_milestone(
    project_id: int,
    payload: MilestoneCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "crear hitos y gates SDLC")
    proj = _get_proj(db, project_id)
    if payload.sdlc_phase not in SDLC_PHASES:
        raise HTTPException(status_code=400, detail=f"Fase SDLC inválida. Use una de: {', '.join(SDLC_PHASES)}")
    ms = Milestone(
        project_id=proj.id,
        name=payload.name.strip(),
        sdlc_phase=payload.sdlc_phase,
        due_date=payload.due_date,
        is_phase_gate=payload.is_phase_gate,
    )
    db.add(ms)
    db.commit()
    db.refresh(ms)
    return {"id": ms.id, "name": ms.name, "sdlc_phase": ms.sdlc_phase, "due_date": str(ms.due_date)}


@router.put("/milestones/{milestone_id}/gate")
def evaluate_milestone_gate(
    project_id: int,
    milestone_id: int,
    payload: MilestoneGateAction,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "aprobar un hito de revisión (gate)")
    ms = db.get(Milestone, milestone_id)
    if not ms or ms.project_id != project_id:
        raise HTTPException(status_code=404, detail="Hito no encontrado")
    ms.gate_status = payload.gate_status
    ms.gate_notes = payload.gate_notes.strip()
    ms.gate_approved_by = user.id
    ms.gate_approved_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": ms.id, "gate_status": ms.gate_status}


@router.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_wbs_task(
    project_id: int,
    payload: WbsTaskCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "crear tareas en la EDT y cronograma")
    proj = _get_proj(db, project_id)

    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="La fecha de fin no puede ser anterior a la fecha de inicio.")

    # ESCUDO DE ALCANCE en ejecución: si la línea base de plan está bloqueada, toda nueva tarea exige CR aprobada o ser bugfix crítico
    if proj.plan_baseline_locked and not payload.is_critical_bugfix:
        if not payload.change_request_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "ESCUDO DE CONTROL DE CAMBIOS: El proyecto ya está en ejecución con línea base bloqueada. "
                    "No se pueden añadir tareas fuera de alcance directamente al tablero; registre y apruebe una Solicitud de Cambio."
                ),
            )
        cr = db.get(ChangeRequest, payload.change_request_id)
        if not cr or cr.project_id != proj.id or cr.status not in ("APPROVED_EXTEND", "APPROVED_SWAP"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="La Solicitud de Cambio indicada no está aprobada.",
            )

    # CONGELACIÓN DE FUNCIONES (Feature Freeze)
    if proj.feature_freeze_date and payload.start_date > proj.feature_freeze_date and not payload.is_critical_bugfix:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"CONGELACIÓN DE FUNCIONES ACTIVA ({proj.feature_freeze_date}): "
                "El tramo posterior solo admite tareas marcadas como corrección de errores críticos."
            ),
        )

    # BLOQUEO DE CAPACIDAD SEMANAL CONSOLIDADA DEL DESARROLLADOR
    assignee_id = payload.assignee_id or proj.assigned_developer_id
    if assignee_id:
        cap = compute_developer_weekly_load(
            db,
            assignee_id,
            extra_task={
                "project_code": proj.project_code,
                "project_title": proj.title,
                "title": payload.title,
                "start_date": payload.start_date,
                "end_date": payload.end_date,
                "estimated_hours": payload.estimated_hours,
            },
        )
        if cap["has_overload"]:
            overloaded = ", ".join(
                f"{w['week']}: {w['allocated_hours']}h / {w['capacity_hours']}h" for w in cap["overloaded_weeks"]
            )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "BLOQUEO DE CAPACIDAD DEL DESARROLLADOR: Esta asignación supera la capacidad semanal disponible "
                    f"consolidada entre proyectos activos ({overloaded}). Reprograme las fechas o ajuste el alcance."
                ),
            )

    task = WbsTask(
        project_id=proj.id,
        parent_task_id=payload.parent_task_id,
        milestone_id=payload.milestone_id,
        sprint_id=payload.sprint_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        sdlc_phase=payload.sdlc_phase,
        assignee_id=assignee_id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        estimated_hours=payload.estimated_hours,
        priority=payload.priority.upper() if payload.priority.upper() in {"CRITICAL", "HIGH", "MEDIUM", "LOW"} else "MEDIUM",
        component=payload.component.strip()[:80],
        sla_hours=payload.sla_hours,
        status_changed_at=datetime.now(timezone.utc),
        is_critical_bugfix=payload.is_critical_bugfix,
        change_request_id=payload.change_request_id,
    )
    db.add(task)
    db.flush()

    for req_id in payload.requirement_ids:
        db.add(RtmLink(project_id=proj.id, requirement_id=req_id, target_type="WBS_TASK", target_id=task.id))

    log_audit(
        db,
        entity_type="WBS_TASK",
        entity_id=task.id,
        project_id=proj.id,
        action="TASK_CREATED",
        actor_id=user.id,
        metadata={"hours": task.estimated_hours, "change_request_id": payload.change_request_id},
    )
    db.commit()
    db.refresh(task)
    return {"id": task.id, "title": task.title, "estimated_hours": task.estimated_hours, "kanban_status": task.kanban_status}


@router.post("/dependencies", status_code=status.HTTP_201_CREATED)
def create_dependency(
    project_id: int,
    payload: DependencyCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "definir dependencias entre tareas")
    proj = _get_proj(db, project_id)
    if payload.predecessor_task_id == payload.successor_task_id:
        raise HTTPException(status_code=400, detail="Una tarea no puede depender de sí misma.")
    t_pred = db.get(WbsTask, payload.predecessor_task_id)
    t_succ = db.get(WbsTask, payload.successor_task_id)
    if not t_pred or not t_succ or t_pred.project_id != proj.id or t_succ.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Ambas tareas deben existir dentro del proyecto activo.")
    dtype = payload.dependency_type.upper()
    if dtype not in ("FS", "SS", "FF"):
        raise HTTPException(status_code=400, detail="Tipo de dependencia inválido. Use FS, SS o FF.")

    existing_tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id)).all()
    tids = [t.id for t in existing_tasks]
    existing_deps = db.scalars(select(TaskDependency).where(TaskDependency.successor_task_id.in_(tids))).all() if tids else []
    if any(d.predecessor_task_id == t_pred.id and d.successor_task_id == t_succ.id for d in existing_deps):
        raise HTTPException(status_code=409, detail="Esa dependencia ya existe entre ambas tareas.")

    dep = TaskDependency(
        predecessor_task_id=t_pred.id,
        successor_task_id=t_succ.id,
        dependency_type=dtype,
    )
    # Validar que no crea un ciclo circular en el grafo
    if compute_critical_path(existing_tasks, [*existing_deps, dep])["has_cycle"]:
        raise HTTPException(status_code=400, detail="Dependencia rechazada: crearía un bucle circular entre tareas.")

    db.add(dep)
    db.commit()
    db.refresh(dep)
    return {"id": dep.id, "predecessor_task_id": dep.predecessor_task_id, "successor_task_id": dep.successor_task_id, "dependency_type": dep.dependency_type}


@router.delete("/dependencies/{dep_id}")
def delete_dependency(
    project_id: int,
    dep_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "eliminar dependencias entre tareas")
    proj = _get_proj(db, project_id)
    dep = db.get(TaskDependency, dep_id)
    if not dep:
        raise HTTPException(status_code=404, detail="Dependencia no encontrada.")
    t_succ = db.get(WbsTask, dep.successor_task_id)
    if not t_succ or t_succ.project_id != proj.id:
        raise HTTPException(status_code=404, detail="La dependencia no pertenece a este proyecto.")
    db.delete(dep)
    db.commit()
    return {"status": "deleted", "id": dep_id}


@router.post("/simulate")
def simulate_what_if(
    project_id: int,
    payload: WhatIfSimulationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Simulador What-If (Sandbox sin guardar): calcula impacto en Ruta Crítica y propagación en cadena."""
    proj = _get_proj(db, project_id)
    tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id).order_by(WbsTask.start_date, WbsTask.id)).all()
    tids = [t.id for t in tasks]
    deps = db.scalars(select(TaskDependency).where(TaskDependency.successor_task_id.in_(tids))).all() if tids else []
    try:
        return simulate_schedule_shift(
            tasks=tasks,
            dependencies=deps,
            target_task_id=payload.task_id,
            shift_days=payload.shift_days,
            target_go_live=proj.target_go_live_date,
            feature_freeze=proj.feature_freeze_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/apply-shift")
def apply_propagated_shift(
    project_id: int,
    payload: WhatIfSimulationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Aplica al plan oficial un desplazamiento de tarea propagando automáticamente todas sus dependencias."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "reprogramar el cronograma y propagar dependencias")
    proj = _get_proj(db, project_id)
    tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id).order_by(WbsTask.start_date, WbsTask.id)).all()
    tids = [t.id for t in tasks]
    deps = db.scalars(select(TaskDependency).where(TaskDependency.successor_task_id.in_(tids))).all() if tids else []
    try:
        sim = simulate_schedule_shift(
            tasks=tasks,
            dependencies=deps,
            target_task_id=payload.task_id,
            shift_days=payload.shift_days,
            target_go_live=proj.target_go_live_date,
            feature_freeze=proj.feature_freeze_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    tmap = {t.id: t for t in tasks}
    for item in sim["affected_tasks"]:
        t = tmap[item["task_id"]]
        t.start_date = date.fromisoformat(item["new_start"])
        t.end_date = date.fromisoformat(item["new_end"])
    db.flush()

    # Validar capacidad semanal consolidada tras propagación si hay desarrollador asignado
    if proj.assigned_developer_id:
        load = compute_developer_weekly_load(db, proj.assigned_developer_id)
        if load["has_overload"]:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Reprogramación bloqueada por sobrecarga semanal del desarrollador en: {', '.join(load['overloaded_weeks'])}.",
            )

    log_audit(
        db,
        entity_type="PROJECT",
        entity_id=proj.id,
        project_id=proj.id,
        action="SCHEDULE_PROPAGATED",
        actor_id=user.id,
        metadata={
            "target_task_id": payload.task_id,
            "shift_days": payload.shift_days,
            "affected_count": sim["affected_count"],
            "project_delay_days": sim["project_delay_days"],
        },
    )
    db.commit()
    return {"status": "applied", **sim}


@router.post("/budget", status_code=status.HTTP_201_CREATED)
def add_budget_line(
    project_id: int,
    payload: BudgetLineCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "gestionar el presupuesto interno")
    proj = _get_proj(db, project_id)
    subtotal = payload.unit_rate if payload.line_type == "INFRASTRUCTURE" else round(payload.estimated_hours * payload.unit_rate, 2)
    line = BudgetLine(
        project_id=proj.id,
        line_type=payload.line_type,
        description=payload.description.strip(),
        estimated_hours=payload.estimated_hours,
        unit_rate=payload.unit_rate,
        estimated_subtotal=subtotal,
    )
    db.add(line)
    db.flush()

    # Recalcula línea base si aún no está congelada
    all_lines = db.scalars(select(BudgetLine).where(BudgetLine.project_id == proj.id)).all()
    if not proj.plan_baseline_locked:
        proj.baseline_cost = round(sum(b.estimated_subtotal for b in all_lines), 2)
        dev_hours = sum(b.estimated_hours for b in all_lines if b.line_type == "DEVELOPER")
        total_h = sum(b.estimated_hours for b in all_lines if b.line_type != "INFRASTRUCTURE")
        proj.baseline_hours = round(dev_hours if dev_hours > 0 else total_h, 2)

    db.commit()
    db.refresh(line)
    return {"id": line.id, "estimated_subtotal": line.estimated_subtotal, "baseline_hours": proj.baseline_hours, "baseline_cost": proj.baseline_cost}


@router.post("/risks", status_code=status.HTTP_201_CREATED)
def add_risk(
    project_id: int,
    payload: RiskCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "registrar riesgos del proyecto")
    proj = _get_proj(db, project_id)
    risk = ProjectRisk(
        project_id=proj.id,
        category=payload.category,
        sdlc_phase=payload.sdlc_phase,
        title=payload.title.strip(),
        description=payload.description.strip(),
        owner_name=payload.owner_name.strip(),
        probability=payload.probability,
        impact=payload.impact,
        dependent_components_count=payload.dependent_components_count,
        sop_procedure=payload.sop_procedure.strip(),
        response_protocol=payload.response_protocol.strip(),
        last_reviewed_at=datetime.now(timezone.utc),
    )
    db.add(risk)
    db.commit()
    db.refresh(risk)
    score, classification = classify_inherited_risk(risk.probability, risk.impact)
    dep_level, dep_rec = classify_dependency_risk(risk.dependent_components_count)
    return {
        "id": risk.id,
        "title": risk.title,
        "score": score,
        "classification": classification,
        "dependency_risk_level": dep_level,
        "deployment_channel_recommendation": dep_rec,
    }


@router.put("/risks/{risk_id}")
def update_risk(
    project_id: int,
    risk_id: int,
    payload: RiskUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Evaluación continua de riesgos en el SDLC y revisión post-implantación (Etapas 1 y 5)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE", "DEPARTMENT_REQUESTER"], "actualizar y reevaluar riesgos")
    risk = db.get(ProjectRisk, risk_id)
    if not risk or risk.project_id != project_id:
        raise HTTPException(status_code=404, detail="Riesgo no encontrado")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(risk, k, v.strip() if isinstance(v, str) else v)
    risk.last_reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(risk)
    score, classification = classify_inherited_risk(risk.probability, risk.impact)
    return {
        "id": risk.id,
        "status": risk.status,
        "score": score,
        "classification": classification,
        "post_impl_verified": risk.post_impl_verified,
    }


@router.post("/risks/seed-recurrent", status_code=status.HTTP_201_CREATED)
def seed_recurrent_risks(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Carga las 4 estrategias de mitigación para riesgos recurrentes (SPOF, documentación, credenciales y deuda técnica)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "cargar catálogo de riesgos recurrentes")
    proj = _get_proj(db, project_id)
    existing_titles = {r.title for r in db.scalars(select(ProjectRisk).where(ProjectRisk.project_id == proj.id)).all()}
    dev = db.get(User, proj.assigned_developer_id) if proj.assigned_developer_id else None
    default_owner = dev.full_name if dev else user.full_name
    added = 0
    for tpl in RECURRENT_RISK_TEMPLATES:
        if tpl["title"] in existing_titles:
            continue
        db.add(
            ProjectRisk(
                project_id=proj.id,
                category=tpl["category"],
                sdlc_phase=tpl["sdlc_phase"],
                title=tpl["title"],
                description=tpl["description"],
                owner_name=default_owner,
                probability=tpl["probability"],
                impact=tpl["impact"],
                dependent_components_count=tpl["dependent_components_count"],
                sop_procedure=tpl["sop_procedure"],
                response_protocol=tpl["response_protocol"],
                last_reviewed_at=datetime.now(timezone.utc),
            )
        )
        added += 1
    db.commit()
    return {"added_count": added}


@router.put("/communication-plan")
def upsert_communication_plan(
    project_id: int,
    payload: CommunicationPlanUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "configurar el plan de comunicación asincrónica")
    proj = _get_proj(db, project_id)
    plan = db.scalar(select(CommunicationPlan).where(CommunicationPlan.project_id == proj.id))
    if not plan:
        plan = CommunicationPlan(project_id=proj.id, single_channel_name=payload.single_channel_name.strip())
        db.add(plan)
    plan.single_channel_name = payload.single_channel_name.strip()
    plan.single_channel_url = payload.single_channel_url.strip()
    plan.async_cadence = payload.async_cadence.strip()
    plan.escalation_protocol = payload.escalation_protocol.strip()
    db.commit()
    return {"id": plan.id, "single_channel_name": plan.single_channel_name}


@router.post("/async-updates", status_code=status.HTTP_201_CREATED)
def add_async_update(
    project_id: int,
    payload: AsyncUpdateCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "publicar grabaciones de pantalla asincrónicas")
    proj = _get_proj(db, project_id)
    plan = db.scalar(select(CommunicationPlan).where(CommunicationPlan.project_id == proj.id))
    if not plan:
        raise HTTPException(status_code=400, detail="Primero configure el Plan de Comunicación del proyecto.")
    upd = AsyncUpdate(
        comm_plan_id=plan.id,
        author_id=user.id,
        title=payload.title.strip(),
        summary=payload.summary.strip(),
        screen_recording_url=payload.screen_recording_url.strip(),
    )
    db.add(upd)
    db.commit()
    db.refresh(upd)
    return {"id": upd.id, "title": upd.title}


@router.put("/quality-plan")
def upsert_quality_plan(
    project_id: int,
    payload: QualityPlanUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "configurar el plan de calidad")
    proj = _get_proj(db, project_id)
    q = db.scalar(select(QualityPlan).where(QualityPlan.project_id == proj.id))
    if not q:
        q = QualityPlan(project_id=proj.id)
        db.add(q)
    q.kpis_json = json.dumps(payload.kpis, ensure_ascii=False)
    q.internal_testing_strategy = payload.internal_testing_strategy.strip()
    q.acceptance_thresholds_summary = payload.acceptance_thresholds_summary.strip()
    db.commit()
    return {"id": q.id, "status": "saved"}
