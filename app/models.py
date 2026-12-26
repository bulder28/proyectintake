"""Modelo relacional completo de los 5 módulos, gobernanza, RTM, auditoría e integraciones."""

from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Núcleo organizacional, configuración, auditoría e integraciones
# ---------------------------------------------------------------------------

class Department(Base):
    __tablename__ = "departments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    cost_center: Mapped[str] = mapped_column(String(50), default="CC-GEN")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    users: Mapped[list["User"]] = relationship(back_populates="department")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(160), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(140), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    # DEPARTMENT_REQUESTER | INTERNAL_DEVELOPER | PMO_EXECUTIVE
    role: Mapped[str] = mapped_column(String(40), nullable=False)
    department_id: Mapped[Optional[int]] = mapped_column(ForeignKey("departments.id"), nullable=True)
    hourly_internal_rate: Mapped[float] = mapped_column(Float, default=55.0)
    weekly_capacity_hours: Mapped[float] = mapped_column(Float, default=35.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    department: Mapped[Optional["Department"]] = relationship(back_populates="users")


class SystemConfig(Base):
    __tablename__ = "system_config"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value_json: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(String(255), default="")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    entity_type: Mapped[str] = mapped_column(String(60), nullable=False)
    entity_id: Mapped[int] = mapped_column(Integer, nullable=False)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id"), nullable=True)
    action: Mapped[str] = mapped_column(String(80), nullable=False)
    actor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    previous_state: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    new_state: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    metadata_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class IntegrationOutbox(Base):
    """Registro de notificaciones SMTP y eventos webhook (GitHub / Jira) en modo real o simulado."""

    __tablename__ = "integration_outbox"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    channel: Mapped[str] = mapped_column(String(30), nullable=False)  # EMAIL_SMTP | GITHUB_WEBHOOK | JIRA_WEBHOOK | IN_APP
    event_type: Mapped[str] = mapped_column(String(80), nullable=False)
    recipient_or_target: Mapped[str] = mapped_column(String(255), nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, default="{}")
    status: Mapped[str] = mapped_column(String(30), default="SIMULATED")  # SIMULATED | SENT | FAILED
    response_detail: Mapped[str] = mapped_column(Text, default="")
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# MÓDULO 1: Recepción de Peticiones (Project Intake) y Enrutamiento
# ---------------------------------------------------------------------------

class ProjectIntake(Base):
    __tablename__ = "project_intakes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id"), nullable=False)
    initiator_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    problem_description: Mapped[str] = mapped_column(Text, nullable=False)
    business_case_time_saved: Mapped[str] = mapped_column(Text, default="")
    business_case_value_added: Mapped[str] = mapped_column(Text, default="")
    business_case_risk_mitigation: Mapped[str] = mapped_column(Text, default="")
    expected_end_users_json: Mapped[str] = mapped_column(Text, default="[]")
    is_urgent: Mapped[bool] = mapped_column(Boolean, default=False)
    required_deadline: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    preliminary_research_completed: Mapped[bool] = mapped_column(Boolean, default=False)

    # Evaluación técnica y enrutamiento
    estimated_hours: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    affected_departments_count: Mapped[int] = mapped_column(Integer, default=1)
    cross_department_impact: Mapped[bool] = mapped_column(Boolean, default=False)
    requires_external_budget: Mapped[bool] = mapped_column(Boolean, default=False)
    flow_track: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)  # FAST_TRACK | FULL_FLOW

    # Máquina de estados de admisión
    # DRAFT_PRELIMINARY | FIRST_REVIEW | RETURNED_FOR_CORRECTION | SECOND_REVIEW |
    # EXECUTIVE_APPROVAL | REJECTED | APPROVED_IN_PORTFOLIO
    status: Mapped[str] = mapped_column(String(40), default="DRAFT_PRELIMINARY", nullable=False)

    first_reviewer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    first_review_notes: Mapped[str] = mapped_column(Text, default="")
    second_reviewer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    second_review_notes: Mapped[str] = mapped_column(Text, default="")
    technical_feasibility_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    capacity_validated: Mapped[bool] = mapped_column(Boolean, default=False)
    executive_approver_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    executive_decision_notes: Mapped[str] = mapped_column(Text, default="")
    rejection_reason: Mapped[str] = mapped_column(Text, default="")
    portfolio_priority_rank: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    preliminary_comments: Mapped[list["PreliminaryComment"]] = relationship(
        back_populates="intake", cascade="all, delete-orphan"
    )
    project: Mapped[Optional["Project"]] = relationship(back_populates="intake", uselist=False)


