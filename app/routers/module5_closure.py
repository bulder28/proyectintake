"""Módulo 5: Pruebas UAT (con Sign-Off SoD), Despliegue Seguro (CI/CD + Rollback), Handoff en 6 Ejes + Riesgos Heredados 5x5, Acta SHA-256 y Gestión del Cambio."""

from __future__ import annotations

import csv
import hashlib
import hmac
import io
import json
import re
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import get_current_user, log_audit, require_roles, verify_project_path_access
from app.database import get_db
from app.integrations import dispatch_event, get_config_value
from app.models import (
    AcceptanceCertificate,
    ArtifactAccessLog,
    ChangeMgmtActivity,
    DeliveryArtifact,
    Department,
    DeploymentChecklist,
    HandoffItem,
    HandoffPackage,
    InheritedRisk,
    PostImplementationAssessment,
    Project,
    ProjectRisk,
    Requirement,
    RtmLink,
    UatDefect,
    UatParticipant,
    UatPlan,
    UatScript,
    UatSignOff,
    User,
)
from app.rules import HANDOFF_SIX_AXES, classify_inherited_risk

router = APIRouter(
    prefix="/api/projects/{project_id}/closure",
    tags=["Módulo 5: UAT, Despliegue, Handoff y Cierre"],
    dependencies=[Depends(verify_project_path_access)],
)
cicd_router = APIRouter(tags=["CI/CD · Certificación SHA-256 Automatizada"])


# --- Schemas UAT (6 Pasos Completos) ---
class UatPlanUpsert(BaseModel):
    objective: str = Field(..., min_length=5)
    environment_url: str = ""
    start_date: date | None = None
    end_date: date | None = None
    bugfix_capacity_hours: float = Field(..., gt=0)
    # Paso 1: Criterios de aceptación y entorno realista
    crit_all_scope_included: bool = True
    crit_test_list_passed: bool = True
    crit_max_response_ms: int = Field(default=800, ge=50)
    crit_zero_blockers: bool = True
    acceptance_criteria_notes: str = ""
    env_independent_verified: bool = False
    env_workload_realistic: bool = False
    env_security_privacy_ok: bool = False
    env_infra_perf_ok: bool = False
    # Paso 2 & 4: Plan UAT y cadencia
    risks_covered: str = ""
    resources_needed: str = ""
    evaluation_method: str = "Ejecución controlada de guiones por usuarios finales con reporte uniforme"
    shared_with_stakeholders: bool = False
    uat_cadence: str = "PRE_RELEASE"  # PRE_RELEASE | ITERATIVE_PER_SPRINT
    # Paso 5: Protocolo de revalidación y contingencia
    revalidation_protocol: str = "Reejecución del guión fallido por el usuario reportante junto al desarrollador"
    contingency_rollback_validated: bool = False


class UatParticipantCreate(BaseModel):
    full_name: str = Field(..., min_length=2)
    email: str = ""
    department_role: str = Field(..., min_length=2)
    tech_proficiency: str = "INTERMEDIATE"  # BASIC | INTERMEDIATE | ADVANCED
    is_independent_from_dev: bool = True
    usage_profile_notes: str = ""


class UatScriptCreate(BaseModel):
    requirement_id: int
    title: str = Field(..., min_length=3)
    description: str = ""
    preconditions: str = ""
    steps: list[str] = Field(default_factory=list)
    expected_result: str = Field(..., min_length=3)
    assigned_participant_id: int | None = None
    sprint_cycle: str = ""


class UatScriptExecute(BaseModel):
    execution_status: str  # PASSED | FAILED | RETEST_PASSED
    evidence_notes: str = ""
    improvement_comments: str = ""


class UatDefectCreate(BaseModel):
    uat_script_id: int | None = None
    reported_by_name: str = Field(..., min_length=2)
    severity: str = "MAJOR"  # BLOCKER | CRITICAL | MAJOR | MINOR
    title: str = Field(..., min_length=3)
    steps_to_reproduce: str = Field(..., min_length=5)
    expected_behavior: str = Field(..., min_length=3)
    actual_behavior: str = Field(..., min_length=3)


class UatDefectUpdate(BaseModel):
    status: str  # OPEN | IN_FIX | READY_FOR_RETEST | VERIFIED_CLOSED
    fix_hours_logged: float = Field(default=0.0, ge=0)
    resolution_notes: str = ""


class UatSignOffCreate(BaseModel):
    tested_version: str = "1.0.0"
    decision: str = "APPROVED"  # APPROVED | APPROVED_WITH_MINOR_RESERVATIONS
    comments: str = ""
    reservations: list[dict] = Field(default_factory=list)


# --- Schemas Despliegue (Paquete Completo de Contingencia — Etapa 4) ---
class DeploymentUpsert(BaseModel):
    release_version: str = Field(..., min_length=1)
    cicd_automated_verified: bool
    cicd_pipeline_url: str = ""
    clean_room_staging_verified: bool
    staging_build_id: str = ""
    rollback_plan_documented: bool
    rollback_tested_at: datetime | None = None
    rollback_procedure_notes: str = ""
    contingency_plan_documented: bool = False
    contingency_tested_at: datetime | None = None
    contingency_plan_notes: str = ""
    cutover_plan_documented: bool = False
    cutover_plan_notes: str = ""
    outage_plan_documented: bool = False
    outage_plan_notes: str = ""
    post_deploy_monitoring_active: bool
    monitoring_dashboard_url: str = ""


# --- Schemas Handoff (5 Bloques Continuos + 6 Ejes Técnicos) ---
class HandoffInit(BaseModel):
    post_handoff_support_weeks: int = Field(default=3, ge=2, le=12)  # 2-4 sem o 1-3 meses
    support_start_date: date
    support_owner_name: str = Field(..., min_length=2)
    outgoing_transition_lead: str = ""
    incoming_transition_lead: str = ""
    secondary_technical_backup: str = ""
    planned_from_discovery: bool = True
    shadow_deploy_completed: bool = False
    shadow_alerts_validated: bool = False
    shadow_backup_restore_verified: bool = False
    notes: str = ""


class HandoffSessionCreate(BaseModel):
    session_type: str = "PAIR_PROGRAMMING"  # JOINT_CODE_REVIEW | TECH_SYNC | PAIR_PROGRAMMING | CODE_WALKTHROUGH_RECORDED | END_USER_DEMO_RECORDED
    session_date: date
    title: str = Field(..., min_length=3)
    participants: str = Field(..., min_length=2)
    recording_url: str = ""
    notes: str = ""


class ShadowOpsUpdate(BaseModel):
    shadow_deploy_completed: bool
    shadow_alerts_validated: bool
    shadow_backup_restore_verified: bool


class HandoffItemUpdate(BaseModel):
    is_completed: bool
    evidence_url_or_note: str = ""


class InheritedRiskCreate(BaseModel):
    item_category: str = "TECHNICAL_DEBT"  # TECHNICAL_DEBT | SECURITY_FINDING | OPERATIONAL_RISK
    title: str = Field(..., min_length=3)
    description: str = ""
    probability: int = Field(..., ge=1, le=5)
    impact: int = Field(..., ge=1, le=5)
    mitigation_owner: str = Field(..., min_length=2)
    mitigation_plan: str = Field(..., min_length=5)


# --- Schemas Acta Certificable, Sala de Datos SHA-256 & Gestión del Cambio ---
class AcceptanceCertCreate(BaseModel):
    release_version: str = Field(..., min_length=1)
    artifact_sha256: str = Field(..., min_length=64, max_length=64)
    uat_result_summary: str = Field(..., min_length=5)
    pending_reservations: list[dict] = Field(default_factory=list)
    package_file_name: str = ""
    modules_included: list[str] = Field(default_factory=list)
    changelog_summary: str = ""
    certification_method: str = "LOCAL_CLIENT_HASH"  # LOCAL_CLIENT_HASH | CICD_PIPELINE_API | EIDAS_QUALIFIED_SEAL
    tsa_provider: str = ""
    qualified_seal_id: str = ""
    certified_at_utc: datetime | None = None
    acceptance_disposition: str = ""  # ACCEPTED | CONDITIONAL | EXCEPTIONS_LOGGED (auto si vacío)
    attached_docs: list[str] = Field(default_factory=list)
    business_owner_org: str = ""
    business_owner_resolution: str = "Aceptado"  # Aceptado | Condicional
    incoming_tech_lead_name: str = ""
    incoming_tech_lead_org: str = "Operaciones TI / Sistemas"
    incoming_tech_resolution: str = "Verificado"  # Verificado | Con excepciones registradas
    outgoing_tech_org: str = "Desarrollo Interno"
    outgoing_tech_resolution: str = "Traspaso entregado"
    post_handoff_support_clause: str = ""
    tacit_acceptance_days: int = Field(default=10, ge=0, le=90)
    production_use_implies_acceptance: bool = True


class DeliveryArtifactCreate(BaseModel):
    release_version: str = Field(..., min_length=1)
    file_name: str = Field(..., min_length=2)
    artifact_type: str = "RELEASE_PACKAGE"  # RELEASE_PACKAGE | RELEASE_NOTES | USER_MANUAL | TEST_REPORT | ARCHITECTURE_DOC | ACCEPTANCE_ACT
    file_size_bytes: int = Field(default=0, ge=0)
    sha256_hash: str = Field(..., min_length=64, max_length=64)
    modules_included: list[str] = Field(default_factory=list)
    changelog_notes: str = ""
    certification_method: str = "LOCAL_CLIENT_HASH"
    tsa_provider: str = ""
    qualified_seal_id: str = ""
    certified_at_utc: datetime | None = None
    acceptance_disposition: str = ""  # ACCEPTED | CONDITIONAL | EXCEPTIONS_LOGGED (auto si vacío)
    auto_link_certificate: bool = False


class ArtifactAccessRecord(BaseModel):
    access_type: str = "DOWNLOADED"  # VIEWED | DOWNLOADED
    notes: str = ""


class ArtifactVerifyRequest(BaseModel):
    client_computed_sha256: str = Field(..., min_length=64, max_length=64)
    notes: str = ""


class ChangeMgmtCreate(BaseModel):
    activity_type: str  # TRAINING_SESSION | ADOPTION_BARRIER | ADOPTION_VERIFICATION
    title: str = Field(..., min_length=3)
    description: str = ""
    activity_date: date
    attendees_count: int = Field(default=0, ge=0)
    adoption_metric_pct: float | None = Field(default=None, ge=0, le=100)
    barrier_status: str = "RESOLVED"


class BarrierStatusUpdate(BaseModel):
    barrier_status: str  # OPEN | RESOLVED


class PostImplementationUpsert(BaseModel):
    # Bloque 1: Indicadores directos de adopción
    usage_rate_pct: float = Field(..., ge=0, le=100)
    usage_frequency_notes: str = ""
    change_perception_score: float = Field(..., ge=1.0, le=5.0)
    listening_cocreation_spaces: str = ""
    observed_improvements: str = Field(..., min_length=3)
    # Bloque 2: Evaluación post-implantación frente al negocio
    benefits_achieved: str = Field(..., min_length=3)
    process_efficacy_efficiency: str = ""
    corporate_compliance_ok: bool = True
    system_stability_rating: int = Field(default=4, ge=1, le=5)
    mitigated_risks_summary: str = ""
    unexpected_impacts: str = ""
    post_launch_action_plan: str = ""
    # Bloque 3: Señales operativas, piloto beta y métricas DORA
    beta_pilot_conducted: bool = False
    beta_pilot_users_count: int = Field(default=0, ge=0)
    beta_pilot_findings: str = ""
    downtime_minutes: float = Field(default=0.0, ge=0)
    support_tickets_count: int = Field(default=0, ge=0)
    availability_pct: float = Field(default=99.9, ge=0, le=100)
    dora_deployment_frequency: str = "Semanal"
    dora_lead_time_hours: float = Field(default=24.0, ge=0)
    dora_change_failure_rate_pct: float = Field(default=0.0, ge=0, le=100)
    dora_mttr_hours: float = Field(default=1.0, ge=0)


