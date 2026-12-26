"""Motor de reglas de negocio, enrutamiento, validadores de calidad, capacidad, RTM y Gates obligatorios."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from datetime import date, timedelta
from difflib import SequenceMatcher
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.integrations import get_config_value
from app.models import (
    AcceptanceCertificate,
    BudgetLine,
    ChangeMgmtActivity,
    ChangeRequest,
    CommunicationPlan,
    DeploymentChecklist,
    HandoffItem,
    HandoffPackage,
    InheritedRisk,
    Milestone,
    PostImplementationAssessment,
    Project,
    ProjectCharter,
    ProjectIntake,
    ProjectRisk,
    QualityPlan,
    Requirement,
    RtmLink,
    SystemAlert,
    TimesheetEntry,
    UatDefect,
    UatParticipant,
    UatPlan,
    UatScript,
    UatSignOff,
    User,
    WbsTask,
)

DEFAULT_AMBIGUOUS_TERMS = [
    "rápido",
    "rapido",
    "intuitivo",
    "fácil",
    "facil",
    "bonito",
    "eficiente",
    "robusto",
    "amigable",
    "óptimo",
    "optimo",
    "estable",
    "seguro",
    "escalable",
    "moderno",
    "simple",
]

HANDOFF_SIX_AXES: dict[str, list[str]] = {
    "OWNERSHIP_ACCESS": [
        "Cuentas raíz de dominios, DNS, nube, registros de contenedores y repositorios bajo titularidad institucional",
        "Matriz de acceso administrativo delegado documentada (sin dependencias de cuentas personales)",
    ],
    "ARCHITECTURE_DATA": [
        "Repositorio Git limpio/versionado con diagramas (contexto, componentes, despliegue y ERD) y ADRs del porqué técnico",
        "Documentación técnica y de entorno centralizada en un único repositorio accesible",
    ],
    "BUILD_RECOVERY": [
        "Scripts reproducibles (Docker Compose, manifiestos, CI/CD) y compilación limpia verificada en staging sin equipos personales",
        "Procedimiento de rollback probado y prueba de restauración de copias de seguridad verificada en entorno aislado",
    ],
    "SUPPORT_KNOWLEDGE": [
        "Especificación OpenAPI/Swagger y suites automatizadas (unitarias, integración, E2E) con informes de cobertura",
        "Runbooks operativos paso a paso y sesiones prácticas grabadas (código/despliegue + demo usuario final)",
    ],
    "INTEGRATIONS_TRANSFER": [
        "Inventario y transferencia de servicios de terceros (correo transaccional, SSO/OAuth, pasarelas y monitorización)",
        "Operación en sombra (Shadow Operations): despliegue supervisado por el receptor y circuito de alertas validado",
    ],
    "SECRETS_REVOCATION": [
        "Revocación sistemática de claves SSH, perfiles VPN y tokens de acceso salientes",
        "Rotación completa de secretos, contraseñas y claves de API al cierre",
    ],
}

SDLC_PHASES = [
    "PLANNING",
    "ANALYSIS",
    "DESIGN",
    "CODING",
    "TESTING",
    "DEPLOYMENT",
    "MAINTENANCE",
]


def classify_flow_track(
    db: Session,
    *,
    estimated_hours: float,
    affected_departments_count: int,
    cross_department_impact: bool,
    requires_external_budget: bool,
) -> tuple[str, str]:
    """Clasifica automáticamente la solicitud en FAST_TRACK (carril ligero) o FULL_FLOW (flujo completo)."""
    max_hours = float(get_config_value(db, "fast_track_max_hours", 40))
    max_depts = int(get_config_value(db, "fast_track_max_departments", 1))

    reasons: list[str] = []
    if estimated_hours > max_hours:
        reasons.append(f"esfuerzo estimado ({estimated_hours:.1f}h) supera el umbral de carril rápido ({max_hours:.0f}h)")
    if cross_department_impact or affected_departments_count > max_depts:
        reasons.append(
            f"impacto transversal ({affected_departments_count} departamentos > límite de {max_depts})"
        )
    if requires_external_budget:
        reasons.append("requiere gasto externo o infraestructura adicional")

    if reasons:
        return "FULL_FLOW", "Enrutado a Flujo Completo por: " + "; ".join(reasons) + "."
    return (
        "FAST_TRACK",
        f"Enrutado a Carril Ligero (<= {max_hours:.0f}h, <= {max_depts} depto, sin gasto externo).",
    )


def detect_ambiguous_terms(db: Session, text: str, objective_metric: str = "", verification_criterion: str = "") -> list[str]:
    """Detecta palabras subjetivas/ambiguas si no existe una métrica numérica asociada."""
    dictionary = get_config_value(db, "ambiguous_terms_dictionary", DEFAULT_AMBIGUOUS_TERMS)
    combined_metric = f"{objective_metric} {verification_criterion}".strip()
    has_numeric_metric = bool(re.search(r"\d+(\.\d+)?\s*(%|ms|s|seg|min|h|horas|mb|gb|usuarios|req|peticiones|días|dias)", combined_metric.lower()))
    if has_numeric_metric:
        return []

    found: list[str] = []
    lower_text = text.lower()
    for term in dictionary:
        pattern = r"\b" + re.escape(term.lower()) + r"\b"
        if re.search(pattern, lower_text):
            found.append(term)
    return sorted(set(found))


def detect_duplicate_requirements(
    db: Session, project_id: int, title: str, description: str, exclude_req_id: int | None = None
) -> list[dict[str, Any]]:
    """Detecta requisitos potencialmente duplicados por similitud léxica."""
    existing = db.scalars(select(Requirement).where(Requirement.project_id == project_id)).all()
    candidate = f"{title} {description}".lower().strip()
    matches: list[dict[str, Any]] = []
    for req in existing:
        if exclude_req_id and req.id == exclude_req_id:
            continue
        other = f"{req.title} {req.description}".lower().strip()
        ratio = SequenceMatcher(None, candidate, other).ratio()
        if ratio >= 0.72:
            matches.append({"req_code": req.req_code, "title": req.title, "similarity": round(ratio, 2)})
    return matches


def classify_inherited_risk(probability: int, impact: int) -> tuple[int, str]:
    """Matriz 5x5: Bajo (1-4), Moderado (5-9), Alto (10-14), Crítico (15-25)."""
    score = probability * impact
    if score <= 4:
        return score, "LOW"
    if score <= 9:
        return score, "MODERATE"
    if score <= 14:
        return score, "HIGH"
    return score, "CRITICAL"


def classify_dependency_risk(dependent_components_count: int) -> tuple[str, str]:
    """Etapa 2: Riesgo técnico por número de componentes dependientes (0=Bajo, 1-4=Medio, >=5=Alto)."""
    if dependent_components_count <= 0:
        return "LOW", "Canal estándar (0 dependencias críticas)"
    if dependent_components_count < 5:
        return "MEDIUM", "Ventana controlada con pruebas de regresión (1–4 dependencias)"
    return "HIGH", "Ventana de mantenimiento dedicada con plan de corte y rollback probado (≥5 dependencias)"


RECURRENT_RISK_TEMPLATES: list[dict[str, Any]] = [
    {
        "category": "SINGLE_POINT_OF_FAILURE",
        "sdlc_phase": "CODING",
        "title": "Dependencia de una sola persona (Single Point of Failure)",
        "description": "Conocimiento crítico concentrado en un único desarrollador.",
        "probability": 3,
        "impact": 5,
        "dependent_components_count": 3,
        "sop_procedure": "Asignar segundo perfil técnico desde planificación y programar sesiones obligatorias de pair programming.",
        "response_protocol": "Ejecutar sesiones conjuntas de transferencia grabadas y programación en pareja en la recta final.",
    },
    {
        "category": "DOCUMENTATION",
        "sdlc_phase": "DESIGN",
        "title": "Documentación vaga o incompleta (decisiones técnicas sin trazabilidad)",
        "description": "Falta de contexto sobre el porqué de la arquitectura o procedimientos de operación.",
        "probability": 3,
        "impact": 4,
        "dependent_components_count": 2,
        "sop_procedure": "Revisión obligatoria de documentación y ADRs con referentes técnicos en cada Gate SDLC.",
        "response_protocol": "Aclarar ambigüedades, registrar ADRs y consolidar runbooks en un único repositorio.",
    },
    {
        "category": "SECURITY",
        "sdlc_phase": "DEPLOYMENT",
        "title": "Transferencia incompleta de credenciales o despliegues manuales",
        "description": "Accesos huérfanos, secretos sin rotar o pasos manuales susceptibles a error humano.",
        "probability": 3,
        "impact": 5,
        "dependent_components_count": 5,
        "sop_procedure": "Inventario obligatorio de accesos + despliegue exclusivo vía CI/CD automatizado.",
        "response_protocol": "Revocar SSH/VPN/tokens salientes y rotar sistemáticamente secretos y API keys al cierre.",
    },
    {
        "category": "TECHNICAL_DEBT",
        "sdlc_phase": "TESTING",
        "title": "Deuda técnica no documentada al cierre del proyecto",
        "description": "Atajos temporales o hallazgos menores sin propietario ni plan de resolución.",
        "probability": 4,
        "impact": 3,
        "dependent_components_count": 2,
        "sop_procedure": "Auditar deuda técnica antes del Gate UAT y vincular riesgos abiertos al Acta de Aceptación.",
        "response_protocol": "Documentar cada elemento con puntuación P×I, responsable y plazo de corrección.",
    },
]


def _hours_by_iso_week(start_d: date, end_d: date, total_hours: float) -> dict[str, float]:
    """Distribuye las horas de una tarea proporcionalmente a los días laborables (o días calendario) de cada semana ISO."""
    if end_d < start_d:
        start_d, end_d = end_d, start_d
    workday_counts: dict[str, int] = defaultdict(int)
    cal_counts: dict[str, int] = defaultdict(int)
    cursor = start_d
    while cursor <= end_d:
        iso_year, iso_week, _ = cursor.isocalendar()
        key = f"{iso_year}-W{iso_week:02d}"
        cal_counts[key] += 1
        if cursor.weekday() < 5:  # Lunes a Viernes
            workday_counts[key] += 1
        cursor += timedelta(days=1)

    counts = workday_counts if sum(workday_counts.values()) > 0 else cal_counts
    total_days = sum(counts.values()) or 1
    return {wk: round((total_hours * cnt) / total_days, 2) for wk, cnt in counts.items()}


def compute_developer_weekly_load(
    db: Session,
    developer_id: int,
    *,
    extra_task: dict[str, Any] | None = None,
    exclude_task_id: int | None = None,
) -> dict[str, Any]:
    """Calcula la carga semanal consolidada de un desarrollador entre todos los proyectos activos."""
    dev = db.get(User, developer_id)
    default_cap = float(get_config_value(db, "dev_weekly_capacity_hours", 35.0))
    weekly_capacity = dev.weekly_capacity_hours if dev and dev.weekly_capacity_hours > 0 else default_cap

    active_projects = {
        p.id: p
        for p in db.scalars(
            select(Project).where(Project.lifecycle_phase.notin_(["CLOSED", "CANCELLED"]))
        ).all()
    }
    tasks = db.scalars(
        select(WbsTask).where(
            WbsTask.assignee_id == developer_id,
            WbsTask.kanban_status != "DONE",
        )
    ).all()

    weekly_hours: dict[str, float] = defaultdict(float)
    weekly_breakdown: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for task in tasks:
        if exclude_task_id and task.id == exclude_task_id:
            continue
        proj = active_projects.get(task.project_id)
        if not proj:
            continue
        for wk, per_week in _hours_by_iso_week(task.start_date, task.end_date, task.estimated_hours).items():
            weekly_hours[wk] = round(weekly_hours[wk] + per_week, 2)
            weekly_breakdown[wk].append(
                {
                    "project_code": proj.project_code,
                    "project_title": proj.title,
                    "task_id": task.id,
                    "task_title": task.title,
                    "hours": per_week,
                }
            )

    if extra_task:
        for wk, per_week in _hours_by_iso_week(
            extra_task["start_date"], extra_task["end_date"], float(extra_task["estimated_hours"])
        ).items():
            weekly_hours[wk] = round(weekly_hours[wk] + per_week, 2)
            weekly_breakdown[wk].append(
                {
                    "project_code": extra_task.get("project_code", "NUEVA"),
                    "project_title": extra_task.get("project_title", ""),
                    "task_id": None,
                    "task_title": extra_task.get("title", "Nueva tarea"),
                    "hours": per_week,
                }
            )

    overloaded_weeks = [
        {"week": wk, "allocated_hours": hrs, "capacity_hours": weekly_capacity, "excess_hours": round(hrs - weekly_capacity, 2)}
        for wk, hrs in sorted(weekly_hours.items())
        if hrs > weekly_capacity
    ]

    weeks_summary = [
        {
            "week": wk,
            "allocated_hours": hrs,
            "capacity_hours": weekly_capacity,
            "utilization_pct": round((hrs / weekly_capacity) * 100, 1) if weekly_capacity else 0,
            "overloaded": hrs > weekly_capacity,
            "items": weekly_breakdown[wk],
        }
        for wk, hrs in sorted(weekly_hours.items())
    ]

    return {
        "developer_id": developer_id,
        "developer_name": dev.full_name if dev else "Desconocido",
        "weekly_capacity_hours": weekly_capacity,
        "weeks": weeks_summary,
        "overloaded_weeks": overloaded_weeks,
        "has_overload": len(overloaded_weeks) > 0,
    }


def analyze_rtm_impact(db: Session, project_id: int, requirement_ids: list[int]) -> dict[str, Any]:
    """Consulta la Matriz de Trazabilidad (RTM) para calcular qué diseños, tareas y guiones UAT impacta un cambio."""
    if not requirement_ids:
        return {"design_ids": [], "task_ids": [], "uat_ids": [], "estimated_affected_hours": 0.0}

    links = db.scalars(
        select(RtmLink).where(
            RtmLink.project_id == project_id,
            RtmLink.requirement_id.in_(requirement_ids),
        )
    ).all()

    design_ids = sorted({lk.target_id for lk in links if lk.target_type == "DESIGN_ARTIFACT"})
    task_ids = sorted({lk.target_id for lk in links if lk.target_type == "WBS_TASK"})
    uat_ids = sorted({lk.target_id for lk in links if lk.target_type == "UAT_SCRIPT"})

    # También incluye guiones UAT vinculados directamente por requirement_id
    uat_plan = db.scalar(select(UatPlan).where(UatPlan.project_id == project_id))
    if uat_plan:
        direct_scripts = db.scalars(
            select(UatScript.id).where(
                UatScript.uat_plan_id == uat_plan.id,
                UatScript.requirement_id.in_(requirement_ids),
            )
        ).all()
        uat_ids = sorted(set(uat_ids).union(direct_scripts))

    affected_hours = 0.0
    if task_ids:
        tasks = db.scalars(select(WbsTask).where(WbsTask.id.in_(task_ids))).all()
        affected_hours = round(sum(t.estimated_hours for t in tasks), 2)

    return {
        "design_ids": design_ids,
        "task_ids": task_ids,
        "uat_ids": uat_ids,
        "estimated_affected_hours": affected_hours,
    }


def check_and_emit_project_alerts(db: Session, project: Project) -> list[SystemAlert]:
    """Evalúa desviaciones de presupuesto/horas y cuellos de botella en tareas bloqueadas."""
    emitted: list[SystemAlert] = []
    warn_pct = float(get_config_value(db, "budget_alert_threshold_pct", 85.0))

    total_actual = sum(
        db.scalars(select(TimesheetEntry.hours).where(TimesheetEntry.project_id == project.id)).all()
    )
    if project.baseline_hours > 0:
        pct = (total_actual / project.baseline_hours) * 100
        if pct >= 100:
            msg = (
                f"Desviación crítica de horas en {project.project_code}: "
                f"{total_actual:.1f}h reales frente a {project.baseline_hours:.1f}h de línea base ({pct:.1f}%)."
            )
            emitted.append(_upsert_alert(db, project.id, "BUDGET_OVERRUN", "CRITICAL", msg))
        elif pct >= warn_pct:
            msg = (
                f"Alerta de consumo de horas en {project.project_code}: "
                f"{total_actual:.1f}h / {project.baseline_hours:.1f}h ({pct:.1f}% >= umbral {warn_pct:.0f}%)."
            )
            emitted.append(_upsert_alert(db, project.id, "BUDGET_OVERRUN", "WARNING", msg))

    blocked_tasks = db.scalars(
        select(WbsTask).where(WbsTask.project_id == project.id, WbsTask.kanban_status == "BLOCKED")
    ).all()
    if blocked_tasks:
        names = ", ".join(t.title for t in blocked_tasks[:3])
        msg = f"Cuello de botella detectado: {len(blocked_tasks)} tarea(s) bloqueada(s) ({names})."
        emitted.append(_upsert_alert(db, project.id, "BOTTLENECK", "WARNING", msg))

    overdue_tasks = db.scalars(
        select(WbsTask).where(
            WbsTask.project_id == project.id,
            WbsTask.kanban_status != "DONE",
            WbsTask.end_date < date.today(),
        )
    ).all()
    if overdue_tasks:
        msg = f"Desviación de cronograma: {len(overdue_tasks)} tarea(s) vencidas sin completar."
        emitted.append(_upsert_alert(db, project.id, "SCHEDULE_SLIP", "WARNING", msg))

    return emitted


def _upsert_alert(db: Session, project_id: int, alert_type: str, severity: str, message: str) -> SystemAlert:
    existing = db.scalar(
        select(SystemAlert).where(
            SystemAlert.project_id == project_id,
            SystemAlert.alert_type == alert_type,
            SystemAlert.is_resolved.is_(False),
        )
    )
    if existing:
        existing.severity = severity
        existing.message = message
        return existing
    alert = SystemAlert(project_id=project_id, alert_type=alert_type, severity=severity, message=message)
    db.add(alert)
    return alert


# ---------------------------------------------------------------------------
# Evaluadores de Gates obligatorios (M1 -> M5 -> Cierre)
# ---------------------------------------------------------------------------

def evaluate_intake_submission_gate(intake: ProjectIntake) -> list[str]:
    errors: list[str] = []
    if not intake.title.strip():
        errors.append("Falta el título del problema operativo.")
    if not intake.problem_description.strip():
        errors.append("Falta la descripción concreta del problema operativo.")
    if not (
        intake.business_case_time_saved.strip()
        or intake.business_case_value_added.strip()
        or intake.business_case_risk_mitigation.strip()
    ):
        errors.append("Debe completar el caso de negocio preliminar (ahorro de tiempo, valor o mitigación de riesgos).")
    try:
        end_users = json.loads(intake.expected_end_users_json or "[]")
    except json.JSONDecodeError:
        end_users = []
    if not end_users:
        errors.append("Debe especificar al menos un usuario final previsto para operación y pruebas UAT.")
    if intake.is_urgent and not intake.required_deadline:
        errors.append("Al marcar la solicitud como urgente, la fecha límite requerida es obligatoria.")
    if not intake.preliminary_research_completed or len(intake.preliminary_comments) == 0:
        errors.append(
            "Se exige haber completado la investigación preliminar con al menos un comentario de miembros del equipo implicado."
        )
    return errors


def evaluate_project_next_gate(db: Session, project: Project) -> dict[str, Any]:
    """Evalúa el estado del siguiente Gate obligatorio para el proyecto y lista cualquier bloqueo pendiente."""
    phase = project.lifecycle_phase
    blockers: list[str] = []
    next_phase: str | None = None
    gate_name = ""

    if phase == "M2_INITIATION":
        next_phase = "M3_PLANNING"
        gate_name = "Gate M2 → M3: Cierre de Alcance, Charter y Requisitos Validados"
        charter = db.scalar(select(ProjectCharter).where(ProjectCharter.project_id == project.id))
        if not charter or not charter.objectives.strip() or not charter.explicit_exclusions.strip():
            blockers.append("Complete el Acta de Proyecto (objetivos, alcance preliminar y exclusiones explícitas).")
        if not charter or not charter.department_confirmed_at:
            blockers.append("Falta la confirmación digital del Acta de Proyecto por parte del departamento solicitante.")

        reqs = db.scalars(select(Requirement).where(Requirement.project_id == project.id)).all()
        if not reqs:
            blockers.append("Registre al menos un requisito en el catálogo antes de planificar.")
        active_reqs = [r for r in reqs if r.moscow_priority != "WONT"]
        if not active_reqs:
            blockers.append("Debe haber al menos un requisito priorizado dentro del alcance MVP (distinto de Won't Have).")
        for r in active_reqs:
            if not (
                r.q_necessary
                and r.q_specific
                and r.q_understandable
                and r.q_accurate
                and r.q_feasible
                and r.q_testable
                and r.verification_criterion.strip()
            ):
                blockers.append(
                    f"El requisito {r.req_code} no cumple los 6 criterios de calidad o carece de criterio objetivo de prueba."
                )
            warnings = json.loads(r.ambiguity_warnings_json or "[]")
            if warnings:
                blockers.append(
                    f"El requisito {r.req_code} contiene términos ambiguos sin métrica numérica: {', '.join(warnings)}."
                )

    elif phase == "M3_PLANNING":
        next_phase = "M4_EXECUTION"
        gate_name = "Gate M3 → M4: Planificación Aprobada, Capacidad Validada y Línea Base"
        milestones = db.scalars(select(Milestone).where(Milestone.project_id == project.id)).all()
        if not milestones:
            blockers.append("Defina al menos un hito de revisión (gate) alineado al SDLC.")
        tasks = db.scalars(select(WbsTask).where(WbsTask.project_id == project.id)).all()
        if not tasks:
            blockers.append("Desglose el trabajo en al menos una tarea EDT (WBS) con fechas y horas.")
        budget_lines = db.scalars(select(BudgetLine).where(BudgetLine.project_id == project.id)).all()
        if not budget_lines:
            blockers.append("Complete el Plan Financiero y costes internos antes de iniciar ejecución.")
        risks = db.scalars(select(ProjectRisk).where(ProjectRisk.project_id == project.id)).all()
        if not risks:
            blockers.append("Registre al menos un riesgo con propietario y protocolo en el Plan de Riesgos.")
        comm = db.scalar(select(CommunicationPlan).where(CommunicationPlan.project_id == project.id))
        if not comm or not comm.single_channel_name.strip():
            blockers.append("Defina el Plan de Comunicación con canal único asincrónico.")
        qual = db.scalar(select(QualityPlan).where(QualityPlan.project_id == project.id))
        if not qual or not qual.internal_testing_strategy.strip():
            blockers.append("Complete el Plan de Calidad con KPIs y estrategia de pruebas internas.")
        if project.assigned_developer_id:
            cap = compute_developer_weekly_load(db, project.assigned_developer_id)
            if cap["has_overload"]:
                wks = ", ".join(
                    f"{w['week']} ({w['allocated_hours']}h/{w['capacity_hours']}h)" for w in cap["overloaded_weeks"]
                )
                blockers.append(f"Sobrecarga de capacidad del desarrollador detectada en semanas: {wks}.")

    elif phase == "M4_EXECUTION":
        next_phase = "M5_UAT"
        gate_name = "Gate M4 → M5 (UAT): Desarrollo Completo y Pruebas Técnicas Internas"
        pending_tasks = db.scalars(
            select(WbsTask).where(WbsTask.project_id == project.id, WbsTask.kanban_status != "DONE")
        ).all()
        if pending_tasks:
            blockers.append(f"Quedan {len(pending_tasks)} tarea(s) pendientes en el tablero de ejecución.")
        pending_crs = db.scalars(
            select(ChangeRequest).where(
                ChangeRequest.project_id == project.id,
                ChangeRequest.status.in_(["SUBMITTED", "UNDER_IMPACT_ANALYSIS", "PENDING_APPROVAL"]),
            )
        ).all()
        if pending_crs:
            blockers.append(f"Existen {len(pending_crs)} solicitud(es) de cambio pendientes de resolución.")
        if not project.internal_tests_passed:
            blockers.append("Confirme la finalización de pruebas unitarias, de integración y seguridad internas.")

    elif phase == "M5_UAT":
        next_phase = "M5_DEPLOYMENT"
        gate_name = "Gate UAT → Producción: Validación Funcional y Sign-Off Formal"
        uat_plan = db.scalar(select(UatPlan).where(UatPlan.project_id == project.id))
        if not uat_plan:
            blockers.append("Cree el Plan de UAT antes de solicitar paso a producción.")
        else:
            if uat_plan.bugfix_capacity_hours <= 0:
                blockers.append("Debe reservar un bloque explícito de horas de capacidad del desarrollador para corrección UAT.")
            participants = db.scalars(
                select(UatParticipant).where(UatParticipant.uat_plan_id == uat_plan.id)
            ).all()
            if not participants:
                blockers.append("Perfile al menos un empleado participante en el Plan de UAT.")
            scripts = db.scalars(select(UatScript).where(UatScript.uat_plan_id == uat_plan.id)).all()
            if not scripts:
                blockers.append("Cree al menos un guión UAT vinculado a los requisitos de la RTM.")
            not_passed = [s for s in scripts if s.execution_status not in ("PASSED", "RETEST_PASSED")]
            if not_passed:
                blockers.append(f"Quedan {len(not_passed)} guión(es) UAT sin aprobar (PASSED / RETEST_PASSED).")
            open_crit = db.scalars(
                select(UatDefect).where(
                    UatDefect.uat_plan_id == uat_plan.id,
                    UatDefect.severity.in_(["BLOCKER", "CRITICAL"]),
                    UatDefect.status != "VERIFIED_CLOSED",
                )
            ).all()
            if open_crit:
                blockers.append(f"Existen {len(open_crit)} incidencia(s) UAT bloqueantes/críticas sin cerrar.")
            signoff = db.scalar(select(UatSignOff).where(UatSignOff.uat_plan_id == uat_plan.id))
            if not signoff:
                blockers.append("Paso a producción BLOQUEADO: falta la aprobación formal (UAT Sign-Off) del departamento.")

    elif phase == "M5_DEPLOYMENT":
        next_phase = "M5_HANDOFF"
        gate_name = "Gate Despliegue → Handoff: Control de Salida Segura a Producción"
        dep = db.scalar(select(DeploymentChecklist).where(DeploymentChecklist.project_id == project.id))
        if not dep:
            blockers.append("Complete el checklist de despliegue seguro.")
        else:
            if not dep.cicd_automated_verified:
                blockers.append("Confirme la automatización del despliegue (CI/CD).")
            if not dep.clean_room_staging_verified:
                blockers.append("Confirme la compilación limpia en entorno de pruebas (clean-room staging build).")
            if not dep.rollback_plan_documented or not dep.rollback_tested_at:
                blockers.append("Debe documentar y registrar la fecha de prueba del procedimiento de reversión (rollback).")
            if not dep.post_deploy_monitoring_active:
                blockers.append("Confirme la activación del monitoreo activo tras la liberación.")

    elif phase == "M5_HANDOFF":
        next_phase = "M5_ADOPTION"
        gate_name = "Gate Handoff → Adopción: 6 Ejes, Riesgos Heredados y Acta SHA-256"
        pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == project.id))
        if not pkg:
            blockers.append("Inicialice el paquete de transición y handoff en seis ejes.")
        else:
            if not pkg.support_start_date or not pkg.support_end_date or pkg.post_handoff_support_weeks < 2:
                blockers.append("Defina el periodo de soporte post-handoff (mínimo 2 semanas con fechas de inicio y fin).")
            items = db.scalars(select(HandoffItem).where(HandoffItem.handoff_package_id == pkg.id)).all()
            incomplete = [it for it in items if not it.is_completed]
            if not items:
                blockers.append("El paquete de handoff debe contener elementos de los 6 ejes obligatorios.")
            elif incomplete:
                blockers.append(f"Quedan {len(incomplete)} ítem(s) del checklist de handoff en 6 ejes sin completar.")
            risks = db.scalars(select(InheritedRisk).where(InheritedRisk.handoff_package_id == pkg.id)).all()
            if not risks:
                blockers.append("Documente al menos una evaluación en la matriz de riesgos heredados (P×I).")

        cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == project.id))
        if not cert:
            blockers.append("Genere el Acta de Aceptación certificable con versión y hash SHA-256.")
        else:
            if not re.fullmatch(r"[0-9a-fA-F]{64}", cert.artifact_sha256 or ""):
                blockers.append("El Acta de Aceptación requiere un hash SHA-256 válido (64 caracteres hexadecimales).")
            if not cert.dept_signed_at or not cert.dev_signed_at:
                blockers.append("El Acta de Aceptación requiere firma de conformidad del departamento y del desarrollador.")

    elif phase == "M5_ADOPTION":
        next_phase = "CLOSED"
        gate_name = "Gate Cierre Auditado: Capacitación y Adopción Real Verificada"
        acts = db.scalars(select(ChangeMgmtActivity).where(ChangeMgmtActivity.project_id == project.id)).all()
        post_eval = db.scalar(
            select(PostImplementationAssessment).where(PostImplementationAssessment.project_id == project.id)
        )
        has_training = any(a.activity_type == "TRAINING_SESSION" for a in acts)
        has_adoption_act = any(a.activity_type == "ADOPTION_VERIFICATION" and a.verified_by is not None for a in acts)
        has_post_eval_confirmed = bool(
            post_eval and post_eval.business_confirmed_at is not None and post_eval.usage_rate_pct > 0
        )
        open_barriers = [a for a in acts if a.activity_type == "ADOPTION_BARRIER" and a.barrier_status == "OPEN"]
        if not has_training:
            blockers.append("Registre al menos una sesión de capacitación al departamento.")
        if open_barriers:
            blockers.append(f"Resuelva las {len(open_barriers)} barrera(s) de adopción abiertas antes del cierre.")
        if not (has_adoption_act or has_post_eval_confirmed):
            blockers.append(
                "Falta la verificación formal de adopción real (actividad de adopción o Evaluación Post-Implantación confirmada por negocio)."
            )

    return {
        "current_phase": phase,
        "next_phase": next_phase,
        "gate_name": gate_name,
        "can_advance": next_phase is not None and len(blockers) == 0,
        "blockers": blockers,
    }



# ==============================================================================
# BLOQUE 1 · MOTOR DE RUTA CRÍTICA (CPM), PROPAGACIÓN DE DEPENDENCIAS Y WHAT-IF
# ==============================================================================

def _task_duration_days(start_d: date, end_d: date) -> int:
    return max(1, (end_d - start_d).days + 1)


def compute_critical_path(tasks: list[Any], dependencies: list[Any]) -> dict[str, Any]:
    """Calcula la Ruta Crítica matemática (CPM: ES, EF, LS, LF, Holgura) sobre tareas EDT y dependencias FS/SS/FF."""
    if not tasks:
        return {
            "project_start": None,
            "project_end": None,
            "total_duration_days": 0,
            "critical_task_ids": [],
            "has_cycle": False,
            "tasks_cpm": {},
        }

    tmap = {t.id: t for t in tasks}
    tids = list(tmap.keys())
    valid_deps = [
        d for d in dependencies
        if d.predecessor_task_id in tmap and d.successor_task_id in tmap and d.predecessor_task_id != d.successor_task_id
    ]

    preds: dict[int, list[tuple[int, str]]] = {tid: [] for tid in tids}
    succs: dict[int, list[tuple[int, str]]] = {tid: [] for tid in tids}
    indeg: dict[int, int] = {tid: 0 for tid in tids}

    for d in valid_deps:
        dtype = (d.dependency_type or "FS").upper()
        preds[d.successor_task_id].append((d.predecessor_task_id, dtype))
        succs[d.predecessor_task_id].append((d.successor_task_id, dtype))
        indeg[d.successor_task_id] += 1

    # Orden topológico (Kahn) para detectar ciclos
    queue = [tid for tid in tids if indeg[tid] == 0]
    topo: list[int] = []
    while queue:
        u = queue.pop(0)
        topo.append(u)
        for v, _ in succs[u]:
            indeg[v] -= 1
            if indeg[v] == 0:
                queue.append(v)

    has_cycle = len(topo) != len(tids)
    if has_cycle:
        topo = sorted(tids, key=lambda x: (tmap[x].start_date, x))

    project_origin = min(t.start_date for t in tasks)

    def _d2i(d: date) -> int:
        return (d - project_origin).days

    def _i2d(i: int) -> date:
        return project_origin + timedelta(days=i)

    dur = {tid: _task_duration_days(tmap[tid].start_date, tmap[tid].end_date) for tid in tids}

    # Forward Pass (ES / EF en días relativos al inicio del proyecto)
    es: dict[int, int] = {}
    ef: dict[int, int] = {}
    for tid in topo:
        sched_start = _d2i(tmap[tid].start_date)
        earliest = sched_start
        for pid, dtype in preds[tid]:
            if pid not in ef:
                continue
            if dtype == "FS":
                earliest = max(earliest, ef[pid] + 1)
            elif dtype == "SS":
                earliest = max(earliest, es[pid])
            elif dtype == "FF":
                earliest = max(earliest, ef[pid] - dur[tid] + 1)
        es[tid] = earliest
        ef[tid] = earliest + dur[tid] - 1

    project_end_idx = max(ef.values())

    # Backward Pass (LS / LF)
    ls: dict[int, int] = {}
    lf: dict[int, int] = {}
    for tid in reversed(topo):
        latest_finish = project_end_idx
        for sid, dtype in succs[tid]:
            if sid not in ls:
                continue
            if dtype == "FS":
                latest_finish = min(latest_finish, ls[sid] - 1)
            elif dtype == "SS":
                latest_finish = min(latest_finish, ls[sid] + dur[tid] - 1)
            elif dtype == "FF":
                latest_finish = min(latest_finish, lf[sid])
        lf[tid] = latest_finish
        ls[tid] = latest_finish - dur[tid] + 1

    tasks_cpm: dict[int, dict[str, Any]] = {}
    critical_ids: list[int] = []
    for tid in topo:
        slack = max(0, ls[tid] - es[tid])
        is_crit = slack == 0
        if is_crit:
            critical_ids.append(tid)
        tasks_cpm[tid] = {
            "task_id": tid,
            "duration_days": dur[tid],
            "early_start": str(_i2d(es[tid])),
            "early_finish": str(_i2d(ef[tid])),
            "late_start": str(_i2d(ls[tid])),
            "late_finish": str(_i2d(lf[tid])),
            "slack_days": slack,
            "is_critical": is_crit,
            "predecessor_ids": [p for p, _ in preds[tid]],
            "successor_ids": [s for s, _ in succs[tid]],
        }

    return {
        "project_start": str(project_origin),
        "project_end": str(_i2d(project_end_idx)),
        "total_duration_days": project_end_idx + 1,
        "critical_task_ids": critical_ids,
        "has_cycle": has_cycle,
        "tasks_cpm": tasks_cpm,
    }


def simulate_schedule_shift(
    tasks: list[Any],
    dependencies: list[Any],
    target_task_id: int,
    shift_days: int,
    target_go_live: date | None = None,
    feature_freeze: date | None = None,
) -> dict[str, Any]:
    """Simula desplazar una tarea (± días) y propaga automáticamente en cadena todas sus dependencias."""
    tmap = {t.id: t for t in tasks}
    if target_task_id not in tmap:
        raise ValueError(f"La tarea #{target_task_id} no pertenece a este proyecto.")

    baseline_cpm = compute_critical_path(tasks, dependencies)

    # Construir copia en memoria de fechas
    class _SimTask:
        def __init__(self, src: Any):
            self.id = src.id
            self.title = src.title
            self.start_date = src.start_date
            self.end_date = src.end_date
            self.estimated_hours = src.estimated_hours
            self.assignee_id = src.assignee_id
            self.is_critical_bugfix = getattr(src, "is_critical_bugfix", False)

    sim_map = {t.id: _SimTask(t) for t in tasks}
    valid_deps = [
        d for d in dependencies
        if d.predecessor_task_id in sim_map and d.successor_task_id in sim_map and d.predecessor_task_id != d.successor_task_id
    ]

    # 1. Desplazar la tarea objetivo
    tgt = sim_map[target_task_id]
    tgt.start_date = tgt.start_date + timedelta(days=shift_days)
    tgt.end_date = tgt.end_date + timedelta(days=shift_days)

    # 2. Propagar dependencias en orden topológico (BFS/relaxation seguro hasta convergencia)
    succs: dict[int, list[tuple[int, str]]] = {tid: [] for tid in sim_map}
    for d in valid_deps:
        succs[d.predecessor_task_id].append((d.successor_task_id, (d.dependency_type or "FS").upper()))

    for _ in range(len(sim_map) + 2):
        changed = False
        for pid, edges in succs.items():
            pred = sim_map[pid]
            for sid, dtype in edges:
                succ = sim_map[sid]
                dur_s = _task_duration_days(succ.start_date, succ.end_date)
                min_start: date | None = None
                if dtype == "FS":
                    min_start = pred.end_date + timedelta(days=1)
                elif dtype == "SS":
                    min_start = pred.start_date
                elif dtype == "FF":
                    min_start = pred.end_date - timedelta(days=dur_s - 1)
                if min_start and succ.start_date < min_start:
                    delta = (min_start - succ.start_date).days
                    succ.start_date = succ.start_date + timedelta(days=delta)
                    succ.end_date = succ.end_date + timedelta(days=delta)
                    changed = True
        if not changed:
            break

    sim_tasks = list(sim_map.values())
    sim_cpm = compute_critical_path(sim_tasks, valid_deps)

    base_end = date.fromisoformat(baseline_cpm["project_end"]) if baseline_cpm["project_end"] else None
    sim_end = date.fromisoformat(sim_cpm["project_end"]) if sim_cpm["project_end"] else None
    proj_delay = (sim_end - base_end).days if (base_end and sim_end) else 0

    affected = []
    for t in tasks:
        st = sim_map[t.id]
        delta = (st.start_date - t.start_date).days
        if delta != 0:
            affected.append(
                {
                    "task_id": t.id,
                    "title": t.title,
                    "old_start": str(t.start_date),
                    "old_end": str(t.end_date),
                    "new_start": str(st.start_date),
                    "new_end": str(st.end_date),
                    "delta_days": delta,
                    "is_source": t.id == target_task_id,
                    "is_critical_after": st.id in sim_cpm["critical_task_ids"],
                }
            )

    exceeds_go_live = bool(target_go_live and sim_end and sim_end > target_go_live)
    exceeds_freeze = bool(
        feature_freeze
        and any(sim_map[a["task_id"]].end_date > feature_freeze and not sim_map[a["task_id"]].is_critical_bugfix for a in affected)
    )

    return {
        "target_task_id": target_task_id,
        "shift_days": shift_days,
        "baseline_end_date": str(base_end) if base_end else None,
        "simulated_end_date": str(sim_end) if sim_end else None,
        "project_delay_days": proj_delay,
        "affected_count": len(affected),
        "affected_tasks": affected,
        "exceeds_target_go_live": exceeds_go_live,
        "exceeds_feature_freeze": exceeds_freeze,
        "simulated_cpm": sim_cpm,
    }