class PreliminaryComment(Base):
    __tablename__ = "preliminary_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    intake_id: Mapped[int] = mapped_column(ForeignKey("project_intakes.id", ondelete="CASCADE"), nullable=False)
    author_name: Mapped[str] = mapped_column(String(120), nullable=False)
    author_role: Mapped[str] = mapped_column(String(100), nullable=False)
    comment_text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    intake: Mapped["ProjectIntake"] = relationship(back_populates="preliminary_comments")


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False, index=True)
    intake_id: Mapped[int] = mapped_column(ForeignKey("project_intakes.id"), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id"), nullable=False)
    business_owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    assigned_developer_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    flow_track: Mapped[str] = mapped_column(String(20), nullable=False)
    portfolio_priority_rank: Mapped[int] = mapped_column(Integer, default=1)

    # M2_INITIATION | M3_PLANNING | M4_EXECUTION | M5_UAT | M5_DEPLOYMENT | M5_HANDOFF | M5_ADOPTION | CLOSED | CANCELLED
    lifecycle_phase: Mapped[str] = mapped_column(String(30), default="M2_INITIATION", nullable=False)

    # Planificación (Módulo 3)
    delivery_methodology: Mapped[str] = mapped_column(String(20), default="SCRUM")  # WATERFALL | SCRUM
    sprint_length_weeks: Mapped[int] = mapped_column(Integer, default=2)  # 2..4
    feature_freeze_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    target_go_live_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)

    # Líneas base y escudos
    scope_baseline_locked: Mapped[bool] = mapped_column(Boolean, default=False)
    plan_baseline_locked: Mapped[bool] = mapped_column(Boolean, default=False)
    baseline_hours: Mapped[float] = mapped_column(Float, default=0.0)
    baseline_cost: Mapped[float] = mapped_column(Float, default=0.0)
    internal_tests_passed: Mapped[bool] = mapped_column(Boolean, default=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    intake: Mapped["ProjectIntake"] = relationship(back_populates="project")


# ---------------------------------------------------------------------------
# MÓDULO 2: Inicio Formal, Alcance e Ingeniería de Requisitos
# ---------------------------------------------------------------------------

class ProjectCharter(Base):
    __tablename__ = "project_charters"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    objectives: Mapped[str] = mapped_column(Text, default="")
    preliminary_scope: Mapped[str] = mapped_column(Text, default="")
    explicit_exclusions: Mapped[str] = mapped_column(Text, default="")
    purpose: Mapped[str] = mapped_column(Text, default="")
    stakeholders_json: Mapped[str] = mapped_column(Text, default="[]")
    department_confirmed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    department_confirmed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    confirmation_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Requirement(Base):
    __tablename__ = "requirements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    req_code: Mapped[str] = mapped_column(String(30), nullable=False)
    # BUSINESS | USER | SYSTEM_FUNCTIONAL | SYSTEM_NON_FUNCTIONAL
    category: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)

    # Plantilla historia de usuario
    as_a_role: Mapped[str] = mapped_column(String(120), default="")
    i_want_feature: Mapped[str] = mapped_column(Text, default="")
    so_that_outcome: Mapped[str] = mapped_column(Text, default="")

    # Requisitos no funcionales
    nfr_type: Mapped[str] = mapped_column(String(40), default="")  # PERFORMANCE | RELIABILITY | SECURITY | COMPLIANCE
    objective_metric: Mapped[str] = mapped_column(String(200), default="")

    # 6 Criterios de calidad de Asana
    q_necessary: Mapped[bool] = mapped_column(Boolean, default=False)
    q_specific: Mapped[bool] = mapped_column(Boolean, default=False)
    q_understandable: Mapped[bool] = mapped_column(Boolean, default=False)
    q_accurate: Mapped[bool] = mapped_column(Boolean, default=False)
    q_feasible: Mapped[bool] = mapped_column(Boolean, default=False)
    q_testable: Mapped[bool] = mapped_column(Boolean, default=False)
    verification_criterion: Mapped[str] = mapped_column(Text, default="")
    ambiguity_warnings_json: Mapped[str] = mapped_column(Text, default="[]")

    # Priorización MoSCoW e Impacto vs Esfuerzo
    moscow_priority: Mapped[str] = mapped_column(String(20), default="MUST")  # MUST | SHOULD | COULD | WONT
    impact_score: Mapped[int] = mapped_column(Integer, default=3)  # 1..5
    effort_score: Mapped[int] = mapped_column(Integer, default=3)  # 1..5

    baseline_version: Mapped[int] = mapped_column(Integer, default=1)
    # DRAFT | APPROVED_BASELINE | DEFERRED | IMPLEMENTED | VERIFIED | SWAPPED_OUT
    status: Mapped[str] = mapped_column(String(30), default="DRAFT")
    added_via_change_request_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DesignArtifact(Base):
    __tablename__ = "design_artifacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    doc_type: Mapped[str] = mapped_column(String(40), default="SDD")  # SDD | ERD | UI_WIREFRAME | API_SPEC | SECURITY_REVIEW
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    version: Mapped[str] = mapped_column(String(30), default="1.0")
    url_or_content: Mapped[str] = mapped_column(Text, default="")
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RtmLink(Base):
    __tablename__ = "rtm_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    requirement_id: Mapped[int] = mapped_column(ForeignKey("requirements.id", ondelete="CASCADE"), nullable=False)
    # DESIGN_ARTIFACT | WBS_TASK | UAT_SCRIPT | CHANGE_REQUEST
    target_type: Mapped[str] = mapped_column(String(40), nullable=False)
    target_id: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# MÓDULO 3: Planificación de Fases, Plazos, Hitos y Costes Internos
# ---------------------------------------------------------------------------