def _get_proj(db: Session, project_id: int) -> Project:
    proj = db.get(Project, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    return proj


@router.get("")
def get_closure_workspace(project_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    proj = _get_proj(db, project_id)
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    reqs = {r.id: r.req_code for r in db.scalars(select(Requirement).where(Requirement.project_id == proj.id)).all()}

    # 1. UAT
    uat_plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    uat_data = None
    if uat_plan:
        participants = db.scalars(select(UatParticipant).where(UatParticipant.uat_plan_id == uat_plan.id)).all()
        part_map = {p.id: p for p in participants}
        scripts = db.scalars(select(UatScript).where(UatScript.uat_plan_id == uat_plan.id).order_by(UatScript.id)).all()
        defects = db.scalars(select(UatDefect).where(UatDefect.uat_plan_id == uat_plan.id).order_by(UatDefect.id.desc())).all()
        signoff = db.scalar(select(UatSignOff).where(UatSignOff.uat_plan_id == uat_plan.id))

        all_executed = len(scripts) > 0 and all(s.execution_status != "NOT_RUN" for s in scripts)
        all_passed = len(scripts) > 0 and all(s.execution_status in ("PASSED", "RETEST_PASSED") for s in scripts)
        open_blockers = sum(
            1 for d in defects if d.severity in ("BLOCKER", "CRITICAL") and d.status != "VERIFIED_CLOSED"
        )
        env_ready = all(
            [
                uat_plan.env_independent_verified,
                uat_plan.env_workload_realistic,
                uat_plan.env_security_privacy_ok,
                uat_plan.env_infra_perf_ok,
            ]
        )

        uat_data = {
            "id": uat_plan.id,
            "objective": uat_plan.objective,
            "environment_url": uat_plan.environment_url,
            "start_date": str(uat_plan.start_date) if uat_plan.start_date else None,
            "end_date": str(uat_plan.end_date) if uat_plan.end_date else None,
            "bugfix_capacity_hours": uat_plan.bugfix_capacity_hours,
            "bugfix_hours_used": round(sum(d.fix_hours_logged for d in defects), 2),
            "status": uat_plan.status,
            # Paso 1
            "crit_all_scope_included": uat_plan.crit_all_scope_included,
            "crit_test_list_passed": uat_plan.crit_test_list_passed,
            "crit_max_response_ms": uat_plan.crit_max_response_ms,
            "crit_zero_blockers": uat_plan.crit_zero_blockers,
            "acceptance_criteria_notes": uat_plan.acceptance_criteria_notes,
            "env_independent_verified": uat_plan.env_independent_verified,
            "env_workload_realistic": uat_plan.env_workload_realistic,
            "env_security_privacy_ok": uat_plan.env_security_privacy_ok,
            "env_infra_perf_ok": uat_plan.env_infra_perf_ok,
            "env_ready": env_ready,
            # Paso 2 & 4
            "risks_covered": uat_plan.risks_covered,
            "resources_needed": uat_plan.resources_needed,
            "evaluation_method": uat_plan.evaluation_method,
            "shared_with_stakeholders": uat_plan.shared_with_stakeholders,
            "uat_cadence": uat_plan.uat_cadence,
            # Paso 5
            "revalidation_protocol": uat_plan.revalidation_protocol,
            "contingency_rollback_validated": uat_plan.contingency_rollback_validated,
            "checkpoint": {
                "all_scripts_executed": all_executed,
                "all_scripts_passed": all_passed,
                "zero_open_blockers": open_blockers == 0,
                "open_blockers_count": open_blockers,
                "contingency_rollback_validated": uat_plan.contingency_rollback_validated,
                "ready_for_signoff": all_passed and open_blockers == 0,
            },
            "participants": [
                {
                    "id": p.id,
                    "full_name": p.full_name,
                    "email": p.email,
                    "department_role": p.department_role,
                    "tech_proficiency": p.tech_proficiency,
                    "is_independent_from_dev": p.is_independent_from_dev,
                    "usage_profile_notes": p.usage_profile_notes,
                }
                for p in participants
            ],
            "scripts": [
                {
                    "id": s.id,
                    "script_code": s.script_code,
                    "requirement_id": s.requirement_id,
                    "req_code": reqs.get(s.requirement_id, ""),
                    "title": s.title,
                    "description": s.description,
                    "preconditions": s.preconditions,
                    "steps": json.loads(s.steps_json or "[]"),
                    "expected_result": s.expected_result,
                    "assigned_participant_id": s.assigned_participant_id,
                    "assigned_participant_name": part_map[s.assigned_participant_id].full_name
                    if s.assigned_participant_id in part_map
                    else "",
                    "assigned_participant_proficiency": part_map[s.assigned_participant_id].tech_proficiency
                    if s.assigned_participant_id in part_map
                    else "",
                    "sprint_cycle": s.sprint_cycle,
                    "execution_status": s.execution_status,
                    "executed_at": s.executed_at.isoformat() if s.executed_at else None,
                    "evidence_notes": s.evidence_notes,
                    "improvement_comments": s.improvement_comments,
                }
                for s in scripts
            ],
            "defects": [
                {
                    "id": d.id,
                    "uat_script_id": d.uat_script_id,
                    "reported_by_name": d.reported_by_name,
                    "severity": d.severity,
                    "title": d.title,
                    "steps_to_reproduce": d.steps_to_reproduce,
                    "expected_behavior": d.expected_behavior,
                    "actual_behavior": d.actual_behavior,
                    "status": d.status,
                    "fix_hours_logged": d.fix_hours_logged,
                    "resolution_notes": d.resolution_notes,
                }
                for d in defects
            ],
            "signoff": (
                {
                    "authorized_rep": users.get(signoff.authorized_rep_id, ""),
                    "tested_version": signoff.tested_version,
                    "decision": signoff.decision,
                    "comments": signoff.comments,
                    "reservations": json.loads(signoff.reservations_json or "[]"),
                    "signed_at": signoff.signed_at.isoformat(),
                    "signature_hash": signoff.signature_hash,
                }
                if signoff
                else None
            ),
        }

    # 2. Deployment
    dep = db.scalar(select(DeploymentChecklist).where(DeploymentChecklist.project_id == proj.id))
    dep_data = (
        {
            "release_version": dep.release_version,
            "cicd_automated_verified": dep.cicd_automated_verified,
            "cicd_pipeline_url": dep.cicd_pipeline_url,
            "clean_room_staging_verified": dep.clean_room_staging_verified,
            "staging_build_id": dep.staging_build_id,
            "rollback_plan_documented": dep.rollback_plan_documented,
            "rollback_tested_at": dep.rollback_tested_at.isoformat() if dep.rollback_tested_at else None,
            "rollback_procedure_notes": dep.rollback_procedure_notes,
            "contingency_plan_documented": dep.contingency_plan_documented,
            "contingency_tested_at": dep.contingency_tested_at.isoformat() if dep.contingency_tested_at else None,
            "contingency_plan_notes": dep.contingency_plan_notes,
            "cutover_plan_documented": dep.cutover_plan_documented,
            "cutover_plan_notes": dep.cutover_plan_notes,
            "outage_plan_documented": dep.outage_plan_documented,
            "outage_plan_notes": dep.outage_plan_notes,
            "post_deploy_monitoring_active": dep.post_deploy_monitoring_active,
            "monitoring_dashboard_url": dep.monitoring_dashboard_url,
            "deployed_at": dep.deployed_at.isoformat() if dep.deployed_at else None,
            "deployed_by": users.get(dep.deployed_by, "") if dep.deployed_by else None,
        }
        if dep
        else None
    )

    # 3. Handoff 6 ejes + Riesgos Heredados 5x5
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == proj.id))
    handoff_data = None
    if pkg:
        items = db.scalars(select(HandoffItem).where(HandoffItem.handoff_package_id == pkg.id).order_by(HandoffItem.id)).all()
        risks = db.scalars(select(InheritedRisk).where(InheritedRisk.handoff_package_id == pkg.id).order_by(InheritedRisk.score.desc())).all()
        completed_cnt = sum(1 for i in items if i.is_completed)
        handoff_data = {
            "id": pkg.id,
            "outgoing_transition_lead": pkg.outgoing_transition_lead,
            "incoming_transition_lead": pkg.incoming_transition_lead,
            "secondary_technical_backup": pkg.secondary_technical_backup,
            "planned_from_discovery": pkg.planned_from_discovery,
            "incremental_sessions": json.loads(pkg.incremental_sessions_json or "[]"),
            "shadow_deploy_completed": pkg.shadow_deploy_completed,
            "shadow_alerts_validated": pkg.shadow_alerts_validated,
            "shadow_backup_restore_verified": pkg.shadow_backup_restore_verified,
            "shadow_ops_ready": all([pkg.shadow_deploy_completed, pkg.shadow_alerts_validated, pkg.shadow_backup_restore_verified]),
            "post_handoff_support_weeks": pkg.post_handoff_support_weeks,
            "support_start_date": str(pkg.support_start_date) if pkg.support_start_date else None,
            "support_end_date": str(pkg.support_end_date) if pkg.support_end_date else None,
            "support_owner_name": pkg.support_owner_name,
            "notes": pkg.notes,
            "completion_pct": round((completed_cnt / len(items)) * 100, 1) if items else 0.0,
            "items": [
                {
                    "id": i.id,
                    "axis": i.axis,
                    "item_title": i.item_title,
                    "is_completed": i.is_completed,
                    "evidence_url_or_note": i.evidence_url_or_note,
                    "verified_by": users.get(i.verified_by, "") if i.verified_by else None,
                    "verified_at": i.verified_at.isoformat() if i.verified_at else None,
                }
                for i in items
            ],
            "inherited_risks": [
                {
                    "id": r.id,
                    "item_category": r.item_category,
                    "title": r.title,
                    "description": r.description,
                    "probability": r.probability,
                    "impact": r.impact,
                    "score": r.score,
                    "classification": r.classification,
                    "mitigation_owner": r.mitigation_owner,
                    "mitigation_plan": r.mitigation_plan,
                }
                for r in risks
            ],
        }

    # 4. Acta certificable SHA-256 + eIDAS
    cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == proj.id))
    cert_data = (
        {
            "certificate_code": cert.certificate_code,
            "release_version": cert.release_version,
            "artifact_sha256": cert.artifact_sha256,
            "release_timestamp_utc": cert.release_timestamp_utc.isoformat(),
            "uat_result_summary": cert.uat_result_summary,
            "pending_reservations": json.loads(cert.pending_reservations_json or "[]"),
            "package_file_name": cert.package_file_name,
            "modules_included": json.loads(cert.modules_included_json or "[]"),
            "changelog_summary": cert.changelog_summary,
            "certification_method": cert.certification_method,
            "tsa_provider": cert.tsa_provider,
            "qualified_seal_id": cert.qualified_seal_id,
            "certified_at_utc": cert.certified_at_utc.isoformat() if cert.certified_at_utc else cert.release_timestamp_utc.isoformat(),
            "acceptance_disposition": cert.acceptance_disposition,
            "open_risks_snapshot": json.loads(cert.open_risks_snapshot_json or "[]"),
            "attached_docs": json.loads(cert.attached_docs_json or "[]"),
            "business_owner_org": cert.business_owner_org,
            "business_owner_resolution": cert.business_owner_resolution,
            "incoming_tech_lead_name": cert.incoming_tech_lead_name,
            "incoming_tech_lead_org": cert.incoming_tech_lead_org,
            "incoming_tech_resolution": cert.incoming_tech_resolution,
            "outgoing_tech_org": cert.outgoing_tech_org,
            "outgoing_tech_resolution": cert.outgoing_tech_resolution,
            "post_handoff_support_clause": cert.post_handoff_support_clause,
            "tacit_acceptance_days": cert.tacit_acceptance_days,
            "production_use_implies_acceptance": cert.production_use_implies_acceptance,
            "dept_signed_by": users.get(cert.dept_signed_by, "") if cert.dept_signed_by else None,
            "dept_signed_at": cert.dept_signed_at.isoformat() if cert.dept_signed_at else None,
            "dev_signed_by": users.get(cert.dev_signed_by, "") if cert.dev_signed_by else None,
            "dev_signed_at": cert.dev_signed_at.isoformat() if cert.dev_signed_at else None,
            "pmo_signed_by": users.get(cert.pmo_signed_by, "") if cert.pmo_signed_by else None,
            "pmo_signed_at": cert.pmo_signed_at.isoformat() if cert.pmo_signed_at else None,
            "certificate_hash": cert.certificate_hash,
        }
        if cert
        else None
    )

    # 4B. Sala de Datos Certificada (Multi-archivo SHA-256 + Audit Trail de vistas/descargas/verificaciones)
    artifacts = db.scalars(
        select(DeliveryArtifact).where(DeliveryArtifact.project_id == proj.id).order_by(DeliveryArtifact.created_at.desc())
    ).all()
    access_logs = db.scalars(
        select(ArtifactAccessLog).where(ArtifactAccessLog.project_id == proj.id).order_by(ArtifactAccessLog.accessed_at_utc.desc()).limit(60)
    ).all()
    art_name_map = {a.id: a.file_name for a in artifacts}
    data_room = {
        "artifacts": [
            {
                "id": a.id,
                "release_version": a.release_version,
                "file_name": a.file_name,
                "artifact_type": a.artifact_type,
                "file_size_bytes": a.file_size_bytes,
                "sha256_hash": a.sha256_hash,
                "modules_included": json.loads(a.modules_included_json or "[]"),
                "changelog_notes": a.changelog_notes,
                "certification_method": a.certification_method,
                "tsa_provider": a.tsa_provider,
                "qualified_seal_id": a.qualified_seal_id,
                "certified_at_utc": a.certified_at_utc.isoformat(),
                "registered_by": users.get(a.registered_by, "CI/CD Pipeline") if a.registered_by else "CI/CD Pipeline",
                "download_count": a.download_count,
                "verify_commands": {
                    "windows": f'Get-FileHash -Algorithm SHA256 ".\\{a.file_name}"',
                    "macos": f'shasum -a 256 "{a.file_name}"',
                    "linux": f'sha256sum "{a.file_name}"',
                },
            }
            for a in artifacts
        ],
        "access_logs": [
            {
                "id": lg.id,
                "artifact_id": lg.artifact_id,
                "file_name": art_name_map.get(lg.artifact_id, f"#{lg.artifact_id}"),
                "actor_name": lg.actor_name,
                "access_type": lg.access_type,
                "client_computed_sha256": lg.client_computed_sha256,
                "matched": lg.matched,
                "notes": lg.notes,
                "accessed_at_utc": lg.accessed_at_utc.isoformat(),
            }
            for lg in access_logs
        ],
    }

    # 5. Gestión del cambio (PMI Galicia)
    acts = db.scalars(
        select(ChangeMgmtActivity).where(ChangeMgmtActivity.project_id == proj.id).order_by(ChangeMgmtActivity.activity_date.desc())
    ).all()
    change_mgmt = [
        {
            "id": a.id,
            "activity_type": a.activity_type,
            "title": a.title,
            "description": a.description,
            "activity_date": str(a.activity_date),
            "attendees_count": a.attendees_count,
            "adoption_metric_pct": a.adoption_metric_pct,
            "barrier_status": a.barrier_status,
            "verified_by": users.get(a.verified_by, "") if a.verified_by else None,
        }
        for a in acts
    ]

    # 5B. Evaluación Post-Implantación y Adopción (3 Bloques + DORA)
    post_eval = db.scalar(
        select(PostImplementationAssessment).where(PostImplementationAssessment.project_id == proj.id)
    )
    post_impl_data = (
        {
            "usage_rate_pct": post_eval.usage_rate_pct,
            "usage_frequency_notes": post_eval.usage_frequency_notes,
            "change_perception_score": post_eval.change_perception_score,
            "listening_cocreation_spaces": post_eval.listening_cocreation_spaces,
            "observed_improvements": post_eval.observed_improvements,
            "benefits_achieved": post_eval.benefits_achieved,
            "process_efficacy_efficiency": post_eval.process_efficacy_efficiency,
            "corporate_compliance_ok": post_eval.corporate_compliance_ok,
            "system_stability_rating": post_eval.system_stability_rating,
            "mitigated_risks_summary": post_eval.mitigated_risks_summary,
            "unexpected_impacts": post_eval.unexpected_impacts,
            "post_launch_action_plan": post_eval.post_launch_action_plan,
            "beta_pilot_conducted": post_eval.beta_pilot_conducted,
            "beta_pilot_users_count": post_eval.beta_pilot_users_count,
            "beta_pilot_findings": post_eval.beta_pilot_findings,
            "downtime_minutes": post_eval.downtime_minutes,
            "support_tickets_count": post_eval.support_tickets_count,
            "availability_pct": post_eval.availability_pct,
            "dora_deployment_frequency": post_eval.dora_deployment_frequency,
            "dora_lead_time_hours": post_eval.dora_lead_time_hours,
            "dora_change_failure_rate_pct": post_eval.dora_change_failure_rate_pct,
            "dora_mttr_hours": post_eval.dora_mttr_hours,
            "evaluated_by": users.get(post_eval.evaluated_by, "") if post_eval.evaluated_by else None,
            "evaluated_at": post_eval.evaluated_at.isoformat() if post_eval.evaluated_at else None,
            "business_confirmed_by": users.get(post_eval.business_confirmed_by, "") if post_eval.business_confirmed_by else None,
            "business_confirmed_at": post_eval.business_confirmed_at.isoformat() if post_eval.business_confirmed_at else None,
        }
        if post_eval
        else None
    )

    return {
        "uat": uat_data,
        "deployment": dep_data,
        "handoff": handoff_data,
        "acceptance_certificate": cert_data,
        "data_room": data_room,
        "change_management": change_mgmt,
        "post_implementation": post_impl_data,
    }


