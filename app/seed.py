"""Datos iniciales (seed) realistas para explorar los 3 roles y los 5 módulos desde el primer minuto."""

from __future__ import annotations

import hashlib
import json
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.integrations import set_config_value
from app.models import (
    AsyncUpdate,
    BudgetLine,
    CommunicationPlan,
    Department,
    DesignArtifact,
    Milestone,
    PreliminaryComment,
    Project,
    ProjectCharter,
    ProjectIntake,
    ProjectRisk,
    QualityPlan,
    Requirement,
    RtmLink,
    Sprint,
    SprintEvent,
    TaskDependency,
    TimesheetEntry,
    User,
    WbsTask,
)
from app.rules import DEFAULT_AMBIGUOUS_TERMS


def seed_initial_data(db: Session) -> None:
    """Siembra configuración, departamentos, usuarios demo y 2 iniciativas de ejemplo si la DB está vacía."""
    existing_dept = db.scalar(select(Department).limit(1))
    if existing_dept:
        return

    # 1. Configuración por defecto (parámetros de Sección 1)
    set_config_value(db, "fast_track_max_hours", 40, "Máximo de horas estimadas para carril rápido (Fast-Track)")
    set_config_value(db, "fast_track_max_departments", 1, "Máximo de departamentos afectados para carril rápido")
    set_config_value(db, "dev_weekly_capacity_hours", 35, "Capacidad semanal disponible del desarrollador interno")
    set_config_value(db, "budget_alert_threshold_pct", 85, "Porcentaje de línea base de horas que dispara alerta")
    set_config_value(db, "default_post_handoff_weeks", 3, "Semanas sugeridas de soporte post-handoff (2-4)")
    set_config_value(
        db,
        "kanban_wip_limits",
        {"READY": 6, "IN_PROGRESS": 2, "CODE_REVIEW": 2, "QA_INTERNAL": 3},
        "Límites WIP máximos por columna del tablero Kanban",
    )
    set_config_value(db, "ambiguous_terms_dictionary", DEFAULT_AMBIGUOUS_TERMS, "Diccionario de términos ambiguos en requisitos")
    set_config_value(
        db,
        "integrations_settings",
        {
            "mode": "SIMULATED",
            "smtp_host": "",
            "smtp_port": 587,
            "smtp_user": "",
            "smtp_from": "noreply@proyectintake.local",
            "github_webhook_url": "",
            "jira_webhook_url": "",
        },
        "Configuración de conectores corporativos (GitHub, Jira, SMTP)",
    )

    # 2. Departamentos
    d_ops = Department(code="OPS", name="Operaciones y Logística", cost_center="CC-100")
    d_fin = Department(code="FIN", name="Finanzas y Administración", cost_center="CC-200")
    d_ti = Department(code="TI", name="Desarrollo Interno e Ingeniería", cost_center="CC-300")
    d_pmo = Department(code="PMO", name="Oficina de Proyectos y Dirección", cost_center="CC-001")
    db.add_all([d_ops, d_fin, d_ti, d_pmo])
    db.flush()

    # 3. Usuarios (contraseña demo: demo123)
    pwd = hash_password("demo123")
    u_dept_ops = User(
        email="laura.ops@empresa.local",
        full_name="Laura Mendoza (Operaciones)",
        password_hash=pwd,
        role="DEPARTMENT_REQUESTER",
        department_id=d_ops.id,
        hourly_internal_rate=42.0,
        weekly_capacity_hours=10.0,
    )
    u_dept_fin = User(
        email="carlos.fin@empresa.local",
        full_name="Carlos Navarro (Finanzas)",
        password_hash=pwd,
        role="DEPARTMENT_REQUESTER",
        department_id=d_fin.id,
        hourly_internal_rate=48.0,
        weekly_capacity_hours=10.0,
    )
    u_dev = User(
        email="diego.dev@empresa.local",
        full_name="Diego Ramírez (Desarrollador Interno)",
        password_hash=pwd,
        role="INTERNAL_DEVELOPER",
        department_id=d_ti.id,
        hourly_internal_rate=65.0,
        weekly_capacity_hours=35.0,
    )
    u_pmo = User(
        email="elena.pmo@empresa.local",
        full_name="Elena Torres (PMO / Dirección)",
        password_hash=pwd,
        role="PMO_EXECUTIVE",
        department_id=d_pmo.id,
        hourly_internal_rate=75.0,
        weekly_capacity_hours=20.0,
    )
    db.add_all([u_dept_ops, u_dept_fin, u_dev, u_pmo])
    db.flush()

    today = date.today()

    # 4. Solicitud demo #1 en Primera Revisión (Módulo 1 listo para probar enrutamiento)
    intake_pending = ProjectIntake(
        department_id=d_fin.id,
        initiator_id=u_dept_fin.id,
        title="Conciliación Automática de Extractos Bancarios",
        problem_description=(
            "El equipo contable concilia manualmente 1.200 movimientos mensuales en hojas de cálculo, "
            "dedicando 18 horas semanales y con riesgo de duplicidad en asientos."
        ),
        business_case_time_saved="Ahorro estimado de 60 horas/mes en cierre contable.",
        business_case_value_added="Visibilidad diaria de tesorería sin espera de cierre mensual.",
        business_case_risk_mitigation="Reduce en 95% errores manuales de imputación bancaria.",
        expected_end_users_json=json.dumps(["Carlos Navarro", "Sofía Vega (Contabilidad)", "Marta Ruiz (Tesorería)"]),
        is_urgent=True,
        required_deadline=today + timedelta(days=45),
        preliminary_research_completed=True,
        affected_departments_count=2,
        cross_department_impact=True,
        requires_external_budget=False,
        status="FIRST_REVIEW",
    )
    db.add(intake_pending)
    db.flush()
    db.add(
        PreliminaryComment(
            intake_id=intake_pending.id,
            author_name="Sofía Vega",
            author_role="Analista Contable",
            comment_text="Confirmamos que el banco exporta CSV estándar ISO-20022 todos los días a las 07:00.",
        )
    )

    # 5. Solicitud aprobada + Proyecto activo en Módulo 4 (Ejecución con Scrum, RTM y Escudo de Cambios activo)
    intake_approved = ProjectIntake(
        department_id=d_ops.id,
        initiator_id=u_dept_ops.id,
        title="Portal de Recepción de Mercancías y Etiquetado QR",
        problem_description=(
            "Los albaranes de almacén se registran en papel y se transcriben al ERP al día siguiente, "
            "provocando descuadres de stock en tiempo real."
        ),
        business_case_time_saved="Ahorro de 25 horas/semana en transcripción manual.",
        business_case_value_added="Stock actualizado al instante mediante escaneo móvil de QR.",
        business_case_risk_mitigation="Elimina roturas de stock por retraso de registro.",
        expected_end_users_json=json.dumps(["Laura Mendoza", "Javier Gil (Almacén)", "Ana Morales (Recepción)"]),
        is_urgent=False,
        preliminary_research_completed=True,
        estimated_hours=36.0,
        affected_departments_count=1,
        cross_department_impact=False,
        requires_external_budget=False,
        flow_track="FAST_TRACK",
        status="APPROVED_IN_PORTFOLIO",
        first_reviewer_id=u_pmo.id,
        first_review_notes="Alineado a eficiencia operativa Q1. Pasa a validación técnica.",
        second_reviewer_id=u_dev.id,
        second_review_notes="Viable en carril ligero (36h). Capacidad confirmada en agenda.",
        technical_feasibility_ok=True,
        capacity_validated=True,
        portfolio_priority_rank=1,
    )
    db.add(intake_approved)
    db.flush()
    db.add(
        PreliminaryComment(
            intake_id=intake_approved.id,
            author_name="Javier Gil",
            author_role="Encargado de Almacén",
            comment_text="Disponemos de 4 tabletas Android con cámara en muelle de descarga para usar la app web.",
        )
    )

    proj = Project(
        project_code=f"PRJ-{today.year}-0001",
        intake_id=intake_approved.id,
        title=intake_approved.title,
        department_id=d_ops.id,
        business_owner_id=u_dept_ops.id,
        assigned_developer_id=u_dev.id,
        flow_track="FAST_TRACK",
        portfolio_priority_rank=1,
        lifecycle_phase="M4_EXECUTION",
        delivery_methodology="SCRUM",
        sprint_length_weeks=2,
        feature_freeze_date=today + timedelta(days=20),
        target_go_live_date=today + timedelta(days=28),
        scope_baseline_locked=True,
        plan_baseline_locked=True,
        baseline_hours=36.0,
        baseline_cost=2676.0,
    )
    db.add(proj)
    db.flush()

    charter = ProjectCharter(
        project_id=proj.id,
        objectives="Digitalizar la recepción de albaranes en muelle y generar etiquetas QR trazables al ERP.",
        preliminary_scope="Escaneo de albarán, registro de lotes recibidos, generación de PDF con QR e integración API al ERP.",
        explicit_exclusions="No incluye gestión de devoluciones a proveedor ni facturación automática en v1.",
        purpose="Eliminar el desfase de 24 horas en el inventario físico de almacén.",
        stakeholders_json=json.dumps(["Laura Mendoza (Sponsor)", "Javier Gil (Usuario clave)", "Diego Ramírez (Líder técnico)"]),
        department_confirmed_by=u_dept_ops.id,
        department_confirmed_at=datetime.now(timezone.utc) - timedelta(days=10),
        confirmation_hash=hashlib.sha256(f"charter:{proj.project_code}".encode()).hexdigest(),
    )
    db.add(charter)

    req1 = Requirement(
        project_id=proj.id,
        req_code="REQ-001",
        category="USER",
        title="Registro de albarán en muelle con lectura QR",
        description="Permitir registrar cada bulto recibido desde tableta con validación de pedido abierto.",
        as_a_role="Operario de almacén",
        i_want_feature="escanear el código del pedido y confirmar cantidades recibidas",
        so_that_outcome="el stock se actualice sin transcripción manual al final del turno",
        q_necessary=True,
        q_specific=True,
        q_understandable=True,
        q_accurate=True,
        q_feasible=True,
        q_testable=True,
        verification_criterion="Al escanear un pedido válido y confirmar 10 unidades, la API retorna HTTP 201 en < 500ms y actualiza el stock.",
        moscow_priority="MUST",
        impact_score=5,
        effort_score=3,
        status="APPROVED_BASELINE",
    )
    req2 = Requirement(
        project_id=proj.id,
        req_code="REQ-002",
        category="SYSTEM_NON_FUNCTIONAL",
        title="Tiempo máximo de generación de etiqueta QR",
        description="El servicio de generación de etiquetas PDF con QR debe responder dentro del umbral operativo.",
        nfr_type="PERFORMANCE",
        objective_metric="p95 <= 800ms bajo 20 usuarios concurrentes",
        q_necessary=True,
        q_specific=True,
        q_understandable=True,
        q_accurate=True,
        q_feasible=True,
        q_testable=True,
        verification_criterion="Prueba de carga con 20 peticiones simultáneas confirma p95 <= 800ms y 0% de errores.",
        moscow_priority="MUST",
        impact_score=4,
        effort_score=2,
        status="APPROVED_BASELINE",
    )
    req3 = Requirement(
        project_id=proj.id,
        req_code="REQ-003",
        category="SYSTEM_FUNCTIONAL",
        title="Exportación diaria de incidencias de muelle a CSV",
        description="Generar reporte descargable de diferencias entre albarán y recepción física.",
        q_necessary=True,
        q_specific=True,
        q_understandable=True,
        q_accurate=True,
        q_feasible=True,
        q_testable=True,
        verification_criterion="El archivo CSV contiene exactamente las discrepancias del rango de fechas en codificación UTF-8.",
        moscow_priority="SHOULD",
        impact_score=3,
        effort_score=2,
        status="APPROVED_BASELINE",
    )
    db.add_all([req1, req2, req3])
    db.flush()

    sdd = DesignArtifact(
        project_id=proj.id,
        doc_type="SDD",
        title="SDD v1.0 — Arquitectura Portal QR y Conector ERP",
        version="1.0",
        url_or_content="API REST FastAPI + servicio generación QR SVG/PDF + cola de sincronización ERP.",
        approved_at=datetime.now(timezone.utc) - timedelta(days=7),
    )
    db.add(sdd)
    db.flush()

    ms1 = Milestone(
        project_id=proj.id,
        name="Gate Diseño Técnico (SDD)",
        sdlc_phase="DESIGN",
        due_date=today - timedelta(days=2),
        is_phase_gate=True,
        gate_status="PASSED",
        gate_approved_by=u_dev.id,
        gate_approved_at=datetime.now(timezone.utc) - timedelta(days=3),
        gate_notes="Arquitectura y contrato de API validados.",
    )
    ms2 = Milestone(
        project_id=proj.id,
        name="Gate Codificación e Integración",
        sdlc_phase="CODING",
        due_date=today + timedelta(days=12),
        is_phase_gate=True,
        gate_status="PENDING",
    )
    db.add_all([ms1, ms2])
    db.flush()

    sprint1 = Sprint(
        project_id=proj.id,
        sprint_number=1,
        goal="Completar lectura QR, recepción de albarán y generación de etiquetas.",
        start_date=today - timedelta(days=3),
        end_date=today + timedelta(days=11),
        status="ACTIVE",
    )
    db.add(sprint1)
    db.flush()

    t1 = WbsTask(
        project_id=proj.id,
        milestone_id=ms1.id,
        sprint_id=sprint1.id,
        title="Modelo de datos y endpoint de recepción de albaranes",
        description="CRUD de albaranes y validación contra pedido del ERP.",
        sdlc_phase="CODING",
        assignee_id=u_dev.id,
        start_date=today - timedelta(days=3),
        end_date=today + timedelta(days=4),
        estimated_hours=14.0,
        actual_hours=10.0,
        kanban_status="DONE",
    )
    t2 = WbsTask(
        project_id=proj.id,
        milestone_id=ms2.id,
        sprint_id=sprint1.id,
        title="Generador de etiquetas PDF con código QR optimizado",
        description="Cumplir métrica p95 <= 800ms bajo carga concurrente.",
        sdlc_phase="CODING",
        assignee_id=u_dev.id,
        start_date=today + timedelta(days=1),
        end_date=today + timedelta(days=8),
        estimated_hours=12.0,
        actual_hours=4.0,
        kanban_status="IN_PROGRESS",
    )
    t3 = WbsTask(
        project_id=proj.id,
        milestone_id=ms2.id,
        sprint_id=sprint1.id,
        title="Exportador CSV de discrepancias y pruebas de integración",
        description="Reporte UTF-8 y suite pytest automatizada.",
        sdlc_phase="TESTING",
        assignee_id=u_dev.id,
        start_date=today + timedelta(days=7),
        end_date=today + timedelta(days=12),
        estimated_hours=10.0,
        actual_hours=0.0,
        kanban_status="READY",
    )
    db.add_all([t1, t2, t3])
    db.flush()

    db.add_all(
        [
            RtmLink(project_id=proj.id, requirement_id=req1.id, target_type="DESIGN_ARTIFACT", target_id=sdd.id),
            RtmLink(project_id=proj.id, requirement_id=req1.id, target_type="WBS_TASK", target_id=t1.id),
            RtmLink(project_id=proj.id, requirement_id=req2.id, target_type="DESIGN_ARTIFACT", target_id=sdd.id),
            RtmLink(project_id=proj.id, requirement_id=req2.id, target_type="WBS_TASK", target_id=t2.id),
            RtmLink(project_id=proj.id, requirement_id=req3.id, target_type="WBS_TASK", target_id=t3.id),
        ]
    )

    db.add_all(
        [
            BudgetLine(
                project_id=proj.id,
                line_type="DEVELOPER",
                description="Desarrollo interno y pruebas técnicas",
                estimated_hours=36.0,
                unit_rate=65.0,
                estimated_subtotal=2340.0,
            ),
            BudgetLine(
                project_id=proj.id,
                line_type="DEPT_REFERENT",
                description="Validación funcional y ejecución UAT Operaciones",
                estimated_hours=8.0,
                unit_rate=42.0,
                estimated_subtotal=336.0,
            ),
        ]
    )
    db.add(
        ProjectRisk(
            project_id=proj.id,
            title="Cobertura Wi-Fi intermitente en muelle sur",
            description="Las tabletas pueden perder conexión al escanear palets en zona exterior.",
            owner_name="Diego Ramírez",
            probability=3,
            impact=4,
            response_protocol="Implementar cola local de reintento idempotente antes de confirmar recepción.",
        )
    )
    comm = CommunicationPlan(
        project_id=proj.id,
        single_channel_name="#proyecto-portal-qr-almacen",
        single_channel_url="https://teams.empresa.local/channels/portal-qr",
        async_cadence="Cada viernes — video asincrónico de avance (máx. 5 min)",
        escalation_protocol="Bloqueos de negocio > 24h se escalan a Laura Mendoza y Elena Torres.",
    )
    db.add(comm)
    db.flush()
    db.add(
        AsyncUpdate(
            comm_plan_id=comm.id,
            author_id=u_dev.id,
            title="Demo Sprint 1 (Avance recepción de albaranes)",
            summary="Endpoint de recepción completado con validaciones contra ERP. Sin bloqueos.",
            screen_recording_url="https://videos.empresa.local/demos/prj-0001-sprint1.mp4",
        )
    )
    db.add(
        QualityPlan(
            project_id=proj.id,
            kpis_json=json.dumps([{"kpi": "Latencia generación QR p95", "target": "<= 800ms"}, {"kpi": "Cobertura tests API", "target": ">= 85%"}]),
            internal_testing_strategy="Pruebas unitarias pytest, integración con sandbox ERP y análisis de seguridad OWASP básico.",
            acceptance_thresholds_summary="0 defectos bloqueantes/críticos y 100% de guiones UAT aprobados.",
        )
    )
    db.add(
        SprintEvent(
            sprint_id=sprint1.id,
            event_type="SPRINT_PLANNING",
            event_date=today - timedelta(days=3),
            summary="Comprometidas las 3 tareas MVP (36h) con revisión programada para fin de sprint.",
            attendees_json=json.dumps(["Diego Ramírez", "Laura Mendoza"]),
            action_items_json=json.dumps(["Compartir entorno staging con almacén el día 10"]),
            author_id=u_dev.id,
        )
    )
    db.add_all(
        [
            TimesheetEntry(
                project_id=proj.id,
                task_id=t1.id,
                user_id=u_dev.id,
                work_date=today - timedelta(days=1),
                hours=10.0,
                notes="Implementación de modelos y endpoints de recepción.",
            ),
            TimesheetEntry(
                project_id=proj.id,
                task_id=t2.id,
                user_id=u_dev.id,
                work_date=today,
                hours=4.0,
                notes="Generador QR inicial y benchmarks locales.",
            ),
        ]
    )

    db.commit()


