"""Suite de validación integral contra los 5 criterios de aceptación de la Sección 8 del Prompt Maestro."""

from __future__ import annotations

import hashlib
from datetime import date, datetime, timedelta, timezone


def test_section8_1_intake_blocks_and_two_track_routing(test_env):
    """Verifica Admisión/Filtro estricto y Enrutamiento por umbral (FAST_TRACK vs FULL_FLOW)."""
    c = test_env["client"]
    dept_h = test_env["dept_hdr"]
    dev_h = test_env["dev_hdr"]
    pmo_h = test_env["pmo_hdr"]

    # 1. Urgente sin fecha límite debe bloquearse (HTTP 400)
    r = c.post(
        "/api/intakes",
        headers=dept_h,
        json={
            "department_id": 1,
            "title": "App urgente sin fecha",
            "problem_description": "Problema operativo crítico sin deadline",
            "business_case_time_saved": "10h/semana",
            "expected_end_users": ["Laura"],
            "is_urgent": True,
        },
    )
    assert r.status_code == 400

    # 2. Crear solicitud válida en borrador (sin investigación preliminar todavía)
    r = c.post(
        "/api/intakes",
        headers=dept_h,
        json={
            "department_id": 1,
            "title": "Automatización de Inventario de Talleres",
            "problem_description": "Control manual de herramientas prestadas provoca pérdidas.",
            "business_case_time_saved": "12h/semana",
            "expected_end_users": ["Laura Mendoza", "Luis Gómez"],
            "is_urgent": True,
            "required_deadline": str(date.today() + timedelta(days=30)),
            "affected_departments_count": 1,
        },
    )
    assert r.status_code == 201
    intake_fast_id = r.json()["id"]

    # 3. Intentar enviar SIN investigación preliminar debe bloquearse (HTTP 400)
    r_sub_fail = c.post(f"/api/intakes/{intake_fast_id}/submit", headers=dept_h)
    assert r_sub_fail.status_code == 400

    # 4. Añadir comentario de investigación preliminar y enviar a 1ª Revisión
    r = c.post(
        f"/api/intakes/{intake_fast_id}/preliminary-comments",
        headers=dept_h,
        json={
            "author_name": "Luis Gómez",
            "author_role": "Jefe de Taller",
            "comment_text": "Validado con los 6 operarios del turno de mañana.",
        },
    )
    assert r.status_code == 201
    r = c.post(f"/api/intakes/{intake_fast_id}/submit", headers=dept_h)
    assert r.status_code == 200
    assert r.json()["status"] == "FIRST_REVIEW"

    # 5. SoD: el departamento NO puede hacer 1ª revisión (solo PMO)
    assert c.post(
        f"/api/intakes/{intake_fast_id}/first-review",
        headers=dept_h,
        json={"decision": "APPROVE_TO_SECOND_REVIEW", "notes": "Intento no autorizado"},
    ).status_code == 403

    # 6. PMO aprueba 1ª revisión -> SECOND_REVIEW
    r = c.post(
        f"/api/intakes/{intake_fast_id}/first-review",
        headers=pmo_h,
        json={"decision": "APPROVE_TO_SECOND_REVIEW", "notes": "Viable estratégicamente"},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "SECOND_REVIEW"

    # 7. 2ª Revisión sin validar capacidad debe bloquearse
    r_cap_fail = c.post(
        f"/api/intakes/{intake_fast_id}/second-review",
        headers=dev_h,
        json={
            "decision": "APPROVE",
            "estimated_hours": 24,
            "technical_feasibility_ok": True,
            "capacity_validated": False,
            "notes": "Sin validar capacidad",
        },
    )
    assert r_cap_fail.status_code == 400

    # 8. 2ª Revisión con 24h (<= 40h, 1 depto) -> FAST_TRACK -> Aprobado directo en cartera con código PRJ-
    r_fast = c.post(
        f"/api/intakes/{intake_fast_id}/second-review",
        headers=dev_h,
        json={
            "decision": "APPROVE",
            "estimated_hours": 24,
            "technical_feasibility_ok": True,
            "capacity_validated": True,
            "notes": "Carril rápido viable",
        },
    )
    assert r_fast.status_code == 200
    assert r_fast.json()["flow_track"] == "FAST_TRACK"
    assert r_fast.json()["status"] == "APPROVED_IN_PORTFOLIO"
    assert r_fast.json()["project_code"].startswith("PRJ-")

    # 9. Ahora probamos FLUJO COMPLETO (solicitud #1 del seed ya está en FIRST_REVIEW y afecta 2 deptos)
    r_full = c.post(
        "/api/intakes/1/first-review",
        headers=pmo_h,
        json={"decision": "APPROVE_TO_SECOND_REVIEW", "notes": "Pasa a evaluación técnica"},
    )
    assert r_full.status_code == 200
    r_full2 = c.post(
        "/api/intakes/1/second-review",
        headers=dev_h,
        json={
            "decision": "APPROVE",
            "estimated_hours": 90,
            "affected_departments_count": 2,
            "cross_department_impact": True,
            "technical_feasibility_ok": True,
            "capacity_validated": True,
            "notes": "Supera umbral, requiere comité ejecutivo",
        },
    )
    assert r_full2.status_code == 200
    assert r_full2.json()["flow_track"] == "FULL_FLOW"
    assert r_full2.json()["status"] == "EXECUTIVE_APPROVAL"
    assert r_full2.json()["project_code"] is None

    # 10. Aprobación ejecutiva por PMO genera proyecto oficial
    r_exec = c.post(
        "/api/intakes/1/executive-approval",
        headers=pmo_h,
        json={"decision": "APPROVE", "portfolio_priority_rank": 1, "notes": "Aprobado por Dirección"},
    )
    assert r_exec.status_code == 200
    assert r_exec.json()["status"] == "APPROVED_IN_PORTFOLIO"
    assert r_exec.json()["project_code"].startswith("PRJ-")


def test_section8_full_end_to_end_m2_to_closed_with_all_guards(test_env):
    """Recorre un proyecto completo de M1 a CLOSED verificando:
    - 6 criterios de calidad y detector de ambigüedad
    - Confirmación digital del Charter (SoD)
    - Bloqueo de capacidad semanal consolidada del desarrollador
    - Escudo de Control de Cambios (bloqueo de tarea fuera de alcance + CR con impacto RTM + aprobación)
    - UAT Sign-Off (SoD: dev bloqueado, dept autorizado)
    - Despliegue seguro (CI/CD + clean-room + rollback probado + monitoreo)
    - Handoff 6 ejes + matriz de riesgos heredados 5x5 + soporte post-handoff
    - Acta certificable con hash SHA-256 + firmas
    - Gestión del cambio y verificación de adopción real antes del cierre
    """
    c = test_env["client"]
    dept_h = test_env["dept_hdr"]
    dev_h = test_env["dev_hdr"]
    pmo_h = test_env["pmo_hdr"]

    # Crear y aprobar iniciativa Fast-Track para llevarla de M2 a CLOSED
    r = c.post(
        "/api/intakes",
        headers=dept_h,
        json={
            "department_id": 1,
            "title": "Gestor de Turnos de Mantenimiento",
            "problem_description": "Asignación en papel causa solapes de guardia.",
            "business_case_time_saved": "8h/semana",
            "expected_end_users": ["Laura Mendoza"],
        },
    )
    iid = r.json()["id"]
    c.post(
        f"/api/intakes/{iid}/preliminary-comments",
        headers=dept_h,
        json={"author_name": "Laura", "author_role": "Ops", "comment_text": "Revisado con equipo."},
    )
    assert c.post(f"/api/intakes/{iid}/submit", headers=dept_h).status_code == 200
    assert (
        c.post(
            f"/api/intakes/{iid}/first-review",
            headers=pmo_h,
            json={"decision": "APPROVE_TO_SECOND_REVIEW", "notes": "Viable estratégicamente"},
        ).status_code
        == 200
    )
    r_ok = c.post(
        f"/api/intakes/{iid}/second-review",
        headers=dev_h,
        json={
            "decision": "APPROVE",
            "estimated_hours": 16,
            "technical_feasibility_ok": True,
            "capacity_validated": True,
            "notes": "Viable",
        },
    )
    assert r_ok.status_code == 200
    pid = r_ok.json()["project_id"]

    # --- MÓDULO 2: Charter (SoD) + 6 criterios + Ambigüedad + RTM ---
    # 1. Intentar avanzar sin Charter ni requisitos -> Bloqueado
    assert c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h).status_code == 400

    # 2. Completar Charter con exclusiones explícitas
    c.put(
        f"/api/projects/{pid}/charter",
        headers=dev_h,
        json={
            "objectives": "Digitalizar turnos semanales sin solapes.",
            "preliminary_scope": "Calendario de turnos y notificación automática.",
            "explicit_exclusions": "No incluye cálculo de nómina ni horas extra en v1.",
            "purpose": "Evitar solapes de guardia.",
            "stakeholders": ["Laura Mendoza", "Diego Ramírez"],
        },
    )
    # SoD: Desarrollador NO puede confirmar el Charter en lugar del departamento
    assert c.post(f"/api/projects/{pid}/charter/confirm", headers=dev_h).status_code == 403
    assert c.post(f"/api/projects/{pid}/charter/confirm", headers=dept_h).status_code == 200

    # 3. Registrar requisito con término ambiguo ('rápido') sin métrica -> advierte y bloquea Gate M2
    r_amb = c.post(
        f"/api/projects/{pid}/requirements",
        headers=dev_h,
        json={
            "category": "SYSTEM_FUNCTIONAL",
            "title": "Consulta rápida de turnos",
            "description": "El sistema debe ser rápido e intuitivo al listar guardias.",
            "q_necessary": True,
            "q_specific": True,
            "q_understandable": True,
            "q_accurate": True,
            "q_feasible": True,
            "q_testable": True,
            "verification_criterion": "Mostrar lista completa sin errores",
            "moscow_priority": "MUST",
        },
    )
    assert r_amb.status_code == 201
    req_id = r_amb.json()["id"]
    assert "rápido" in r_amb.json()["ambiguity_warnings"] or "intuitivo" in r_amb.json()["ambiguity_warnings"]
    assert c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h).status_code == 400

    # 4. Corregir requisito añadiendo métrica objetiva cuantificable -> desaparecen advertencias
    r_fix = c.put(
        f"/api/projects/{pid}/requirements/{req_id}",
        headers=dev_h,
        json={"verification_criterion": "Retornar el listado de turnos en <= 300ms para 500 registros"},
    )
    assert r_fix.status_code == 200
    assert r_fix.json()["ambiguity_warnings"] == []

    # Enlazar SDD en RTM
    c.post(
        f"/api/projects/{pid}/design-artifacts",
        headers=dev_h,
        json={"doc_type": "SDD", "title": "SDD Turnos v1", "version": "1.0", "requirement_ids": [req_id]},
    )

    # Avanzar Gate M2 -> M3_PLANNING
    r_m3 = c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h)
    assert r_m3.status_code == 200
    assert r_m3.json()["lifecycle_phase"] == "M3_PLANNING"

    # --- MÓDULO 3: Planificación + Bloqueo de Capacidad Semanal ---
    future_start = date.today() + timedelta(days=30)
    future_end = future_start + timedelta(days=4)

    # Intentar programar 50h en una sola semana (> 35h capacidad semanal) -> BLOQUEO 409
    r_cap_block = c.post(
        f"/api/projects/{pid}/planning/tasks",
        headers=dev_h,
        json={
            "title": "Tarea sobredimensionada",
            "sdlc_phase": "CODING",
            "start_date": str(future_start),
            "end_date": str(future_end),
            "estimated_hours": 50.0,
            "requirement_ids": [req_id],
        },
    )
    assert r_cap_block.status_code == 409

    # Crear hito, tarea dentro de capacidad (16h), presupuesto, riesgo, plan comunicación y plan calidad
    ms = c.post(
        f"/api/projects/{pid}/planning/milestones",
        headers=dev_h,
        json={"name": "Gate Codificación", "sdlc_phase": "CODING", "due_date": str(future_end)},
    ).json()
    task = c.post(
        f"/api/projects/{pid}/planning/tasks",
        headers=dev_h,
        json={
            "title": "API y vista de turnos semanales",
            "milestone_id": ms["id"],
            "sdlc_phase": "CODING",
            "start_date": str(future_start),
            "end_date": str(future_end),
            "estimated_hours": 16.0,
            "requirement_ids": [req_id],
        },
    )
    assert task.status_code == 201
    task_id = task.json()["id"]

    c.post(
        f"/api/projects/{pid}/planning/budget",
        headers=dev_h,
        json={"line_type": "DEVELOPER", "description": "Desarrollo interno", "estimated_hours": 16, "unit_rate": 65},
    )
    c.post(
        f"/api/projects/{pid}/planning/risks",
        headers=dev_h,
        json={"title": "Cambio de turnos festivos", "owner_name": "Diego", "probability": 2, "impact": 3, "response_protocol": "Tabla configurable de festivos."},
    )
    c.put(
        f"/api/projects/{pid}/planning/communication-plan",
        headers=dev_h,
        json={"single_channel_name": "#proyecto-turnos", "async_cadence": "Semanal Loom"},
    )
    c.put(
        f"/api/projects/{pid}/planning/quality-plan",
        headers=dev_h,
        json={"kpis": [{"kpi": "Latencia", "target": "<= 300ms"}], "internal_testing_strategy": "Pytest unit + integration"},
    )

    # Avanzar Gate M3 -> M4_EXECUTION
    r_m4 = c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h)
    assert r_m4.status_code == 200
    assert r_m4.json()["lifecycle_phase"] == "M4_EXECUTION"

    # --- MÓDULO 4: Escudo de Control de Cambios + Timesheets + Alertas ---
    # 1. Intentar añadir una tarea directa fuera de alcance estando en ejecución -> BLOQUEADO 409
    r_creep = c.post(
        f"/api/projects/{pid}/planning/tasks",
        headers=dev_h,
        json={
            "title": "Función extra pedida por pasillo",
            "sdlc_phase": "CODING",
            "start_date": str(future_start + timedelta(days=7)),
            "end_date": str(future_start + timedelta(days=9)),
            "estimated_hours": 4.0,
        },
    )
    assert r_creep.status_code == 409

    # 2. Registrar Solicitud de Cambio vinculada al requisito -> consulta RTM automáticamente
    cr_res = c.post(
        f"/api/projects/{pid}/execution/change-requests",
        headers=dept_h,
        json={
            "title": "Notificación por correo al reasignar guardia",
            "description": "Enviar aviso automático al operario sustituto.",
            "justification": "Evitar ausencias por cambios de última hora.",
            "affected_requirement_ids": [req_id],
        },
    )
    assert cr_res.status_code == 201
    cr_id = cr_res.json()["id"]
    assert task_id in cr_res.json()["rtm_impact"]["task_ids"]

    # Desarrollador analiza impacto; SoD impide que desarrollador la apruebe
    assert c.post(
        f"/api/projects/{pid}/execution/change-requests/{cr_id}/analyze",
        headers=dev_h,
        json={"impact_hours": 4.0, "impact_days_delay": 2, "technical_analysis_notes": "Impacta servicio de alertas."},
    ).status_code == 200
    assert c.post(
        f"/api/projects/{pid}/execution/change-requests/{cr_id}/decide",
        headers=dev_h,
        json={"decision": "APPROVED_EXTEND", "decision_notes": "Autoaprobación prohibida"},
    ).status_code == 403
    assert c.post(
        f"/api/projects/{pid}/execution/change-requests/{cr_id}/decide",
        headers=dept_h,
        json={"decision": "APPROVED_EXTEND", "decision_notes": "Aceptamos ampliar 2 días y 4 horas"},
    ).status_code == 200

    # Ahora SÍ permite crear la tarea vinculada al CR aprobado
    cr_task = c.post(
        f"/api/projects/{pid}/planning/tasks",
        headers=dev_h,
        json={
            "title": "Envío de correo al sustituto (CR-001)",
            "sdlc_phase": "CODING",
            "start_date": str(future_start + timedelta(days=7)),
            "end_date": str(future_start + timedelta(days=9)),
            "estimated_hours": 4.0,
            "change_request_id": cr_id,
        },
    )
    assert cr_task.status_code == 201
    cr_task_id = cr_task.json()["id"]

    # Completar tareas, imputar horas y aprobar pruebas técnicas internas
    c.post(
        f"/api/projects/{pid}/execution/timesheets",
        headers=dev_h,
        json={"task_id": task_id, "work_date": str(date.today()), "hours": 15.0, "notes": "Desarrollo base"},
    )
    c.patch(f"/api/projects/{pid}/execution/tasks/{task_id}/status", headers=dev_h, json={"kanban_status": "DONE"})
    c.patch(f"/api/projects/{pid}/execution/tasks/{cr_task_id}/status", headers=dev_h, json={"kanban_status": "DONE"})
    c.put(f"/api/projects/{pid}/execution/internal-tests", headers=dev_h, json={"internal_tests_passed": True})

    r_uat_phase = c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h)
    assert r_uat_phase.status_code == 200
    assert r_uat_phase.json()["lifecycle_phase"] == "M5_UAT"

    # --- MÓDULO 5: UAT (Sign-Off SoD) -> Despliegue (Rollback) -> Handoff (6 ejes + 5x5 + SHA-256) -> Adopción -> CLOSED ---
    # Bloqueo de despliegue antes de UAT Sign-Off
    assert c.put(
        f"/api/projects/{pid}/closure/deployment",
        headers=dev_h,
        json={
            "release_version": "1.0.0",
            "cicd_automated_verified": True,
            "clean_room_staging_verified": True,
            "rollback_plan_documented": True,
            "rollback_tested_at": datetime.now(timezone.utc).isoformat(),
            "post_deploy_monitoring_active": True,
        },
    ).status_code == 409

    # Configurar UAT
    c.put(
        f"/api/projects/{pid}/closure/uat/plan",
        headers=dev_h,
        json={"objective": "Validar gestión de turnos en staging", "bugfix_capacity_hours": 6.0},
    )
    c.post(
        f"/api/projects/{pid}/closure/uat/participants",
        headers=dept_h,
        json={"full_name": "Laura Mendoza", "department_role": "Responsable Ops", "tech_proficiency": "BASIC"},
    )
    script_id = c.post(
        f"/api/projects/{pid}/closure/uat/scripts",
        headers=dev_h,
        json={"requirement_id": req_id, "title": "Validar asignación sin solape", "expected_result": "Guardia asignada en <= 300ms"},
    ).json()["id"]
    assert c.post(
        f"/api/projects/{pid}/closure/uat/scripts/{script_id}/execute",
        headers=dept_h,
        json={"execution_status": "PASSED", "evidence_notes": "Validado en staging"},
    ).status_code == 200

    # Verificar trazabilidad RTM completa hasta UAT
    rtm = c.get(f"/api/projects/{pid}/rtm", headers=dev_h).json()
    assert rtm["rows"][0]["full_trace_complete"] is True

    # SoD: Desarrollador NO puede emitir UAT Sign-Off
    assert c.post(
        f"/api/projects/{pid}/closure/uat/signoff",
        headers=dev_h,
        json={"decision": "APPROVED", "comments": "Intento dev"},
    ).status_code == 403
    assert c.post(
        f"/api/projects/{pid}/closure/uat/signoff",
        headers=dept_h,
        json={"decision": "APPROVED", "comments": "Conforme para producción"},
    ).status_code == 201

    # Gate UAT -> M5_DEPLOYMENT
    assert c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h).json()["lifecycle_phase"] == "M5_DEPLOYMENT"

    # Despliegue seguro
    assert c.put(
        f"/api/projects/{pid}/closure/deployment",
        headers=dev_h,
        json={
            "release_version": "1.0.0",
            "cicd_automated_verified": True,
            "cicd_pipeline_url": "https://github.com/org/turnos/actions/1",
            "clean_room_staging_verified": True,
            "staging_build_id": "CLEAN-100",
            "rollback_plan_documented": True,
            "rollback_tested_at": datetime.now(timezone.utc).isoformat(),
            "rollback_procedure_notes": "Snapshot restaurado en 4 min en staging",
            "post_deploy_monitoring_active": True,
            "monitoring_dashboard_url": "https://monitor.local/turnos",
        },
    ).status_code == 200

    # Gate Despliegue -> M5_HANDOFF
    assert c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h).json()["lifecycle_phase"] == "M5_HANDOFF"

    # Handoff en 6 ejes + Riesgo heredado 5x5 + Acta SHA-256
    c.post(
        f"/api/projects/{pid}/closure/handoff/init",
        headers=dev_h,
        json={"post_handoff_support_weeks": 3, "support_start_date": str(date.today()), "support_owner_name": "Diego Ramírez"},
    )
    closure_state = c.get(f"/api/projects/{pid}/closure", headers=dev_h).json()
    assert len(closure_state["handoff"]["items"]) == 12  # 6 ejes x 2 verificaciones
    for item in closure_state["handoff"]["items"]:
        c.put(
            f"/api/projects/{pid}/closure/handoff/items/{item['id']}",
            headers=dev_h,
            json={"is_completed": True, "evidence_url_or_note": "Verificado en repositorio y runbook"},
        )

    risk_res = c.post(
        f"/api/projects/{pid}/closure/handoff/inherited-risks",
        headers=dev_h,
        json={
            "title": "Renovación anual de certificado TLS interno",
            "probability": 3,
            "impact": 4,
            "mitigation_owner": "Sistemas",
            "mitigation_plan": "Alerta automatizada 30 días antes del vencimiento.",
        },
    ).json()
    assert risk_res["score"] == 12
    assert risk_res["classification"] == "HIGH"

    sha = hashlib.sha256(b"release-turnos-v1.0.0").hexdigest()
    assert c.post(
        f"/api/projects/{pid}/closure/acceptance-certificate",
        headers=dev_h,
        json={"release_version": "1.0.0", "artifact_sha256": sha, "uat_result_summary": "100% UAT aprobados"},
    ).status_code == 201
    c.post(f"/api/projects/{pid}/closure/acceptance-certificate/sign", headers=dev_h)
    c.post(f"/api/projects/{pid}/closure/acceptance-certificate/sign", headers=dept_h)

    # Gate Handoff -> M5_ADOPTION
    assert c.post(f"/api/projects/{pid}/advance-phase", headers=dev_h).json()["lifecycle_phase"] == "M5_ADOPTION"

    # Gestión del cambio: sin adopción verificada no puede cerrarse
    assert c.post(f"/api/projects/{pid}/advance-phase", headers=pmo_h).status_code == 400
    c.post(
        f"/api/projects/{pid}/closure/change-management",
        headers=dev_h,
        json={
            "activity_type": "TRAINING_SESSION",
            "title": "Capacitación inicial equipo mantenimiento",
            "activity_date": str(date.today()),
            "attendees_count": 8,
        },
    )
    c.post(
        f"/api/projects/{pid}/closure/change-management",
        headers=dept_h,
        json={
            "activity_type": "ADOPTION_VERIFICATION",
            "title": "Confirmación uso diario en 100% de turnos",
            "activity_date": str(date.today()),
            "adoption_metric_pct": 95.0,
        },
    )

    # Gate Final -> CLOSED
    r_closed = c.post(f"/api/projects/{pid}/advance-phase", headers=pmo_h)
    assert r_closed.status_code == 200
    assert r_closed.json()["lifecycle_phase"] == "CLOSED"

    # Verificar que la bandeja de integraciones (SMTP + GitHub + Jira) registró eventos del ciclo de vida
    outbox = c.get("/api/integrations/outbox", headers=pmo_h).json()
    channels = {o["channel"] for o in outbox}
    assert {"EMAIL_SMTP", "GITHUB_WEBHOOK", "JIRA_WEBHOOK"}.issubset(channels)