# --- Endpoints UAT ---

@router.put("/uat/plan")
def upsert_uat_plan(
    project_id: int,
    payload: UatPlanUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"], "crear o actualizar el Plan de UAT")
    proj = _get_proj(db, project_id)
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    if not plan:
        plan = UatPlan(project_id=proj.id, status="IN_PROGRESS")
        db.add(plan)
    plan.objective = payload.objective.strip()
    plan.environment_url = payload.environment_url.strip()
    plan.start_date = payload.start_date
    plan.end_date = payload.end_date
    plan.bugfix_capacity_hours = payload.bugfix_capacity_hours
    plan.crit_all_scope_included = payload.crit_all_scope_included
    plan.crit_test_list_passed = payload.crit_test_list_passed
    plan.crit_max_response_ms = payload.crit_max_response_ms
    plan.crit_zero_blockers = payload.crit_zero_blockers
    plan.acceptance_criteria_notes = payload.acceptance_criteria_notes.strip()
    plan.env_independent_verified = payload.env_independent_verified
    plan.env_workload_realistic = payload.env_workload_realistic
    plan.env_security_privacy_ok = payload.env_security_privacy_ok
    plan.env_infra_perf_ok = payload.env_infra_perf_ok
    plan.risks_covered = payload.risks_covered.strip()
    plan.resources_needed = payload.resources_needed.strip()
    plan.evaluation_method = payload.evaluation_method.strip()
    plan.shared_with_stakeholders = payload.shared_with_stakeholders
    plan.uat_cadence = payload.uat_cadence if payload.uat_cadence in ("PRE_RELEASE", "ITERATIVE_PER_SPRINT") else "PRE_RELEASE"
    plan.revalidation_protocol = payload.revalidation_protocol.strip()
    plan.contingency_rollback_validated = payload.contingency_rollback_validated
    db.commit()
    db.refresh(plan)
    return {"id": plan.id, "bugfix_capacity_hours": plan.bugfix_capacity_hours, "status": plan.status}


@router.post("/uat/participants", status_code=status.HTTP_201_CREATED)
def add_uat_participant(
    project_id: int,
    payload: UatParticipantCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"], "perfilar participantes UAT")
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == project_id))
    if not plan:
        raise HTTPException(status_code=400, detail="Primero cree el Plan de UAT.")
    if payload.tech_proficiency not in ("BASIC", "INTERMEDIATE", "ADVANCED"):
        raise HTTPException(status_code=400, detail="Nivel de destreza tecnológica inválido (BASIC, INTERMEDIATE, ADVANCED).")
    if not payload.is_independent_from_dev:
        raise HTTPException(
            status_code=400,
            detail="Regla UAT (Paso 3): Las pruebas deben ser ejecutadas por personas ajenas a quien programó la aplicación.",
        )
    p = UatParticipant(
        uat_plan_id=plan.id,
        full_name=payload.full_name.strip(),
        email=payload.email.strip(),
        department_role=payload.department_role.strip(),
        tech_proficiency=payload.tech_proficiency,
        is_independent_from_dev=True,
        usage_profile_notes=payload.usage_profile_notes.strip(),
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return {"id": p.id, "full_name": p.full_name, "tech_proficiency": p.tech_proficiency}


@router.post("/uat/scripts", status_code=status.HTTP_201_CREATED)
def add_uat_script(
    project_id: int,
    payload: UatScriptCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "DEPARTMENT_REQUESTER"], "crear guiones UAT")
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == project_id))
    if not plan:
        raise HTTPException(status_code=400, detail="Primero cree el Plan de UAT.")
    req = db.get(Requirement, payload.requirement_id)
    if not req or req.project_id != project_id:
        raise HTTPException(status_code=404, detail="Requisito vinculado no encontrado en el proyecto.")
    count = db.scalar(select(func.count(UatScript.id)).where(UatScript.uat_plan_id == plan.id)) or 0
    script = UatScript(
        uat_plan_id=plan.id,
        requirement_id=req.id,
        script_code=f"UAT-{count + 1:03d}",
        title=payload.title.strip(),
        description=payload.description.strip(),
        preconditions=payload.preconditions.strip(),
        steps_json=json.dumps([s.strip() for s in payload.steps if s.strip()], ensure_ascii=False),
        expected_result=payload.expected_result.strip(),
        assigned_participant_id=payload.assigned_participant_id,
        sprint_cycle=payload.sprint_cycle.strip(),
    )
    db.add(script)
    db.flush()
    db.add(RtmLink(project_id=project_id, requirement_id=req.id, target_type="UAT_SCRIPT", target_id=script.id))
    db.commit()
    db.refresh(script)
    return {"id": script.id, "script_code": script.script_code}


@router.post("/uat/scripts/{script_id}/execute")
def execute_uat_script(
    project_id: int,
    script_id: int,
    payload: UatScriptExecute,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["DEPARTMENT_REQUESTER"], "ejecutar guiones UAT (validación de usuarios finales independientes del desarrollo)")
    script = db.get(UatScript, script_id)
    if not script:
        raise HTTPException(status_code=404, detail="Guión UAT no encontrado")
    if payload.execution_status not in ("PASSED", "FAILED", "RETEST_PASSED"):
        raise HTTPException(status_code=400, detail="Resultado UAT inválido.")
    script.execution_status = payload.execution_status
    script.evidence_notes = payload.evidence_notes.strip()
    script.improvement_comments = payload.improvement_comments.strip()
    script.executed_at = datetime.now(timezone.utc)
    if payload.execution_status in ("PASSED", "RETEST_PASSED"):
        req = db.get(Requirement, script.requirement_id)
        if req:
            req.status = "VERIFIED"
    db.commit()
    return {"id": script.id, "execution_status": script.execution_status}


@router.post("/uat/defects", status_code=status.HTTP_201_CREATED)
def report_uat_defect(
    project_id: int,
    payload: UatDefectCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["DEPARTMENT_REQUESTER", "INTERNAL_DEVELOPER"], "reportar incidencias UAT")
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == project_id))
    if not plan:
        raise HTTPException(status_code=400, detail="Primero cree el Plan de UAT.")
    defect = UatDefect(
        uat_plan_id=plan.id,
        uat_script_id=payload.uat_script_id,
        reported_by_name=payload.reported_by_name.strip(),
        severity=payload.severity,
        title=payload.title.strip(),
        steps_to_reproduce=payload.steps_to_reproduce.strip(),
        expected_behavior=payload.expected_behavior.strip(),
        actual_behavior=payload.actual_behavior.strip(),
    )
    plan.status = "FIXING_DEFECTS"
    db.add(defect)
    db.commit()
    db.refresh(defect)
    return {"id": defect.id, "severity": defect.severity, "status": defect.status}