class Milestone(Base):
    __tablename__ = "milestones"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    # PLANNING | ANALYSIS | DESIGN | CODING | TESTING | DEPLOYMENT | MAINTENANCE
    sdlc_phase: Mapped[str] = mapped_column(String(30), nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    is_phase_gate: Mapped[bool] = mapped_column(Boolean, default=True)
    gate_status: Mapped[str] = mapped_column(String(20), default="PENDING")  # PENDING | PASSED | FAILED
    gate_approved_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    gate_approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    gate_notes: Mapped[str] = mapped_column(Text, default="")


class Sprint(Base):
    __tablename__ = "sprints"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    sprint_number: Mapped[int] = mapped_column(Integer, nullable=False)
    goal: Mapped[str] = mapped_column(Text, default="")
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="PLANNED")  # PLANNED | ACTIVE | COMPLETED


class WbsTask(Base):
    __tablename__ = "wbs_tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    parent_task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("wbs_tasks.id"), nullable=True)
    milestone_id: Mapped[Optional[int]] = mapped_column(ForeignKey("milestones.id"), nullable=True)
    sprint_id: Mapped[Optional[int]] = mapped_column(ForeignKey("sprints.id"), nullable=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    sdlc_phase: Mapped[str] = mapped_column(String(30), default="CODING")
    assignee_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    estimated_hours: Mapped[float] = mapped_column(Float, nullable=False, default=4.0)
    actual_hours: Mapped[float] = mapped_column(Float, default=0.0)
    # BACKLOG | READY | IN_PROGRESS | CODE_REVIEW | QA_INTERNAL | DONE | BLOCKED
    kanban_status: Mapped[str] = mapped_column(String(30), default="BACKLOG")
    # CRITICAL | HIGH | MEDIUM | LOW
    priority: Mapped[str] = mapped_column(String(20), default="MEDIUM")
    component: Mapped[str] = mapped_column(String(80), default="")
    sla_hours: Mapped[int] = mapped_column(Integer, default=0)  # 0 = automático según prioridad
    status_changed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    is_critical_bugfix: Mapped[bool] = mapped_column(Boolean, default=False)
    change_request_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    external_jira_key: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    external_trello_card_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TaskDependency(Base):
    __tablename__ = "task_dependencies"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    predecessor_task_id: Mapped[int] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="CASCADE"), nullable=False)
    successor_task_id: Mapped[int] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="CASCADE"), nullable=False)
    dependency_type: Mapped[str] = mapped_column(String(10), default="FS")  # FS | SS | FF | SF


class BudgetLine(Base):
    __tablename__ = "budget_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    # DEVELOPER | DEPT_REFERENT | SYSADMIN_SECURITY | INFRASTRUCTURE
    line_type: Mapped[str] = mapped_column(String(40), nullable=False)
    description: Mapped[str] = mapped_column(String(200), nullable=False)
    estimated_hours: Mapped[float] = mapped_column(Float, default=0.0)
    unit_rate: Mapped[float] = mapped_column(Float, default=0.0)
    estimated_subtotal: Mapped[float] = mapped_column(Float, default=0.0)
    is_baseline: Mapped[bool] = mapped_column(Boolean, default=True)


class ProjectRisk(Base):
    __tablename__ = "project_risks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    # OPERATIONAL | TECHNICAL_DEBT | SECURITY | DEPENDENCY | SINGLE_POINT_OF_FAILURE | DOCUMENTATION
    category: Mapped[str] = mapped_column(String(40), default="OPERATIONAL")
    sdlc_phase: Mapped[str] = mapped_column(String(30), default="PLANNING")
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    owner_name: Mapped[str] = mapped_column(String(120), nullable=False)
    probability: Mapped[int] = mapped_column(Integer, default=3)  # 1..5
    impact: Mapped[int] = mapped_column(Integer, default=3)  # 1..5
    # Riesgo por dependencias técnicas (0=LOW, 1-4=MEDIUM, >=5=HIGH)
    dependent_components_count: Mapped[int] = mapped_column(Integer, default=0)
    sop_procedure: Mapped[str] = mapped_column(Text, default="")
    response_protocol: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="OPEN")  # OPEN | MITIGATED | MATERIALIZED | CLOSED
    last_reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # Etapa 5: Evaluación post-implantación
    post_impl_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    post_impl_unexpected_impact: Mapped[str] = mapped_column(Text, default="")
    post_impl_action_plan: Mapped[str] = mapped_column(Text, default="")


class CommunicationPlan(Base):
    __tablename__ = "communication_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    single_channel_name: Mapped[str] = mapped_column(String(120), nullable=False)
    single_channel_url: Mapped[str] = mapped_column(String(255), default="")
    async_cadence: Mapped[str] = mapped_column(String(120), default="Semanal (viernes, video Loom 5 min)")
    escalation_protocol: Mapped[str] = mapped_column(Text, default="")

    async_updates: Mapped[list["AsyncUpdate"]] = relationship(
        back_populates="comm_plan", cascade="all, delete-orphan"
    )


class AsyncUpdate(Base):
    __tablename__ = "async_updates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    comm_plan_id: Mapped[int] = mapped_column(ForeignKey("communication_plans.id", ondelete="CASCADE"), nullable=False)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    screen_recording_url: Mapped[str] = mapped_column(String(300), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    comm_plan: Mapped["CommunicationPlan"] = relationship(back_populates="async_updates")


