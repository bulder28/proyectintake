"""Bloques 3, 4, 5 y 6 · Automatizaciones No-Code, Analítica Predictiva (EVM/Burndown), Colaboración en Tarea y Plantillas en 1 Clic."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import can_access_project, get_current_user, log_audit, require_roles, verify_project_path_access
from app.database import get_db
from app.integrations import dispatch_event
from app.models import (
    AutomationExecutionLog,
    AutomationRule,
    BudgetLine,
    Department,
    Milestone,
    Project,
    ProjectCharter,
    ProjectIntake,
    ProjectRisk,
    Sprint,
    TaskAttachment,
    TaskComment,
    TaskDependency,
    TaskSubtask,
    TimesheetEntry,
    User,
    WbsTask,
)
from app.rules import compute_critical_path

router = APIRouter(prefix="/api", tags=["Bloques 3–6: Automatizaciones, Analítica EVM, Colaboración y Plantillas"])


# ==============================================================================
# BLOQUE 3 · MOTOR DE AUTOMATIZACIONES NO-CODE (CUANDO -> SI -> ENTONCES)
# ==============================================================================

class AutomationRuleCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=160)
    description: str = ""
    project_id: int | None = None
    trigger_event: str  # TASK_STATUS_CHANGED | CHANGE_REQUEST_CREATED | RISK_CRITICAL
    condition: dict[str, Any] = Field(default_factory=dict)
    action_type: str  # CREATE_ALERT | DISPATCH_WEBHOOK_SMTP | AUTO_PASS_MILESTONE_GATE
    action_config: dict[str, Any] = Field(default_factory=dict)


@router.get("/automations")
def list_automations(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rules = db.scalars(select(AutomationRule).order_by(AutomationRule.id.desc())).all()
    logs = db.scalars(select(AutomationExecutionLog).order_by(AutomationExecutionLog.created_at.desc()).limit(30)).all()
    rmap = {r.id: r.name for r in rules}
    return {
        "rules": [
            {
                "id": r.id,
                "name": r.name,
                "description": r.description,
                "project_id": r.project_id,
                "trigger_event": r.trigger_event,
                "condition": json.loads(r.condition_json or "{}"),
                "action_type": r.action_type,
                "action_config": json.loads(r.action_config_json or "{}"),
                "is_active": r.is_active,
                "executions_count": r.executions_count,
                "last_executed_at": r.last_executed_at.isoformat() if r.last_executed_at else None,
            }
            for r in rules
        ],
        "logs": [
            {
                "id": l.id,
                "rule_id": l.rule_id,
                "rule_name": rmap.get(l.rule_id, f"Regla #{l.rule_id}"),
                "project_id": l.project_id,
                "trigger_event": l.trigger_event,
                "status": l.status,
                "detail": l.detail,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ],
    }


@router.post("/automations", status_code=status.HTTP_201_CREATED)
def create_automation_rule(
    payload: AutomationRuleCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "crear reglas de automatización No-Code")
    if payload.trigger_event not in ("TASK_STATUS_CHANGED", "CHANGE_REQUEST_CREATED", "RISK_CRITICAL"):
        raise HTTPException(status_code=400, detail="Disparador inválido.")
    if payload.action_type not in ("CREATE_ALERT", "DISPATCH_WEBHOOK_SMTP", "AUTO_PASS_MILESTONE_GATE"):
        raise HTTPException(status_code=400, detail="Acción inválida.")

    rule = AutomationRule(
        name=payload.name.strip(),
        description=payload.description.strip(),
        project_id=payload.project_id,
        trigger_event=payload.trigger_event,
        condition_json=json.dumps(payload.condition, ensure_ascii=False),
        action_type=payload.action_type,
        action_config_json=json.dumps(payload.action_config, ensure_ascii=False),
        is_active=True,
        created_by=user.id,
    )
    db.add(rule)
    db.flush()
    log_audit(db, entity_type="AUTOMATION_RULE", entity_id=rule.id, action="AUTOMATION_CREATED", actor_id=user.id, project_id=payload.project_id)
    db.commit()
    db.refresh(rule)
    return {"id": rule.id, "name": rule.name, "is_active": rule.is_active}


@router.patch("/automations/{rule_id}/toggle")
def toggle_automation_rule(
    rule_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "activar o pausar reglas de automatización")
    rule = db.get(AutomationRule, rule_id)
    if not rule:
        raise HTTPException(status_code=404, detail="Regla no encontrada")
    rule.is_active = not rule.is_active
    db.commit()
    return {"id": rule.id, "is_active": rule.is_active}


@router.delete("/automations/{rule_id}")
def delete_automation_rule(
    rule_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "eliminar reglas de automatización")
    rule = db.get(AutomationRule, rule_id)
    if not rule:
        raise HTTPException(status_code=404, detail="Regla no encontrada")
    for lg in db.scalars(select(AutomationExecutionLog).where(AutomationExecutionLog.rule_id == rule.id)).all():
        db.delete(lg)
    db.delete(rule)
    db.commit()
    return {"status": "deleted", "id": rule_id}


# ==============================================================================
# BLOQUE 4 · ANALÍTICA PREDICTIVA (BURNDOWN + FLOW + VALOR GANADO PMI EVM)
# ==============================================================================

@router.get("/projects/{project_id}/analytics")
def get_project_analytics(
    project_id: int,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Calcula Valor Ganado PMI (EVM: BAC, PV, EV, AC, CPI, SPI, EAC), Burndown de horas y métricas de flujo."""
    tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id).order_by(WbsTask.start_date, WbsTask.id)).all()
    tids = [t.id for t in tasks]
    deps = db.scalars(select(TaskDependency).where(TaskDependency.successor_task_id.in_(tids))).all() if tids else []
    ts_entries = db.scalars(select(TimesheetEntry).where(TimesheetEntry.project_id == proj.id).order_by(TimesheetEntry.work_date)).all()
    sprints = db.scalars(select(Sprint).where(Sprint.project_id == proj.id).order_by(Sprint.sprint_number)).all()

    today = date.today()
    total_est_h = round(sum(float(t.estimated_hours or 0) for t in tasks), 2)
    total_act_h = round(sum(float(t.actual_hours or 0) for t in tasks), 2)

    # Tasa horaria efectiva (desde línea base o 60 EUR/h estándar)
    hourly_rate = round(proj.baseline_cost / proj.baseline_hours, 2) if (proj.baseline_hours > 0 and proj.baseline_cost > 0) else 60.0
    bac = round(proj.baseline_cost if proj.baseline_cost > 0 else total_est_h * hourly_rate, 2)

    # Cálculo PV (Valor Planificado hasta hoy) y EV (Valor Ganado real por tareas completadas / en progreso)
    pv_hours = 0.0
    ev_hours = 0.0
    status_weights = {
        "BACKLOG": 0.0,
        "READY": 0.0,
        "IN_PROGRESS": 0.45,
        "CODE_REVIEW": 0.75,
        "QA_INTERNAL": 0.85,
        "BLOCKED": 0.25,
        "DONE": 1.0,
    }
    status_counts: dict[str, int] = {}
    for t in tasks:
        status_counts[t.kanban_status] = status_counts.get(t.kanban_status, 0) + 1
        est = float(t.estimated_hours or 0)
        # Porción planificada hasta hoy
        if today >= t.end_date:
            pv_hours += est
        elif today > t.start_date:
            span = max(1, (t.end_date - t.start_date).days + 1)
            elapsed = (today - t.start_date).days + 1
            pv_hours += est * min(1.0, elapsed / span)
        # Valor ganado
        ev_hours += est * status_weights.get(t.kanban_status, 0.0)

    pv = round(pv_hours * hourly_rate, 2)
    ev = round(ev_hours * hourly_rate, 2)
    ac = round(total_act_h * hourly_rate, 2)

    cpi = round(ev / ac, 2) if ac > 0 else 1.0
    spi = round(ev / pv, 2) if pv > 0 else 1.0
    eac = round(bac / cpi, 2) if cpi > 0 else bac
    vac = round(bac - eac, 2)
    pct_complete = round((ev_hours / total_est_h) * 100, 1) if total_est_h > 0 else 0.0

    # Diagnóstico en lenguaje llano
    if cpi >= 0.95 and spi >= 0.95:
        verdict = "ÓPTIMO — En plazo y dentro de presupuesto interno."
        verdict_level = "ok"
    elif cpi < 0.85 or spi < 0.85:
        verdict = "RIESGO ALTO — Desviación significativa de coste o plazo; revisa la Ruta Crítica."
        verdict_level = "danger"
    else:
        verdict = "ATENCIÓN — Ligera desviación; vigila tareas en curso y bloqueos."
        verdict_level = "warn"

    # Serie Burndown (8 puntos desde inicio hasta fin planificado)
    burndown: list[dict[str, Any]] = []
    if tasks:
        min_d = min(t.start_date for t in tasks)
        max_d = max(t.end_date for t in tasks)
        span_days = max(1, (max_d - min_d).days)
        steps = min(8, max(3, span_days + 1))
        for i in range(steps):
            frac = i / max(1, steps - 1)
            pt_date = min_d + timedelta(days=round(frac * span_days))
            ideal_rem = round(total_est_h * (1.0 - frac), 1)
            # Horas quemadas acumuladas hasta pt_date (timesheets o estimación proporcional si pt_date <= today)
            if pt_date <= today:
                logged_until = sum(float(ts.hours) for ts in ts_entries if ts.work_date <= pt_date)
                burned = logged_until if logged_until > 0 else round(ev_hours * (frac if today < max_d else 1.0), 1)
                actual_rem: float | None = round(max(0.0, total_est_h - burned), 1)
            else:
                actual_rem = None
            burndown.append({
                "label": pt_date.strftime("%d/%m"),
                "date": str(pt_date),
                "ideal_remaining": ideal_rem,
                "actual_remaining": actual_rem,
            })

    cpm = compute_critical_path(tasks, deps)
    avg_dur = round(sum(max(1, (t.end_date - t.start_date).days + 1) for t in tasks) / len(tasks), 1) if tasks else 0.0

    # --- MEJORA 4A: VELOCIDAD POR SPRINT (o por Fase SDLC si es Waterfall) ---
    velocity: list[dict[str, Any]] = []
    if sprints:
        for sp in sprints:
            sp_tasks = [t for t in tasks if t.sprint_id == sp.id]
            committed = round(sum(float(t.estimated_hours or 0) for t in sp_tasks), 1)
            completed = round(sum(float(t.estimated_hours or 0) for t in sp_tasks if t.kanban_status == "DONE"), 1)
            velocity.append({
                "label": f"Sprint #{sp.sprint_number}",
                "committed_hours": committed,
                "completed_hours": completed,
                "tasks_total": len(sp_tasks),
                "tasks_done": sum(1 for t in sp_tasks if t.kanban_status == "DONE"),
            })
    else:
        phase_order = ["PLANNING", "ANALYSIS", "DESIGN", "CODING", "TESTING", "DEPLOYMENT", "MAINTENANCE"]
        for ph in phase_order:
            ph_tasks = [t for t in tasks if t.sdlc_phase == ph]
            if not ph_tasks:
                continue
            velocity.append({
                "label": ph,
                "committed_hours": round(sum(float(t.estimated_hours or 0) for t in ph_tasks), 1),
                "completed_hours": round(sum(float(t.estimated_hours or 0) for t in ph_tasks if t.kanban_status == "DONE"), 1),
                "tasks_total": len(ph_tasks),
                "tasks_done": sum(1 for t in ph_tasks if t.kanban_status == "DONE"),
            })

    # --- MEJORA 4B: DIAGRAMA DE FLUJO ACUMULADO (CFD — Cumulative Flow Diagram) ---
    cfd: list[dict[str, Any]] = []
    if tasks:
        min_d = min(t.start_date for t in tasks)
        max_d = max(max(t.end_date for t in tasks), today)
        span_days = max(1, (max_d - min_d).days)
        steps = min(7, max(4, span_days + 1))
        for i in range(steps):
            frac = i / max(1, steps - 1)
            pt_date = min_d + timedelta(days=round(frac * span_days))
            c_done = c_qa = c_prog = c_ready = c_back = 0
            for t in tasks:
                if t.kanban_status == "DONE" and t.end_date <= pt_date:
                    c_done += 1
                elif t.kanban_status in ("QA_INTERNAL", "CODE_REVIEW") and t.start_date <= pt_date:
                    c_qa += 1
                elif t.kanban_status in ("IN_PROGRESS", "BLOCKED") and t.start_date <= pt_date:
                    c_prog += 1
                elif t.kanban_status == "READY" and t.start_date <= pt_date + timedelta(days=3):
                    c_ready += 1
                else:
                    c_back += 1
            cfd.append({
                "label": pt_date.strftime("%d/%m"),
                "done": c_done,
                "qa_review": c_qa,
                "in_progress": c_prog,
                "ready": c_ready,
                "backlog": c_back,
            })

    # --- MEJORA 4C: GRÁFICA DE CONTROL (Control Chart — Cycle Time y Desviación Estándar) ---
    cycle_points: list[dict[str, Any]] = []
    for t in tasks:
        planned_span = max(1, (t.end_date - t.start_date).days + 1)
        if t.completed_at and t.created_at:
            c_start = t.created_at if t.created_at.tzinfo else t.created_at.replace(tzinfo=timezone.utc)
            c_end = t.completed_at if t.completed_at.tzinfo else t.completed_at.replace(tzinfo=timezone.utc)
            real_days = max(1.0, round((c_end - c_start).total_seconds() / 86400.0, 1))
            cycle_d = real_days if real_days >= 1.5 else float(planned_span)
        else:
            cycle_d = float(planned_span)
        cycle_points.append({
            "id": t.id,
            "code": f"{proj.project_code}-T{t.id}",
            "title": t.title,
            "cycle_days": cycle_d,
            "status": t.kanban_status,
            "priority": t.priority or "MEDIUM",
        })
    vals = [p["cycle_days"] for p in cycle_points]
    if vals:
        mean_d = round(sum(vals) / len(vals), 2)
        sorted_v = sorted(vals)
        mid = len(sorted_v) // 2
        median_d = round(sorted_v[mid] if len(sorted_v) % 2 else (sorted_v[mid - 1] + sorted_v[mid]) / 2, 2)
        variance = sum((v - mean_d) ** 2 for v in vals) / len(vals)
        std_dev = round(variance ** 0.5, 2)
        # Media móvil ventana 3
        for idx, pt in enumerate(cycle_points):
            w = vals[max(0, idx - 2) : idx + 1]
            pt["rolling_avg"] = round(sum(w) / len(w), 2)
    else:
        mean_d = median_d = std_dev = 0.0

    return {
        "project_code": proj.project_code,
        "evm": {
            "hourly_rate": hourly_rate,
            "bac": bac,
            "pv": pv,
            "ev": ev,
            "ac": ac,
            "cpi": cpi,
            "spi": spi,
            "eac": eac,
            "vac": vac,
            "pct_complete": pct_complete,
            "verdict": verdict,
            "verdict_level": verdict_level,
        },
        "burndown": burndown,
        "velocity": velocity,
        "cfd": cfd,
        "control_chart": {
            "points": cycle_points,
            "avg_cycle_days": mean_d,
            "median_cycle_days": median_d,
            "std_dev_days": std_dev,
            "upper_control_limit": round(mean_d + std_dev, 2),
        },
        "flow": {
            "total_tasks": len(tasks),
            "done_tasks": status_counts.get("DONE", 0),
            "blocked_tasks": status_counts.get("BLOCKED", 0),
            "in_progress_tasks": status_counts.get("IN_PROGRESS", 0),
            "status_counts": status_counts,
            "avg_cycle_days": avg_dur,
            "critical_tasks_count": len(cpm["critical_task_ids"]),
            "sprints_count": len(sprints),
            "total_estimated_hours": total_est_h,
            "total_actual_hours": total_act_h,
        },
    }