@router.put("/uat/defects/{defect_id}")
def update_uat_defect(
    project_id: int,
    defect_id: int,
    payload: UatDefectUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    defect = db.get(UatDefect, defect_id)
    if not defect:
        raise HTTPException(status_code=404, detail="Incidencia UAT no encontrada")
    if payload.status == "VERIFIED_CLOSED":
        require_roles(user, ["DEPARTMENT_REQUESTER"], "verificar y cerrar una incidencia UAT")
    else:
        require_roles(user, ["INTERNAL_DEVELOPER", "DEPARTMENT_REQUESTER"], "actualizar incidencia UAT")
    defect.status = payload.status
    defect.fix_hours_logged = round(defect.fix_hours_logged + payload.fix_hours_logged, 2)
    if payload.resolution_notes:
        defect.resolution_notes = payload.resolution_notes.strip()
    db.commit()
    return {"id": defect.id, "status": defect.status, "fix_hours_logged": defect.fix_hours_logged}


@router.post("/uat/signoff", status_code=status.HTTP_201_CREATED)
def sign_off_uat(
    project_id: int,
    payload: UatSignOffCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Aprobación formal UAT (SoD estricta: SOLO el representante autorizado del Departamento Solicitante)."""
    require_roles(
        user,
        ["DEPARTMENT_REQUESTER"],
        "emitir la aprobación formal UAT (Sign-Off). El desarrollador no puede auto-aprobar la salida a producción.",
    )
    proj = _get_proj(db, project_id)
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    if not plan:
        raise HTTPException(status_code=400, detail="No existe Plan de UAT.")

    scripts = db.scalars(select(UatScript).where(UatScript.uat_plan_id == plan.id)).all()
    if not scripts or any(s.execution_status not in ("PASSED", "RETEST_PASSED") for s in scripts):
        raise HTTPException(
            status_code=400,
            detail="Todos los guiones UAT deben estar ejecutados y aprobados antes de emitir el Sign-Off.",
        )

    open_crit = db.scalars(
        select(UatDefect).where(
            UatDefect.uat_plan_id == plan.id,
            UatDefect.severity.in_(["BLOCKER", "CRITICAL"]),
            UatDefect.status != "VERIFIED_CLOSED",
        )
    ).all()
    if open_crit:
        raise HTTPException(
            status_code=400,
            detail=f"No se puede emitir Sign-Off con {len(open_crit)} incidencia(s) bloqueantes/críticas abiertas.",
        )

    existing = db.scalar(select(UatSignOff).where(UatSignOff.uat_plan_id == plan.id))
    if existing:
        raise HTTPException(status_code=400, detail="El UAT Sign-Off ya fue emitido.")

    now = datetime.now(timezone.utc)
    sig_hash = hashlib.sha256(
        f"UAT|{proj.project_code}|{payload.tested_version}|{user.id}|{payload.decision}|{now.isoformat()}".encode()
    ).hexdigest()
    signoff = UatSignOff(
        uat_plan_id=plan.id,
        authorized_rep_id=user.id,
        tested_version=payload.tested_version.strip(),
        decision=payload.decision,
        comments=payload.comments.strip(),
        reservations_json=json.dumps(payload.reservations, ensure_ascii=False),
        signed_at=now,
        signature_hash=sig_hash,
    )
    plan.status = "SIGNED_OFF"
    db.add(signoff)
    log_audit(
        db,
        entity_type="UAT_SIGNOFF",
        entity_id=plan.id,
        project_id=proj.id,
        action="UAT_SIGNED_OFF",
        actor_id=user.id,
        metadata={"decision": payload.decision, "tested_version": payload.tested_version, "signature_hash": sig_hash},
    )
    dispatch_event(
        db,
        event_type="UAT_SIGNED_OFF",
        subject=f"[{proj.project_code}] UAT Sign-Off emitido (v{payload.tested_version}) — Habilitado para despliegue",
        payload={"project_code": proj.project_code, "decision": payload.decision, "tested_version": payload.tested_version, "signature_hash": sig_hash},
        project_id=proj.id,
    )
    db.commit()
    return {"status": "SIGNED_OFF", "signature_hash": sig_hash, "tested_version": signoff.tested_version}


@router.get("/uat/export/excel")
def export_uat_excel_template(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Exporta la plantilla UAT lista para Excel (CSV UTF-8 con BOM): Guiones (5 campos), Incidencias y Sign-Off."""
    proj = _get_proj(db, project_id)
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    reqs = {r.id: r.req_code for r in db.scalars(select(Requirement).where(Requirement.project_id == proj.id)).all()}

    buf = io.StringIO()
    raw_w = csv.writer(buf, delimiter=";")

    def _safe_cell(val: object) -> object:
        if isinstance(val, str) and val and val[0] in ("=", "+", "-", "@", "\t", "\r"):
            return "'" + val
        return val

    class _SafeCsvWriter:
        def writerow(self, row):
            raw_w.writerow([_safe_cell(c) for c in row])

    w = _SafeCsvWriter()
    w.writerow(["PLANTILLA UAT — PROYECTINTAKE", proj.project_code, proj.title])
    w.writerow(["Fecha exportación", datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "Objetivo", plan.objective if plan else ""])
    w.writerow([])
    w.writerow(["1. GUIONES DE PRUEBA UAT (5 CAMPOS BÁSICOS + RESULTADO Y MEJORAS)"])
    w.writerow([
        "Código",
        "Requisito RTM",
        "Nombre",
        "Descripción (Propósito)",
        "Estado Inicial (Precondiciones)",
        "Acciones por Realizar (Pasos)",
        "Resultado Esperado",
        "Ciclo / Sprint",
        "Estado Ejecución",
        "Evidencia / Observaciones",
        "Comentarios Opcionales de Mejora",
    ])
    if plan:
        scripts = db.scalars(select(UatScript).where(UatScript.uat_plan_id == plan.id).order_by(UatScript.id)).all()
        for s in scripts:
            steps = " | ".join(f"{i + 1}. {st}" for i, st in enumerate(json.loads(s.steps_json or "[]")))
            w.writerow([
                s.script_code,
                reqs.get(s.requirement_id, ""),
                s.title,
                s.description,
                s.preconditions,
                steps,
                s.expected_result,
                s.sprint_cycle,
                s.execution_status,
                s.evidence_notes,
                s.improvement_comments,
            ])
        w.writerow([])
        w.writerow(["2. REPORTE UNIFORME DE INCIDENCIAS UAT"])
        w.writerow(["ID", "Severidad", "Título", "Reportado por", "Pasos Reproducción", "Esperado", "Real", "Estado", "Horas Corrección"])
        defects = db.scalars(select(UatDefect).where(UatDefect.uat_plan_id == plan.id).order_by(UatDefect.id)).all()
        for d in defects:
            w.writerow([
                f"DEF-{d.id:03d}",
                d.severity,
                d.title,
                d.reported_by_name,
                d.steps_to_reproduce,
                d.expected_behavior,
                d.actual_behavior,
                d.status,
                d.fix_hours_logged,
            ])
        signoff = db.scalar(select(UatSignOff).where(UatSignOff.uat_plan_id == plan.id))
        w.writerow([])
        w.writerow(["3. ACTA DE APROBACIÓN (SIGN-OFF)"])
        if signoff:
            rep = db.get(User, signoff.authorized_rep_id)
            w.writerow(["Versión Probada", signoff.tested_version, "Decisión", signoff.decision, "Firmado por", rep.full_name if rep else "", "Fecha", signoff.signed_at.isoformat()])
            w.writerow(["Comentarios", signoff.comments, "Hash Firma", signoff.signature_hash])
            reservations = json.loads(signoff.reservations_json or "[]")
            if reservations:
                w.writerow(["Reservas / Defectos Menores Pendientes", "Plazo de Corrección", "Responsable"])
                for rsv in reservations:
                    w.writerow([rsv.get("defect", ""), rsv.get("deadline", ""), rsv.get("owner", "")])
        else:
            w.writerow(["Estado", "PENDIENTE DE APROBACIÓN FORMAL (SIGN-OFF)"])

    csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="Plantilla_UAT_{proj.project_code}.csv"'},
    )


@router.get("/uat/export/word")
def export_uat_word_document(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Exporta documento compatible con Microsoft Word (.doc) con el Plan UAT, Guiones (5 campos), Incidencias y Acta Sign-Off."""
    proj = _get_proj(db, project_id)
    owner = db.get(User, proj.business_owner_id)
    dev = db.get(User, proj.assigned_developer_id) if proj.assigned_developer_id else None
    plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    reqs = {r.id: r.req_code for r in db.scalars(select(Requirement).where(Requirement.project_id == proj.id)).all()}
    scripts = db.scalars(select(UatScript).where(UatScript.uat_plan_id == plan.id).order_by(UatScript.id)).all() if plan else []
    defects = db.scalars(select(UatDefect).where(UatDefect.uat_plan_id == plan.id).order_by(UatDefect.id)).all() if plan else []
    participants = db.scalars(select(UatParticipant).where(UatParticipant.uat_plan_id == plan.id)).all() if plan else []
    signoff = db.scalar(select(UatSignOff).where(UatSignOff.uat_plan_id == plan.id)) if plan else None
    rep = db.get(User, signoff.authorized_rep_id) if signoff else None

    def _esc(val: str) -> str:
        return (val or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    scripts_rows = "".join(
        f"<tr><td><b>{_esc(s.script_code)}</b> ({_esc(reqs.get(s.requirement_id, ''))})</td>"
        f"<td><b>{_esc(s.title)}</b><br/><i>{_esc(s.description)}</i></td>"
        f"<td>{_esc(s.preconditions)}</td>"
        f"<td>{'<br/>'.join(f'{i+1}. {_esc(st)}' for i, st in enumerate(json.loads(s.steps_json or '[]')))}</td>"
        f"<td>{_esc(s.expected_result)}</td>"
        f"<td><b>{_esc(s.execution_status)}</b><br/>{_esc(s.evidence_notes)}<br/><i>Mejora: {_esc(s.improvement_comments)}</i></td></tr>"
        for s in scripts
    ) or "<tr><td colspan='6'>Sin guiones registrados.</td></tr>"

    defects_rows = "".join(
        f"<tr><td>DEF-{d.id:03d}</td><td>{_esc(d.severity)}</td><td>{_esc(d.title)}</td><td>{_esc(d.reported_by_name)}</td><td>{_esc(d.status)}</td><td>{d.fix_hours_logged}h</td></tr>"
        for d in defects
    ) or "<tr><td colspan='6'>Sin incidencias reportadas.</td></tr>"

    part_rows = "".join(
        f"<tr><td>{_esc(p.full_name)}</td><td>{_esc(p.department_role)}</td><td>{_esc(p.tech_proficiency)}</td><td>{'Sí' if p.is_independent_from_dev else 'No'}</td></tr>"
        for p in participants
    ) or "<tr><td colspan='4'>Sin participantes perfilados.</td></tr>"

    reservations = json.loads(signoff.reservations_json or "[]") if signoff else []
    res_rows = "".join(
        f"<tr><td>{_esc(r.get('defect', ''))}</td><td>{_esc(r.get('deadline', ''))}</td><td>{_esc(r.get('owner', ''))}</td></tr>"
        for r in reservations
    ) or "<tr><td colspan='3'>Sin reservas ni defectos menores pendientes.</td></tr>"

    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Acta y Plan UAT — {_esc(proj.project_code)}</title>
<style>
  body {{ font-family: Calibri, Arial, sans-serif; color: #172b4d; font-size: 11pt; margin: 28px; }}
  h1 {{ color: #0052cc; border-bottom: 2px solid #0052cc; padding-bottom: 6px; }}
  h2 {{ color: #172b4d; margin-top: 22px; background: #f4f5f7; padding: 6px 10px; border-left: 4px solid #0052cc; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9.5pt; }}
  th, td {{ border: 1px solid #c1c7d0; padding: 6px 8px; text-align: left; vertical-align: top; }}
  th {{ background: #deebff; color: #0747a6; }}
  .sig-box {{ display: table; width: 100%; margin-top: 24px; }}
  .sig-col {{ display: table-cell; width: 50%; border: 1px solid #c1c7d0; padding: 14px; }}
</style></head><body>
  <h1>Plan, Guiones y Acta de Aceptación UAT (Sign-Off)</h1>
  <table>
    <tr><th>Código de Proyecto</th><td>{_esc(proj.project_code)}</td><th>Fecha Documento</th><td>{datetime.now(timezone.utc).strftime('%Y-%m-%d')}</td></tr>
    <tr><th>Proyecto</th><td>{_esc(proj.title)}</td><th>Versión Probada</th><td>{_esc(signoff.tested_version if signoff else '1.0.0')}</td></tr>
    <tr><th>Propietario Negocio</th><td>{_esc(owner.full_name if owner else '')}</td><th>Líder Técnico</th><td>{_esc(dev.full_name if dev else '')}</td></tr>
    <tr><th>Entorno UAT</th><td>{_esc(plan.environment_url if plan else '')}</td><th>Cadencia UAT</th><td>{_esc(plan.uat_cadence if plan else 'PRE_RELEASE')}</td></tr>
  </table>

  <h2>1. Criterios de Aceptación y Preparación del Entorno</h2>
  <p><b>Objetivo:</b> {_esc(plan.objective if plan else '')}</p>
  <p><b>Criterios pactados:</b> Alcance completo ({'Sí' if plan and plan.crit_all_scope_included else 'No'}) · Lista de pruebas aprobada ({'Sí' if plan and plan.crit_test_list_passed else 'No'}) · Tiempo respuesta máx: {plan.crit_max_response_ms if plan else 800}ms · 0 bloqueantes ({'Sí' if plan and plan.crit_zero_blockers else 'No'}).</p>
  <p><b>Entorno realista verificado:</b> Independiente ({'Sí' if plan and plan.env_independent_verified else 'No'}) · Carga realista ({'Sí' if plan and plan.env_workload_realistic else 'No'}) · Seguridad/Privacidad ({'Sí' if plan and plan.env_security_privacy_ok else 'No'}) · Infraestructura/Rendimiento ({'Sí' if plan and plan.env_infra_perf_ok else 'No'}).</p>

  <h2>2. Participantes del Departamento (Independientes del Desarrollo)</h2>
  <table><thead><tr><th>Nombre</th><th>Rol en Departamento</th><th>Destreza Tecnológica</th><th>Independiente Dev</th></tr></thead><tbody>{part_rows}</tbody></table>

  <h2>3. Guiones de Prueba UAT (5 Campos Básicos y Resultados)</h2>
  <table><thead><tr><th>ID / RTM</th><th>Nombre y Descripción</th><th>Estado Inicial</th><th>Acciones por Realizar</th><th>Resultado Esperado</th><th>Resultado / Evidencia / Mejoras</th></tr></thead><tbody>{scripts_rows}</tbody></table>

  <h2>4. Reporte Uniforme de Incidencias UAT</h2>
  <table><thead><tr><th>ID</th><th>Severidad</th><th>Título</th><th>Reportado por</th><th>Estado</th><th>Horas Fix</th></tr></thead><tbody>{defects_rows}</tbody></table>

  <h2>5. Reservas o Defectos Menores Pendientes con Plazo</h2>
  <table><thead><tr><th>Reserva / Defecto Menor</th><th>Plazo de Corrección</th><th>Responsable</th></tr></thead><tbody>{res_rows}</tbody></table>

  <h2>6. Formalización de Aprobación (Sign-Off)</h2>
  <p><b>Resolución:</b> {_esc(signoff.decision if signoff else 'PENDIENTE DE FIRMA')} · <b>Comentarios:</b> {_esc(signoff.comments if signoff else '')}</p>
  <p><b>Sello digital SHA-256:</b> <code>{_esc(signoff.signature_hash if signoff else 'Sin firma emitida')}</code></p>
  <div class="sig-box">
    <div class="sig-col"><b>Departamento Solicitante (Sign-Off):</b><br/><br/>{_esc(rep.full_name if rep else '__________________________')}<br/>Fecha: {signoff.signed_at.strftime('%Y-%m-%d %H:%M UTC') if signoff else '____ / ____ / ______'}</div>
    <div class="sig-col"><b>Desarrollador Interno / Líder Técnico:</b><br/><br/>{_esc(dev.full_name if dev else '__________________________')}<br/>Reserva corrección: {plan.bugfix_capacity_hours if plan else 0}h</div>
  </div>
</body></html>"""

    return Response(
        content=html.encode("utf-8"),
        media_type="application/msword; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="Acta_y_Plan_UAT_{proj.project_code}.doc"'},
    )


# --- Endpoints Despliegue Seguro ---

@router.put("/deployment")
def upsert_deployment_checklist(
    project_id: int,
    payload: DeploymentUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "gestionar el checklist de despliegue seguro")
    proj = _get_proj(db, project_id)
    if proj.lifecycle_phase not in ("M5_DEPLOYMENT", "M5_HANDOFF", "M5_ADOPTION", "CLOSED"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Paso a producción BLOQUEADO: el proyecto debe superar primero el Gate UAT (con Sign-Off formal).",
        )

    dep = db.scalar(select(DeploymentChecklist).where(DeploymentChecklist.project_id == proj.id))
    if not dep:
        dep = DeploymentChecklist(project_id=proj.id)
        db.add(dep)
    dep.release_version = payload.release_version.strip()
    dep.cicd_automated_verified = payload.cicd_automated_verified
    dep.cicd_pipeline_url = payload.cicd_pipeline_url.strip()
    dep.clean_room_staging_verified = payload.clean_room_staging_verified
    dep.staging_build_id = payload.staging_build_id.strip()
    dep.rollback_plan_documented = payload.rollback_plan_documented
    dep.rollback_tested_at = payload.rollback_tested_at
    dep.rollback_procedure_notes = payload.rollback_procedure_notes.strip()
    dep.contingency_plan_documented = payload.contingency_plan_documented
    dep.contingency_tested_at = payload.contingency_tested_at
    dep.contingency_plan_notes = payload.contingency_plan_notes.strip()
    dep.cutover_plan_documented = payload.cutover_plan_documented
    dep.cutover_plan_notes = payload.cutover_plan_notes.strip()
    dep.outage_plan_documented = payload.outage_plan_documented
    dep.outage_plan_notes = payload.outage_plan_notes.strip()
    dep.post_deploy_monitoring_active = payload.post_deploy_monitoring_active
    dep.monitoring_dashboard_url = payload.monitoring_dashboard_url.strip()
    if (
        dep.cicd_automated_verified
        and dep.clean_room_staging_verified
        and dep.rollback_plan_documented
        and dep.rollback_tested_at
        and dep.post_deploy_monitoring_active
    ):
        dep.deployed_at = datetime.now(timezone.utc)
        dep.deployed_by = user.id

    db.commit()
    return {"status": "saved", "release_version": dep.release_version, "deployed_at": dep.deployed_at.isoformat() if dep.deployed_at else None}


# --- Endpoints Handoff en 6 Ejes + Matriz de Riesgos Heredados 5x5 ---

@router.post("/handoff/init", status_code=status.HTTP_201_CREATED)
def init_handoff_package(
    project_id: int,
    payload: HandoffInit,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "inicializar o actualizar el paquete de transición y handoff")
    proj = _get_proj(db, project_id)
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == proj.id))
    end_date = payload.support_start_date + timedelta(weeks=payload.post_handoff_support_weeks)
    if not pkg:
        pkg = HandoffPackage(
            project_id=proj.id,
            post_handoff_support_weeks=payload.post_handoff_support_weeks,
            support_start_date=payload.support_start_date,
            support_end_date=end_date,
            support_owner_name=payload.support_owner_name.strip(),
            outgoing_transition_lead=payload.outgoing_transition_lead.strip() or user.full_name,
            incoming_transition_lead=payload.incoming_transition_lead.strip(),
            secondary_technical_backup=payload.secondary_technical_backup.strip(),
            planned_from_discovery=payload.planned_from_discovery,
            shadow_deploy_completed=payload.shadow_deploy_completed,
            shadow_alerts_validated=payload.shadow_alerts_validated,
            shadow_backup_restore_verified=payload.shadow_backup_restore_verified,
            notes=payload.notes.strip(),
        )
        db.add(pkg)
        db.flush()
        for axis, titles in HANDOFF_SIX_AXES.items():
            for title in titles:
                db.add(HandoffItem(handoff_package_id=pkg.id, axis=axis, item_title=title))
    else:
        pkg.post_handoff_support_weeks = payload.post_handoff_support_weeks
        pkg.support_start_date = payload.support_start_date
        pkg.support_end_date = end_date
        pkg.support_owner_name = payload.support_owner_name.strip()
        pkg.outgoing_transition_lead = payload.outgoing_transition_lead.strip()
        pkg.incoming_transition_lead = payload.incoming_transition_lead.strip()
        pkg.secondary_technical_backup = payload.secondary_technical_backup.strip()
        pkg.planned_from_discovery = payload.planned_from_discovery
        pkg.shadow_deploy_completed = payload.shadow_deploy_completed
        pkg.shadow_alerts_validated = payload.shadow_alerts_validated
        pkg.shadow_backup_restore_verified = payload.shadow_backup_restore_verified
        pkg.notes = payload.notes.strip()
    db.commit()
    return {"id": pkg.id, "support_end_date": str(pkg.support_end_date), "axes_count": len(HANDOFF_SIX_AXES)}