class QualityPlan(Base):
    __tablename__ = "quality_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    kpis_json: Mapped[str] = mapped_column(Text, default="[]")
    internal_testing_strategy: Mapped[str] = mapped_column(Text, default="")
    acceptance_thresholds_summary: Mapped[str] = mapped_column(Text, default="")


# ---------------------------------------------------------------------------
# MÓDULO 4: Ejecución Técnica, Supervisión y Control de Cambios
# ---------------------------------------------------------------------------

class SprintEvent(Base):
    __tablename__ = "sprint_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    sprint_id: Mapped[int] = mapped_column(ForeignKey("sprints.id", ondelete="CASCADE"), nullable=False)
    # SPRINT_PLANNING | DAILY_LOG | INCREMENT_DEV | SPRINT_REVIEW | RETROSPECTIVE
    event_type: Mapped[str] = mapped_column(String(40), nullable=False)
    event_date: Mapped[date] = mapped_column(Date, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    attendees_json: Mapped[str] = mapped_column(Text, default="[]")
    action_items_json: Mapped[str] = mapped_column(Text, default="[]")
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TimesheetEntry(Base):
    __tablename__ = "timesheet_entries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    task_id: Mapped[int] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    work_date: Mapped[date] = mapped_column(Date, nullable=False)
    hours: Mapped[float] = mapped_column(Float, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChangeRequest(Base):
    __tablename__ = "change_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    cr_code: Mapped[str] = mapped_column(String(30), nullable=False)
    requested_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    justification: Mapped[str] = mapped_column(Text, nullable=False)

    affected_requirement_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    impacted_design_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    impacted_task_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    impacted_uat_ids_json: Mapped[str] = mapped_column(Text, default="[]")

    impact_hours: Mapped[float] = mapped_column(Float, default=0.0)
    impact_cost: Mapped[float] = mapped_column(Float, default=0.0)
    impact_days_delay: Mapped[int] = mapped_column(Integer, default=0)
    technical_analysis_notes: Mapped[str] = mapped_column(Text, default="")
    analyzed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)

    # SUBMITTED | UNDER_IMPACT_ANALYSIS | PENDING_APPROVAL | APPROVED_EXTEND | APPROVED_SWAP | REJECTED
    status: Mapped[str] = mapped_column(String(30), default="SUBMITTED", nullable=False)
    swapped_out_requirement_id: Mapped[Optional[int]] = mapped_column(ForeignKey("requirements.id"), nullable=True)
    decided_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    decided_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SystemAlert(Base):
    __tablename__ = "system_alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    # BUDGET_OVERRUN | SCHEDULE_SLIP | BOTTLENECK | DUPLICATE_REQUIREMENT | CAPACITY_EXCEEDED
    alert_type: Mapped[str] = mapped_column(String(40), nullable=False)
    severity: Mapped[str] = mapped_column(String(20), default="WARNING")  # INFO | WARNING | CRITICAL
    message: Mapped[str] = mapped_column(Text, nullable=False)
    is_resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ---------------------------------------------------------------------------
# MÓDULO 5: Pruebas UAT, Despliegue, Transición (Handoff), Acta y Adopción
# ---------------------------------------------------------------------------

class UatPlan(Base):
    __tablename__ = "uat_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    objective: Mapped[str] = mapped_column(Text, default="")
    environment_url: Mapped[str] = mapped_column(String(255), default="")
    start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    end_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    bugfix_capacity_hours: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[str] = mapped_column(String(30), default="DRAFT")  # DRAFT | IN_PROGRESS | FIXING_DEFECTS | SIGNED_OFF

    # Paso 1: Criterios de aceptación y preparación del entorno realista
    crit_all_scope_included: Mapped[bool] = mapped_column(Boolean, default=True)
    crit_test_list_passed: Mapped[bool] = mapped_column(Boolean, default=True)
    crit_max_response_ms: Mapped[int] = mapped_column(Integer, default=800)
    crit_zero_blockers: Mapped[bool] = mapped_column(Boolean, default=True)
    acceptance_criteria_notes: Mapped[str] = mapped_column(Text, default="")
    env_independent_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    env_workload_realistic: Mapped[bool] = mapped_column(Boolean, default=False)
    env_security_privacy_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    env_infra_perf_ok: Mapped[bool] = mapped_column(Boolean, default=False)

    # Paso 2 & 4: Plan UAT (riesgos, recursos, método de evaluación, cadencia)
    risks_covered: Mapped[str] = mapped_column(Text, default="")
    resources_needed: Mapped[str] = mapped_column(Text, default="")
    evaluation_method: Mapped[str] = mapped_column(Text, default="Ejecución controlada de guiones por usuarios finales con reporte uniforme")
    shared_with_stakeholders: Mapped[bool] = mapped_column(Boolean, default=False)
    uat_cadence: Mapped[str] = mapped_column(String(30), default="PRE_RELEASE")  # PRE_RELEASE | ITERATIVE_PER_SPRINT

    # Paso 5: Protocolo de revalidación y punto de control previo a producción
    revalidation_protocol: Mapped[str] = mapped_column(Text, default="Reejecución del guión fallido por el usuario reportante junto al desarrollador")
    contingency_rollback_validated: Mapped[bool] = mapped_column(Boolean, default=False)


class UatParticipant(Base):
    __tablename__ = "uat_participants"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uat_plan_id: Mapped[int] = mapped_column(ForeignKey("uat_plans.id", ondelete="CASCADE"), nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(160), default="")
    department_role: Mapped[str] = mapped_column(String(100), nullable=False)
    # BASIC | INTERMEDIATE | ADVANCED
    tech_proficiency: Mapped[str] = mapped_column(String(20), default="INTERMEDIATE")
    is_independent_from_dev: Mapped[bool] = mapped_column(Boolean, default=True)
    usage_profile_notes: Mapped[str] = mapped_column(Text, default="")


class UatScript(Base):
    __tablename__ = "uat_scripts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uat_plan_id: Mapped[int] = mapped_column(ForeignKey("uat_plans.id", ondelete="CASCADE"), nullable=False)
    requirement_id: Mapped[int] = mapped_column(ForeignKey("requirements.id"), nullable=False)
    script_code: Mapped[str] = mapped_column(String(30), nullable=False)
    # 5 campos básicos del guión: Nombre, Descripción, Estado inicial, Acciones, Resultado esperado
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    preconditions: Mapped[str] = mapped_column(Text, default="")
    steps_json: Mapped[str] = mapped_column(Text, default="[]")
    expected_result: Mapped[str] = mapped_column(Text, nullable=False)
    assigned_participant_id: Mapped[Optional[int]] = mapped_column(ForeignKey("uat_participants.id"), nullable=True)
    sprint_cycle: Mapped[str] = mapped_column(String(60), default="")
    # NOT_RUN | PASSED | FAILED | RETEST_PASSED
    execution_status: Mapped[str] = mapped_column(String(30), default="NOT_RUN")
    executed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    evidence_notes: Mapped[str] = mapped_column(Text, default="")
    improvement_comments: Mapped[str] = mapped_column(Text, default="")


class UatDefect(Base):
    __tablename__ = "uat_defects"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uat_plan_id: Mapped[int] = mapped_column(ForeignKey("uat_plans.id", ondelete="CASCADE"), nullable=False)
    uat_script_id: Mapped[Optional[int]] = mapped_column(ForeignKey("uat_scripts.id"), nullable=True)
    reported_by_name: Mapped[str] = mapped_column(String(120), nullable=False)
    # BLOCKER | CRITICAL | MAJOR | MINOR
    severity: Mapped[str] = mapped_column(String(20), default="MAJOR")
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    steps_to_reproduce: Mapped[str] = mapped_column(Text, nullable=False)
    expected_behavior: Mapped[str] = mapped_column(Text, nullable=False)
    actual_behavior: Mapped[str] = mapped_column(Text, nullable=False)
    # OPEN | IN_FIX | READY_FOR_RETEST | VERIFIED_CLOSED
    status: Mapped[str] = mapped_column(String(30), default="OPEN")
    fix_hours_logged: Mapped[float] = mapped_column(Float, default=0.0)
    resolution_notes: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class UatSignOff(Base):
    __tablename__ = "uat_signoffs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    uat_plan_id: Mapped[int] = mapped_column(ForeignKey("uat_plans.id", ondelete="CASCADE"), unique=True, nullable=False)
    authorized_rep_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    tested_version: Mapped[str] = mapped_column(String(50), default="1.0.0")
    decision: Mapped[str] = mapped_column(String(40), default="APPROVED")  # APPROVED | APPROVED_WITH_MINOR_RESERVATIONS
    comments: Mapped[str] = mapped_column(Text, default="")
    reservations_json: Mapped[str] = mapped_column(Text, default="[]")  # [{defect, deadline, owner}]
    signed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    signature_hash: Mapped[str] = mapped_column(String(64), nullable=False)


class DeploymentChecklist(Base):
    __tablename__ = "deployment_checklists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    release_version: Mapped[str] = mapped_column(String(50), default="1.0.0")
    cicd_automated_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    cicd_pipeline_url: Mapped[str] = mapped_column(String(255), default="")
    clean_room_staging_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    staging_build_id: Mapped[str] = mapped_column(String(100), default="")
    rollback_plan_documented: Mapped[bool] = mapped_column(Boolean, default=False)
    rollback_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    rollback_procedure_notes: Mapped[str] = mapped_column(Text, default="")
    # Paquete completo de contingencia (Etapa 4): contingencia, cutover y system outage
    contingency_plan_documented: Mapped[bool] = mapped_column(Boolean, default=False)
    contingency_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    contingency_plan_notes: Mapped[str] = mapped_column(Text, default="")
    cutover_plan_documented: Mapped[bool] = mapped_column(Boolean, default=False)
    cutover_plan_notes: Mapped[str] = mapped_column(Text, default="")
    outage_plan_documented: Mapped[bool] = mapped_column(Boolean, default=False)
    outage_plan_notes: Mapped[str] = mapped_column(Text, default="")
    post_deploy_monitoring_active: Mapped[bool] = mapped_column(Boolean, default=False)
    monitoring_dashboard_url: Mapped[str] = mapped_column(String(255), default="")
    deployed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    deployed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)