def ensure_multi_department_workspaces(db: Session) -> None:
    """Crea de forma idempotente espacios aislados de ejemplo para Mantenimiento e Ingeniería.

    Permite probar inmediatamente que el Jefe de Mantenimiento solo ve sus cronogramas y tareas,
    y el Jefe de Proyectos de Ingeniería solo ve los suyos, sin alterar los IDs base del seed.
    """
    today = date.today()
    pwd = hash_password("demo123")

    # 1. Departamento y Jefe de Mantenimiento Industrial
    d_mant = db.scalar(select(Department).where(Department.code == "MANT"))
    if not d_mant:
        d_mant = Department(code="MANT", name="Mantenimiento Industrial", cost_center="CC-400")
        db.add(d_mant)
        db.flush()

    u_mant = db.scalar(select(User).where(User.email == "mantenimiento@empresa.local"))
    if not u_mant:
        u_mant = User(
            email="mantenimiento@empresa.local",
            full_name="Javier Ruiz (Jefe de Mantenimiento)",
            password_hash=pwd,
            role="DEPARTMENT_REQUESTER",
            department_id=d_mant.id,
            hourly_internal_rate=52.0,
            weekly_capacity_hours=20.0,
        )
        db.add(u_mant)
        db.flush()

    if not db.scalar(select(Project).where(Project.project_code == "PRJ-2026-MANT")):
        intake_m = ProjectIntake(
            department_id=d_mant.id,
            initiator_id=u_mant.id,
            title="Planificador Preventivo GMAO y Órdenes de Parada",
            problem_description="Las paradas preventivas de calderas, compresores y líneas críticas se llevan en hojas sueltas sin alertas de repuestos ni historial técnico.",
            business_case_time_saved="Reduce 14 horas/semana de planificación de órdenes de trabajo.",
            business_case_value_added="Trazabilidad completa de intervenciones preventivas y correctivas por máquina.",
            business_case_risk_mitigation="Disminuye en 40% las paradas no programadas de planta.",
            expected_end_users_json=json.dumps(["Javier Ruiz (Jefe Mantenimiento)", "Técnicos Turno Mañana/Tarde"]),
            is_urgent=False,
            preliminary_research_completed=True,
            estimated_hours=36.0,
            affected_departments_count=1,
            cross_department_impact=False,
            requires_external_budget=False,
            flow_track="FAST_TRACK",
            status="APPROVED_IN_PORTFOLIO",
            technical_feasibility_ok=True,
            capacity_validated=True,
        )
        db.add(intake_m)
        db.flush()
        proj_m = Project(
            project_code="PRJ-2026-MANT",
            intake_id=intake_m.id,
            title=intake_m.title,
            department_id=d_mant.id,
            business_owner_id=u_mant.id,
            assigned_developer_id=None,
            flow_track="FAST_TRACK",
            portfolio_priority_rank=2,
            lifecycle_phase="M4_EXECUTION",
            delivery_methodology="WATERFALL",
            sprint_length_weeks=2,
            feature_freeze_date=today + timedelta(days=18),
            target_go_live_date=today + timedelta(days=26),
            scope_baseline_locked=True,
            plan_baseline_locked=True,
            baseline_hours=36.0,
            baseline_cost=2160.0,
        )
        db.add(proj_m)
        db.flush()
        db.add(
            ProjectCharter(
                project_id=proj_m.id,
                objectives="Digitalizar el calendario preventivo GMAO y las órdenes de mantenimiento de planta.",
                preliminary_scope="Inventario de activos, calendario preventivo, partes de intervención y alertas de repuestos.",
                explicit_exclusions="Integración SCADA en tiempo real (prevista para Fase 2).",
                purpose="Evitar averías críticas mediante mantenimiento preventivo trazable.",
                stakeholders_json=json.dumps(["Javier Ruiz (Mantenimiento)", "Jefe de Planta"]),
                department_confirmed_by=u_mant.id,
                department_confirmed_at=datetime.now(timezone.utc) - timedelta(days=4),
                confirmation_hash=hashlib.sha256(b"PRJ-2026-MANT:charter").hexdigest(),
            )
        )
        ms_m1 = Milestone(project_id=proj_m.id, name="Hito 1 · Inventario de Máquinas y Gamas", sdlc_phase="DESIGN", due_date=today + timedelta(days=4), is_phase_gate=True, gate_status="PASSED")
        ms_m2 = Milestone(project_id=proj_m.id, name="Hito 2 · Órdenes Preventivas y Alertas", sdlc_phase="CODING", due_date=today + timedelta(days=15), is_phase_gate=True, gate_status="PENDING")
        db.add_all([ms_m1, ms_m2])
        db.flush()
        db.add_all([
            WbsTask(project_id=proj_m.id, milestone_id=ms_m1.id, title="Catálogo de activos críticos y criticidad", description="Alta de calderas, compresores y bombas con fichas técnicas.", sdlc_phase="DESIGN", assignee_id=u_mant.id, start_date=today - timedelta(days=3), end_date=today + timedelta(days=2), estimated_hours=10.0, actual_hours=8.0, kanban_status="DONE"),
            WbsTask(project_id=proj_m.id, milestone_id=ms_m2.id, title="Calendario de gamas preventivas mensuales", description="Generación automática de órdenes semanales por equipo.", sdlc_phase="CODING", assignee_id=u_mant.id, start_date=today + timedelta(days=3), end_date=today + timedelta(days=9), estimated_hours=14.0, actual_hours=5.0, kanban_status="IN_PROGRESS"),
            WbsTask(project_id=proj_m.id, milestone_id=ms_m2.id, title="Control de stock mínimo de repuestos críticos", description="Aviso automático cuando falten rodamientos o juntas.", sdlc_phase="TESTING", assignee_id=u_mant.id, start_date=today + timedelta(days=10), end_date=today + timedelta(days=16), estimated_hours=12.0, actual_hours=0.0, kanban_status="READY"),
        ])
        db.flush()
        mtasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj_m.id).order_by(WbsTask.id)).all()
        if len(mtasks) >= 3:
            db.add_all([
                TaskDependency(predecessor_task_id=mtasks[0].id, successor_task_id=mtasks[1].id, dependency_type="FS"),
                TaskDependency(predecessor_task_id=mtasks[1].id, successor_task_id=mtasks[2].id, dependency_type="FS"),
            ])

    # 2. Departamento y Jefe de Proyectos de Ingeniería
    d_ing = db.scalar(select(Department).where(Department.code == "ING"))
    if not d_ing:
        d_ing = Department(code="ING", name="Proyectos de Ingeniería", cost_center="CC-500")
        db.add(d_ing)
        db.flush()

    u_ing = db.scalar(select(User).where(User.email == "ingenieria@empresa.local"))
    if not u_ing:
        u_ing = User(
            email="ingenieria@empresa.local",
            full_name="Sofía Herrera (Jefe de Proyectos de Ingeniería)",
            password_hash=pwd,
            role="DEPARTMENT_REQUESTER",
            department_id=d_ing.id,
            hourly_internal_rate=58.0,
            weekly_capacity_hours=20.0,
        )
        db.add(u_ing)
        db.flush()

    if not db.scalar(select(Project).where(Project.project_code == "PRJ-2026-ING")):
        intake_i = ProjectIntake(
            department_id=d_ing.id,
            initiator_id=u_ing.id,
            title="Control de Revisiones de Planos CAD y Certificaciones de Obra",
            problem_description="Los planos estructurales y certificaciones de contratistas circulan por carpetas compartidas sin control de versión vigente ni aprobación trazable.",
            business_case_time_saved="Ahorra 12 horas/semana en control documental de proyectos de ingeniería.",
            business_case_value_added="Garantiza que taller y obra trabajen siempre con la revisión aprobada vigente.",
            business_case_risk_mitigation="Elimina sobrecostes por fabricación sobre planos obsoletos.",
            expected_end_users_json=json.dumps(["Sofía Herrera (Ingeniería)", "Proyectistas CAD", "Directores de Obra"]),
            is_urgent=False,
            preliminary_research_completed=True,
            estimated_hours=44.0,
            affected_departments_count=1,
            cross_department_impact=False,
            requires_external_budget=False,
            flow_track="FULL_FLOW",
            status="APPROVED_IN_PORTFOLIO",
            technical_feasibility_ok=True,
            capacity_validated=True,
        )
        db.add(intake_i)
        db.flush()
        proj_i = Project(
            project_code="PRJ-2026-ING",
            intake_id=intake_i.id,
            title=intake_i.title,
            department_id=d_ing.id,
            business_owner_id=u_ing.id,
            assigned_developer_id=None,
            flow_track="FULL_FLOW",
            portfolio_priority_rank=3,
            lifecycle_phase="M4_EXECUTION",
            delivery_methodology="SCRUM",
            sprint_length_weeks=2,
            feature_freeze_date=today + timedelta(days=22),
            target_go_live_date=today + timedelta(days=32),
            scope_baseline_locked=True,
            plan_baseline_locked=True,
            baseline_hours=44.0,
            baseline_cost=2860.0,
        )
        db.add(proj_i)
        db.flush()
        db.add(
            ProjectCharter(
                project_id=proj_i.id,
                objectives="Centralizar el versionado de planos CAD, aprobaciones técnicas y certificaciones mensuales de ingeniería.",
                preliminary_scope="Repositorio versionado Rev.A/B/C, flujo de firma técnica y control de hitos de obra.",
                explicit_exclusions="Renderizado 3D nativo dentro del navegador (solo visor PDF/DXF).",
                purpose="Asegurar trazabilidad técnica y control presupuestario en proyectos de ingeniería.",
                stakeholders_json=json.dumps(["Sofía Herrera (Proyectos de Ingeniería)", "Oficina Técnica"]),
                department_confirmed_by=u_ing.id,
                department_confirmed_at=datetime.now(timezone.utc) - timedelta(days=3),
                confirmation_hash=hashlib.sha256(b"PRJ-2026-ING:charter").hexdigest(),
            )
        )
        ms_i1 = Milestone(project_id=proj_i.id, name="Hito 1 · Control de Versiones CAD (Rev.A/B/C)", sdlc_phase="DESIGN", due_date=today + timedelta(days=6), is_phase_gate=True, gate_status="PASSED")
        ms_i2 = Milestone(project_id=proj_i.id, name="Hito 2 · Certificaciones y Desviaciones de Obra", sdlc_phase="CODING", due_date=today + timedelta(days=20), is_phase_gate=True, gate_status="PENDING")
        db.add_all([ms_i1, ms_i2])
        db.flush()
        db.add_all([
            WbsTask(project_id=proj_i.id, milestone_id=ms_i1.id, title="Flujo de aprobación de planos Rev.A → Vigente", description="Bloqueo automático de planos obsoletos con marca de agua.", sdlc_phase="DESIGN", assignee_id=u_ing.id, start_date=today - timedelta(days=2), end_date=today + timedelta(days=5), estimated_hours=14.0, actual_hours=9.0, kanban_status="DONE"),
            WbsTask(project_id=proj_i.id, milestone_id=ms_i2.id, title="Módulo de certificaciones mensuales de contratistas", description="Comparativa de avance físico vs presupuesto de ingeniería.", sdlc_phase="CODING", assignee_id=u_ing.id, start_date=today + timedelta(days=6), end_date=today + timedelta(days=12), estimated_hours=16.0, actual_hours=6.0, kanban_status="IN_PROGRESS"),
            WbsTask(project_id=proj_i.id, milestone_id=ms_i2.id, title="Panel de entregas y memorias técnicas por expediente", description="Checklist de documentación final As-Built.", sdlc_phase="TESTING", assignee_id=u_ing.id, start_date=today + timedelta(days=13), end_date=today + timedelta(days=21), estimated_hours=14.0, actual_hours=0.0, kanban_status="READY"),
        ])
        db.flush()
        itasks = db.scalars(select(WbsTask).where(WbsTask.project_id == proj_i.id).order_by(WbsTask.id)).all()
        if len(itasks) >= 3:
            db.add_all([
                TaskDependency(predecessor_task_id=itasks[0].id, successor_task_id=itasks[1].id, dependency_type="FS"),
                TaskDependency(predecessor_task_id=itasks[1].id, successor_task_id=itasks[2].id, dependency_type="FS"),
            ])

    # Asegurar dependencias de ejemplo en proyectos ya existentes que no tengan ninguna
    for pcode in ("PRJ-2026-0001", "PRJ-2026-MANT", "PRJ-2026-ING"):
        p_obj = db.scalar(select(Project).where(Project.project_code == pcode))
        if not p_obj:
            continue
        ptasks = db.scalars(select(WbsTask).where(WbsTask.project_id == p_obj.id).order_by(WbsTask.id)).all()
        tids = [t.id for t in ptasks]
        if len(ptasks) >= 2 and not db.scalar(select(TaskDependency).where(TaskDependency.successor_task_id.in_(tids)).limit(1)):
            db.add(TaskDependency(predecessor_task_id=ptasks[0].id, successor_task_id=ptasks[1].id, dependency_type="FS"))
            if len(ptasks) >= 3:
                db.add(TaskDependency(predecessor_task_id=ptasks[1].id, successor_task_id=ptasks[2].id, dependency_type="FS"))

    db.commit()