def test_jira_search_and_task_drawer_edit_with_capacity_guard(test_env):
    """Verifica búsqueda global (Ctrl+K) y edición de tareas desde el Slide-Over Drawer con bloqueo de capacidad."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]

    # Búsqueda global debe encontrar proyecto, tarea y requisito del seed
    s = c.get("/api/search?q=QR", headers=dev_h)
    assert s.status_code == 200
    body = s.json()
    assert len(body["projects"]) >= 1
    assert len(body["tasks"]) >= 1
    assert len(body["requirements"]) >= 1

    # Editar detalles de tarea #2 desde el Drawer (dentro de capacidad)
    r_ok = c.patch(
        "/api/projects/1/execution/tasks/2",
        headers=dev_h,
        json={"title": "Generador PDF QR v2", "estimated_hours": 10.0},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["title"] == "Generador PDF QR v2"

    # Editar horas a 60h en una sola semana -> bloqueado por capacidad semanal (409)
    mon = date.today() + timedelta(days=(7 - date.today().weekday()) % 7 + 21)
    fri = mon + timedelta(days=4)
    r_block = c.patch(
        "/api/projects/1/execution/tasks/2",
        headers=dev_h,
        json={"start_date": str(mon), "end_date": str(fri), "estimated_hours": 60.0},
    )
    assert r_block.status_code == 409


def test_uat_six_steps_and_excel_word_exports(test_env):
    """Verifica los 6 pasos UAT completos, independencia del desarrollo, 5 campos, comentarios de mejora y exportación Excel/Word."""
    c = test_env["client"]
    dept_h = test_env["dept_hdr"]
    dev_h = test_env["dev_hdr"]

    # Paso 1: Configurar criterios de aceptación, entorno realista y cadencia
    r_plan = c.put(
        "/api/projects/1/closure/uat/plan",
        headers=dev_h,
        json={
            "objective": "Validar usabilidad y flujo completo de almacén",
            "environment_url": "https://staging-qr.empresa.local",
            "bugfix_capacity_hours": 10.0,
            "crit_max_response_ms": 500,
            "env_independent_verified": True,
            "env_workload_realistic": True,
            "env_security_privacy_ok": True,
            "env_infra_perf_ok": True,
            "shared_with_stakeholders": True,
            "uat_cadence": "ITERATIVE_PER_SPRINT",
            "contingency_rollback_validated": True,
        },
    )
    assert r_plan.status_code == 200

    # Paso 3: Rechazar participante NO independiente del desarrollo
    r_bad_part = c.post(
        "/api/projects/1/closure/uat/participants",
        headers=dept_h,
        json={
            "full_name": "Diego Ramírez",
            "department_role": "Dev",
            "tech_proficiency": "ADVANCED",
            "is_independent_from_dev": False,
        },
    )
    assert r_bad_part.status_code == 400

    r_part = c.post(
        "/api/projects/1/closure/uat/participants",
        headers=dept_h,
        json={
            "full_name": "Javier Gil",
            "department_role": "Encargado Almacén",
            "tech_proficiency": "BASIC",
            "is_independent_from_dev": True,
            "usage_profile_notes": "Uso diario en tableta Android",
        },
    )
    assert r_part.status_code == 201
    part_id = r_part.json()["id"]

    # Paso 2: Guión con los 5 campos básicos
    r_sc = c.post(
        "/api/projects/1/closure/uat/scripts",
        headers=dev_h,
        json={
            "requirement_id": 1,
            "assigned_participant_id": part_id,
            "title": "Recepción de albarán con etiqueta QR",
            "description": "Comprobar flujo completo de muelle",
            "preconditions": "Operario autenticado con pedido PO-99 abierto",
            "steps": ["Abrir pantalla recepción", "Escanear PO-99", "Confirmar 10 bultos"],
            "expected_result": "Stock actualizado +10 y PDF QR generado en <= 500ms",
            "sprint_cycle": "Sprint 1",
        },
    )
    assert r_sc.status_code == 201
    sid = r_sc.json()["id"]

    # Paso 4: Ejecución con comentarios opcionales de mejora
    r_exec = c.post(
        f"/api/projects/1/closure/uat/scripts/{sid}/execute",
        headers=dept_h,
        json={
            "execution_status": "PASSED",
            "evidence_notes": "Tiempo medido 310ms, etiqueta impresa correctamente.",
            "improvement_comments": "Aumentar tamaño de fuente del botón Confirmar para uso táctil.",
        },
    )
    assert r_exec.status_code == 200

    # Paso 6: Sign-Off con versión probada y reserva menor con plazo
    r_so = c.post(
        "/api/projects/1/closure/uat/signoff",
        headers=dept_h,
        json={
            "tested_version": "1.0.0-rc1",
            "decision": "APPROVED_WITH_MINOR_RESERVATIONS",
            "comments": "Aprobado para salida a producción con mejora menor de botón.",
            "reservations": [{"defect": "Aumentar tamaño botón Confirmar", "deadline": "2027-01-15", "owner": "Diego"}],
        },
    )
    assert r_so.status_code == 201

    # Verificar Checkpoint y campos en GET /closure
    cl = c.get("/api/projects/1/closure", headers=dept_h).json()["uat"]
    assert cl["env_ready"] is True
    assert cl["checkpoint"]["ready_for_signoff"] is True
    assert cl["scripts"][0]["improvement_comments"].startswith("Aumentar")
    assert cl["signoff"]["tested_version"] == "1.0.0-rc1"
    assert len(cl["signoff"]["reservations"]) == 1

    # Verificar exportación Excel (.csv) y Word (.doc)
    r_csv = c.get("/api/projects/1/closure/uat/export/excel", headers=dept_h)
    assert r_csv.status_code == 200
    assert "text/csv" in r_csv.headers["content-type"]
    assert "UAT-001" in r_csv.text
    assert "1.0.0-rc1" in r_csv.text

    r_doc = c.get("/api/projects/1/closure/uat/export/word", headers=dept_h)
    assert r_doc.status_code == 200
    assert "application/msword" in r_doc.headers["content-type"]
    assert "Acta de Aceptaci" in r_doc.text
    assert "Aumentar tama" in r_doc.text


def test_bidirectional_jira_and_trello_sync_and_webhooks(test_env):
    """Verifica sincronización saliente y webhooks entrantes (incl. HEAD 200 OK y HMAC-SHA1 de Trello) con Jira v3 y Trello v1."""
    import base64
    import hmac
    import json

    c = test_env["client"]
    dev_h = test_env["dev_hdr"]

    # 1. Outbound Jira Cloud v3 (crea clave externa)
    rj = c.post("/api/integrations/tasks/2/sync/jira", headers=dev_h)
    assert rj.status_code == 200
    jira_key = rj.json()["external_jira_key"]
    assert jira_key == "DIG-102"

    # 2. Inbound Jira Webhook mueve la tarea a CODE_REVIEW
    r_jw = c.post(
        "/api/webhooks/jira",
        json={"webhookEvent": "jira:issue_updated", "issue": {"key": jira_key, "fields": {"status": {"name": "In Review"}}}},
    )
    assert r_jw.status_code == 200
    assert r_jw.json()["new_status"] == "CODE_REVIEW"

    # 3. Outbound Trello REST v1 (crea card id)
    rt = c.post("/api/integrations/tasks/2/sync/trello", headers=dev_h)
    assert rt.status_code == 200
    card_id = rt.json()["external_trello_card_id"]
    assert len(card_id) == 24

    # 4. Handshake obligatorio de Trello (HEAD 200 OK)
    assert c.head("/api/webhooks/trello").status_code == 200

    # 5. Configurar secreto HMAC-SHA1 de Trello y probar rechazo de firma inválida + aceptación de firma válida
    callback_url = "https://proyectintake.empresa.local/api/webhooks/trello"
    secret = "trello-test-secret-123"
    c.put(
        "/api/config",
        headers=dev_h,
        json={
            "updates": {
                "integrations_settings": {
                    "mode": "SIMULATED",
                    "trello_api_secret": secret,
                    "trello_callback_url": callback_url,
                    "trello_list_map": {"DONE": "list_done_prod"},
                }
            }
        },
    )
    trello_payload = json.dumps(
        {
            "action": {
                "type": "updateCard",
                "data": {"card": {"id": card_id}, "listAfter": {"id": "list_done_prod", "name": "Done"}},
            }
        }
    ).encode("utf-8")

    # Firma inválida -> 401
    r_bad_sig = c.post(
        "/api/webhooks/trello",
        content=trello_payload,
        headers={"Content-Type": "application/json", "x-trello-webhook": "invalid-sig"},
    )
    assert r_bad_sig.status_code == 401

    # Firma HMAC-SHA1 oficial válida -> mueve tarea a DONE
    good_sig = base64.b64encode(
        hmac.new(secret.encode("utf-8"), trello_payload + callback_url.encode("utf-8"), hashlib.sha1).digest()
    ).decode("ascii")
    r_tw = c.post(
        "/api/webhooks/trello",
        content=trello_payload,
        headers={"Content-Type": "application/json", "x-trello-webhook": good_sig},
    )
    assert r_tw.status_code == 200
    assert r_tw.json()["new_status"] == "DONE"


def test_sha256_data_room_cicd_verify_and_word_certificate(test_env):
    """Verifica el flujo de 4 pasos SHA-256 (FIPS 180-4 + eIDAS): CI/CD ingest, Sala de Datos multi-archivo, audit trail de descargas, verificador del receptor (match/mismatch) y Acta Word."""
    c = test_env["client"]
    dept_h = test_env["dept_hdr"]
    dev_h = test_env["dev_hdr"]

    proj = c.get("/api/projects/1/overview", headers=dev_h).json()
    pcode = proj["project_code"]

    # Configurar token CI/CD
    c.put(
        "/api/config",
        headers=dev_h,
        json={"updates": {"integrations_settings": {"mode": "SIMULATED", "cicd_ingest_token": "cicd-secret-99"}}},
    )

    pkg_sha = hashlib.sha256(b"portal-qr-release-v1.0.0.zip").hexdigest()
    tampered_sha = hashlib.sha256(b"portal-qr-release-v1.0.0.zip-1BYTE-CHANGED").hexdigest()

    # 1. CI/CD con token inválido -> 401
    assert (
        c.post(
            f"/api/cicd/projects/{pcode}/deliveries",
            headers={"X-CICD-Token": "wrong"},
            json={"release_version": "1.0.0", "file_name": "portal-qr-v1.0.0.zip", "sha256_hash": pkg_sha},
        ).status_code
        == 401
    )

    # 2. CI/CD con token válido + sello cualificado eIDAS + auto_link_certificate
    r_ci = c.post(
        f"/api/cicd/projects/{pcode}/deliveries",
        headers={"X-CICD-Token": "cicd-secret-99"},
        json={
            "release_version": "1.0.0",
            "file_name": "portal-qr-v1.0.0.zip",
            "artifact_type": "RELEASE_PACKAGE",
            "file_size_bytes": 409600,
            "sha256_hash": pkg_sha,
            "modules_included": ["Backend API", "Frontend SPA", "Manual de Usuario"],
            "changelog_notes": "Entrega v1.0.0 lista para producción",
            "tsa_provider": "TrueScreen eIDAS QTSP",
            "qualified_seal_id": "eIDAS-SEAL-2026-0042",
            "auto_link_certificate": True,
        },
    )
    assert r_ci.status_code == 201
    art_id = r_ci.json()["artifact_id"]
    assert r_ci.json()["certification_method"] == "EIDAS_QUALIFIED_SEAL"

    # 3. Registrar segundo archivo en Sala de Datos (Manual de Usuario)
    manual_sha = hashlib.sha256(b"manual-usuario-almacen.pdf").hexdigest()
    r_man = c.post(
        "/api/projects/1/closure/data-room/artifacts",
        headers=dev_h,
        json={
            "release_version": "1.0.0",
            "file_name": "manual-usuario-almacen.pdf",
            "artifact_type": "USER_MANUAL",
            "sha256_hash": manual_sha,
        },
    )
    assert r_man.status_code == 201

    # 4. Receptor registra descarga y verifica integridad (match + mismatch)
    r_dl = c.post(
        f"/api/projects/1/closure/data-room/artifacts/{art_id}/access",
        headers=dept_h,
        json={"access_type": "DOWNLOADED", "notes": "Descargado por Operaciones"},
    )
    assert r_dl.status_code == 201
    assert r_dl.json()["download_count"] == 1

    r_match = c.post(
        f"/api/projects/1/closure/data-room/artifacts/{art_id}/verify",
        headers=dept_h,
        json={"client_computed_sha256": pkg_sha},
    )
    assert r_match.status_code == 200
    assert r_match.json()["matched"] is True

    r_mismatch = c.post(
        f"/api/projects/1/closure/data-room/artifacts/{art_id}/verify",
        headers=dept_h,
        json={"client_computed_sha256": tampered_sha},
    )
    assert r_mismatch.status_code == 200
    assert r_mismatch.json()["matched"] is False

    # 5. Exportar Acta Certificable (.doc) con SHA-256, sello eIDAS, comandos OS y audit trail
    r_doc = c.get("/api/projects/1/closure/acceptance-certificate/export/word", headers=dept_h)
    assert r_doc.status_code == 200
    assert "application/msword" in r_doc.headers["content-type"]
    assert pkg_sha in r_doc.text
    assert "eIDAS-SEAL-2026-0042" in r_doc.text
    assert "Get-FileHash" in r_doc.text
    assert "shasum -a 256" in r_doc.text
    assert "sha256sum" in r_doc.text
    assert "VERIFIED_MATCH" in r_doc.text


def test_technical_handoff_five_blocks_shadow_ops_and_dossier(test_env):
    """Verifica el traspaso técnico continuo en 5 bloques y 6 ejes: líderes, respaldo secundario, sesiones grabadas, Shadow Ops, deuda técnica 5x5 y Dossier Word."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]

    # Bloque 1 y 5: Inicializar con líderes saliente/receptor, respaldo secundario y 8 semanas (2 meses) de soporte
    r_init = c.post(
        "/api/projects/1/closure/handoff/init",
        headers=dev_h,
        json={
            "outgoing_transition_lead": "Diego Ramírez",
            "incoming_transition_lead": "Marta Operaciones",
            "secondary_technical_backup": "Sergio Sistemas",
            "planned_from_discovery": True,
            "post_handoff_support_weeks": 8,
            "support_start_date": str(date.today()),
            "support_owner_name": "Diego Ramírez",
        },
    )
    assert r_init.status_code == 201

    # Bloque 1 y 4: Registrar sesión de pair programming / walkthrough grabado
    r_sess = c.post(
        "/api/projects/1/closure/handoff/sessions",
        headers=dev_h,
        json={
            "session_type": "PAIR_PROGRAMMING",
            "session_date": str(date.today()),
            "title": "Recorrido CI/CD, runbooks y rollback en staging",
            "participants": "Diego Ramírez, Sergio Sistemas",
            "recording_url": "https://videos.empresa.local/handoff-ci.mp4",
        },
    )
    assert r_sess.status_code == 201
    assert r_sess.json()["total_sessions"] == 1

    # Bloque 4: Operación en Sombra (Shadow Operations)
    r_sh = c.put(
        "/api/projects/1/closure/handoff/shadow-ops",
        headers=dev_h,
        json={
            "shadow_deploy_completed": True,
            "shadow_alerts_validated": True,
            "shadow_backup_restore_verified": True,
        },
    )
    assert r_sh.status_code == 200
    assert r_sh.json()["shadow_ops_ready"] is True

    # Bloque 4: Deuda técnica y hallazgo de seguridad en matriz 5x5
    r_td = c.post(
        "/api/projects/1/closure/handoff/inherited-risks",
        headers=dev_h,
        json={
            "item_category": "SECURITY_FINDING",
            "title": "Rotar clave OAuth de sandbox cada 90 días",
            "probability": 3,
            "impact": 5,
            "mitigation_owner": "Sergio Sistemas",
            "mitigation_plan": "Programar rotación automática en Vault.",
        },
    )
    assert r_td.status_code == 201
    assert r_td.json()["item_category"] == "SECURITY_FINDING"
    assert r_td.json()["classification"] == "CRITICAL"

    # Exportar Dossier Completo de Traspaso Técnico (.doc)
    r_doc = c.get("/api/projects/1/closure/handoff/export/word", headers=dev_h)
    assert r_doc.status_code == 200
    assert "application/msword" in r_doc.headers["content-type"]
    assert "Sergio Sistemas" in r_doc.text
    assert "Shadow Operations" in r_doc.text
    assert "SECURITY_FINDING" in r_doc.text