class HandoffPackage(Base):
    __tablename__ = "handoff_packages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    # Bloque 1: Planificación temprana, líderes de transición y redundancia (evitar punto único de fallo)
    outgoing_transition_lead: Mapped[str] = mapped_column(String(120), default="")
    incoming_transition_lead: Mapped[str] = mapped_column(String(120), default="")
    secondary_technical_backup: Mapped[str] = mapped_column(String(120), default="")
    planned_from_discovery: Mapped[bool] = mapped_column(Boolean, default=True)
    incremental_sessions_json: Mapped[str] = mapped_column(Text, default="[]")  # [{type, date, title, participants, recording_url}]
    # Bloque 4: Operación en sombra (Shadow Operations)
    shadow_deploy_completed: Mapped[bool] = mapped_column(Boolean, default=False)
    shadow_alerts_validated: Mapped[bool] = mapped_column(Boolean, default=False)
    shadow_backup_restore_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    # Bloque 5: Periodo acotado de soporte post-traspaso (2-4 semanas o 1-3 meses = hasta 12 semanas)
    post_handoff_support_weeks: Mapped[int] = mapped_column(Integer, default=3)
    support_start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    support_end_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    support_owner_name: Mapped[str] = mapped_column(String(120), default="")
    notes: Mapped[str] = mapped_column(Text, default="")


