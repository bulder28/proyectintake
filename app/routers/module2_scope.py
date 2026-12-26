"""Módulo 2: Inicio formal (Project Charter), Ingeniería de Requisitos (6 criterios + ambigüedad), MoSCoW y RTM."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import get_current_user, log_audit, require_roles, verify_project_path_access
from app.database import get_db
from app.integrations import dispatch_event
from app.models import (
    ChangeRequest,
    DesignArtifact,
    Project,
    ProjectCharter,
    Requirement,
    RtmLink,
    SystemAlert,
    UatPlan,
    UatScript,
    User,
    WbsTask,
)
from app.rules import (
    detect_ambiguous_terms,
    detect_duplicate_requirements,
    evaluate_project_next_gate,
)

router = APIRouter(
    prefix="/api/projects/{project_id}",
    tags=["Módulo 2: Alcance, Requisitos y RTM"],
    dependencies=[Depends(verify_project_path_access)],
)


class CharterUpdate(BaseModel):
    objectives: str
    preliminary_scope: str
    explicit_exclusions: str
    purpose: str
    stakeholders: list[str] = Field(default_factory=list)


class RequirementCreate(BaseModel):
    category: str  # BUSINESS | USER | SYSTEM_FUNCTIONAL | SYSTEM_NON_FUNCTIONAL
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5)
    as_a_role: str = ""
    i_want_feature: str = ""
    so_that_outcome: str = ""
    nfr_type: str = ""
    objective_metric: str = ""
    q_necessary: bool = False
    q_specific: bool = False
    q_understandable: bool = False
    q_accurate: bool = False
    q_feasible: bool = False
    q_testable: bool = False
    verification_criterion: str = ""
    moscow_priority: str = "MUST"
    impact_score: int = Field(default=3, ge=1, le=5)
    effort_score: int = Field(default=3, ge=1, le=5)
    change_request_id: int | None = None


class RequirementUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    as_a_role: str | None = None
    i_want_feature: str | None = None
    so_that_outcome: str | None = None
    nfr_type: str | None = None
    objective_metric: str | None = None
    q_necessary: bool | None = None
    q_specific: bool | None = None
    q_understandable: bool | None = None
    q_accurate: bool | None = None
    q_feasible: bool | None = None
    q_testable: bool | None = None
    verification_criterion: str | None = None
    moscow_priority: str | None = None
    impact_score: int | None = Field(default=None, ge=1, le=5)
    effort_score: int | None = Field(default=None, ge=1, le=5)


class DesignArtifactCreate(BaseModel):
    doc_type: str = "SDD"
    title: str = Field(..., min_length=3)
    version: str = "1.0"
    url_or_content: str = ""
    requirement_ids: list[int] = Field(default_factory=list)


class RtmLinkCreate(BaseModel):
    requirement_id: int
    target_type: str  # DESIGN_ARTIFACT | WBS_TASK | UAT_SCRIPT | CHANGE_REQUEST
    target_id: int


class AmbiguityCheckRequest(BaseModel):
    text: str
    objective_metric: str = ""
    verification_criterion: str = ""


def _get_project_or_404(db: Session, project_id: int) -> Project:
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    return proj


def _serialize_req(r: Requirement) -> dict:
    warnings = json.loads(r.ambiguity_warnings_json or "[]")
    all_six = all([r.q_necessary, r.q_specific, r.q_understandable, r.q_accurate, r.q_feasible, r.q_testable])
    return {
        "id": r.id,
        "project_id": r.project_id,
        "req_code": r.req_code,
        "category": r.category,
        "title": r.title,
        "description": r.description,
        "as_a_role": r.as_a_role,
        "i_want_feature": r.i_want_feature,
        "so_that_outcome": r.so_that_outcome,
        "nfr_type": r.nfr_type,
        "objective_metric": r.objective_metric,
        "q_necessary": r.q_necessary,
        "q_specific": r.q_specific,
        "q_understandable": r.q_understandable,
        "q_accurate": r.q_accurate,
        "q_feasible": r.q_feasible,
        "q_testable": r.q_testable,
        "verification_criterion": r.verification_criterion,
        "quality_all_six_passed": all_six and bool(r.verification_criterion.strip()) and len(warnings) == 0,
        "ambiguity_warnings": warnings,
        "moscow_priority": r.moscow_priority,
        "impact_score": r.impact_score,
        "effort_score": r.effort_score,
        "baseline_version": r.baseline_version,
        "status": r.status,
        "added_via_change_request_id": r.added_via_change_request_id,
    }


@router.get("/overview")
def get_project_overview(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _get_project_or_404(db, project_id)
    gate = evaluate_project_next_gate(db, proj)
    owner = db.get(User, proj.business_owner_id)
    dev = db.get(User, proj.assigned_developer_id) if proj.assigned_developer_id else None
    return {
        "id": proj.id,
        "project_code": proj.project_code,
        "title": proj.title,
        "flow_track": proj.flow_track,
        "portfolio_priority_rank": proj.portfolio_priority_rank,
        "lifecycle_phase": proj.lifecycle_phase,
        "delivery_methodology": proj.delivery_methodology,
        "sprint_length_weeks": proj.sprint_length_weeks,
        "feature_freeze_date": str(proj.feature_freeze_date) if proj.feature_freeze_date else None,
        "target_go_live_date": str(proj.target_go_live_date) if proj.target_go_live_date else None,
        "scope_baseline_locked": proj.scope_baseline_locked,
        "plan_baseline_locked": proj.plan_baseline_locked,
        "baseline_hours": proj.baseline_hours,
        "baseline_cost": proj.baseline_cost,
        "internal_tests_passed": proj.internal_tests_passed,
        "business_owner": owner.full_name if owner else "",
        "assigned_developer": dev.full_name if dev else "",
        "assigned_developer_id": proj.assigned_developer_id,
        "intake_problem": proj.intake.problem_description if proj.intake else "",
        "next_gate": gate,
    }


@router.post("/advance-phase")
def advance_project_phase(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Ejecuta el Gate obligatorio para avanzar el proyecto a la siguiente fase del ciclo de vida."""
    proj = _get_project_or_404(db, project_id)
    gate = evaluate_project_next_gate(db, proj)
    if not gate["next_phase"]:
        raise HTTPException(status_code=400, detail="El proyecto ya alcanzó su fase final.")
    if not gate["can_advance"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message": f"Bloqueo en {gate['gate_name']}. Resuelva todos los requisitos pendientes antes de avanzar.",
                "blockers": gate["blockers"],
            },
        )

    prev_phase = proj.lifecycle_phase
    next_phase = gate["next_phase"]

    # Control de roles según la transición
    if next_phase == "CLOSED":
        require_roles(user, ["PMO_EXECUTIVE", "DEPARTMENT_REQUESTER"], "cerrar formalmente el proyecto")
    else:
        require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], f"avanzar el proyecto a {next_phase}")

    # Efectos automáticos de línea base al cruzar gates
    if prev_phase == "M2_INITIATION" and next_phase == "M3_PLANNING":
        proj.scope_baseline_locked = True
        reqs = db.scalars(select(Requirement).where(Requirement.project_id == proj.id)).all()
        for r in reqs:
            if r.moscow_priority == "WONT":
                r.status = "DEFERRED"
            elif r.status == "DRAFT":
                r.status = "APPROVED_BASELINE"
    elif prev_phase == "M3_PLANNING" and next_phase == "M4_EXECUTION":
        proj.plan_baseline_locked = True
        proj.scope_baseline_locked = True

    proj.lifecycle_phase = next_phase
    log_audit(
        db,
        entity_type="PROJECT",
        entity_id=proj.id,
        project_id=proj.id,
        action="PHASE_GATE_PASSED",
        actor_id=user.id,
        previous_state=prev_phase,
        new_state=next_phase,
        metadata={"gate_name": gate["gate_name"]},
    )
    dispatch_event(
        db,
        event_type="PROJECT_PHASE_CHANGED",
        subject=f"[{proj.project_code}] Avance de fase: {prev_phase} → {next_phase}",
        payload={"project_code": proj.project_code, "from": prev_phase, "to": next_phase},
        project_id=proj.id,
    )
    db.commit()
    db.refresh(proj)
    return {"project_code": proj.project_code, "previous_phase": prev_phase, "lifecycle_phase": proj.lifecycle_phase, "next_gate": evaluate_project_next_gate(db, proj)}