def test_risk_plan_five_stages_dependencies_and_acta_link(test_env):
    """Verifica las 5 etapas del Plan de Riesgos: recurrentes, P×I + dependencias técnicas, evaluación post-implantación y vínculo automático al Acta."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]

    # Etapa 3: Cargar 4 riesgos recurrentes (SPOF, Documentación, Seguridad, Deuda Técnica)
    r_seed = c.post("/api/projects/1/planning/risks/seed-recurrent", headers=dev_h)
    assert r_seed.status_code == 201
    assert r_seed.json()["added_count"] == 4

    # Etapa 2: Riesgo por dependencias técnicas (>=5 -> HIGH)
    r_dep = c.post(
        "/api/projects/1/planning/risks",
        headers=dev_h,
        json={
            "category": "DEPENDENCY",
            "sdlc_phase": "DEPLOYMENT",
            "title": "Módulo ERP compartido por 6 servicios",
            "owner_name": "Diego Ramírez",
            "probability": 4,
            "impact": 4,
            "dependent_components_count": 6,
            "sop_procedure": "Ventana de corte sábado 02:00 UTC",
            "response_protocol": "Despliegue con plan de cutover y rollback probado.",
        },
    )
    assert r_dep.status_code == 201
    assert r_dep.json()["classification"] == "CRITICAL"
    assert r_dep.json()["dependency_risk_level"] == "HIGH"
    risk_id = r_dep.json()["id"]

    # Etapa 5A: Al generar el Acta de Aceptación, se vinculan automáticamente los riesgos abiertos -> EXCEPTIONS_LOGGED
    sha = hashlib.sha256(b"release-with-open-risks").hexdigest()
    r_cert = c.post(
        "/api/projects/1/closure/acceptance-certificate",
        headers=dev_h,
        json={"release_version": "1.0.0", "artifact_sha256": sha, "uat_result_summary": "UAT OK con riesgos documentados"},
    )
    assert r_cert.status_code == 201
    assert r_cert.json()["acceptance_disposition"] == "EXCEPTIONS_LOGGED"
    assert r_cert.json()["open_risks_count"] >= 5

    # Exportar Acta Word verifica inclusión automática de riesgos abiertos y disposición
    r_doc = c.get("/api/projects/1/closure/acceptance-certificate/export/word", headers=dev_h)
    assert r_doc.status_code == 200
    assert "EXCEPTIONS_LOGGED" in r_doc.text
    assert "Módulo ERP compartido por 6 servicios" in r_doc.text
    assert "Traspaso entregado" in r_doc.text

    # Exportar Acta Markdown (.md) verifica los 5 bloques, resoluciones de 3 partes y cláusulas de cierre
    r_md = c.get("/api/projects/1/closure/acceptance-certificate/export/markdown", headers=dev_h)
    assert r_md.status_code == 200
    assert "text/markdown" in r_md.headers["content-type"]
    assert "## 1. Identificación del Proyecto y de las Partes" in r_md.text
    assert "## 5. Resolución, Reglas de Cierre y Firmas" in r_md.text
    assert "Traspaso entregado" in r_md.text
    assert "10 días hábiles" in r_md.text

    # Etapa 5B: Evaluación post-implantación sobre el riesgo
    r_post = c.put(
        f"/api/projects/1/planning/risks/{risk_id}",
        headers=dev_h,
        json={
            "status": "MITIGATED",
            "post_impl_verified": True,
            "post_impl_unexpected_impact": "Latencia +120ms durante los primeros 10 min",
            "post_impl_action_plan": "Ajustar pool de conexiones en parche v1.0.1",
        },
    )
    assert r_post.status_code == 200
    assert r_post.json()["post_impl_verified"] is True
    assert r_post.json()["status"] == "MITIGATED"


def test_adoption_three_blocks_post_implementation_dora_and_export(test_env):
    """Verifica los 3 bloques de Adopción Real, Post-Implantación frente al negocio, Piloto Beta, Métricas DORA, SoD de confirmación e informe Word."""
    c = test_env["client"]
    dept_h = test_env["dept_hdr"]
    dev_h = test_env["dev_hdr"]

    # Desarrollador registra métricas técnicas y operativas (queda pendiente confirmación de negocio)
    r_save = c.put(
        "/api/projects/1/closure/post-implementation",
        headers=dev_h,
        json={
            "usage_rate_pct": 91.5,
            "usage_frequency_notes": "Uso diario en 100% de recepciones de muelle",
            "change_perception_score": 4.6,
            "listening_cocreation_spaces": "2 talleres de co-creación con almacén",
            "observed_improvements": "Eliminado el desfase de 24h en stock y ahorro de 24h/semana",
            "benefits_achieved": "Ahorro real confirmado de 24h/semana frente a 25h estimadas",
            "process_efficacy_efficiency": "Tiempo de registro de albarán reducido de 8 min a 90 seg",
            "corporate_compliance_ok": True,
            "system_stability_rating": 5,
            "mitigated_risks_summary": "Cola offline mitigó cortes Wi-Fi del muelle sur",
            "unexpected_impacts": "Demanda de soporte para impresora Bluetooth adicional",
            "post_launch_action_plan": "Agregar driver impresora en mantenimiento v1.1",
            "beta_pilot_conducted": True,
            "beta_pilot_users_count": 4,
            "beta_pilot_findings": "Ajuste de tamaño de botón táctil previo a despliegue general",
            "downtime_minutes": 0.0,
            "support_tickets_count": 2,
            "availability_pct": 99.95,
            "dora_deployment_frequency": "Semanal",
            "dora_lead_time_hours": 14.0,
            "dora_change_failure_rate_pct": 0.0,
            "dora_mttr_hours": 0.5,
        },
    )
    assert r_save.status_code == 200
    assert r_save.json()["business_confirmed"] is False

    # SoD: Desarrollador NO puede confirmar por negocio (403)
    assert c.post("/api/projects/1/closure/post-implementation/confirm", headers=dev_h).status_code == 403

    # Departamento Solicitante confirma adopción real
    r_conf = c.post("/api/projects/1/closure/post-implementation/confirm", headers=dept_h)
    assert r_conf.status_code == 200
    assert r_conf.json()["business_confirmed"] is True

    # Verificar datos en GET /closure
    cl = c.get("/api/projects/1/closure", headers=dept_h).json()["post_implementation"]
    assert cl["usage_rate_pct"] == 91.5
    assert cl["beta_pilot_conducted"] is True
    assert cl["dora_lead_time_hours"] == 14.0
    assert cl["business_confirmed_by"] is not None

    # Exportar Informe Word (.doc)
    r_doc = c.get("/api/projects/1/closure/post-implementation/export/word", headers=dept_h)
    assert r_doc.status_code == 200
    assert "application/msword" in r_doc.headers["content-type"]
    assert "91.5%" in r_doc.text
    assert "DORA" in r_doc.text
    assert "99.95%" in r_doc.text


def test_kanban_wip_limits_and_smart_swap_criteria(test_env):
    """Verifica límites WIP por columna Kanban (HTTP 409) y criterios exactos de intercambio de requisitos en Control de Cambios."""
    c = test_env["client"]
    dept_h = test_env["dept_hdr"]
    dev_h = test_env["dev_hdr"]

    # 1. Configurar límite WIP = 1 en IN_PROGRESS (la tarea #2 del seed ya está IN_PROGRESS)
    r_cfg = c.put(
        "/api/config",
        headers=dev_h,
        json={"updates": {"kanban_wip_limits": {"READY": 6, "IN_PROGRESS": 1, "CODE_REVIEW": 2, "QA_INTERNAL": 3}}},
    )
    assert r_cfg.status_code == 200

    # Intentar mover la tarea #3 (READY) a IN_PROGRESS -> BLOQUEADO 409 por límite WIP (1/1)
    r_wip_block = c.patch(
        "/api/projects/1/execution/tasks/3/status",
        headers=dev_h,
        json={"kanban_status": "IN_PROGRESS"},
    )
    assert r_wip_block.status_code == 409

    # 2. Escudo de Cambios: crear CR de 8h y consultar candidatos de intercambio
    cr_id = c.post(
        "/api/projects/1/execution/change-requests",
        headers=dept_h,
        json={
            "title": "Etiqueta QR con logotipo corporativo",
            "description": "Incluir logo vectorial en el PDF generado.",
            "justification": "Imagen corporativa en envíos.",
            "affected_requirement_ids": [2],
        },
    ).json()["id"]
    c.post(
        f"/api/projects/1/execution/change-requests/{cr_id}/analyze",
        headers=dev_h,
        json={"impact_hours": 8.0, "impact_days_delay": 2, "technical_analysis_notes": "Ajuste plantilla PDF."},
    )

    cands = c.get(f"/api/projects/1/execution/change-requests/{cr_id}/swap-candidates", headers=dept_h).json()["candidates"]
    # REQ-003 (SHOULD, 10h pendientes) debe aparecer primero y equilibrado (>= 8h)
    assert cands[0]["req_code"] == "REQ-003"
    assert cands[0]["capacity_balanced"] is True
    assert cands[0]["freed_hours"] == 10.0

    # Departamento NO puede intercambiar un MUST (REQ-002) sin PMO -> 403
    r_must_forbid = c.post(
        f"/api/projects/1/execution/change-requests/{cr_id}/decide",
        headers=dept_h,
        json={"decision": "APPROVED_SWAP", "swapped_out_requirement_id": 2, "decision_notes": "Intento diferir MUST"},
    )
    assert r_must_forbid.status_code == 403

    # Intercambiar por REQ-003 (SHOULD, 10h) -> Aprobado y tarea #3 vuelve a BACKLOG sin sprint
    r_swap_ok = c.post(
        f"/api/projects/1/execution/change-requests/{cr_id}/decide",
        headers=dept_h,
        json={"decision": "APPROVED_SWAP", "swapped_out_requirement_id": 3, "decision_notes": "Intercambio equilibrado por CSV"},
    )
    assert r_swap_ok.status_code == 200
    tasks = c.get("/api/projects/1/execution", headers=dev_h).json()["tasks"]
    t3 = next(t for t in tasks if t["id"] == 3)
    assert t3["kanban_status"] == "BACKLOG"
    assert t3["sprint_id"] is None


def test_production_hardening_auth_headers_and_posture(test_env, monkeypatch):
    """Verifica el endurecimiento on-premise: cabeceras OWASP, bloqueo de selector demo en APP_ENV=production, login Bearer, PBKDF2-SHA256, rotación de contraseña y auditoría de postura."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]

    # 1. Cabeceras de seguridad HTTP en respuestas API
    r_health = c.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.headers.get("x-content-type-options") == "nosniff"
    assert r_health.headers.get("x-frame-options") == "DENY"
    assert "no-store" in (r_health.headers.get("cache-control") or "")

    # 2. Activar modo producción endurecido con clave HMAC propia (>= 32 chars)
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("APP_SECRET_KEY", "prod-secret-key-at-least-32-bytes-long-2026")

    r_mode = c.get("/api/security/mode")
    assert r_mode.status_code == 200
    assert r_mode.json()["app_env"] == "production"
    assert r_mode.json()["demo_impersonation_allowed"] is False

    # /api/demo-users bloqueado (403) y cabecera X-Demo-User-Id rechazada (401)
    assert c.get("/api/demo-users").status_code == 403
    assert c.get("/api/dashboard", headers=dev_h).status_code == 401

    # 3. Login real con credenciales -> token Bearer válido
    r_login = c.post("/api/auth/login", json={"email": "diego.dev@empresa.local", "password": "demo123"})
    assert r_login.status_code == 200
    token = r_login.json()["access_token"]
    bearer_h = {"Authorization": f"Bearer {token}"}

    assert c.get("/api/dashboard", headers=bearer_h).status_code == 200

    # 4. Panel de postura de seguridad reporta endurecimiento activo
    r_post = c.get("/api/security/posture", headers=bearer_h)
    assert r_post.status_code == 200
    posture = r_post.json()
    assert posture["app_env"] == "production"
    assert posture["demo_impersonation_disabled"] is True
    assert posture["custom_secret_key_set"] is True
    assert posture["security_headers_enabled"] is True
    assert "PBKDF2" in posture["password_hashing"]

    # 5. Rotación de contraseña (requiere contraseña actual válida)
    assert (
        c.post(
            "/api/auth/change-password",
            headers=bearer_h,
            json={"current_password": "wrong", "new_password": "NewSecurePassword2026!"},
        ).status_code
        == 400
    )
    r_rot = c.post(
        "/api/auth/change-password",
        headers=bearer_h,
        json={"current_password": "demo123", "new_password": "NewSecurePassword2026!"},
    )
    assert r_rot.status_code == 200

    # Contraseña antigua rechazada y nueva aceptada
    assert c.post("/api/auth/login", json={"email": "diego.dev@empresa.local", "password": "demo123"}).status_code == 401
    assert (
        c.post("/api/auth/login", json={"email": "diego.dev@empresa.local", "password": "NewSecurePassword2026!"}).status_code
        == 200
    )