class HandoffItem(Base):
    __tablename__ = "handoff_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    handoff_package_id: Mapped[int] = mapped_column(ForeignKey("handoff_packages.id", ondelete="CASCADE"), nullable=False)
    # OWNERSHIP_ACCESS | ARCHITECTURE_DATA | BUILD_RECOVERY | SUPPORT_KNOWLEDGE | INTEGRATIONS_TRANSFER | SECRETS_REVOCATION
    axis: Mapped[str] = mapped_column(String(40), nullable=False)
    item_title: Mapped[str] = mapped_column(String(220), nullable=False)
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False)
    evidence_url_or_note: Mapped[str] = mapped_column(Text, default="")
    verified_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class InheritedRisk(Base):
    __tablename__ = "inherited_risks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    handoff_package_id: Mapped[int] = mapped_column(ForeignKey("handoff_packages.id", ondelete="CASCADE"), nullable=False)
    # TECHNICAL_DEBT | SECURITY_FINDING | OPERATIONAL_RISK
    item_category: Mapped[str] = mapped_column(String(30), default="TECHNICAL_DEBT")
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    probability: Mapped[int] = mapped_column(Integer, nullable=False)  # 1..5
    impact: Mapped[int] = mapped_column(Integer, nullable=False)  # 1..5
    score: Mapped[int] = mapped_column(Integer, nullable=False)  # P * I (1..25)
    # LOW (1-4) | MODERATE (5-9) | HIGH (10-14) | CRITICAL (15-25)
    classification: Mapped[str] = mapped_column(String(20), nullable=False)
    mitigation_owner: Mapped[str] = mapped_column(String(120), default="")
    mitigation_plan: Mapped[str] = mapped_column(Text, default="")


class AcceptanceCertificate(Base):
    __tablename__ = "acceptance_certificates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)
    certificate_code: Mapped[str] = mapped_column(String(40), nullable=False)
    release_version: Mapped[str] = mapped_column(String(50), nullable=False)
    artifact_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    release_timestamp_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    uat_result_summary: Mapped[str] = mapped_column(Text, default="")
    pending_reservations_json: Mapped[str] = mapped_column(Text, default="[]")

    # Metadatos del paquete y certificación eIDAS (Reglamento UE 910/2014)
    package_file_name: Mapped[str] = mapped_column(String(200), default="")
    modules_included_json: Mapped[str] = mapped_column(Text, default="[]")
    changelog_summary: Mapped[str] = mapped_column(Text, default="")
    certification_method: Mapped[str] = mapped_column(String(40), default="LOCAL_CLIENT_HASH")  # LOCAL_CLIENT_HASH | CICD_PIPELINE_API | EIDAS_QUALIFIED_SEAL
    tsa_provider: Mapped[str] = mapped_column(String(120), default="")
    qualified_seal_id: Mapped[str] = mapped_column(String(120), default="")
    certified_at_utc: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    # Etapa 5: Formalización de riesgos abiertos al cierre (ACCEPTED | CONDITIONAL | EXCEPTIONS_LOGGED)
    acceptance_disposition: Mapped[str] = mapped_column(String(30), default="ACCEPTED")
    open_risks_snapshot_json: Mapped[str] = mapped_column(Text, default="[]")
    attached_docs_json: Mapped[str] = mapped_column(Text, default="[]")

    # Bloque 1 & 5: Resoluciones diferenciadas de las 3 partes y cláusulas de cierre
    business_owner_org: Mapped[str] = mapped_column(String(140), default="")
    business_owner_resolution: Mapped[str] = mapped_column(String(60), default="Aceptado")  # Aceptado | Condicional
    incoming_tech_lead_name: Mapped[str] = mapped_column(String(140), default="")
    incoming_tech_lead_org: Mapped[str] = mapped_column(String(140), default="Operaciones TI / Sistemas")
    incoming_tech_resolution: Mapped[str] = mapped_column(String(60), default="Verificado")  # Verificado | Con excepciones registradas
    outgoing_tech_org: Mapped[str] = mapped_column(String(140), default="Desarrollo Interno")
    outgoing_tech_resolution: Mapped[str] = mapped_column(String(60), default="Traspaso entregado")
    post_handoff_support_clause: Mapped[str] = mapped_column(
        Text, default="Periodo de acompañamiento post-traspaso de 2 a 4 semanas para resolver dudas operativas iniciales."
    )
    tacit_acceptance_days: Mapped[int] = mapped_column(Integer, default=10)
    production_use_implies_acceptance: Mapped[bool] = mapped_column(Boolean, default=True)

    dept_signed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    dept_signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    dev_signed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    dev_signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    pmo_signed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    pmo_signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    certificate_hash: Mapped[str] = mapped_column(String(64), default="")


