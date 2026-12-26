"""Módulo 1: Recepción de peticiones (Project Intake), investigación preliminar, enrutamiento y máquina de estados."""

from __future__ import annotations

import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import assert_intake_access, can_access_intake, get_current_user, log_audit, require_roles
from app.database import get_db
from app.integrations import dispatch_event
from app.models import (
    Department,
    PreliminaryComment,
    Project,
    ProjectCharter,
    ProjectIntake,
    User,
)
from app.rules import classify_flow_track, evaluate_intake_submission_gate

router = APIRouter(prefix="/api/intakes", tags=["Módulo 1: Project Intake"])


class IntakeCreate(BaseModel):
    department_id: int
    title: str = Field(..., min_length=3, max_length=180)
    problem_description: str = Field(..., min_length=5)
    business_case_time_saved: str = ""
    business_case_value_added: str = ""
    business_case_risk_mitigation: str = ""
    expected_end_users: list[str] = Field(default_factory=list)
    is_urgent: bool = False
    required_deadline: date | None = None
    preliminary_research_completed: bool = False
    affected_departments_count: int = Field(default=1, ge=1)
    cross_department_impact: bool = False
    requires_external_budget: bool = False


class IntakeUpdate(BaseModel):
    title: str | None = None
    problem_description: str | None = None
    business_case_time_saved: str | None = None
    business_case_value_added: str | None = None
    business_case_risk_mitigation: str | None = None
    expected_end_users: list[str] | None = None
    is_urgent: bool | None = None
    required_deadline: date | None = None
    preliminary_research_completed: bool | None = None
    affected_departments_count: int | None = None
    cross_department_impact: bool | None = None
    requires_external_budget: bool | None = None


class PreliminaryCommentCreate(BaseModel):
    author_name: str = Field(..., min_length=2)
    author_role: str = Field(..., min_length=2)
    comment_text: str = Field(..., min_length=5)


class FirstReviewAction(BaseModel):
    decision: str  # APPROVE_TO_SECOND_REVIEW | RETURN_FOR_CORRECTION | REJECT
    notes: str = Field(..., min_length=3)


class SecondReviewAction(BaseModel):
    decision: str  # APPROVE | RETURN_FOR_CORRECTION | REJECT
    estimated_hours: float = Field(default=0.0, ge=0)
    affected_departments_count: int | None = None
    cross_department_impact: bool | None = None
    requires_external_budget: bool | None = None
    technical_feasibility_ok: bool = False
    capacity_validated: bool = False
    assigned_developer_id: int | None = None
    notes: str = Field(..., min_length=3)


class ExecutiveApprovalAction(BaseModel):
    decision: str  # APPROVE | RETURN_FOR_CORRECTION | REJECT
    portfolio_priority_rank: int | None = None
    notes: str = Field(..., min_length=3)


class PriorityUpdateAction(BaseModel):
    portfolio_priority_rank: int = Field(..., ge=1)