def test_multi_user_workspace_isolation_and_user_admin(test_env):
    """Verifica aislamiento real por espacio/departamento: Jefe de Mantenimiento solo ve sus cronogramas/tareas y Jefe de Ingeniería solo ve los suyos, además de CRUD de departamentos/usuarios."""
    c = test_env["client"]
    mant_h = test_env["mant_hdr"]
    ing_h = test_env["ing_hdr"]
    pmo_h = test_env["pmo_hdr"]

    # 1. Jefe de Mantenimiento: solo ve PRJ-2026-MANT en dashboard, cronograma y búsqueda
    d_mant = c.get("/api/dashboard", headers=mant_h).json()
    mant_codes = [p["project_code"] for p in d_mant["projects"]]
    assert mant_codes == ["PRJ-2026-MANT"]
    mant_pid = d_mant["projects"][0]["id"]
    assert d_mant["workspace_scope"]["mode"] == "DEPARTMENT"
    assert "Mantenimiento" in d_mant["workspace_scope"]["department_name"]

    # Puede ver su propio cronograma Gantt y tablero
    assert c.get(f"/api/projects/{mant_pid}/planning", headers=mant_h).status_code == 200
    assert c.get(f"/api/projects/{mant_pid}/execution", headers=mant_h).status_code == 200

    # 2. Jefe de Proyectos de Ingeniería: solo ve PRJ-2026-ING
    d_ing = c.get("/api/dashboard", headers=ing_h).json()
    ing_codes = [p["project_code"] for p in d_ing["projects"]]
    assert ing_codes == ["PRJ-2026-ING"]
    ing_pid = d_ing["projects"][0]["id"]

    # 3. Aislamiento estricto cruzado (HTTP 403 Forbidden entre espacios)
    assert c.get(f"/api/projects/{ing_pid}/planning", headers=mant_h).status_code == 403
    assert c.get(f"/api/projects/{ing_pid}/execution", headers=mant_h).status_code == 403
    assert c.get(f"/api/projects/{ing_pid}/overview", headers=mant_h).status_code == 403
    assert c.get(f"/api/projects/{mant_pid}/planning", headers=ing_h).status_code == 403

    # Búsqueda global (Ctrl+K) tampoco filtra proyectos/tareas de otros departamentos
    s_mant = c.get("/api/search?q=Planos", headers=mant_h).json()
    assert s_mant["projects"] == []
    assert s_mant["tasks"] == []
    s_ing = c.get("/api/search?q=Planos", headers=ing_h).json()
    assert len(s_ing["projects"]) == 1

    # 4. PMO ve todos los espacios y puede filtrar por departamento
    d_pmo_all = c.get("/api/dashboard", headers=pmo_h).json()
    assert len(d_pmo_all["projects"]) >= 3
    mant_dept_id = d_mant["projects"][0]["department_id"]
    d_pmo_filt = c.get(f"/api/dashboard?department_id={mant_dept_id}", headers=pmo_h).json()
    assert [p["project_code"] for p in d_pmo_filt["projects"]] == ["PRJ-2026-MANT"]

    # 5. PMO crea un nuevo departamento (Producción) y su Jefe -> espacio limpio independiente
    r_dept = c.post("/api/departments", headers=pmo_h, json={"code": "PROD", "name": "Producción y Calidad", "cost_center": "CC-600"})
    assert r_dept.status_code == 201
    prod_dept_id = r_dept.json()["id"]

    r_user = c.post(
        "/api/users",
        headers=pmo_h,
        json={
            "email": "produccion@empresa.local",
            "full_name": "Marta León (Jefa de Producción)",
            "password": "ProdPassword2026!",
            "role": "DEPARTMENT_REQUESTER",
            "department_id": prod_dept_id,
        },
    )
    assert r_user.status_code == 201
    prod_hdr = {"X-Demo-User-Id": str(r_user.json()["id"])}
    assert c.get("/api/dashboard", headers=prod_hdr).json()["projects"] == []
    assert c.get(f"/api/projects/{mant_pid}/overview", headers=prod_hdr).status_code == 403