class DeliveryArtifact(Base):
    """Sala de Datos Certificada: registra el hash SHA-256 (FIPS 180-4) de cada paquete o documento entregado sin subir código fuente."""

    __tablename__ = "delivery_artifacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    release_version: Mapped[str] = mapped_column(String(50), nullable=False)
    file_name: Mapped[str] = mapped_column(String(220), nullable=False)
    # RELEASE_PACKAGE | RELEASE_NOTES | USER_MANUAL | TEST_REPORT | ARCHITECTURE_DOC | ACCEPTANCE_ACT
    artifact_type: Mapped[str] = mapped_column(String(40), default="RELEASE_PACKAGE")
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    modules_included_json: Mapped[str] = mapped_column(Text, default="[]")
    changelog_notes: Mapped[str] = mapped_column(Text, default="")
    # LOCAL_CLIENT_HASH | CICD_PIPELINE_API | EIDAS_QUALIFIED_SEAL
    certification_method: Mapped[str] = mapped_column(String(40), default="LOCAL_CLIENT_HASH")
    tsa_provider: Mapped[str] = mapped_column(String(120), default="")
    qualified_seal_id: Mapped[str] = mapped_column(String(120), default="")
    certified_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    registered_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    download_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ArtifactAccessLog(Base):
    """Audit trail de la Sala de Datos Certificada: quién registró, visualizó, descargó o verificó cada archivo."""

    __tablename__ = "artifact_access_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    artifact_id: Mapped[int] = mapped_column(ForeignKey("delivery_artifacts.id", ondelete="CASCADE"), nullable=False)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    actor_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    actor_name: Mapped[str] = mapped_column(String(120), nullable=False)
    # REGISTERED | VIEWED | DOWNLOADED | VERIFIED_MATCH | VERIFIED_MISMATCH
    access_type: Mapped[str] = mapped_column(String(30), nullable=False)
    client_computed_sha256: Mapped[str] = mapped_column(String(64), default="")
    matched: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="")
    accessed_at_utc: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ChangeMgmtActivity(Base):
    __tablename__ = "change_mgmt_activities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    # TRAINING_SESSION | ADOPTION_BARRIER | ADOPTION_VERIFICATION | LISTENING_WORKSHOP
    activity_type: Mapped[str] = mapped_column(String(40), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    activity_date: Mapped[date] = mapped_column(Date, nullable=False)
    attendees_count: Mapped[int] = mapped_column(Integer, default=0)
    adoption_metric_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    barrier_status: Mapped[str] = mapped_column(String(20), default="RESOLVED")  # OPEN | RESOLVED
    verified_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PostImplementationAssessment(Base):
    """Medición de adopción real más allá de la entrega técnica (3 bloques: Adopción, Post-Implantación Negocio y Señales Operativas/DORA)."""

    __tablename__ = "post_implementation_assessments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), unique=True, nullable=False)

    # Bloque 1: Indicadores directos de adopción (Gestión del cambio)
    usage_rate_pct: Mapped[float] = mapped_column(Float, default=0.0)
    usage_frequency_notes: Mapped[str] = mapped_column(Text, default="")
    change_perception_score: Mapped[float] = mapped_column(Float, default=4.0)  # 1.0 - 5.0
    listening_cocreation_spaces: Mapped[str] = mapped_column(Text, default="")
    observed_improvements: Mapped[str] = mapped_column(Text, default="")

    # Bloque 2: Evaluación post-implantación frente al negocio (Real vs. Previsto)
    benefits_achieved: Mapped[str] = mapped_column(Text, default="")
    process_efficacy_efficiency: Mapped[str] = mapped_column(Text, default="")
    corporate_compliance_ok: Mapped[bool] = mapped_column(Boolean, default=True)
    system_stability_rating: Mapped[int] = mapped_column(Integer, default=4)  # 1..5
    mitigated_risks_summary: Mapped[str] = mapped_column(Text, default="")
    unexpected_impacts: Mapped[str] = mapped_column(Text, default="")
    post_launch_action_plan: Mapped[str] = mapped_column(Text, default="")

    # Bloque 3: Señales operativas, versión beta y métricas DORA
    beta_pilot_conducted: Mapped[bool] = mapped_column(Boolean, default=False)
    beta_pilot_users_count: Mapped[int] = mapped_column(Integer, default=0)
    beta_pilot_findings: Mapped[str] = mapped_column(Text, default="")
    downtime_minutes: Mapped[float] = mapped_column(Float, default=0.0)
    support_tickets_count: Mapped[int] = mapped_column(Integer, default=0)
    availability_pct: Mapped[float] = mapped_column(Float, default=99.9)
    dora_deployment_frequency: Mapped[str] = mapped_column(String(80), default="Semanal")
    dora_lead_time_hours: Mapped[float] = mapped_column(Float, default=24.0)
    dora_change_failure_rate_pct: Mapped[float] = mapped_column(Float, default=0.0)
    dora_mttr_hours: Mapped[float] = mapped_column(Float, default=1.0)

    evaluated_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    business_confirmed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    business_confirmed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)