# ==============================================================================
# BLOQUE 5 · COLABORACIÓN EN TAREA (SUBTAREAS, @MENCIONES Y ADJUNTOS)
# ==============================================================================

class SubtaskCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=220)


class SubtaskToggle(BaseModel):
    is_done: bool


class TaskCommentCreate(BaseModel):
    body: str = Field(..., min_length=2, max_length=3000)


class TaskAttachmentCreate(BaseModel):
    file_name: str = Field(..., min_length=2, max_length=220)
    url_or_path: str = Field(..., min_length=2, max_length=400)
    category: str = "EVIDENCIA"


def _get_task_in_project(db: Session, project_id: int, task_id: int) -> WbsTask:
    task = db.get(WbsTask, task_id)
    if not task or task.project_id != project_id:
        raise HTTPException(status_code=404, detail="Tarea no encontrada en este proyecto.")
    return task


@router.get("/projects/{project_id}/tasks/{task_id}/collab")
def get_task_collaboration(
    project_id: int,
    task_id: int,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = _get_task_in_project(db, proj.id, task_id)
    subtasks = db.scalars(select(TaskSubtask).where(TaskSubtask.task_id == task.id).order_by(TaskSubtask.position, TaskSubtask.id)).all()
    comments = db.scalars(select(TaskComment).where(TaskComment.task_id == task.id).order_by(TaskComment.created_at.desc())).all()
    attachments = db.scalars(select(TaskAttachment).where(TaskAttachment.task_id == task.id).order_by(TaskAttachment.created_at.desc())).all()
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    done_cnt = sum(1 for s in subtasks if s.is_done)
    return {
        "task_id": task.id,
        "subtasks": [{"id": s.id, "title": s.title, "is_done": s.is_done} for s in subtasks],
        "checklist_progress_pct": round((done_cnt / len(subtasks)) * 100) if subtasks else 0,
        "comments": [
            {
                "id": c.id,
                "author_name": users.get(c.author_id, "Usuario"),
                "body": c.body,
                "mentions": json.loads(c.mentions_json or "[]"),
                "created_at": c.created_at.isoformat(),
            }
            for c in comments
        ],
        "attachments": [
            {
                "id": a.id,
                "file_name": a.file_name,
                "url_or_path": a.url_or_path,
                "category": a.category,
                "uploaded_by_name": users.get(a.uploaded_by, "Usuario"),
                "created_at": a.created_at.isoformat(),
            }
            for a in attachments
        ],
        "mentionable_users": [{"name": u.full_name, "handle": u.email.split("@")[0]} for u in db.scalars(select(User).where(User.is_active.is_(True))).all()],
    }


@router.post("/projects/{project_id}/tasks/{task_id}/subtasks", status_code=status.HTTP_201_CREATED)
def add_subtask(
    project_id: int,
    task_id: int,
    payload: SubtaskCreate,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = _get_task_in_project(db, proj.id, task_id)
    count = db.scalar(select(func.count(TaskSubtask.id)).where(TaskSubtask.task_id == task.id)) or 0
    sub = TaskSubtask(task_id=task.id, title=payload.title.strip(), is_done=False, position=int(count))
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return {"id": sub.id, "title": sub.title, "is_done": sub.is_done}


@router.patch("/projects/{project_id}/tasks/{task_id}/subtasks/{subtask_id}")
def toggle_subtask(
    project_id: int,
    task_id: int,
    subtask_id: int,
    payload: SubtaskToggle,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_task_in_project(db, proj.id, task_id)
    sub = db.get(TaskSubtask, subtask_id)
    if not sub or sub.task_id != task_id:
        raise HTTPException(status_code=404, detail="Subtarea no encontrada.")
    sub.is_done = payload.is_done
    db.commit()
    return {"id": sub.id, "is_done": sub.is_done}


@router.delete("/projects/{project_id}/tasks/{task_id}/subtasks/{subtask_id}")
def delete_subtask(
    project_id: int,
    task_id: int,
    subtask_id: int,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_task_in_project(db, proj.id, task_id)
    sub = db.get(TaskSubtask, subtask_id)
    if not sub or sub.task_id != task_id:
        raise HTTPException(status_code=404, detail="Subtarea no encontrada.")
    db.delete(sub)
    db.commit()
    return {"status": "deleted"}


@router.post("/projects/{project_id}/tasks/{task_id}/comments", status_code=status.HTTP_201_CREATED)
def add_task_comment(
    project_id: int,
    task_id: int,
    payload: TaskCommentCreate,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = _get_task_in_project(db, proj.id, task_id)
    mentions = sorted(set(re.findall(r"@([a-zA-Z0-9._-]+)", payload.body)))
    comment = TaskComment(
        task_id=task.id,
        author_id=user.id,
        body=payload.body.strip(),
        mentions_json=json.dumps(mentions, ensure_ascii=False),
    )
    db.add(comment)
    db.flush()
    if mentions:
        dispatch_event(
            db,
            event_type="TASK_MENTION",
            subject=f"Mención en {proj.project_code}-T{task.id}: {task.title}",
            payload={"mentions": mentions, "author": user.full_name, "body": comment.body},
            project_id=proj.id,
        )
    log_audit(db, entity_type="WBS_TASK", entity_id=task.id, project_id=proj.id, action="TASK_COMMENT_ADDED", actor_id=user.id, metadata={"mentions": mentions})
    db.commit()
    db.refresh(comment)
    return {"id": comment.id, "mentions": mentions, "created_at": comment.created_at.isoformat()}


@router.post("/projects/{project_id}/tasks/{task_id}/attachments", status_code=status.HTTP_201_CREATED)
def add_task_attachment(
    project_id: int,
    task_id: int,
    payload: TaskAttachmentCreate,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = _get_task_in_project(db, proj.id, task_id)
    att = TaskAttachment(
        task_id=task.id,
        file_name=payload.file_name.strip(),
        url_or_path=payload.url_or_path.strip(),
        category=payload.category.strip().upper(),
        uploaded_by=user.id,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return {"id": att.id, "file_name": att.file_name, "category": att.category}


@router.delete("/projects/{project_id}/tasks/{task_id}/attachments/{att_id}")
def delete_task_attachment(
    project_id: int,
    task_id: int,
    att_id: int,
    proj: Project = Depends(verify_project_path_access),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _get_task_in_project(db, proj.id, task_id)
    att = db.get(TaskAttachment, att_id)
    if not att or att.task_id != task_id:
        raise HTTPException(status_code=404, detail="Adjunto no encontrado.")
    db.delete(att)
    db.commit()
    return {"status": "deleted"}


# ==============================================================================
# BLOQUE 6 · PLANTILLAS INDUSTRIALES EN 1 CLIC (MANTENIMIENTO, INGENIERÍA, TI)
# ==============================================================================

INDUSTRIAL_TEMPLATES: list[dict[str, Any]] = [
    {
        "key": "MANTENIMIENTO_GMAO",
        "name": "Plan de Mantenimiento Preventivo / Parada Técnica",
        "category": "Mantenimiento Industrial",
        "flow_track": "FAST_TRACK",
        "methodology": "WATERFALL",
        "description": "Plantilla lista con auditoría de activos, inventario de repuestos críticos, ejecución de parada y verificación post-arranque.",
        "milestones": [
            ("Gate 1 · Preparación y Repuestos", "DESIGN", 5),
            ("Gate 2 · Ejecución y Puesta en Marcha", "DEPLOYMENT", 16),
        ],
        "tasks": [
            ("Inspección termográfica y lista de equipos críticos", "ANALYSIS", 0, 3, 8.0),
            ("Aprovisionamiento de repuestos y bloqueo LOTO", "DESIGN", 4, 6, 8.0),
            ("Intervención preventiva en líneas y unidades de climatización", "CODING", 7, 12, 16.0),
            ("Pruebas de arranque, calibración y acta de conformidad", "TESTING", 13, 16, 8.0),
        ],
    },
    {
        "key": "INGENIERIA_CAD_OBRA",
        "name": "Proyecto de Ingeniería · Diseño CAD y Puesta en Obra",
        "category": "Proyectos de Ingeniería",
        "flow_track": "FULL_FLOW",
        "methodology": "WATERFALL",
        "description": "Estructura completa de ingeniería: especificaciones técnicas, planos Rev.A/B, fabricación/suministro y entrega As-Built.",
        "milestones": [
            ("Gate 1 · Aprobación Planos Rev.A", "DESIGN", 8),
            ("Gate 2 · Certificación y Entrega As-Built", "DEPLOYMENT", 24),
        ],
        "tasks": [
            ("Toma de datos en planta y especificaciones térmicas/mecánicas", "ANALYSIS", 0, 4, 12.0),
            ("Modelado CAD, esquemas eléctricos y aprobación Rev.A", "DESIGN", 5, 10, 18.0),
            ("Seguimiento de fabricación, pruebas FAT y certificaciones", "CODING", 11, 18, 20.0),
            ("Instalación en obra, pruebas SAT y dossier As-Built", "TESTING", 19, 24, 14.0),
        ],
    },
    {
        "key": "APP_INTERNA_FAST_TRACK",
        "name": "Digitalización Rápida de Departamento (Carril Ligero ≤ 40h)",
        "category": "Digitalización Interna",
        "flow_track": "FAST_TRACK",
        "methodology": "SCRUM",
        "description": "Arranque ágil para automatizar un proceso departamental (fichajes, partes, paneles) con UAT y entrega SHA-256.",
        "milestones": [
            ("Gate 1 · Alcance y Prototipo", "DESIGN", 4),
            ("Gate 2 · Validación UAT y Producción", "DEPLOYMENT", 14),
        ],
        "tasks": [
            ("Levantamiento de requisitos y flujo operativo", "ANALYSIS", 0, 2, 6.0),
            ("Desarrollo MVP y panel de control", "CODING", 3, 9, 16.0),
            ("Pruebas UAT con usuarios del departamento", "TESTING", 10, 12, 6.0),
            ("Despliegue seguro, backup y formación", "DEPLOYMENT", 13, 14, 4.0),
        ],
    },
    {
        "key": "MIGRACION_SISTEMAS_FULL",
        "name": "Implantación / Integración Corporativa ERP-MES (Flujo Completo)",
        "category": "TI y Sistemas",
        "flow_track": "FULL_FLOW",
        "methodology": "SCRUM",
        "description": "Plantilla integral para proyectos transversales con plan de riesgos, staging clean-room, rollback probado y handoff en 6 ejes.",
        "milestones": [
            ("Gate 1 · Arquitectura e Integraciones", "DESIGN", 7),
            ("Gate 2 · Staging Clean-Room y UAT", "TESTING", 20),
            ("Gate 3 · Go-Live y Handoff", "DEPLOYMENT", 28),
        ],
        "tasks": [
            ("Arquitectura de datos, seguridad y matriz de dependencias", "DESIGN", 0, 6, 16.0),
            ("Desarrollo de conectores API y migración de datos", "CODING", 7, 16, 24.0),
            ("Pruebas de carga, UAT departamental y prueba de rollback", "TESTING", 17, 22, 14.0),
            ("Salida a producción, certificación SHA-256 y traspaso", "DEPLOYMENT", 23, 28, 10.0),
        ],
    },
]


class TemplateInstantiateRequest(BaseModel):
    template_key: str
    title: str = Field(..., min_length=3, max_length=180)
    department_id: int | None = None
    start_date: date | None = None


@router.get("/templates")
def list_project_templates(user: User = Depends(get_current_user)):
    return INDUSTRIAL_TEMPLATES


@router.post("/templates/instantiate", status_code=status.HTTP_201_CREATED)
def instantiate_project_template(
    payload: TemplateInstantiateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Crea un proyecto completo listo para trabajar (Charter + Hitos + Tareas EDT + Dependencias FS + Riesgo base) en 1 clic."""
    tpl = next((t for t in INDUSTRIAL_TEMPLATES if t["key"] == payload.template_key), None)
    if not tpl:
        raise HTTPException(status_code=404, detail="Plantilla no encontrada.")

    # Respetar aislamiento de departamento para DEPARTMENT_REQUESTER
    dept_id = user.department_id if (user.role == "DEPARTMENT_REQUESTER" and user.department_id) else (payload.department_id or user.department_id)
    if not dept_id:
        first_dept = db.scalar(select(Department).order_by(Department.id).limit(1))
        dept_id = first_dept.id if first_dept else 1
    dept = db.get(Department, dept_id)
    if not dept:
        raise HTTPException(status_code=404, detail="Departamento no encontrado.")

    start_ref = payload.start_date or date.today()
    total_h = sum(t[4] for t in tpl["tasks"])
    max_offset = max(t[3] for t in tpl["tasks"])

    intake = ProjectIntake(
        department_id=dept.id,
        initiator_id=user.id,
        title=payload.title.strip(),
        problem_description=f"Proyecto instanciado desde plantilla corporativa STULZ '{tpl['name']}'. {tpl['description']}",
        business_case_time_saved="Arranque estandarizado y reducción de retrabajos operativos.",
        business_case_value_added="Cronograma con Ruta Crítica (CPM), hitos Gate y trazabilidad desde el día 1.",
        business_case_risk_mitigation="Planificación previa de dependencias, riesgos y cierre auditado.",
        expected_end_users_json=json.dumps([user.full_name]),
        preliminary_research_completed=True,
        estimated_hours=total_h,
        affected_departments_count=1,
        flow_track=tpl["flow_track"],
        status="APPROVED_IN_PORTFOLIO",
        technical_feasibility_ok=True,
        capacity_validated=True,
    )
    db.add(intake)
    db.flush()

    proj_count = (db.scalar(select(func.count(Project.id))) or 0) + 1
    pcode = f"PRJ-{start_ref.year}-{dept.code[:4]}-{proj_count:02d}"
    proj = Project(
        project_code=pcode,
        intake_id=intake.id,
        title=payload.title.strip(),
        department_id=dept.id,
        business_owner_id=user.id,
        assigned_developer_id=user.id if user.role == "INTERNAL_DEVELOPER" else None,
        flow_track=tpl["flow_track"],
        portfolio_priority_rank=proj_count,
        lifecycle_phase="M3_PLANNING",
        delivery_methodology=tpl["methodology"],
        sprint_length_weeks=2,
        feature_freeze_date=start_ref + timedelta(days=max(2, max_offset - 3)),
        target_go_live_date=start_ref + timedelta(days=max_offset + 2),
        baseline_hours=total_h,
        baseline_cost=round(total_h * 60.0, 2),
    )
    db.add(proj)
    db.flush()

    db.add(
        ProjectCharter(
            project_id=proj.id,
            objectives=f"Ejecutar '{proj.title}' siguiendo el estándar industrial STULZ ({tpl['name']}).",
            preliminary_scope=tpl["description"],
            explicit_exclusions="Cambios fuera de alcance no aprobados mediante Escudo de Control de Cambios.",
            purpose="Estandarizar la entrega con trazabilidad completa, control de plazos y calidad.",
            stakeholders_json=json.dumps([user.full_name, dept.name]),
            department_confirmed_by=user.id,
            department_confirmed_at=datetime.now(timezone.utc),
            confirmation_hash=hashlib.sha256(f"{pcode}:tpl".encode()).hexdigest(),
        )
    )

    ms_objs = []
    for m_name, m_phase, m_off in tpl["milestones"]:
        m = Milestone(project_id=proj.id, name=m_name, sdlc_phase=m_phase, due_date=start_ref + timedelta(days=m_off), is_phase_gate=True)
        db.add(m)
        ms_objs.append(m)
    db.flush()

    created_tasks = []
    for idx, (t_title, t_phase, s_off, e_off, t_hrs) in enumerate(tpl["tasks"]):
        ms_id = ms_objs[0].id if idx < len(tpl["tasks"]) // 2 else ms_objs[-1].id
        t = WbsTask(
            project_id=proj.id,
            milestone_id=ms_id,
            title=t_title,
            description=f"Generada automáticamente por la plantilla {tpl['name']}.",
            sdlc_phase=t_phase,
            assignee_id=user.id,
            start_date=start_ref + timedelta(days=s_off),
            end_date=start_ref + timedelta(days=e_off),
            estimated_hours=t_hrs,
            kanban_status="READY" if idx == 0 else "BACKLOG",
        )
        db.add(t)
        created_tasks.append(t)
    db.flush()

    # Encadenar dependencias FS para activar Ruta Crítica (CPM) inmediatamente
    for i in range(len(created_tasks) - 1):
        db.add(TaskDependency(predecessor_task_id=created_tasks[i].id, successor_task_id=created_tasks[i + 1].id, dependency_type="FS"))

    db.add(
        ProjectRisk(
            project_id=proj.id,
            category="OPERATIONAL",
            sdlc_phase="PLANNING",
            title="Desviación de plazos por dependencias de terceros o suministros",
            description="Riesgo base incluido por plantilla industrial.",
            owner_name=user.full_name,
            probability=3,
            impact=4,
            response_protocol="Revisar semanalmente la Ruta Crítica (CPM) y simular escenarios What-If.",
        )
    )
    db.add(
        BudgetLine(
            project_id=proj.id,
            line_type="DEVELOPER",
            description=f"Línea base inicial ({tpl['name']})",
            estimated_hours=total_h,
            unit_rate=60.0,
            estimated_subtotal=round(total_h * 60.0, 2),
        )
    )
    log_audit(db, entity_type="PROJECT", entity_id=proj.id, project_id=proj.id, action="PROJECT_FROM_TEMPLATE", actor_id=user.id, new_state=tpl["key"])
    db.commit()
    return {"id": proj.id, "project_code": proj.project_code, "title": proj.title, "tasks_created": len(created_tasks)}