def test_cpm_critical_path_dependency_propagation_and_whatif(test_env):
    """Bloque 1: verifica cálculo matemático CPM (holgura 0), bloqueo de ciclos, simulación What-If sin guardar y propagación en cadena al aplicar."""
    c = test_env["client"]
    mant_h = test_env["mant_hdr"]
    pmo_h = test_env["pmo_hdr"]

    d_mant = c.get("/api/dashboard", headers=mant_h).json()
    pid = d_mant["projects"][0]["id"]

    # 1. GET /planning incluye CPM real y dependencias FS sembradas
    plan = c.get(f"/api/projects/{pid}/planning", headers=mant_h).json()
    cpm = plan["cpm"]
    tasks = plan["tasks"]
    assert len(tasks) == 3
    assert len(plan["dependencies"]) == 2
    assert cpm["has_cycle"] is False
    assert len(cpm["critical_task_ids"]) >= 1
    first_tid = tasks[0]["id"]
    last_tid = tasks[-1]["id"]
    orig_last_end = tasks[-1]["end_date"]

    # 2. Intento de crear dependencia circular (última -> primera) bloqueado con HTTP 400
    r_cyc = c.post(
        f"/api/projects/{pid}/planning/dependencies",
        headers=pmo_h,
        json={"predecessor_task_id": last_tid, "successor_task_id": first_tid, "dependency_type": "FS"},
    )
    assert r_cyc.status_code == 400

    # 3. Simulador What-If (+5 días en primera tarea) propaga en cadena a las 3 tareas SIN alterar BD
    r_sim = c.post(
        f"/api/projects/{pid}/planning/simulate",
        headers=mant_h,
        json={"task_id": first_tid, "shift_days": 5},
    )
    assert r_sim.status_code == 200
    sim = r_sim.json()
    assert sim["affected_count"] == 3
    assert sim["project_delay_days"] == 5

    # Verificar que la BD real NO se modificó durante el Sandbox What-If
    after_sim = c.get(f"/api/projects/{pid}/planning", headers=mant_h).json()
    assert after_sim["tasks"][-1]["end_date"] == orig_last_end

    # 4. Aplicar y propagar al plan oficial (PMO) -> las 3 tareas se desplazan en cadena en BD
    r_apply = c.post(
        f"/api/projects/{pid}/planning/apply-shift",
        headers=pmo_h,
        json={"task_id": first_tid, "shift_days": 5},
    )
    assert r_apply.status_code == 200
    assert r_apply.json()["status"] == "applied"

    after_apply = c.get(f"/api/projects/{pid}/planning", headers=mant_h).json()
    assert after_apply["tasks"][-1]["end_date"] == sim["simulated_end_date"]