# ==============================================================================
# BLOQUE 3 · MOTOR DE AUTOMATIZACIONES NO-CODE (CUANDO -> SI -> ENTONCES)
# ==============================================================================

class AutomationRule(Base):
    __tablename__ = "automation_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id"), nullable=True)  # None = Global
    trigger_event: Mapped[str] = mapped_column(String(50), nullable=False)  # TASK_STATUS_CHANGED | CHANGE_REQUEST_CREATED | RISK_CRITICAL
    condition_json: Mapped[str] = mapped_column(Text, default="{}")
    action_type: Mapped[str] = mapped_column(String(50), nullable=False)  # CREATE_ALERT | DISPATCH_WEBHOOK_SMTP | AUTO_PASS_MILESTONE_GATE
    action_config_json: Mapped[str] = mapped_column(Text, default="{}")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    executions_count: Mapped[int] = mapped_column(Integer, default=0)
    last_executed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AutomationExecutionLog(Base):
    __tablename__ = "automation_execution_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rule_id: Mapped[int] = mapped_column(ForeignKey("automation_rules.id"), nullable=False, index=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id"), nullable=True)
    trigger_event: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="SUCCESS")
    detail: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ==============================================================================
# BLOQUE 5 · COLABORACIÓN EN TAREA (SUBTAREAS, @MENCIONES Y ADJUNTOS)
# ==============================================================================

class TaskSubtask(Base):
    __tablename__ = "task_subtasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    is_done: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TaskComment(Base):
    __tablename__ = "task_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    mentions_json: Mapped[str] = mapped_column(Text, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class TaskAttachment(Base):
    __tablename__ = "task_attachments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    file_name: Mapped[str] = mapped_column(String(220), nullable=False)
    url_or_path: Mapped[str] = mapped_column(String(400), nullable=False)
    category: Mapped[str] = mapped_column(String(40), default="EVIDENCIA")  # PLANO_CAD | MANUAL | EVIDENCIA | ACTA | OTRO
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# ==============================================================================
# MEJORAS JIRA PRO: FORMULARIOS POR DEPARTAMENTO, WIKI Y OKRs ESTRATÉGICOS
# ==============================================================================

class CustomForm(Base):
    __tablename__ = "custom_forms"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    department_id: Mapped[int] = mapped_column(ForeignKey("departments.id"), nullable=False, index=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    default_component: Mapped[str] = mapped_column(String(80), default="")
    default_priority: Mapped[str] = mapped_column(String(20), default="MEDIUM")
    sla_hours: Mapped[int] = mapped_column(Integer, default=24)
    # JSON list of {key, label, type, required, options}
    fields_json: Mapped[str] = mapped_column(Text, default="[]")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    submissions_count: Mapped[int] = mapped_column(Integer, default=0)
    created_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CustomFormSubmission(Base):
    __tablename__ = "custom_form_submissions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    form_id: Mapped[int] = mapped_column(ForeignKey("custom_forms.id", ondelete="CASCADE"), nullable=False, index=True)
    submitted_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    answers_json: Mapped[str] = mapped_column(Text, default="{}")
    created_task_id: Mapped[Optional[int]] = mapped_column(ForeignKey("wbs_tasks.id", ondelete="SET NULL"), nullable=True)
    created_intake_id: Mapped[Optional[int]] = mapped_column(ForeignKey("project_intakes.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class KnowledgeArticle(Base):
    __tablename__ = "knowledge_articles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    department_id: Mapped[Optional[int]] = mapped_column(ForeignKey("departments.id"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    # PROCEDIMIENTO | MANUAL_EQUIPO | ARQUITECTURA | ACTA_REUNION | FAQ | PRL_SEGURIDAD
    category: Mapped[str] = mapped_column(String(40), default="PROCEDIMIENTO")
    tags_json: Mapped[str] = mapped_column(Text, default="[]")
    content_md: Mapped[str] = mapped_column(Text, default="")
    linked_task_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class StrategicOkr(Base):
    __tablename__ = "strategic_okrs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    quarter: Mapped[str] = mapped_column(String(20), default="2026-Q2")
    owner_name: Mapped[str] = mapped_column(String(120), default="Dirección / PMO")
    target_metric: Mapped[str] = mapped_column(String(160), default="Avance objetivo")
    target_value: Mapped[float] = mapped_column(Float, default=100.0)
    current_value: Mapped[float] = mapped_column(Float, default=0.0)
    unit: Mapped[str] = mapped_column(String(20), default="%")
    # ON_TRACK | AT_RISK | OFF_TRACK | ACHIEVED
    status: Mapped[str] = mapped_column(String(20), default="ON_TRACK")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class OkrProjectLink(Base):
    __tablename__ = "okr_project_links"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    okr_id: Mapped[int] = mapped_column(ForeignKey("strategic_okrs.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    weight: Mapped[float] = mapped_column(Float, default=1.0)