@router.get("/charter")
def get_charter(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _get_project_or_404(db, project_id)
    charter = db.scalar(select(ProjectCharter).where(ProjectCharter.project_id == project_id))
    if not charter:
        return None
    confirmer = db.get(User, charter.department_confirmed_by) if charter.department_confirmed_by else None
    return {
        "id": charter.id,
        "project_id": charter.project_id,
        "objectives": charter.objectives,
        "preliminary_scope": charter.preliminary_scope,
        "explicit_exclusions": charter.explicit_exclusions,
        "purpose": charter.purpose,
        "stakeholders": json.loads(charter.stakeholders_json or "[]"),
        "department_confirmed_by": confirmer.full_name if confirmer else None,
        "department_confirmed_at": charter.department_confirmed_at.isoformat() if charter.department_confirmed_at else None,
        "confirmation_hash": charter.confirmation_hash,
    }


@router.put("/charter")
def update_charter(
    project_id: int,
    payload: CharterUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "redactar o actualizar el Acta de Proyecto")
    proj = _get_project_or_404(db, project_id)
    charter = db.scalar(select(ProjectCharter).where(ProjectCharter.project_id == proj.id))
    if not charter:
        charter = ProjectCharter(project_id=proj.id)
        db.add(charter)
    charter.objectives = payload.objectives.strip()
    charter.preliminary_scope = payload.preliminary_scope.strip()
    charter.explicit_exclusions = payload.explicit_exclusions.strip()
    charter.purpose = payload.purpose.strip()
    charter.stakeholders_json = json.dumps(payload.stakeholders, ensure_ascii=False)
    # Si cambia el contenido, reinicia la confirmación digital del departamento
    charter.department_confirmed_by = None
    charter.department_confirmed_at = None
    charter.confirmation_hash = None
    db.commit()
    return get_charter(project_id, user, db)


@router.post("/charter/confirm")
def confirm_charter(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Confirmación digital del Acta de Proyecto (SoD: solo Departamento Solicitante)."""
    require_roles(user, ["DEPARTMENT_REQUESTER"], "emitir la confirmación digital del Acta de Proyecto (Separación de Funciones)")
    proj = _get_project_or_404(db, project_id)
    charter = db.scalar(select(ProjectCharter).where(ProjectCharter.project_id == proj.id))
    if not charter or not charter.objectives.strip() or not charter.explicit_exclusions.strip():
        raise HTTPException(
            status_code=400,
            detail="El Acta de Proyecto debe incluir objetivos y exclusiones explícitas antes de confirmarse.",
        )

    now = datetime.now(timezone.utc)
    raw = f"{proj.project_code}|{charter.objectives}|{charter.explicit_exclusions}|{user.id}|{now.isoformat()}"
    charter.department_confirmed_by = user.id
    charter.department_confirmed_at = now
    charter.confirmation_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    log_audit(
        db,
        entity_type="PROJECT_CHARTER",
        entity_id=charter.id,
        project_id=proj.id,
        action="CHARTER_CONFIRMED_BY_DEPARTMENT",
        actor_id=user.id,
        metadata={"confirmation_hash": charter.confirmation_hash},
    )
    db.commit()
    return get_charter(project_id, user, db)


@router.post("/requirements/check-ambiguity")
def check_ambiguity_endpoint(
    project_id: int,
    payload: AmbiguityCheckRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    warnings = detect_ambiguous_terms(db, payload.text, payload.objective_metric, payload.verification_criterion)
    return {"ambiguous_terms": warnings, "has_warnings": len(warnings) > 0}


@router.get("/requirements")
def list_requirements(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _get_project_or_404(db, project_id)
    reqs = db.scalars(select(Requirement).where(Requirement.project_id == project_id).order_by(Requirement.id)).all()
    return [_serialize_req(r) for r in reqs]


@router.post("/requirements", status_code=status.HTTP_201_CREATED)
def create_requirement(
    project_id: int,
    payload: RequirementCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"], "registrar requisitos")
    proj = _get_project_or_404(db, project_id)

    # ESCUDO DE ALCANCE: si la línea base está bloqueada, solo se permite mediante Solicitud de Cambio aprobada
    if proj.scope_baseline_locked:
        if not payload.change_request_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "ESCUDO DE ALCANCE ACTIVO: La línea base de requisitos está bloqueada. "
                    "Ningún requisito nuevo puede agregarse directamente; registre una Solicitud de Cambio en el Módulo 4."
                ),
            )
        cr = db.get(ChangeRequest, payload.change_request_id)
        if not cr or cr.project_id != proj.id or cr.status not in ("APPROVED_EXTEND", "APPROVED_SWAP"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="La Solicitud de Cambio vinculada no existe o no está aprobada.",
            )

    if payload.category == "USER" and (not payload.as_a_role.strip() or not payload.i_want_feature.strip() or not payload.so_that_outcome.strip()):
        raise HTTPException(
            status_code=400,
            detail="Los requisitos de usuario deben completar la plantilla: Como [rol], quiero [función], para lograr [resultado].",
        )
    if payload.category == "SYSTEM_NON_FUNCTIONAL" and not payload.objective_metric.strip():
        raise HTTPException(
            status_code=400,
            detail="Los requisitos no funcionales deben incluir una métrica objetiva (ej. tiempo de respuesta <= 300ms).",
        )

    count = db.scalar(select(func.count(Requirement.id)).where(Requirement.project_id == proj.id)) or 0
    req_code = f"REQ-{count + 1:03d}"

    full_text = f"{payload.title} {payload.description} {payload.i_want_feature} {payload.so_that_outcome}"
    warnings = detect_ambiguous_terms(db, full_text, payload.objective_metric, payload.verification_criterion)

    duplicates = detect_duplicate_requirements(db, proj.id, payload.title, payload.description)
    if duplicates:
        dup_codes = ", ".join(d["req_code"] for d in duplicates)
        db.add(
            SystemAlert(
                project_id=proj.id,
                alert_type="DUPLICATE_REQUIREMENT",
                severity="INFO",
                message=f"Posible requisito duplicado: {req_code} es muy similar a {dup_codes}.",
            )
        )

    req = Requirement(
        project_id=proj.id,
        req_code=req_code,
        category=payload.category,
        title=payload.title.strip(),
        description=payload.description.strip(),
        as_a_role=payload.as_a_role.strip(),
        i_want_feature=payload.i_want_feature.strip(),
        so_that_outcome=payload.so_that_outcome.strip(),
        nfr_type=payload.nfr_type.strip(),
        objective_metric=payload.objective_metric.strip(),
        q_necessary=payload.q_necessary,
        q_specific=payload.q_specific,
        q_understandable=payload.q_understandable,
        q_accurate=payload.q_accurate,
        q_feasible=payload.q_feasible,
        q_testable=payload.q_testable,
        verification_criterion=payload.verification_criterion.strip(),
        ambiguity_warnings_json=json.dumps(warnings, ensure_ascii=False),
        moscow_priority=payload.moscow_priority,
        impact_score=payload.impact_score,
        effort_score=payload.effort_score,
        status="APPROVED_BASELINE" if payload.change_request_id else "DRAFT",
        added_via_change_request_id=payload.change_request_id,
    )
    db.add(req)
    db.flush()
    if payload.change_request_id:
        db.add(
            RtmLink(
                project_id=proj.id,
                requirement_id=req.id,
                target_type="CHANGE_REQUEST",
                target_id=payload.change_request_id,
            )
        )
    db.commit()
    db.refresh(req)
    out = _serialize_req(req)
    out["possible_duplicates"] = duplicates
    return out


@router.put("/requirements/{req_id}")
def update_requirement(
    project_id: int,
    req_id: int,
    payload: RequirementUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    proj = _get_project_or_404(db, project_id)
    req = db.get(Requirement, req_id)
    if not req or req.project_id != proj.id:
        raise HTTPException(status_code=404, detail="Requisito no encontrado")
    if proj.scope_baseline_locked:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="La línea base de requisitos está bloqueada. Use Control de Cambios en Módulo 4 para modificar requisitos.",
        )

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(req, k, v)

    full_text = f"{req.title} {req.description} {req.i_want_feature} {req.so_that_outcome}"
    warnings = detect_ambiguous_terms(db, full_text, req.objective_metric, req.verification_criterion)
    req.ambiguity_warnings_json = json.dumps(warnings, ensure_ascii=False)
    db.commit()
    db.refresh(req)
    return _serialize_req(req)


@router.get("/design-artifacts")
def list_design_artifacts(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _get_project_or_404(db, project_id)
    docs = db.scalars(select(DesignArtifact).where(DesignArtifact.project_id == project_id)).all()
    return [
        {
            "id": d.id,
            "doc_type": d.doc_type,
            "title": d.title,
            "version": d.version,
            "url_or_content": d.url_or_content,
            "approved_at": d.approved_at.isoformat() if d.approved_at else None,
        }
        for d in docs
    ]


@router.post("/design-artifacts", status_code=status.HTTP_201_CREATED)
def create_design_artifact(
    project_id: int,
    payload: DesignArtifactCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER"], "registrar artefactos de diseño (SDD/ERD/API)")
    proj = _get_project_or_404(db, project_id)
    doc = DesignArtifact(
        project_id=proj.id,
        doc_type=payload.doc_type,
        title=payload.title.strip(),
        version=payload.version.strip(),
        url_or_content=payload.url_or_content.strip(),
        approved_at=datetime.now(timezone.utc),
    )
    db.add(doc)
    db.flush()
    for req_id in payload.requirement_ids:
        db.add(RtmLink(project_id=proj.id, requirement_id=req_id, target_type="DESIGN_ARTIFACT", target_id=doc.id))
    db.commit()
    db.refresh(doc)
    return {"id": doc.id, "doc_type": doc.doc_type, "title": doc.title, "version": doc.version}


@router.post("/rtm-links", status_code=status.HTTP_201_CREATED)
def create_rtm_link(
    project_id: int,
    payload: RtmLinkCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "vincular trazabilidad en RTM")
    proj = _get_project_or_404(db, project_id)
    existing = db.scalar(
        select(RtmLink).where(
            RtmLink.project_id == proj.id,
            RtmLink.requirement_id == payload.requirement_id,
            RtmLink.target_type == payload.target_type,
            RtmLink.target_id == payload.target_id,
        )
    )
    if existing:
        return {"id": existing.id, "status": "already_exists"}
    link = RtmLink(
        project_id=proj.id,
        requirement_id=payload.requirement_id,
        target_type=payload.target_type,
        target_id=payload.target_id,
    )
    db.add(link)
    db.commit()
    db.refresh(link)
    return {"id": link.id, "status": "created"}


@router.get("/rtm")
def get_rtm_matrix(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Matriz de Trazabilidad de Requisitos (RTM) de extremo a extremo: Necesidad -> Requisito -> SDD -> WBS -> UAT -> CR."""
    proj = _get_project_or_404(db, project_id)
    reqs = db.scalars(select(Requirement).where(Requirement.project_id == proj.id).order_by(Requirement.id)).all()
    links = db.scalars(select(RtmLink).where(RtmLink.project_id == proj.id)).all()
    designs = {d.id: d for d in db.scalars(select(DesignArtifact).where(DesignArtifact.project_id == proj.id)).all()}
    tasks = {t.id: t for t in db.scalars(select(WbsTask).where(WbsTask.project_id == proj.id)).all()}
    crs = {c.id: c for c in db.scalars(select(ChangeRequest).where(ChangeRequest.project_id == proj.id)).all()}

    uat_plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    scripts_by_req: dict[int, list[dict]] = {}
    if uat_plan:
        for s in db.scalars(select(UatScript).where(UatScript.uat_plan_id == uat_plan.id)).all():
            scripts_by_req.setdefault(s.requirement_id, []).append(
                {"id": s.id, "script_code": s.script_code, "title": s.title, "status": s.execution_status}
            )

    rows = []
    for r in reqs:
        req_links = [lk for lk in links if lk.requirement_id == r.id]
        linked_designs = [
            {"id": d.id, "doc_type": d.doc_type, "title": d.title}
            for lk in req_links
            if lk.target_type == "DESIGN_ARTIFACT" and (d := designs.get(lk.target_id))
        ]
        linked_tasks = [
            {"id": t.id, "title": t.title, "status": t.kanban_status, "hours": t.estimated_hours}
            for lk in req_links
            if lk.target_type == "WBS_TASK" and (t := tasks.get(lk.target_id))
        ]
        linked_crs = [
            {"id": c.id, "cr_code": c.cr_code, "title": c.title, "status": c.status}
            for lk in req_links
            if lk.target_type == "CHANGE_REQUEST" and (c := crs.get(lk.target_id))
        ]
        rows.append(
            {
                "requirement": _serialize_req(r),
                "business_need": proj.intake.title if proj.intake else proj.title,
                "design_artifacts": linked_designs,
                "wbs_tasks": linked_tasks,
                "uat_scripts": scripts_by_req.get(r.id, []),
                "change_requests": linked_crs,
                "full_trace_complete": bool(linked_tasks) and bool(scripts_by_req.get(r.id)),
            }
        )
    return {"project_code": proj.project_code, "rows": rows}