def _serialize_intake(db: Session, intake: ProjectIntake) -> dict:
    dept = db.get(Department, intake.department_id)
    initiator = db.get(User, intake.initiator_id)
    submission_errors = evaluate_intake_submission_gate(intake)
    return {
        "id": intake.id,
        "department_id": intake.department_id,
        "department_name": dept.name if dept else "",
        "initiator_id": intake.initiator_id,
        "initiator_name": initiator.full_name if initiator else "",
        "title": intake.title,
        "problem_description": intake.problem_description,
        "business_case_time_saved": intake.business_case_time_saved,
        "business_case_value_added": intake.business_case_value_added,
        "business_case_risk_mitigation": intake.business_case_risk_mitigation,
        "expected_end_users": json.loads(intake.expected_end_users_json or "[]"),
        "is_urgent": intake.is_urgent,
        "required_deadline": str(intake.required_deadline) if intake.required_deadline else None,
        "preliminary_research_completed": intake.preliminary_research_completed,
        "preliminary_comments": [
            {
                "id": c.id,
                "author_name": c.author_name,
                "author_role": c.author_role,
                "comment_text": c.comment_text,
                "created_at": c.created_at.isoformat(),
            }
            for c in intake.preliminary_comments
        ],
        "estimated_hours": intake.estimated_hours,
        "affected_departments_count": intake.affected_departments_count,
        "cross_department_impact": intake.cross_department_impact,
        "requires_external_budget": intake.requires_external_budget,
        "flow_track": intake.flow_track,
        "status": intake.status,
        "first_review_notes": intake.first_review_notes,
        "second_review_notes": intake.second_review_notes,
        "technical_feasibility_ok": intake.technical_feasibility_ok,
        "capacity_validated": intake.capacity_validated,
        "executive_decision_notes": intake.executive_decision_notes,
        "rejection_reason": intake.rejection_reason,
        "portfolio_priority_rank": intake.portfolio_priority_rank,
        "project_code": intake.project.project_code if intake.project else None,
        "project_id": intake.project.id if intake.project else None,
        "submission_ready": len(submission_errors) == 0,
        "submission_errors": submission_errors,
        "created_at": intake.created_at.isoformat(),
    }


def _promote_intake_to_project(
    db: Session,
    intake: ProjectIntake,
    actor: User,
    *,
    assigned_developer_id: int | None = None,
    priority_rank: int | None = None,
) -> Project:
    year = date.today().year
    count_year = db.scalar(select(func.count(Project.id))) or 0
    project_code = f"PRJ-{year}-{count_year + 1:04d}"

    if priority_rank is None:
        max_rank = db.scalar(select(func.coalesce(func.max(Project.portfolio_priority_rank), 0))) or 0
        priority_rank = max_rank + 1

    dev_id = assigned_developer_id
    if dev_id is None:
        dev = db.scalar(select(User).where(User.role == "INTERNAL_DEVELOPER").limit(1))
        dev_id = dev.id if dev else None

    intake.status = "APPROVED_IN_PORTFOLIO"
    intake.portfolio_priority_rank = priority_rank

    project = Project(
        project_code=project_code,
        intake_id=intake.id,
        title=intake.title,
        department_id=intake.department_id,
        business_owner_id=intake.initiator_id,
        assigned_developer_id=dev_id,
        flow_track=intake.flow_track or "FAST_TRACK",
        portfolio_priority_rank=priority_rank,
        lifecycle_phase="M2_INITIATION",
        baseline_hours=intake.estimated_hours or 0.0,
    )
    db.add(project)
    db.flush()

    # Inicializa borrador del Acta de Proyecto con datos heredados del Intake
    charter = ProjectCharter(
        project_id=project.id,
        objectives=f"Resolver: {intake.problem_description}",
        preliminary_scope=intake.business_case_value_added or intake.business_case_time_saved,
        explicit_exclusions="",
        purpose=intake.business_case_risk_mitigation or intake.business_case_time_saved,
        stakeholders_json=intake.expected_end_users_json,
    )
    db.add(charter)

    log_audit(
        db,
        entity_type="PROJECT",
        entity_id=project.id,
        project_id=project.id,
        action="PROJECT_APPROVED_IN_PORTFOLIO",
        actor_id=actor.id,
        previous_state="INTAKE",
        new_state="M2_INITIATION",
        metadata={"project_code": project_code, "flow_track": project.flow_track, "priority": priority_rank},
    )
    dispatch_event(
        db,
        event_type="PROJECT_APPROVED_IN_PORTFOLIO",
        subject=f"[{project_code}] Proyecto aprobado en cartera ({project.flow_track})",
        payload={
            "project_code": project_code,
            "title": project.title,
            "flow_track": project.flow_track,
            "priority_rank": priority_rank,
            "estimated_hours": intake.estimated_hours,
        },
        project_id=project.id,
    )
    return project


