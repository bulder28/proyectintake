"""Motor de Reglas de Automatización No-Code (CUANDO -> SI -> ENTONCES) sin límites de ejecución."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations import dispatch_event
from app.models import (
    AutomationExecutionLog,
    AutomationRule,
    Milestone,
    SystemAlert,
    WbsTask,
)


def ensure_default_automation_rules(db: Session) -> None:
    """Precarga 2 reglas útiles corporativas STULZ si aún no existe ninguna."""
    if db.scalar(select(AutomationRule).limit(1)):
        return
    db.add_all(
        [
            AutomationRule(
                name="Aviso inmediato si se bloquea una tarea",
                description="Cuando cualquier tarea pasa a estado BLOCKED, genera alerta crítica y notifica por bandeja SMTP/Webhook.",
                project_id=None,
                trigger_event="TASK_STATUS_CHANGED",
                condition_json=json.dumps({"to_status": "BLOCKED"}),
                action_type="DISPATCH_WEBHOOK_SMTP",
                action_config_json=json.dumps({"severity": "CRITICAL", "message": "Bloqueo detectado automáticamente en tarea"}),
                is_active=True,
            ),
            AutomationRule(
                name="Auto-aprobar Hito Gate al cerrar todas sus tareas",
                description="Cuando una tarea pasa a DONE y todas las tareas de su Hito están en DONE, marca el Hito Gate como PASSED.",
                project_id=None,
                trigger_event="TASK_STATUS_CHANGED",
                condition_json=json.dumps({"to_status": "DONE"}),
                action_type="AUTO_PASS_MILESTONE_GATE",
                action_config_json=json.dumps({"note": "Aprobado automáticamente por regla No-Code al completarse el 100% de sus tareas."}),
                is_active=True,
            ),
        ]
    )
    db.commit()


def _matches_condition(cond: dict[str, Any], ctx: dict[str, Any]) -> bool:
    if "to_status" in cond and cond["to_status"]:
        if str(ctx.get("to_status", "")).upper() != str(cond["to_status"]).upper():
            return False
    if "from_status" in cond and cond["from_status"]:
        if str(ctx.get("from_status", "")).upper() != str(cond["from_status"]).upper():
            return False
    if "min_risk_score" in cond and cond["min_risk_score"] is not None:
        if int(ctx.get("risk_score", 0)) < int(cond["min_risk_score"]):
            return False
    return True


def run_automations_for_event(
    db: Session,
    *,
    trigger_event: str,
    project_id: int | None,
    context: dict[str, Any],
) -> list[dict[str, Any]]:
    """Evalúa y ejecuta todas las reglas activas que coinciden con el evento disparado."""
    rules = db.scalars(
        select(AutomationRule).where(
            AutomationRule.is_active.is_(True),
            AutomationRule.trigger_event == trigger_event,
        )
    ).all()

    executed: list[dict[str, Any]] = []
    now = datetime.now(timezone.utc)

    for rule in rules:
        if rule.project_id is not None and rule.project_id != project_id:
            continue
        try:
            cond = json.loads(rule.condition_json or "{}")
            action_cfg = json.loads(rule.action_config_json or "{}")
        except json.JSONDecodeError:
            continue

        if not _matches_condition(cond, context):
            continue

        detail = ""
        did_action = False

        if rule.action_type == "CREATE_ALERT":
            msg = f"[Auto · {rule.name}] {action_cfg.get('message') or context.get('summary') or trigger_event}"
            db.add(
                SystemAlert(
                    project_id=project_id,
                    alert_type="AUTOMATION_RULE",
                    severity=str(action_cfg.get("severity") or "WARNING").upper(),
                    message=msg,
                )
            )
            detail = f"Alerta emitida: {msg}"
            did_action = True

        elif rule.action_type == "DISPATCH_WEBHOOK_SMTP":
            subj = f"[STULZ Auto] {rule.name} — {context.get('task_title') or context.get('summary') or ''}".strip()
            dispatch_event(
                db,
                event_type=f"AUTO_{trigger_event}",
                subject=subj,
                payload={"rule_id": rule.id, "project_id": project_id, **context},
                project_id=project_id,
            )
            detail = f"Notificación despachada a bandeja SMTP/Webhook: {subj}"
            did_action = True

        elif rule.action_type == "AUTO_PASS_MILESTONE_GATE":
            milestone_id = context.get("milestone_id")
            if milestone_id:
                ms = db.get(Milestone, int(milestone_id))
                if ms and ms.gate_status != "PASSED":
                    ms_tasks = db.scalars(select(WbsTask).where(WbsTask.milestone_id == ms.id)).all()
                    if ms_tasks and all(t.kanban_status == "DONE" for t in ms_tasks):
                        ms.gate_status = "PASSED"
                        ms.gate_notes = str(action_cfg.get("note") or "Aprobado automáticamente al completarse sus tareas.")
                        detail = f"Hito Gate '{ms.name}' aprobado automáticamente (100% tareas en DONE)."
                        did_action = True

        if did_action:
            rule.executions_count = int(rule.executions_count or 0) + 1
            rule.last_executed_at = now
            db.add(
                AutomationExecutionLog(
                    rule_id=rule.id,
                    project_id=project_id,
                    trigger_event=trigger_event,
                    status="SUCCESS",
                    detail=detail,
                )
            )
            executed.append({"rule_id": rule.id, "rule_name": rule.name, "detail": detail})

    return executed