def test_blocks_3_4_5_6_automations_evm_collab_and_templates(test_env):
    """Verifica Bloques 3, 4, 5 y 6: Automatizaciones No-Code, Analítica EVM/Burndown, Subtareas/@menciones/Adjuntos y Plantillas en 1 Clic."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]
    mant_h = test_env["mant_hdr"]
    ing_h = test_env["ing_hdr"]

    # --- BLOQUE 3: Motor de Automatizaciones No-Code ---
    r_rule = c.post(
        "/api/automations",
        headers=dev_h,
        json={
            "name": "Alerta crítica por bloqueo de tarea",
            "trigger_event": "TASK_STATUS_CHANGED",
            "project_id": 1,
            "condition": {"to_status": "BLOCKED"},
            "action_type": "CREATE_ALERT",
            "action_config": {"severity": "CRITICAL", "message": "Escalar bloqueo en reunión diaria"},
        },
    )
    assert r_rule.status_code == 201
    rule_id = r_rule.json()["id"]

    # Mover tarea #2 a BLOCKED dispara automáticamente las reglas activas
    r_mv = c.patch("/api/projects/1/execution/tasks/2/status", headers=dev_h, json={"kanban_status": "BLOCKED"})
    assert r_mv.status_code == 200
    assert any(x["rule_id"] == rule_id for x in r_mv.json()["automations_triggered"])

    auto_data = c.get("/api/automations", headers=dev_h).json()
    created_rule = next(r for r in auto_data["rules"] if r["id"] == rule_id)
    assert created_rule["executions_count"] == 1
    assert len(auto_data["logs"]) >= 1

    # --- BLOQUE 4: Analítica Predictiva (Valor Ganado PMI EVM + Burndown) ---
    r_an = c.get("/api/projects/1/analytics", headers=dev_h)
    assert r_an.status_code == 200
    an = r_an.json()
    assert an["evm"]["bac"] > 0
    assert an["evm"]["cpi"] > 0
    assert len(an["burndown"]) >= 3
    assert an["flow"]["total_tasks"] >= 3

    # --- BLOQUE 5: Colaboración en Tarea (Subtareas, @menciones y Adjuntos) ---
    s1 = c.post("/api/projects/1/tasks/2/subtasks", headers=dev_h, json={"title": "Verificar plano eléctrico"}).json()["id"]
    s2 = c.post("/api/projects/1/tasks/2/subtasks", headers=dev_h, json={"title": "Validar pruebas unitarias"}).json()["id"]
    assert c.patch(f"/api/projects/1/tasks/2/subtasks/{s1}", headers=dev_h, json={"is_done": True}).status_code == 200

    r_cm = c.post("/api/projects/1/tasks/2/comments", headers=dev_h, json={"body": "Revisar avance con @elena.pmo antes del viernes"})
    assert r_cm.status_code == 201
    assert "elena.pmo" in r_cm.json()["mentions"]

    r_att = c.post(
        "/api/projects/1/tasks/2/attachments",
        headers=dev_h,
        json={"file_name": "Esquema_Climatizacion_RevB.pdf", "url_or_path": "https://intranet.stulz.local/docs/revb.pdf", "category": "PLANO_CAD"},
    )
    assert r_att.status_code == 201

    collab = c.get("/api/projects/1/tasks/2/collab", headers=dev_h).json()
    assert collab["checklist_progress_pct"] == 50
    assert len(collab["comments"]) == 1
    assert len(collab["attachments"]) == 1

    # --- BLOQUE 6: Plantillas Industriales en 1 Clic + Aislamiento de Espacio ---
    tpls = c.get("/api/templates", headers=mant_h).json()
    assert len(tpls) >= 4
    r_inst = c.post(
        "/api/templates/instantiate",
        headers=mant_h,
        json={"template_key": "MANTENIMIENTO_GMAO", "title": "Parada Preventiva Enfriadoras Nave 3"},
    )
    assert r_inst.status_code == 201
    new_pid = r_inst.json()["id"]
    assert r_inst.json()["tasks_created"] == 4

    # Mantenimiento accede a su nuevo proyecto con Ruta Crítica CPM lista; Ingeniería bloqueada (403)
    new_plan = c.get(f"/api/projects/{new_pid}/planning", headers=mant_h).json()
    assert len(new_plan["dependencies"]) == 3
    assert len(new_plan["cpm"]["critical_task_ids"]) >= 1
    assert c.get(f"/api/projects/{new_pid}/planning", headers=ing_h).status_code == 403


def test_excel_inline_list_editing_and_assignable_users(test_env):
    """Mejora 1 (Lista tipo Excel): Verifica assignable_users, edición inline de título/fase/responsable/horas/estado y validación de fechas."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]
    pmo_h = test_env["pmo_hdr"]
    dept_h = test_env["dept_hdr"]

    exec_data = c.get("/api/projects/1/execution", headers=dev_h).json()
    assert len(exec_data["assignable_users"]) >= 2
    assert "assignee_id" in exec_data["tasks"][0]

    pmo_user = next(u for u in exec_data["assignable_users"] if u["role"] == "PMO_EXECUTIVE")
    task = exec_data["tasks"][0]
    tid = task["id"]

    # Edición inline de título, fase, responsable y horas por PMO/Dev
    r_upd = c.patch(
        f"/api/projects/1/execution/tasks/{tid}",
        headers=pmo_h,
        json={
            "title": "Tarea editada inline tipo Excel",
            "sdlc_phase": "TESTING",
            "assignee_id": pmo_user["id"],
            "estimated_hours": 10.5,
            "kanban_status": "CODE_REVIEW",
        },
    )
    assert r_upd.status_code == 200
    body = r_upd.json()
    assert body["title"] == "Tarea editada inline tipo Excel"
    assert body["sdlc_phase"] == "TESTING"
    assert body["assignee_id"] == pmo_user["id"]
    assert body["estimated_hours"] == 10.5
    assert body["kanban_status"] == "CODE_REVIEW"

    # Validación: fecha fin anterior a inicio -> 400
    assert (
        c.patch(
            f"/api/projects/1/execution/tasks/{tid}",
            headers=dev_h,
            json={"start_date": "2026-06-20", "end_date": "2026-06-10"},
        ).status_code
        == 400
    )

    # Validación SoD: Departamento solicitante sigue en modo lectura (403)
    assert (
        c.patch(
            f"/api/projects/1/execution/tasks/{tid}",
            headers=dept_h,
            json={"title": "Intento no autorizado"},
        ).status_code
        == 403
    )