@router.get("")
def list_intakes(
    status_filter: str | None = None,
    department_id: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(ProjectIntake).order_by(ProjectIntake.created_at.desc())
    if status_filter:
        stmt = stmt.where(ProjectIntake.status == status_filter)
    rows = [r for r in db.scalars(stmt).all() if can_access_intake(user, r)]
    if department_id is not None:
        rows = [r for r in rows if r.department_id == department_id]
    return [_serialize_intake(db, r) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_intake(
    payload: IntakeCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"], "crear una solicitud de proyecto")
    effective_department_id = payload.department_id
    if user.role == "DEPARTMENT_REQUESTER" and user.department_id is not None:
        if payload.department_id != user.department_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Solo puede crear solicitudes para su propio departamento asignado.",
            )
        effective_department_id = user.department_id
    if payload.is_urgent and not payload.required_deadline:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Regla de admisión: al marcar la solicitud como urgente debe especificar obligatoriamente la fecha límite requerida.",
        )

    intake = ProjectIntake(
        department_id=effective_department_id,
        initiator_id=user.id,
        title=payload.title.strip(),
        problem_description=payload.problem_description.strip(),
        business_case_time_saved=payload.business_case_time_saved.strip(),
        business_case_value_added=payload.business_case_value_added.strip(),
        business_case_risk_mitigation=payload.business_case_risk_mitigation.strip(),
        expected_end_users_json=json.dumps([u.strip() for u in payload.expected_end_users if u.strip()], ensure_ascii=False),
        is_urgent=payload.is_urgent,
        required_deadline=payload.required_deadline,
        preliminary_research_completed=payload.preliminary_research_completed,
        affected_departments_count=payload.affected_departments_count,
        cross_department_impact=payload.cross_department_impact or payload.affected_departments_count > 1,
        requires_external_budget=payload.requires_external_budget,
        status="DRAFT_PRELIMINARY",
    )
    db.add(intake)
    db.flush()
    log_audit(
        db,
        entity_type="PROJECT_INTAKE",
        entity_id=intake.id,
        action="INTAKE_CREATED",
        actor_id=user.id,
        new_state="DRAFT_PRELIMINARY",
    )
    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.get("/{intake_id}")
def get_intake(intake_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    assert_intake_access(user, intake)
    return _serialize_intake(db, intake)


@router.put("/{intake_id}")
def update_intake(
    intake_id: int,
    payload: IntakeUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"], "editar una solicitud de admisión")
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    assert_intake_access(user, intake)
    if intake.status not in ("DRAFT_PRELIMINARY", "RETURNED_FOR_CORRECTION"):
        raise HTTPException(
            status_code=400,
            detail=f"Solo se pueden modificar solicitudes en borrador o devueltas para corrección (estado actual: {intake.status}).",
        )

    data = payload.model_dump(exclude_unset=True)
    if "expected_end_users" in data:
        intake.expected_end_users_json = json.dumps(
            [u.strip() for u in (data.pop("expected_end_users") or []) if u.strip()], ensure_ascii=False
        )
    for k, v in data.items():
        setattr(intake, k, v)

    if intake.is_urgent and not intake.required_deadline:
        raise HTTPException(
            status_code=400,
            detail="Al marcar urgencia, la fecha límite requerida es obligatoria.",
        )

    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.post("/{intake_id}/preliminary-comments", status_code=status.HTTP_201_CREATED)
def add_preliminary_comment(
    intake_id: int,
    payload: PreliminaryCommentCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    assert_intake_access(user, intake)
    if intake.status not in ("DRAFT_PRELIMINARY", "RETURNED_FOR_CORRECTION"):
        raise HTTPException(status_code=400, detail="La investigación preliminar solo se edita antes de enviar a revisión.")

    comment = PreliminaryComment(
        intake_id=intake.id,
        author_name=payload.author_name.strip(),
        author_role=payload.author_role.strip(),
        comment_text=payload.comment_text.strip(),
    )
    db.add(comment)
    intake.preliminary_research_completed = True
    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.post("/{intake_id}/submit")
def submit_intake(intake_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    require_roles(user, ["DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"], "enviar la solicitud a primera revisión")
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    assert_intake_access(user, intake)
    if intake.status not in ("DRAFT_PRELIMINARY", "RETURNED_FOR_CORRECTION"):
        raise HTTPException(status_code=400, detail=f"Transición inválida desde {intake.status}.")

    errors = evaluate_intake_submission_gate(intake)
    if errors:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"message": "Bloqueo de admisión: complete todos los requisitos obligatorios antes de enviar.", "errors": errors},
        )

    prev = intake.status
    intake.status = "FIRST_REVIEW"
    log_audit(
        db,
        entity_type="PROJECT_INTAKE",
        entity_id=intake.id,
        action="INTAKE_SUBMITTED",
        actor_id=user.id,
        previous_state=prev,
        new_state="FIRST_REVIEW",
    )
    dispatch_event(
        db,
        event_type="INTAKE_SUBMITTED",
        subject=f"Nueva solicitud de digitalización en Primera Revisión: {intake.title}",
        payload={"intake_id": intake.id, "title": intake.title, "is_urgent": intake.is_urgent},
    )
    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.post("/{intake_id}/first-review")
def perform_first_review(
    intake_id: int,
    payload: FirstReviewAction,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE"], "ejecutar la Primera Revisión de viabilidad estratégica")
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if intake.status != "FIRST_REVIEW":
        raise HTTPException(status_code=400, detail=f"La solicitud debe estar en FIRST_REVIEW (actual: {intake.status}).")

    intake.first_reviewer_id = user.id
    intake.first_review_notes = payload.notes.strip()

    if payload.decision == "APPROVE_TO_SECOND_REVIEW":
        intake.status = "SECOND_REVIEW"
    elif payload.decision == "RETURN_FOR_CORRECTION":
        intake.status = "RETURNED_FOR_CORRECTION"
    elif payload.decision == "REJECT":
        intake.status = "REJECTED"
        intake.rejection_reason = payload.notes.strip()
    else:
        raise HTTPException(status_code=400, detail="Decisión inválida. Use APPROVE_TO_SECOND_REVIEW, RETURN_FOR_CORRECTION o REJECT.")

    log_audit(
        db,
        entity_type="PROJECT_INTAKE",
        entity_id=intake.id,
        action=f"FIRST_REVIEW_{payload.decision}",
        actor_id=user.id,
        previous_state="FIRST_REVIEW",
        new_state=intake.status,
        metadata={"notes": intake.first_review_notes},
    )
    dispatch_event(
        db,
        event_type=f"INTAKE_{intake.status}",
        subject=f"Primera revisión completada ({intake.status}): {intake.title}",
        payload={"intake_id": intake.id, "status": intake.status, "notes": intake.first_review_notes},
    )
    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.post("/{intake_id}/second-review")
def perform_second_review(
    intake_id: int,
    payload: SecondReviewAction,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER"], "ejecutar la Segunda Revisión de viabilidad técnica y capacidad")
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if intake.status != "SECOND_REVIEW":
        raise HTTPException(status_code=400, detail=f"La solicitud debe estar en SECOND_REVIEW (actual: {intake.status}).")

    intake.second_reviewer_id = user.id
    intake.second_review_notes = payload.notes.strip()

    if payload.decision == "RETURN_FOR_CORRECTION":
        intake.status = "RETURNED_FOR_CORRECTION"
    elif payload.decision == "REJECT":
        intake.status = "REJECTED"
        intake.rejection_reason = payload.notes.strip()
    elif payload.decision == "APPROVE":
        if payload.estimated_hours <= 0:
            raise HTTPException(status_code=400, detail="Debe registrar horas estimadas (> 0) para validar capacidad y clasificar flujo.")
        if not payload.technical_feasibility_ok or not payload.capacity_validated:
            raise HTTPException(
                status_code=400,
                detail="Bloqueo de Segunda Revisión: debe confirmar viabilidad técnica y validación explícita de capacidad del desarrollador.",
            )

        intake.estimated_hours = payload.estimated_hours
        if payload.affected_departments_count is not None:
            intake.affected_departments_count = payload.affected_departments_count
        if payload.cross_department_impact is not None:
            intake.cross_department_impact = payload.cross_department_impact
        if payload.requires_external_budget is not None:
            intake.requires_external_budget = payload.requires_external_budget
        intake.technical_feasibility_ok = True
        intake.capacity_validated = True

        flow_track, rationale = classify_flow_track(
            db,
            estimated_hours=intake.estimated_hours,
            affected_departments_count=intake.affected_departments_count,
            cross_department_impact=intake.cross_department_impact,
            requires_external_budget=intake.requires_external_budget,
        )
        intake.flow_track = flow_track
        intake.second_review_notes = f"{payload.notes.strip()} | {rationale}"

        if flow_track == "FAST_TRACK":
            _promote_intake_to_project(
                db, intake, user, assigned_developer_id=payload.assigned_developer_id or user.id
            )
        else:
            intake.status = "EXECUTIVE_APPROVAL"
            dispatch_event(
                db,
                event_type="EXECUTIVE_APPROVAL_REQUIRED",
                subject=f"[Flujo Completo] Solicitud pendiente de aprobación ejecutiva: {intake.title}",
                payload={"intake_id": intake.id, "estimated_hours": intake.estimated_hours, "rationale": rationale},
            )
    else:
        raise HTTPException(status_code=400, detail="Decisión inválida. Use APPROVE, RETURN_FOR_CORRECTION o REJECT.")

    log_audit(
        db,
        entity_type="PROJECT_INTAKE",
        entity_id=intake.id,
        action=f"SECOND_REVIEW_{payload.decision}",
        actor_id=user.id,
        previous_state="SECOND_REVIEW",
        new_state=intake.status,
        metadata={"flow_track": intake.flow_track, "estimated_hours": intake.estimated_hours},
    )
    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.post("/{intake_id}/executive-approval")
def perform_executive_approval(
    intake_id: int,
    payload: ExecutiveApprovalAction,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE"], "emitir la Aprobación Ejecutiva de flujo completo")
    intake = db.get(ProjectIntake, intake_id)
    if not intake:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if intake.status != "EXECUTIVE_APPROVAL":
        raise HTTPException(
            status_code=400,
            detail=f"Solo solicitudes en EXECUTIVE_APPROVAL requieren aprobación ejecutiva (actual: {intake.status}).",
        )

    intake.executive_approver_id = user.id
    intake.executive_decision_notes = payload.notes.strip()

    if payload.decision == "APPROVE":
        _promote_intake_to_project(
            db,
            intake,
            user,
            assigned_developer_id=intake.second_reviewer_id,
            priority_rank=payload.portfolio_priority_rank,
        )
    elif payload.decision == "RETURN_FOR_CORRECTION":
        intake.status = "RETURNED_FOR_CORRECTION"
    elif payload.decision == "REJECT":
        intake.status = "REJECTED"
        intake.rejection_reason = payload.notes.strip()
    else:
        raise HTTPException(status_code=400, detail="Decisión inválida. Use APPROVE, RETURN_FOR_CORRECTION o REJECT.")

    log_audit(
        db,
        entity_type="PROJECT_INTAKE",
        entity_id=intake.id,
        action=f"EXECUTIVE_{payload.decision}",
        actor_id=user.id,
        previous_state="EXECUTIVE_APPROVAL",
        new_state=intake.status,
    )
    db.commit()
    db.refresh(intake)
    return _serialize_intake(db, intake)


@router.put("/projects/{project_id}/priority")
def update_portfolio_priority(
    project_id: int,
    payload: PriorityUpdateAction,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE"], "repriorizar proyectos en cartera")
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    project.portfolio_priority_rank = payload.portfolio_priority_rank
    db.commit()
    return {"project_id": project.id, "portfolio_priority_rank": project.portfolio_priority_rank}