@router.post("/handoff/sessions", status_code=status.HTTP_201_CREATED)
def add_handoff_incremental_session(
    project_id: int,
    payload: HandoffSessionCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra una sesión de transferencia gradual (code review conjunto, pair programming, walkthrough grabado o demo final)."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE", "DEPARTMENT_REQUESTER"], "registrar sesiones de transferencia técnica")
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == project_id))
    if not pkg:
        raise HTTPException(status_code=400, detail="Inicialice primero el Paquete de Handoff.")
    sessions = json.loads(pkg.incremental_sessions_json or "[]")
    sessions.append(
        {
            "id": len(sessions) + 1,
            "session_type": payload.session_type,
            "session_date": str(payload.session_date),
            "title": payload.title.strip(),
            "participants": payload.participants.strip(),
            "recording_url": payload.recording_url.strip(),
            "notes": payload.notes.strip(),
            "logged_by": user.full_name,
        }
    )
    pkg.incremental_sessions_json = json.dumps(sessions, ensure_ascii=False)
    db.commit()
    return {"total_sessions": len(sessions)}


@router.put("/handoff/shadow-ops")
def update_shadow_operations(
    project_id: int,
    payload: ShadowOpsUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Actualiza los 3 hitos de Operación en Sombra (Shadow Operations): despliegue supervisado, alertas y restauración de backup."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "validar operación en sombra (Shadow Operations)")
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == project_id))
    if not pkg:
        raise HTTPException(status_code=400, detail="Inicialice primero el Paquete de Handoff.")
    pkg.shadow_deploy_completed = payload.shadow_deploy_completed
    pkg.shadow_alerts_validated = payload.shadow_alerts_validated
    pkg.shadow_backup_restore_verified = payload.shadow_backup_restore_verified
    db.commit()
    return {
        "shadow_ops_ready": all([pkg.shadow_deploy_completed, pkg.shadow_alerts_validated, pkg.shadow_backup_restore_verified])
    }


@router.put("/handoff/items/{item_id}")
def update_handoff_item(
    project_id: int,
    item_id: int,
    payload: HandoffItemUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "verificar ítems del checklist de handoff")
    item = db.get(HandoffItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Ítem de handoff no encontrado")
    if payload.is_completed and not payload.evidence_url_or_note.strip():
        raise HTTPException(status_code=400, detail="Debe registrar evidencia o enlace verificable al completar cada ítem de handoff.")
    item.is_completed = payload.is_completed
    item.evidence_url_or_note = payload.evidence_url_or_note.strip()
    item.verified_by = user.id if payload.is_completed else None
    item.verified_at = datetime.now(timezone.utc) if payload.is_completed else None
    db.commit()
    return {"id": item.id, "is_completed": item.is_completed}


@router.post("/handoff/inherited-risks", status_code=status.HTTP_201_CREATED)
def add_inherited_risk(
    project_id: int,
    payload: InheritedRiskCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "registrar deuda técnica, hallazgos de seguridad o riesgos heredados")
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == project_id))
    if not pkg:
        raise HTTPException(status_code=400, detail="Inicialice primero el Paquete de Handoff.")
    score, classification = classify_inherited_risk(payload.probability, payload.impact)
    risk = InheritedRisk(
        handoff_package_id=pkg.id,
        item_category=payload.item_category if payload.item_category in ("TECHNICAL_DEBT", "SECURITY_FINDING", "OPERATIONAL_RISK") else "TECHNICAL_DEBT",
        title=payload.title.strip(),
        description=payload.description.strip(),
        probability=payload.probability,
        impact=payload.impact,
        score=score,
        classification=classification,
        mitigation_owner=payload.mitigation_owner.strip(),
        mitigation_plan=payload.mitigation_plan.strip(),
    )
    db.add(risk)
    db.commit()
    db.refresh(risk)
    return {"id": risk.id, "item_category": risk.item_category, "score": risk.score, "classification": risk.classification}


@router.get("/handoff/export/word")
def export_handoff_dossier_word(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Exporta el Dossier Completo de Traspaso Técnico (.doc): Líderes, Sesiones Incrementales, 6 Ejes, Shadow Ops y Deuda Técnica 5x5."""
    proj = _get_proj(db, project_id)
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == proj.id))
    if not pkg:
        raise HTTPException(status_code=404, detail="Inicialice primero el Paquete de Handoff antes de exportarlo.")
    items = db.scalars(select(HandoffItem).where(HandoffItem.handoff_package_id == pkg.id).order_by(HandoffItem.id)).all()
    risks = db.scalars(select(InheritedRisk).where(InheritedRisk.handoff_package_id == pkg.id).order_by(InheritedRisk.score.desc())).all()
    sessions = json.loads(pkg.incremental_sessions_json or "[]")

    def _esc(val: str) -> str:
        return (val or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    item_rows = "".join(
        f"<tr><td>{_esc(it.axis)}</td><td>{_esc(it.item_title)}</td><td>{'✓ Completado' if it.is_completed else 'Pendiente'}</td><td>{_esc(it.evidence_url_or_note)}</td></tr>"
        for it in items
    )
    risk_rows = "".join(
        f"<tr><td>{_esc(r.item_category)}</td><td><b>{_esc(r.title)}</b></td><td>{r.probability} × {r.impact} = <b>{r.score}</b> ({r.classification})</td><td>{_esc(r.mitigation_owner)}: {_esc(r.mitigation_plan)}</td></tr>"
        for r in risks
    ) or "<tr><td colspan='4'>Sin deuda técnica ni riesgos heredados registrados.</td></tr>"
    sess_rows = "".join(
        f"<tr><td>{_esc(s.get('session_date',''))}</td><td>{_esc(s.get('session_type',''))}</td><td>{_esc(s.get('title',''))}</td><td>{_esc(s.get('participants',''))}</td><td>{_esc(s.get('recording_url',''))}</td></tr>"
        for s in sessions
    ) or "<tr><td colspan='5'>Sin sesiones incrementales registradas.</td></tr>"

    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Dossier Traspaso Técnico — {_esc(proj.project_code)}</title>
<style>
  body {{ font-family: Calibri, Arial, sans-serif; color: #172b4d; font-size: 10.5pt; margin: 28px; }}
  h1 {{ color: #0052cc; border-bottom: 2px solid #0052cc; padding-bottom: 6px; }}
  h2 {{ color: #172b4d; background: #f4f5f7; padding: 6px 10px; border-left: 4px solid #0052cc; margin-top: 20px; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9pt; }}
  th, td {{ border: 1px solid #c1c7d0; padding: 6px 8px; text-align: left; vertical-align: top; }}
  th {{ background: #deebff; color: #0747a6; }}
</style></head><body>
  <h1>Dossier de Traspaso Técnico (Technical Handoff) — {_esc(proj.project_code)}</h1>
  <table>
    <tr><th>Proyecto</th><td>{_esc(proj.title)}</td><th>Planificado desde Descubrimiento</th><td>{'Sí' if pkg.planned_from_discovery else 'No'}</td></tr>
    <tr><th>Líder Saliente</th><td>{_esc(pkg.outgoing_transition_lead)}</td><th>Líder Receptor</th><td>{_esc(pkg.incoming_transition_lead)}</td></tr>
    <tr><th>Respaldo Técnico Secundario</th><td>{_esc(pkg.secondary_technical_backup)}</td><th>Soporte Post-Traspaso</th><td>{pkg.post_handoff_support_weeks} semanas ({pkg.support_start_date} → {pkg.support_end_date}) · {_esc(pkg.support_owner_name)}</td></tr>
  </table>

  <h2>1. Sesiones Incrementales, Pair Programming y Grabaciones</h2>
  <table><thead><tr><th>Fecha</th><th>Tipo</th><th>Sesión</th><th>Participantes</th><th>Grabación</th></tr></thead><tbody>{sess_rows}</tbody></table>

  <h2>2. Checklist Técnico en 6 Ejes (Propiedad, Arquitectura, Compilación, Soporte, Integraciones y Secretos)</h2>
  <table><thead><tr><th>Eje</th><th>Verificación Obligatoria</th><th>Estado</th><th>Evidencia</th></tr></thead><tbody>{item_rows}</tbody></table>

  <h2>3. Operación en Sombra (Shadow Operations)</h2>
  <ul>
    <li>Despliegue supervisado por el equipo receptor: <b>{'✓ Validado' if pkg.shadow_deploy_completed else 'Pendiente'}</b></li>
    <li>Circuito de alertas validado por el equipo receptor: <b>{'✓ Validado' if pkg.shadow_alerts_validated else 'Pendiente'}</b></li>
    <li>Restauración de copias de seguridad comprobada en entorno aislado: <b>{'✓ Validado' if pkg.shadow_backup_restore_verified else 'Pendiente'}</b></li>
  </ul>

  <h2>4. Registro Transparente de Deuda Técnica, Hallazgos de Seguridad y Riesgos Heredados (5×5)</h2>
  <table><thead><tr><th>Categoría</th><th>Elemento</th><th>P × I</th><th>Plan de Gestión y Responsable</th></tr></thead><tbody>{risk_rows}</tbody></table>
</body></html>"""

    return Response(
        content=html.encode("utf-8"),
        media_type="application/msword; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="Dossier_Handoff_{proj.project_code}.doc"'},
    )


# --- Endpoints Acta de Aceptación Certificable (SHA-256 + eIDAS) y Sala de Datos Certificada ---

@router.post("/acceptance-certificate", status_code=status.HTTP_201_CREATED)
def create_or_update_acceptance_certificate(
    project_id: int,
    payload: AcceptanceCertCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "emitir el Acta de Aceptación certificable")
    proj = _get_proj(db, project_id)
    if not re.fullmatch(r"[0-9a-fA-F]{64}", payload.artifact_sha256):
        raise HTTPException(
            status_code=400,
            detail="El hash SHA-256 del paquete entregado debe tener exactamente 64 caracteres hexadecimales (NIST FIPS 180-4).",
        )

    now = datetime.now(timezone.utc)
    cert_ts = payload.certified_at_utc or now
    cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == proj.id))
    if not cert:
        cert = AcceptanceCertificate(
            project_id=proj.id,
            certificate_code=f"ACTA-{proj.project_code}",
            release_version=payload.release_version.strip(),
            artifact_sha256=payload.artifact_sha256.lower(),
            release_timestamp_utc=now,
        )
        db.add(cert)
    else:
        cert.release_version = payload.release_version.strip()
        cert.artifact_sha256 = payload.artifact_sha256.lower()
        cert.release_timestamp_utc = now

    cert.uat_result_summary = payload.uat_result_summary.strip()
    cert.pending_reservations_json = json.dumps(payload.pending_reservations, ensure_ascii=False)
    cert.package_file_name = payload.package_file_name.strip()
    cert.modules_included_json = json.dumps(payload.modules_included, ensure_ascii=False)
    cert.changelog_summary = payload.changelog_summary.strip()
    cert.certification_method = payload.certification_method
    cert.tsa_provider = payload.tsa_provider.strip()
    cert.qualified_seal_id = payload.qualified_seal_id.strip()
    cert.certified_at_utc = cert_ts

    # Etapa 5: Vínculo automático de riesgos abiertos y deuda técnica al Acta de Aceptación
    open_proj_risks = db.scalars(
        select(ProjectRisk).where(ProjectRisk.project_id == proj.id, ProjectRisk.status.in_(["OPEN", "MATERIALIZED"]))
    ).all()
    pkg = db.scalar(select(HandoffPackage).where(HandoffPackage.project_id == proj.id))
    inh_risks = (
        db.scalars(select(InheritedRisk).where(InheritedRisk.handoff_package_id == pkg.id)).all() if pkg else []
    )
    snapshot = [
        {
            "source": "PROJECT_RISK",
            "category": r.category,
            "title": r.title,
            "score": r.probability * r.impact,
            "classification": classify_inherited_risk(r.probability, r.impact)[1],
            "owner": r.owner_name,
            "mitigation": r.response_protocol,
        }
        for r in open_proj_risks
    ] + [
        {
            "source": "HANDOFF_INHERITED",
            "category": r.item_category,
            "title": r.title,
            "score": r.score,
            "classification": r.classification,
            "owner": r.mitigation_owner,
            "mitigation": r.mitigation_plan,
        }
        for r in inh_risks
    ]
    cert.open_risks_snapshot_json = json.dumps(snapshot, ensure_ascii=False)
    cert.attached_docs_json = json.dumps(payload.attached_docs, ensure_ascii=False)
    if payload.acceptance_disposition in ("ACCEPTED", "CONDITIONAL", "EXCEPTIONS_LOGGED"):
        cert.acceptance_disposition = payload.acceptance_disposition
    else:
        cert.acceptance_disposition = "EXCEPTIONS_LOGGED" if snapshot else "ACCEPTED"

    dept_obj = db.get(Department, proj.department_id) if hasattr(proj, "department_id") else None
    cert.business_owner_org = payload.business_owner_org.strip() or (dept_obj.name if dept_obj else "Departamento Solicitante")
    cert.business_owner_resolution = payload.business_owner_resolution.strip() or ("Condicional" if snapshot else "Aceptado")
    cert.incoming_tech_lead_name = payload.incoming_tech_lead_name.strip() or (pkg.incoming_transition_lead if pkg and pkg.incoming_transition_lead else "Responsable Técnico Receptor")
    cert.incoming_tech_lead_org = payload.incoming_tech_lead_org.strip() or "Operaciones TI / Sistemas"
    cert.incoming_tech_resolution = payload.incoming_tech_resolution.strip() or ("Con excepciones registradas" if snapshot else "Verificado")
    cert.outgoing_tech_org = payload.outgoing_tech_org.strip() or "Desarrollo Interno"
    cert.outgoing_tech_resolution = payload.outgoing_tech_resolution.strip() or "Traspaso entregado"
    if payload.post_handoff_support_clause.strip():
        cert.post_handoff_support_clause = payload.post_handoff_support_clause.strip()
    elif pkg and pkg.support_start_date and pkg.support_end_date:
        cert.post_handoff_support_clause = (
            f"Periodo de acompañamiento post-traspaso de {pkg.post_handoff_support_weeks} semanas "
            f"({pkg.support_start_date} al {pkg.support_end_date}) a cargo de {pkg.support_owner_name}."
        )
    cert.tacit_acceptance_days = payload.tacit_acceptance_days
    cert.production_use_implies_acceptance = payload.production_use_implies_acceptance

    raw = (
        f"{cert.certificate_code}|{cert.release_version}|{cert.artifact_sha256}|"
        f"{cert.qualified_seal_id}|{cert.acceptance_disposition}|{cert.uat_result_summary}|{cert_ts.isoformat()}"
    )
    cert.certificate_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    db.commit()
    return {
        "certificate_code": cert.certificate_code,
        "certificate_hash": cert.certificate_hash,
        "acceptance_disposition": cert.acceptance_disposition,
        "open_risks_count": len(snapshot),
    }