def test_jira_pro_kanban_sla_forms_analytics_wiki_and_okrs(test_env):
    """Verifica Kanban Pro (Prioridad/Componente/SLA), Colas SLA, Formularios por Depto, Analítica (Velocidad/CFD/Control Chart), Wiki y OKRs con aislamiento."""
    c = test_env["client"]
    dev_h = test_env["dev_hdr"]
    pmo_h = test_env["pmo_hdr"]
    mant_h = test_env["mant_hdr"]
    ing_h = test_env["ing_hdr"]

    # 1. Kanban Pro: prioridad, componente, sla y days_in_column en /execution
    ex = c.get("/api/projects/1/execution", headers=dev_h).json()
    t0 = ex["tasks"][0]
    assert t0["priority"] in ("CRITICAL", "HIGH", "MEDIUM", "LOW")
    assert "component" in t0 and "sla" in t0 and "days_in_column" in t0

    r_pr = c.patch(
        f"/api/projects/1/execution/tasks/{t0['id']}",
        headers=dev_h,
        json={"priority": "CRITICAL", "component": "PLC / SCADA", "sla_hours": 8},
    )
    assert r_pr.status_code == 200
    assert r_pr.json()["priority"] == "CRITICAL"
    assert r_pr.json()["component"] == "PLC / SCADA"

    # 2. Colas SLA (Mejora 2) con aislamiento entre Mantenimiento e Ingeniería
    q_mant = c.get("/api/sla/queues", headers=mant_h).json()
    assert all("MANT" in t["code"] for t in q_mant["tasks"])
    q_ing = c.get("/api/sla/queues", headers=ing_h).json()
    assert all("ING" in t["code"] for t in q_ing["tasks"])

    assert c.put("/api/sla/targets", headers=mant_h, json={"TASK_CRITICAL": 4}).status_code == 403
    assert c.put("/api/sla/targets", headers=pmo_h, json={"TASK_CRITICAL": 6, "TASK_HIGH": 18}).status_code == 200

    # 3. Formularios por Departamento y Portal de Autoservicio (Mejora 3)
    forms_mant = c.get("/api/forms", headers=mant_h).json()
    assert len(forms_mant) >= 1
    mant_form_id = forms_mant[0]["id"]
    # Ingeniería NO puede enviar ni ver un formulario de Mantenimiento (403)
    assert (
        c.post(f"/api/forms/{mant_form_id}/submit", headers=ing_h, json={"title": "Intrusión", "answers": {}}).status_code
        == 403
    )
    # Mantenimiento envía un parte de avería -> crea tarea automática en PRJ-2026-MANT con prioridad CRITICAL
    r_sub = c.post(
        f"/api/forms/{mant_form_id}/submit",
        headers=mant_h,
        json={
            "title": "Alarma presión alta en Enfriadora STULZ #02",
            "answers": {"nave": "Nave 1 · Montaje", "equipo": "STZ-CH02", "parada_linea": True, "sintoma": "Alarma HP"},
            "is_urgent": True,
        },
    )
    assert r_sub.status_code == 201
    assert r_sub.json()["created_task_id"] is not None
    assert "PRJ-2026-MANT-T" in r_sub.json()["created_ref"]

    # 4. Analítica ampliada (Mejora 4): Velocidad + CFD + Control Chart (Cycle Time)
    an = c.get("/api/projects/1/analytics", headers=dev_h).json()
    assert len(an["velocity"]) >= 1
    assert len(an["cfd"]) >= 4
    assert len(an["control_chart"]["points"]) >= 1
    assert an["control_chart"]["avg_cycle_days"] > 0

    # 5. Base de Conocimiento / Wiki (Mejora 5) con aislamiento y vinculación a tareas
    w_mant = c.get("/api/wiki", headers=mant_h).json()
    assert len(w_mant) >= 2  # Guía de Mantenimiento + Guía Global
    mant_pid = c.get("/api/dashboard", headers=mant_h).json()["projects"][0]["id"]
    r_w = c.post(
        "/api/wiki",
        headers=mant_h,
        json={
            "project_id": mant_pid,
            "title": "Manual de Arranque Rápido Compresor #3",
            "category": "MANUAL_EQUIPO",
            "tags": ["Compresor", "STULZ"],
            "content_md": "## Arranque\n- Comprobar válvulas abiertas\n- Revisar presión de aceite",
            "linked_task_ids": [r_sub.json()["created_task_id"]],
        },
    )
    assert r_w.status_code == 201
    art_id = r_w.json()["id"]
    # Ingeniería no puede editar el documento de Mantenimiento (403)
    assert (
        c.put(
            f"/api/wiki/{art_id}",
            headers=ing_h,
            json={"title": "Hack", "category": "FAQ", "content_md": "Hack contenido"},
        ).status_code
        == 403
    )

    # 6. Objetivos Estratégicos OKRs y Roadmap de Cartera (Mejora 6)
    okrs_pmo = c.get("/api/okrs", headers=pmo_h).json()
    assert len(okrs_pmo["okrs"]) >= 2
    assert len(okrs_pmo["portfolio_roadmap"]) >= 3

    r_okr = c.post(
        "/api/okrs",
        headers=pmo_h,
        json={
            "title": "Aumentar disponibilidad operativa de climatización al 99%",
            "quarter": "2026-Q3",
            "target_metric": "Disponibilidad anual",
            "target_value": 99.0,
            "current_value": 92.5,
            "unit": "%",
            "project_ids": [mant_pid],
        },
    )
    assert r_okr.status_code == 201
    oid = r_okr.json()["id"]
    assert c.put(f"/api/okrs/{oid}", headers=pmo_h, json={"current_value": 96.0}).status_code == 200
    assert c.post("/api/okrs", headers=mant_h, json={"title": "No permitido"}).status_code == 403