def _collect_acta_context(db: Session, proj: Project, cert: AcceptanceCertificate) -> dict:
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    dept = db.get(Department, proj.department_id)
    uat_plan = db.scalar(select(UatPlan).where(UatPlan.project_id == proj.id))
    uat_scripts = (
        db.scalars(select(UatScript).where(UatScript.uat_plan_id == uat_plan.id).order_by(UatScript.id)).all()
        if uat_plan
        else []
    )
    reqs = {r.id: r.req_code for r in db.scalars(select(Requirement).where(Requirement.project_id == proj.id)).all()}
    artifacts = db.scalars(select(DeliveryArtifact).where(DeliveryArtifact.project_id == proj.id).order_by(DeliveryArtifact.id)).all()
    logs = db.scalars(select(ArtifactAccessLog).where(ArtifactAccessLog.project_id == proj.id).order_by(ArtifactAccessLog.accessed_at_utc.desc()).limit(30)).all()
    return {
        "users": users,
        "dept_name": dept.name if dept else "",
        "owner_name": users.get(proj.business_owner_id, "Propietario de Negocio"),
        "dev_name": users.get(proj.assigned_developer_id, "Desarrollador Interno"),
        "uat_plan": uat_plan,
        "uat_scripts": uat_scripts,
        "reqs": reqs,
        "artifacts": artifacts,
        "logs": logs,
        "modules": json.loads(cert.modules_included_json or "[]"),
        "attached_docs": json.loads(cert.attached_docs_json or "[]"),
        "reservations": json.loads(cert.pending_reservations_json or "[]"),
        "open_risks": json.loads(cert.open_risks_snapshot_json or "[]"),
        "pkg_name": cert.package_file_name or f"{proj.project_code}_v{cert.release_version}.zip",
        "cert_ts": (cert.certified_at_utc or cert.release_timestamp_utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
    }


@router.get("/acceptance-certificate/export/word")
def export_acceptance_certificate_word(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Exporta el Acta de Aceptación (Entrega-Recepción) en Word (.doc) estructurada en los 5 bloques oficiales."""
    proj = _get_proj(db, project_id)
    cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == proj.id))
    if not cert:
        raise HTTPException(status_code=404, detail="Genere primero el Acta de Aceptación antes de exportarla.")

    ctx = _collect_acta_context(db, proj, cert)
    users = ctx["users"]
    uat_plan = ctx["uat_plan"]

    def _esc(val: str) -> str:
        return (val or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    uat_rows = "".join(
        f"<tr><td><b>{_esc(s.script_code)}</b> ({_esc(ctx['reqs'].get(s.requirement_id, ''))})</td>"
        f"<td>{_esc(s.title)}</td><td>{_esc(s.expected_result)}</td>"
        f"<td><b>{_esc(s.execution_status)}</b></td><td>{_esc(s.evidence_notes)}</td></tr>"
        for s in ctx["uat_scripts"]
    ) or "<tr><td colspan='5'>Resumen UAT consolidado en el acta.</td></tr>"

    art_rows = "".join(
        f"<tr><td>{_esc(a.file_name)}</td><td>{_esc(a.artifact_type)}</td><td>v{_esc(a.release_version)}</td>"
        f"<td style='font-family:Consolas,monospace;font-size:8.5pt;word-break:break-all;'>{_esc(a.sha256_hash)}</td>"
        f"<td>{_esc(a.tsa_provider or a.certification_method)} {_esc(a.qualified_seal_id)}</td><td>{a.download_count}</td></tr>"
        for a in ctx["artifacts"]
    ) or "<tr><td colspan='6'>Paquete principal certificado en Bloque 2.</td></tr>"

    risk_snap_rows = "".join(
        f"<tr><td>{_esc(rk.get('category',''))}</td><td><b>{_esc(rk.get('title',''))}</b></td>"
        f"<td><b>{rk.get('score','')}</b> ({_esc(rk.get('classification',''))})</td>"
        f"<td>{_esc(rk.get('owner',''))}: {_esc(rk.get('mitigation',''))}</td></tr>"
        for rk in ctx["open_risks"]
    ) or "<tr><td colspan='4'>Sin riesgos abiertos ni deuda técnica pendiente al cierre.</td></tr>"

    res_rows = "".join(
        f"<tr><td>{_esc(r.get('defect', ''))}</td><td>{_esc(r.get('deadline', ''))}</td><td>{_esc(r.get('owner', ''))}</td></tr>"
        for r in ctx["reservations"]
    ) or "<tr><td colspan='3'>Sin reservas ni defectos menores pendientes.</td></tr>"

    log_rows = "".join(
        f"<tr><td>{lg.accessed_at_utc.strftime('%Y-%m-%d %H:%M UTC')}</td><td>{_esc(lg.actor_name)}</td>"
        f"<td><b>{_esc(lg.access_type)}</b></td><td>{_esc(lg.notes)}</td></tr>"
        for lg in ctx["logs"]
    ) or "<tr><td colspan='4'>Sin eventos registrados en Sala de Datos.</td></tr>"

    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>{_esc(cert.certificate_code)}</title>
<style>
  body {{ font-family: Calibri, Arial, sans-serif; color: #172b4d; font-size: 10.5pt; margin: 28px; }}
  h1 {{ color: #0052cc; border-bottom: 2px solid #0052cc; padding-bottom: 6px; }}
  h2 {{ color: #172b4d; background: #f4f5f7; padding: 6px 10px; border-left: 4px solid #0052cc; margin-top: 20px; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9pt; }}
  th, td {{ border: 1px solid #c1c7d0; padding: 6px 8px; text-align: left; vertical-align: top; }}
  th {{ background: #deebff; color: #0747a6; }}
  .hash-box {{ background: #f4f5f7; border: 1px solid #0052cc; padding: 10px; font-family: Consolas, monospace; font-size: 9.5pt; word-break: break-all; }}
</style></head><body>
  <h1>Acta de Aceptación y Entrega-Recepción — {_esc(cert.certificate_code)}</h1>

  <h2>1. Identificación del Proyecto y de las Partes</h2>
  <table>
    <tr><th>Proyecto</th><td>{_esc(proj.project_code)} — {_esc(proj.title)}</td><th>Fecha de Entrega</th><td>{ctx['cert_ts']}</td></tr>
    <tr><th>Propietario de Negocio / Sistema</th><td>{_esc(ctx['owner_name'])}</td><th>Organización / Depto</th><td>{_esc(cert.business_owner_org or ctx['dept_name'])}</td></tr>
    <tr><th>Responsable Técnico Receptor</th><td>{_esc(cert.incoming_tech_lead_name or 'Por designar')}</td><th>Organización Receptora</th><td>{_esc(cert.incoming_tech_lead_org)}</td></tr>
    <tr><th>Contacto Técnico Saliente</th><td>{_esc(ctx['dev_name'])}</td><th>Organización Saliente</th><td>{_esc(cert.outgoing_tech_org)}</td></tr>
  </table>

  <h2>2. Identificación Exacta de la Versión, Entregables y Hash SHA-256</h2>
  <table>
    <tr><th>Versión Exacta</th><td><b>v{_esc(cert.release_version)}</b></td><th>Paquete Entregado</th><td>{_esc(ctx['pkg_name'])}</td></tr>
    <tr><th>Módulos Incluidos</th><td colspan="3">{_esc(', '.join(ctx['modules']) if ctx['modules'] else 'Todos los módulos del alcance pactado')}</td></tr>
    <tr><th>Documentación Adjunta</th><td colspan="3">{_esc(', '.join(ctx['attached_docs']) if ctx['attached_docs'] else 'Manual de usuario, SDD/OpenAPI, runbooks y dossier de handoff')}</td></tr>
    <tr><th>Método y Sello eIDAS</th><td colspan="3">{_esc(cert.certification_method)} · {_esc(cert.tsa_provider or 'Estándar FIPS 180-4')} {_esc(cert.qualified_seal_id)} ({ctx['cert_ts']})</td></tr>
  </table>
  <div class="hash-box" style="margin-top:8px;"><b>Hash SHA-256 (NIST FIPS 180-4):</b> {_esc(cert.artifact_sha256)}<br/><b>Sello del Acta:</b> {_esc(cert.certificate_hash)}</div>
  <p style="font-size:9pt;"><b>Verificación independiente:</b> Windows: <code>Get-FileHash -Algorithm SHA256 ".\\{_esc(ctx['pkg_name'])}"</code> · macOS: <code>shasum -a 256 "{_esc(ctx['pkg_name'])}"</code> · Linux: <code>sha256sum "{_esc(ctx['pkg_name'])}"</code></p>
  <table><thead><tr><th>Archivo Sala de Datos</th><th>Tipo</th><th>Versión</th><th>Hash SHA-256</th><th>Certificación / eIDAS</th><th>Descargas</th></tr></thead><tbody>{art_rows}</tbody></table>

  <h2>3. Criterios de Aceptación y Resultado de las Pruebas UAT</h2>
  <p><b>Criterios previos pactados:</b> Alcance completo ({'Sí' if not uat_plan or uat_plan.crit_all_scope_included else 'No'}) · Lista de pruebas en entorno definido ({'Sí' if not uat_plan or uat_plan.crit_test_list_passed else 'No'}) · Límite tiempo de respuesta: &le; {uat_plan.crit_max_response_ms if uat_plan else 800} ms · Ausencia de defectos bloqueantes ({'Sí' if not uat_plan or uat_plan.crit_zero_blockers else 'No'}).</p>
  <p><b>Resumen UAT:</b> {_esc(cert.uat_result_summary)}</p>
  <table><thead><tr><th>Prueba / RTM</th><th>Nombre de la Prueba</th><th>Resultado Esperado</th><th>Estado</th><th>Evidencia</th></tr></thead><tbody>{uat_rows}</tbody></table>

  <h2>4. Reservas, Defectos Pendientes y Riesgos Abiertos (5×5)</h2>
  <p><b>Reservas o defectos menores pendientes con plazo:</b></p>
  <table><thead><tr><th>Reserva / Defecto Menor</th><th>Plazo de Corrección</th><th>Responsable</th></tr></thead><tbody>{res_rows}</tbody></table>
  <p><b>Riesgos abiertos y deuda técnica heredada (Crítico 15–25 · Alto 10–14 · Moderado 5–9 · Bajo 1–4):</b></p>
  <table><thead><tr><th>Categoría</th><th>Elemento</th><th>P × I</th><th>Responsable y Plan de Gestión</th></tr></thead><tbody>{risk_snap_rows}</tbody></table>

  <h2>5. Resolución, Reglas de Cierre y Cuadro de Firmas</h2>
  <p><b>Disposición Global:</b> <b>{_esc(cert.acceptance_disposition)}</b></p>
  <table>
    <thead><tr><th>Rol / Parte</th><th>Nombre</th><th>Organización</th><th>Resolución</th><th>Fecha Firma</th><th>Firma</th></tr></thead>
    <tbody>
      <tr>
        <td><b>Propietario de Negocio / Sistema</b></td>
        <td>{_esc(users.get(cert.dept_signed_by, ctx['owner_name']))}</td>
        <td>{_esc(cert.business_owner_org or ctx['dept_name'])}</td>
        <td><b>{_esc(cert.business_owner_resolution)}</b></td>
        <td>{cert.dept_signed_at.strftime('%Y-%m-%d %H:%M UTC') if cert.dept_signed_at else 'Pendiente'}</td>
        <td>{'✓ Firmado digitalmente' if cert.dept_signed_at else '__________________'}</td>
      </tr>
      <tr>
        <td><b>Responsable Técnico Receptor</b></td>
        <td>{_esc(users.get(cert.pmo_signed_by, cert.incoming_tech_lead_name or 'Responsable Receptor'))}</td>
        <td>{_esc(cert.incoming_tech_lead_org)}</td>
        <td><b>{_esc(cert.incoming_tech_resolution)}</b></td>
        <td>{cert.pmo_signed_at.strftime('%Y-%m-%d %H:%M UTC') if cert.pmo_signed_at else 'Pendiente'}</td>
        <td>{'✓ Firmado digitalmente' if cert.pmo_signed_at else '__________________'}</td>
      </tr>
      <tr>
        <td><b>Contacto Técnico Saliente</b></td>
        <td>{_esc(users.get(cert.dev_signed_by, ctx['dev_name']))}</td>
        <td>{_esc(cert.outgoing_tech_org)}</td>
        <td><b>{_esc(cert.outgoing_tech_resolution)}</b></td>
        <td>{cert.dev_signed_at.strftime('%Y-%m-%d %H:%M UTC') if cert.dev_signed_at else 'Pendiente'}</td>
        <td>{'✓ Firmado digitalmente' if cert.dev_signed_at else '__________________'}</td>
      </tr>
    </tbody>
  </table>
  <p style="margin-top:12px;"><b>Condiciones posteriores al cierre:</b></p>
  <ul>
    <li><b>Soporte post-traspaso:</b> {_esc(cert.post_handoff_support_clause)}</li>
    <li><b>Aceptación por puesta en producción / silencio:</b> {'La puesta en producción sin reservas escritas implica la aceptación formal de la entrega.' if cert.production_use_implies_acceptance else 'Requiere firma explícita previa a puesta en producción.'} Plazo máximo de respuesta del departamento receptor: <b>{cert.tacit_acceptance_days} días hábiles</b> desde la entrega certificada.</li>
  </ul>
  <p style="font-size:8.5pt;color:#5e6c84;">Audit Trail reciente de Sala de Datos:</p>
  <table><thead><tr><th>Fecha UTC</th><th>Actor</th><th>Evento</th><th>Detalle</th></tr></thead><tbody>{log_rows}</tbody></table>
</body></html>"""

    return Response(
        content=html.encode("utf-8"),
        media_type="application/msword; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{cert.certificate_code}_SHA256.doc"'},
    )


@router.get("/acceptance-certificate/export/markdown")
def export_acceptance_certificate_markdown(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Exporta el Acta de Aceptación en Markdown (.md) lista para versionar en Git junto al release."""
    proj = _get_proj(db, project_id)
    cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == proj.id))
    if not cert:
        raise HTTPException(status_code=404, detail="Genere primero el Acta de Aceptación antes de exportarla.")

    ctx = _collect_acta_context(db, proj, cert)
    users = ctx["users"]
    uat_plan = ctx["uat_plan"]

    uat_md = "\n".join(
        f"| {s.script_code} ({ctx['reqs'].get(s.requirement_id, '')}) | {s.title} | {s.execution_status} | {s.evidence_notes or '—'} |"
        for s in ctx["uat_scripts"]
    ) or "| — | Resumen UAT consolidado | PASSED | Ver resumen |"

    res_md = "\n".join(
        f"| {r.get('defect', '')} | {r.get('deadline', '')} | {r.get('owner', '')} |" for r in ctx["reservations"]
    ) or "| Sin reservas ni defectos menores pendientes | — | — |"

    risk_md = "\n".join(
        f"| {rk.get('category', '')} | {rk.get('title', '')} | {rk.get('score', '')} ({rk.get('classification', '')}) | {rk.get('owner', '')}: {rk.get('mitigation', '')} |"
        for rk in ctx["open_risks"]
    ) or "| — | Sin riesgos abiertos ni deuda técnica pendiente | — | — |"

    md = f"""# Acta de Aceptación y Entrega-Recepción — {cert.certificate_code}

## 1. Identificación del Proyecto y de las Partes

| Campo | Detalle |
| :--- | :--- |
| **Proyecto** | `{proj.project_code}` — {proj.title} |
| **Fecha de Entrega / Certificación** | {ctx['cert_ts']} |
| **Propietario de Negocio / Sistema** | {ctx['owner_name']} ({cert.business_owner_org or ctx['dept_name']}) |
| **Responsable Técnico Receptor** | {cert.incoming_tech_lead_name or 'Por designar'} ({cert.incoming_tech_lead_org}) |
| **Contacto Técnico Saliente** | {ctx['dev_name']} ({cert.outgoing_tech_org}) |

## 2. Identificación Exacta de la Versión y Entregables

- **Versión exacta:** `v{cert.release_version}`
- **Paquete entregado:** `{ctx['pkg_name']}`
- **Módulos incluidos:** {', '.join(ctx['modules']) if ctx['modules'] else 'Alcance completo pactado'}
- **Documentación adjunta:** {', '.join(ctx['attached_docs']) if ctx['attached_docs'] else 'Manual de usuario, SDD/OpenAPI, runbooks y dossier de handoff'}
- **Hash SHA-256 (NIST FIPS 180-4):** `{cert.artifact_sha256}`
- **Certificación / Sello eIDAS:** {cert.certification_method} · {cert.tsa_provider or 'Estándar local'} {cert.qualified_seal_id}
- **Sello del Acta:** `{cert.certificate_hash}`

Verificación independiente por el receptor:
- Windows: `Get-FileHash -Algorithm SHA256 ".\\{ctx['pkg_name']}"`
- macOS: `shasum -a 256 "{ctx['pkg_name']}"`
- Linux: `sha256sum "{ctx['pkg_name']}"`

## 3. Criterios de Aceptación y Resultado de las Pruebas (UAT)

- **Criterios previos:** Alcance completo ({'Sí' if not uat_plan or uat_plan.crit_all_scope_included else 'No'}) · Lista de pruebas aprobada ({'Sí' if not uat_plan or uat_plan.crit_test_list_passed else 'No'}) · Límite tiempo de respuesta `<= {uat_plan.crit_max_response_ms if uat_plan else 800} ms` · 0 defectos bloqueantes.
- **Resumen UAT:** {cert.uat_result_summary}

| Prueba / RTM | Nombre | Resultado | Evidencia |
| :--- | :--- | :--- | :--- |
{uat_md}

## 4. Reservas, Defectos Pendientes y Riesgos Abiertos (5×5)

### Reservas y plazos
| Reserva / Defecto Menor | Plazo de Corrección | Responsable |
| :--- | :--- | :--- |
{res_md}

### Riesgos abiertos y deuda técnica (Crítico 15–25 · Alto 10–14 · Moderado 5–9 · Bajo 1–4)
| Categoría | Elemento | P × I | Responsable y Plan |
| :--- | :--- | :--- | :--- |
{risk_md}

## 5. Resolución, Reglas de Cierre y Firmas

**Disposición global:** `{cert.acceptance_disposition}`

| Perfil | Nombre | Organización | Resolución | Fecha Firma | Estado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Propietario de Negocio** | {users.get(cert.dept_signed_by, ctx['owner_name'])} | {cert.business_owner_org or ctx['dept_name']} | **{cert.business_owner_resolution}** | {cert.dept_signed_at.strftime('%Y-%m-%d %H:%M UTC') if cert.dept_signed_at else 'Pendiente'} | {'Firmado' if cert.dept_signed_at else 'Pendiente'} |
| **Responsable Técnico Receptor** | {users.get(cert.pmo_signed_by, cert.incoming_tech_lead_name or 'Responsable Receptor')} | {cert.incoming_tech_lead_org} | **{cert.incoming_tech_resolution}** | {cert.pmo_signed_at.strftime('%Y-%m-%d %H:%M UTC') if cert.pmo_signed_at else 'Pendiente'} | {'Firmado' if cert.pmo_signed_at else 'Pendiente'} |
| **Contacto Técnico Saliente** | {users.get(cert.dev_signed_by, ctx['dev_name'])} | {cert.outgoing_tech_org} | **{cert.outgoing_tech_resolution}** | {cert.dev_signed_at.strftime('%Y-%m-%d %H:%M UTC') if cert.dev_signed_at else 'Pendiente'} | {'Firmado' if cert.dev_signed_at else 'Pendiente'} |

### Condiciones posteriores
- **Soporte post-traspaso:** {cert.post_handoff_support_clause}
- **Reglas de aceptación:** {'La puesta en producción sin reservas implica aceptación formal.' if cert.production_use_implies_acceptance else 'Requiere firma previa explícita.'} Plazo de respuesta sin reservas: **{cert.tacit_acceptance_days} días hábiles**.
"""

    return Response(
        content=md.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{cert.certificate_code}_SHA256.md"'},
    )


def _register_delivery_artifact(
    db: Session,
    proj: Project,
    payload: DeliveryArtifactCreate,
    *,
    actor_id: int | None,
    actor_name: str,
) -> DeliveryArtifact:
    if not re.fullmatch(r"[0-9a-fA-F]{64}", payload.sha256_hash):
        raise HTTPException(
            status_code=400,
            detail="El hash SHA-256 debe tener exactamente 64 caracteres hexadecimales (NIST FIPS 180-4).",
        )
    now = datetime.now(timezone.utc)
    cert_ts = payload.certified_at_utc or now
    artifact = DeliveryArtifact(
        project_id=proj.id,
        release_version=payload.release_version.strip(),
        file_name=payload.file_name.strip(),
        artifact_type=payload.artifact_type,
        file_size_bytes=payload.file_size_bytes,
        sha256_hash=payload.sha256_hash.lower(),
        modules_included_json=json.dumps(payload.modules_included, ensure_ascii=False),
        changelog_notes=payload.changelog_notes.strip(),
        certification_method=payload.certification_method,
        tsa_provider=payload.tsa_provider.strip(),
        qualified_seal_id=payload.qualified_seal_id.strip(),
        certified_at_utc=cert_ts,
        registered_by=actor_id,
    )
    db.add(artifact)
    db.flush()

    db.add(
        ArtifactAccessLog(
            artifact_id=artifact.id,
            project_id=proj.id,
            actor_id=actor_id,
            actor_name=actor_name,
            access_type="REGISTERED",
            client_computed_sha256=artifact.sha256_hash,
            matched=True,
            notes=f"Registrado vía {artifact.certification_method}" + (f" · Sello eIDAS: {artifact.qualified_seal_id}" if artifact.qualified_seal_id else ""),
            accessed_at_utc=now,
        )
    )

    # Vincular automáticamente al Acta de Aceptación si se solicita y es el paquete principal
    if payload.auto_link_certificate:
        cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == proj.id))
        if not cert:
            cert = AcceptanceCertificate(
                project_id=proj.id,
                certificate_code=f"ACTA-{proj.project_code}",
                release_version=artifact.release_version,
                artifact_sha256=artifact.sha256_hash,
                release_timestamp_utc=now,
                uat_result_summary="Pendiente completar resumen UAT y firmas de conformidad.",
            )
            db.add(cert)
        else:
            cert.release_version = artifact.release_version
            cert.artifact_sha256 = artifact.sha256_hash
            cert.release_timestamp_utc = now
        cert.package_file_name = artifact.file_name
        cert.modules_included_json = artifact.modules_included_json
        cert.changelog_summary = artifact.changelog_notes
        cert.certification_method = artifact.certification_method
        cert.tsa_provider = artifact.tsa_provider
        cert.qualified_seal_id = artifact.qualified_seal_id
        cert.certified_at_utc = cert_ts
        raw = f"{cert.certificate_code}|{cert.release_version}|{cert.artifact_sha256}|{cert.qualified_seal_id}|{cert_ts.isoformat()}"
        cert.certificate_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()

    log_audit(
        db,
        entity_type="DELIVERY_ARTIFACT",
        entity_id=artifact.id,
        project_id=proj.id,
        action="DELIVERY_SHA256_REGISTERED",
        actor_id=actor_id,
        metadata={"file_name": artifact.file_name, "version": artifact.release_version, "sha256": artifact.sha256_hash},
    )
    return artifact


@router.post("/data-room/artifacts", status_code=status.HTTP_201_CREATED)
def register_data_room_artifact(
    project_id: int,
    payload: DeliveryArtifactCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra el hash SHA-256 de un paquete o documento en la Sala de Datos Certificada sin subir el código fuente."""
    require_roles(user, ["INTERNAL_DEVELOPER", "PMO_EXECUTIVE"], "registrar artefactos SHA-256 en la Sala de Datos Certificada")
    proj = _get_proj(db, project_id)
    artifact = _register_delivery_artifact(db, proj, payload, actor_id=user.id, actor_name=user.full_name)
    db.commit()
    return {"id": artifact.id, "file_name": artifact.file_name, "sha256_hash": artifact.sha256_hash, "certified_at_utc": artifact.certified_at_utc.isoformat()}


@router.post("/data-room/artifacts/{artifact_id}/access", status_code=status.HTTP_201_CREATED)
def record_data_room_access(
    project_id: int,
    artifact_id: int,
    payload: ArtifactAccessRecord,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra en el audit trail quién visualizó o descargó un archivo de la Sala de Datos Certificada."""
    artifact = db.get(DeliveryArtifact, artifact_id)
    if not artifact or artifact.project_id != project_id:
        raise HTTPException(status_code=404, detail="Artefacto no encontrado en la Sala de Datos")
    if payload.access_type not in ("VIEWED", "DOWNLOADED"):
        raise HTTPException(status_code=400, detail="Tipo de acceso inválido (VIEWED o DOWNLOADED).")
    if payload.access_type == "DOWNLOADED":
        artifact.download_count += 1
    entry = ArtifactAccessLog(
        artifact_id=artifact.id,
        project_id=project_id,
        actor_id=user.id,
        actor_name=user.full_name,
        access_type=payload.access_type,
        notes=payload.notes.strip() or f"{payload.access_type} registrado por {user.full_name}",
    )
    db.add(entry)
    db.commit()
    return {"id": entry.id, "access_type": entry.access_type, "download_count": artifact.download_count}


@router.post("/data-room/artifacts/{artifact_id}/verify")
def verify_data_room_artifact(
    project_id: int,
    artifact_id: int,
    payload: ArtifactVerifyRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Verificación independiente por el receptor: compara su hash SHA-256 local contra el certificado y registra el resultado."""
    artifact = db.get(DeliveryArtifact, artifact_id)
    if not artifact or artifact.project_id != project_id:
        raise HTTPException(status_code=404, detail="Artefacto no encontrado")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", payload.client_computed_sha256):
        raise HTTPException(status_code=400, detail="El hash SHA-256 introducido debe tener 64 caracteres hexadecimales.")

    candidate = payload.client_computed_sha256.lower()
    is_match = hmac.compare_digest(candidate, artifact.sha256_hash.lower())
    entry = ArtifactAccessLog(
        artifact_id=artifact.id,
        project_id=project_id,
        actor_id=user.id,
        actor_name=user.full_name,
        access_type="VERIFIED_MATCH" if is_match else "VERIFIED_MISMATCH",
        client_computed_sha256=candidate,
        matched=is_match,
        notes=payload.notes.strip() or ("Coincidencia exacta byte a byte (FIPS 180-4)." if is_match else "ALERTA: El hash no coincide; el archivo difiere de la versión certificada."),
    )
    db.add(entry)
    db.commit()
    return {
        "matched": is_match,
        "expected_sha256": artifact.sha256_hash,
        "provided_sha256": candidate,
        "verdict": "INTEGRIDAD CONFIRMADA: El archivo coincide byte a byte con la versión certificada."
        if is_match
        else "ALERTA DE INTEGRIDAD: El hash NO coincide. Al menos un byte difiere del paquete certificado.",
    }


@cicd_router.post("/api/cicd/projects/{project_code}/deliveries", status_code=status.HTTP_201_CREATED)
def cicd_register_delivery_hash(
    project_code: str,
    payload: DeliveryArtifactCreate,
    x_cicd_token: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    """Endpoint automatizado para pipelines CI/CD (GitHub Actions / GitLab CI) que registra el hash SHA-256 al publicar un release."""
    cfg = get_config_value(db, "integrations_settings", {})
    expected_token = cfg.get("cicd_ingest_token") or ""
    if expected_token and not hmac.compare_digest(x_cicd_token or "", expected_token):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token X-CICD-Token inválido")

    proj = db.scalar(select(Project).where(Project.project_code == project_code))
    if not proj:
        raise HTTPException(status_code=404, detail=f"Proyecto '{project_code}' no encontrado")

    if payload.certification_method == "LOCAL_CLIENT_HASH":
        payload.certification_method = "EIDAS_QUALIFIED_SEAL" if payload.qualified_seal_id else "CICD_PIPELINE_API"

    artifact = _register_delivery_artifact(db, proj, payload, actor_id=None, actor_name="CI/CD Pipeline")
    dispatch_event(
        db,
        event_type="CICD_DELIVERY_HASH_CERTIFIED",
        subject=f"[{proj.project_code}] Paquete v{artifact.release_version} certificado con SHA-256 vía CI/CD",
        payload={"project_code": proj.project_code, "file_name": artifact.file_name, "sha256_hash": artifact.sha256_hash},
        project_id=proj.id,
    )
    db.commit()
    return {
        "status": "certified",
        "project_code": proj.project_code,
        "artifact_id": artifact.id,
        "release_version": artifact.release_version,
        "sha256_hash": artifact.sha256_hash,
        "certification_method": artifact.certification_method,
        "auto_linked_certificate": payload.auto_link_certificate,
    }


@router.post("/acceptance-certificate/sign")
def sign_acceptance_certificate(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    proj = _get_proj(db, project_id)
    cert = db.scalar(select(AcceptanceCertificate).where(AcceptanceCertificate.project_id == proj.id))
    if not cert:
        raise HTTPException(status_code=404, detail="Genere primero el Acta de Aceptación.")
    now = datetime.now(timezone.utc)
    if user.role == "DEPARTMENT_REQUESTER":
        cert.dept_signed_by = user.id
        cert.dept_signed_at = now
    elif user.role == "INTERNAL_DEVELOPER":
        cert.dev_signed_by = user.id
        cert.dev_signed_at = now
    elif user.role == "PMO_EXECUTIVE":
        cert.pmo_signed_by = user.id
        cert.pmo_signed_at = now
    else:
        raise HTTPException(status_code=403, detail="Rol no autorizado para firmar el Acta.")

    log_audit(
        db,
        entity_type="ACCEPTANCE_CERTIFICATE",
        entity_id=cert.id,
        project_id=proj.id,
        action=f"CERTIFICATE_SIGNED_{user.role}",
        actor_id=user.id,
        metadata={"artifact_sha256": cert.artifact_sha256},
    )
    db.commit()
    return {
        "certificate_code": cert.certificate_code,
        "dept_signed": cert.dept_signed_at is not None,
        "dev_signed": cert.dev_signed_at is not None,
        "pmo_signed": cert.pmo_signed_at is not None,
    }


# --- Endpoints Gestión del Cambio y Adopción (PMI Galicia) ---

@router.post("/change-management", status_code=status.HTTP_201_CREATED)
def add_change_mgmt_activity(
    project_id: int,
    payload: ChangeMgmtCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    proj = _get_proj(db, project_id)
    if payload.activity_type not in ("TRAINING_SESSION", "ADOPTION_BARRIER", "ADOPTION_VERIFICATION", "LISTENING_WORKSHOP"):
        raise HTTPException(
            status_code=400,
            detail="Tipo inválido (TRAINING_SESSION, LISTENING_WORKSHOP, ADOPTION_BARRIER, ADOPTION_VERIFICATION).",
        )
    if payload.activity_type == "ADOPTION_VERIFICATION":
        require_roles(
            user,
            ["DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"],
            "verificar la adopción operativa real en el departamento",
        )
    act = ChangeMgmtActivity(
        project_id=proj.id,
        activity_type=payload.activity_type,
        title=payload.title.strip(),
        description=payload.description.strip(),
        activity_date=payload.activity_date,
        attendees_count=payload.attendees_count,
        adoption_metric_pct=payload.adoption_metric_pct,
        barrier_status=payload.barrier_status if payload.activity_type == "ADOPTION_BARRIER" else "RESOLVED",
        verified_by=user.id if payload.activity_type == "ADOPTION_VERIFICATION" else None,
    )
    db.add(act)
    db.commit()
    db.refresh(act)
    return {"id": act.id, "activity_type": act.activity_type}


@router.put("/change-management/{activity_id}/barrier")
def resolve_adoption_barrier(
    project_id: int,
    activity_id: int,
    payload: BarrierStatusUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    act = db.get(ChangeMgmtActivity, activity_id)
    if not act or act.project_id != project_id:
        raise HTTPException(status_code=404, detail="Registro no encontrado")
    act.barrier_status = payload.barrier_status
    db.commit()
    return {"id": act.id, "barrier_status": act.barrier_status}


@router.put("/post-implementation")
def upsert_post_implementation_assessment(
    project_id: int,
    payload: PostImplementationUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Registra los 3 bloques de medición de adopción real, evaluación post-implantación frente al negocio y señales operativas/DORA."""
    proj = _get_proj(db, project_id)
    rec = db.scalar(
        select(PostImplementationAssessment).where(PostImplementationAssessment.project_id == proj.id)
    )
    if not rec:
        rec = PostImplementationAssessment(project_id=proj.id)
        db.add(rec)

    for k, v in payload.model_dump().items():
        setattr(rec, k, v.strip() if isinstance(v, str) else v)

    rec.evaluated_by = user.id
    rec.evaluated_at = datetime.now(timezone.utc)
    if user.role in ("DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"):
        rec.business_confirmed_by = user.id
        rec.business_confirmed_at = datetime.now(timezone.utc)

    log_audit(
        db,
        entity_type="POST_IMPLEMENTATION",
        entity_id=proj.id,
        project_id=proj.id,
        action="POST_IMPL_ASSESSMENT_SAVED",
        actor_id=user.id,
        metadata={
            "usage_rate_pct": rec.usage_rate_pct,
            "perception_score": rec.change_perception_score,
            "support_tickets": rec.support_tickets_count,
            "availability_pct": rec.availability_pct,
        },
    )
    db.commit()
    return {
        "project_id": proj.id,
        "usage_rate_pct": rec.usage_rate_pct,
        "change_perception_score": rec.change_perception_score,
        "business_confirmed": rec.business_confirmed_at is not None,
    }


@router.post("/post-implementation/confirm")
def confirm_post_implementation_business(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Confirmación formal de adopción real y beneficios de negocio (SoD: Departamento Solicitante o PMO)."""
    require_roles(
        user,
        ["DEPARTMENT_REQUESTER", "PMO_EXECUTIVE"],
        "confirmar formalmente la adopción real y resultados post-implantación",
    )
    proj = _get_proj(db, project_id)
    rec = db.scalar(
        select(PostImplementationAssessment).where(PostImplementationAssessment.project_id == proj.id)
    )
    if not rec:
        raise HTTPException(status_code=400, detail="Registre primero la evaluación de adopción en 3 bloques.")
    rec.business_confirmed_by = user.id
    rec.business_confirmed_at = datetime.now(timezone.utc)
    log_audit(
        db,
        entity_type="POST_IMPLEMENTATION",
        entity_id=rec.id,
        project_id=proj.id,
        action="ADOPTION_BUSINESS_CONFIRMED",
        actor_id=user.id,
        metadata={"usage_rate_pct": rec.usage_rate_pct},
    )
    db.commit()
    return {"business_confirmed": True, "confirmed_by": user.full_name}


@router.get("/post-implementation/export/word")
def export_post_implementation_word(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Exporta el Informe de Adopción Real y Evaluación Post-Implantación (.doc) comparando caso de negocio vs. resultados reales y métricas DORA."""
    proj = _get_proj(db, project_id)
    rec = db.scalar(
        select(PostImplementationAssessment).where(PostImplementationAssessment.project_id == proj.id)
    )
    if not rec:
        raise HTTPException(status_code=404, detail="Registre primero la evaluación de adopción y post-implantación.")
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    intake = proj.intake

    def _esc(val: str) -> str:
        return (val or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    html = f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><title>Informe Adopción y Post-Implantación — {_esc(proj.project_code)}</title>
<style>
  body {{ font-family: Calibri, Arial, sans-serif; color: #172b4d; font-size: 10.5pt; margin: 28px; }}
  h1 {{ color: #0052cc; border-bottom: 2px solid #0052cc; padding-bottom: 6px; }}
  h2 {{ color: #172b4d; background: #f4f5f7; padding: 6px 10px; border-left: 4px solid #0052cc; margin-top: 20px; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9.5pt; }}
  th, td {{ border: 1px solid #c1c7d0; padding: 6px 8px; text-align: left; vertical-align: top; }}
  th {{ background: #deebff; color: #0747a6; }}
</style></head><body>
  <h1>Informe de Adopción Real y Evaluación Post-Implantación — {_esc(proj.project_code)}</h1>
  <table>
    <tr><th>Proyecto</th><td>{_esc(proj.title)}</td><th>Evaluado por</th><td>{_esc(users.get(rec.evaluated_by, ''))}</td></tr>
    <tr><th>Confirmación Negocio</th><td>{_esc(users.get(rec.business_confirmed_by, 'Pendiente'))}</td><th>Fecha Confirmación</th><td>{rec.business_confirmed_at.strftime('%Y-%m-%d %H:%M UTC') if rec.business_confirmed_at else 'Pendiente'}</td></tr>
  </table>

  <h2>1. Indicadores Directos de Adopción (Gestión del Cambio)</h2>
  <table>
    <tr><th>Tasa de Uso Real</th><td><b>{rec.usage_rate_pct:.1f}%</b> — {_esc(rec.usage_frequency_notes)}</td></tr>
    <tr><th>Percepción del Cambio</th><td><b>{rec.change_perception_score:.1f} / 5.0</b></td></tr>
    <tr><th>Espacios de Escucha y Co-creación</th><td>{_esc(rec.listening_cocreation_spaces)}</td></tr>
    <tr><th>Mejoras Observadas en Operativa Diaria</th><td>{_esc(rec.observed_improvements)}</td></tr>
  </table>

  <h2>2. Evaluación Post-Implantación frente al Negocio (Real vs. Previsto)</h2>
  <table>
    <tr><th>Caso de Negocio Previsto (Módulo 1)</th><td>{_esc((intake.business_case_time_saved + ' | ' + intake.business_case_value_added) if intake else '')}</td></tr>
    <tr><th>Beneficios Obtenidos Reales</th><td>{_esc(rec.benefits_achieved)}</td></tr>
    <tr><th>Eficacia y Eficiencia Logradas</th><td>{_esc(rec.process_efficacy_efficiency)}</td></tr>
    <tr><th>Cumplimiento Corporativo / Estabilidad</th><td>Cumplimiento: <b>{'Sí' if rec.corporate_compliance_ok else 'No'}</b> · Estabilidad: <b>{rec.system_stability_rating}/5</b></td></tr>
    <tr><th>Riesgos Mitigados Confirmados</th><td>{_esc(rec.mitigated_risks_summary)}</td></tr>
    <tr><th>Impactos Inesperados</th><td>{_esc(rec.unexpected_impacts or 'Ninguno reportado')}</td></tr>
    <tr><th>Plan de Acción Post-Arranque</th><td>{_esc(rec.post_launch_action_plan or 'Sin acciones pendientes')}</td></tr>
  </table>

  <h2>3. Señales Operativas, Piloto Beta y Métricas DORA</h2>
  <table>
    <tr><th>Piloto Beta Previo</th><td>{'Sí (' + str(rec.beta_pilot_users_count) + ' usuarios) — ' + _esc(rec.beta_pilot_findings) if rec.beta_pilot_conducted else 'No ejecutado'}</td></tr>
    <tr><th>Disponibilidad / Inactividad / Soporte</th><td>Disponibilidad: <b>{rec.availability_pct}%</b> · Inactividad: <b>{rec.downtime_minutes} min</b> · Tickets soporte: <b>{rec.support_tickets_count}</b></td></tr>
    <tr><th>Métricas DORA</th><td>Frecuencia despliegue: <b>{_esc(rec.dora_deployment_frequency)}</b> · Lead Time: <b>{rec.dora_lead_time_hours}h</b> · Tasa fallos cambio (CFR): <b>{rec.dora_change_failure_rate_pct}%</b> · MTTR: <b>{rec.dora_mttr_hours}h</b></td></tr>
  </table>
</body></html>"""

    return Response(
        content=html.encode("utf-8"),
        media_type="application/msword; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="Informe_Adopcion_{proj.project_code}.doc"'},
    )
