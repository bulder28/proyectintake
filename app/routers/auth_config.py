"""Autenticación, catálogo de roles/usuarios, dashboard de cartera, capacidad consolidada y configuración."""

from __future__ import annotations

import ipaddress
import json
import os
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import (
    SECRET_KEY,
    can_access_intake,
    can_access_project,
    check_login_rate_limit,
    clear_failed_logins,
    create_access_token,
    get_current_user,
    hash_password,
    is_demo_impersonation_allowed,
    log_audit,
    record_failed_login,
    require_roles,
    verify_password,
)
from app.database import get_db
from app.integrations import get_config_value, set_config_value
from app.models import (
    AuditLog,
    Department,
    IntegrationOutbox,
    Project,
    ProjectIntake,
    SystemAlert,
    SystemConfig,
    TimesheetEntry,
    User,
)
from app.rules import compute_developer_weekly_load, evaluate_project_next_gate

router = APIRouter(prefix="/api", tags=["Auth, Dashboard y Configuración"])


class LoginRequest(BaseModel):
    email: str
    password: str


class PasswordChangeRequest(BaseModel):
    current_password: str
    new_password: str = Field(..., min_length=8)


class ConfigUpdateRequest(BaseModel):
    updates: dict[str, Any]


class DepartmentCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=20)
    name: str = Field(..., min_length=3, max_length=120)
    cost_center: str = Field(default="", max_length=40)


class UserCreateRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=120)
    full_name: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=6, max_length=128)
    role: str = Field(..., pattern="^(DEPARTMENT_REQUESTER|INTERNAL_DEVELOPER|PMO_EXECUTIVE)$")
    department_id: int | None = None
    hourly_internal_rate: float = Field(default=50.0, ge=0)
    weekly_capacity_hours: float = Field(default=35.0, ge=1, le=60)


class UserUpdateRequest(BaseModel):
    full_name: str | None = None
    role: str | None = Field(default=None, pattern="^(DEPARTMENT_REQUESTER|INTERNAL_DEVELOPER|PMO_EXECUTIVE)$")
    department_id: int | None = None
    is_active: bool | None = None
    weekly_capacity_hours: float | None = Field(default=None, ge=1, le=60)


@router.get("/security/mode")
def get_auth_mode():
    """Indica al frontend si el servidor opera en modo producción endurecida (por defecto) o demo."""
    return {
        "app_env": os.getenv("APP_ENV", "production").strip().lower(),
        "demo_impersonation_allowed": is_demo_impersonation_allowed(),
    }


@router.get("/security/posture")
def get_security_posture(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Panel de auditoría de postura de seguridad on-premise."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "consultar la postura de seguridad del entorno")
    env = os.getenv("APP_ENV", "production").strip().lower()
    secret_now = os.getenv("APP_SECRET_KEY", SECRET_KEY)
    integ = get_config_value(db, "integrations_settings", {})
    return {
        "app_env": env,
        "demo_impersonation_disabled": not is_demo_impersonation_allowed(),
        "custom_secret_key_set": secret_now != "proyectintake-local-dev-secret-key-2026" and len(secret_now) >= 32,
        "password_hashing": "PBKDF2-HMAC-SHA256 (310,000 iteraciones + salt aleatorio)",
        "cors_restricted": os.getenv("CORS_ORIGINS", "http://127.0.0.1:8000,http://localhost:8000") != "*",
        "security_headers_enabled": True,
        "jira_webhook_secret_configured": bool(integ.get("jira_webhook_secret")),
        "trello_hmac_secret_configured": bool(integ.get("trello_api_secret")),
        "cicd_ingest_token_configured": bool(integ.get("cicd_ingest_token")),
        "login_rate_limiting_enabled": True,
        "ssrf_imds_blocked": True,
        "api_docs_disabled": env == "production" and os.getenv("ENABLE_API_DOCS", "false").strip().lower() not in ("1", "true", "yes"),
        "db_url_type": "postgresql" if os.getenv("DATABASE_URL", "sqlite").startswith("postgres") else "sqlite",
    }


@router.get("/demo-users")
def list_demo_users(db: Session = Depends(get_db)):
    """Lista usuarios en modo demo. En APP_ENV=production queda bloqueado (HTTP 403)."""
    if not is_demo_impersonation_allowed():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Listado de usuarios demo deshabilitado en modo producción. Use /api/auth/login.",
        )
    users = db.scalars(select(User).where(User.is_active.is_(True)).order_by(User.id)).all()
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    return [
        {
            "id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role,
            "department_id": u.department_id,
            "department_name": depts.get(u.department_id, ""),
            "hourly_internal_rate": u.hourly_internal_rate,
            "weekly_capacity_hours": u.weekly_capacity_hours,
        }
        for u in users
    ]


@router.post("/auth/login")
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    email_norm = payload.email.strip().lower()
    try:
        check_login_rate_limit(client_ip, email_norm)
    except HTTPException:
        log_audit(db, entity_type="SECURITY", entity_id=0, action="LOGIN_RATE_LIMITED", actor_id=None, metadata={"ip": client_ip, "email": email_norm})
        db.commit()
        raise

    user = db.scalar(select(User).where(User.email == email_norm))
    if not user or not user.is_active or not verify_password(payload.password, user.password_hash):
        record_failed_login(client_ip, email_norm)
        log_audit(db, entity_type="SECURITY", entity_id=user.id if user else 0, action="LOGIN_FAILED", actor_id=None, metadata={"ip": client_ip, "email": email_norm})
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Credenciales inválidas")

    clear_failed_logins(client_ip, email_norm)
    # Actualización transparente de hash heredado a PBKDF2-HMAC-SHA256 al iniciar sesión
    if not user.password_hash.startswith("pbkdf2_sha256$"):
        user.password_hash = hash_password(payload.password)
    log_audit(db, entity_type="USER", entity_id=user.id, action="USER_LOGIN", actor_id=user.id, metadata={"ip": client_ip})
    db.commit()
    token = create_access_token(user)
    dept = db.get(Department, user.department_id) if user.department_id else None
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role,
            "department_id": user.department_id,
            "department_name": dept.name if dept else "",
        },
    }


@router.post("/auth/change-password")
def change_password(
    payload: PasswordChangeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="La contraseña actual es incorrecta.")
    user.password_hash = hash_password(payload.new_password)
    log_audit(db, entity_type="USER", entity_id=user.id, action="PASSWORD_ROTATED", actor_id=user.id)
    db.commit()
    return {"status": "password_updated"}


@router.get("/auth/me")
def me(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    dept = db.get(Department, user.department_id) if user.department_id else None
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role,
        "department_id": user.department_id,
        "department_name": dept.name if dept else "",
        "hourly_internal_rate": user.hourly_internal_rate,
        "weekly_capacity_hours": user.weekly_capacity_hours,
    }


@router.get("/departments")
def list_departments(db: Session = Depends(get_db)):
    depts = db.scalars(select(Department).order_by(Department.name)).all()
    return [{"id": d.id, "code": d.code, "name": d.name, "cost_center": d.cost_center} for d in depts]


@router.post("/departments", status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Permite a PMO / Desarrollador crear nuevos departamentos / espacios aislados (ej. Mantenimiento, Ingeniería)."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "crear un departamento / espacio de trabajo")
    code = payload.code.strip().upper()
    if db.scalar(select(Department).where(Department.code == code)):
        raise HTTPException(status_code=409, detail=f"Ya existe un departamento con el código '{code}'.")
    dept = Department(code=code, name=payload.name.strip(), cost_center=payload.cost_center.strip() or f"CC-{code}")
    db.add(dept)
    db.flush()
    log_audit(db, entity_type="DEPARTMENT", entity_id=dept.id, action="DEPARTMENT_CREATED", actor_id=user.id, new_state=code)
    db.commit()
    db.refresh(dept)
    return {"id": dept.id, "code": dept.code, "name": dept.name, "cost_center": dept.cost_center}


@router.get("/users")
def list_users(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Lista los usuarios y sus espacios/departamentos asignados (PMO y Desarrollador)."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "consultar el directorio de usuarios")
    users = db.scalars(select(User).order_by(User.id)).all()
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    return [
        {
            "id": u.id,
            "email": u.email,
            "full_name": u.full_name,
            "role": u.role,
            "department_id": u.department_id,
            "department_name": depts.get(u.department_id, ""),
            "is_active": u.is_active,
            "weekly_capacity_hours": u.weekly_capacity_hours,
        }
        for u in users
    ]


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Crea un nuevo usuario corporativo asignado a su departamento/espacio de trabajo con contraseña PBKDF2."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "crear nuevos usuarios")
    email = payload.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail=f"Ya existe un usuario con el correo '{email}'.")
    if payload.department_id is not None and not db.get(Department, payload.department_id):
        raise HTTPException(status_code=404, detail="Departamento no encontrado.")
    new_u = User(
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        department_id=payload.department_id,
        hourly_internal_rate=payload.hourly_internal_rate,
        weekly_capacity_hours=payload.weekly_capacity_hours,
        is_active=True,
    )
    db.add(new_u)
    db.flush()
    log_audit(db, entity_type="USER", entity_id=new_u.id, action="USER_CREATED", actor_id=user.id, new_state=new_u.role)
    db.commit()
    db.refresh(new_u)
    dept = db.get(Department, new_u.department_id) if new_u.department_id else None
    return {
        "id": new_u.id,
        "email": new_u.email,
        "full_name": new_u.full_name,
        "role": new_u.role,
        "department_id": new_u.department_id,
        "department_name": dept.name if dept else "",
        "is_active": new_u.is_active,
    }


@router.patch("/users/{target_user_id}")
def update_user(
    target_user_id: int,
    payload: UserUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Actualiza rol, departamento/espacio o estado activo de un usuario."""
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "modificar usuarios")
    target = db.get(User, target_user_id)
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")
    data = payload.model_dump(exclude_unset=True)
    if "department_id" in data and data["department_id"] is not None and not db.get(Department, data["department_id"]):
        raise HTTPException(status_code=404, detail="Departamento no encontrado.")
    for k, v in data.items():
        setattr(target, k, v)
    log_audit(db, entity_type="USER", entity_id=target.id, action="USER_UPDATED", actor_id=user.id, new_state=target.role)
    db.commit()
    db.refresh(target)
    dept = db.get(Department, target.department_id) if target.department_id else None
    return {
        "id": target.id,
        "email": target.email,
        "full_name": target.full_name,
        "role": target.role,
        "department_id": target.department_id,
        "department_name": dept.name if dept else "",
        "is_active": target.is_active,
    }


@router.get("/dashboard")
def get_dashboard(
    department_id: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    all_intakes = db.scalars(select(ProjectIntake).order_by(ProjectIntake.created_at.desc())).all()
    all_projects = db.scalars(select(Project).order_by(Project.portfolio_priority_rank, Project.id)).all()
    depts = {d.id: d.name for d in db.scalars(select(Department)).all()}
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}

    intakes = [i for i in all_intakes if can_access_intake(user, i)]
    projects = [p for p in all_projects if can_access_project(user, p)]

    if department_id is not None and user.role in ("PMO_EXECUTIVE", "INTERNAL_DEVELOPER"):
        intakes = [i for i in intakes if i.department_id == department_id]
        projects = [p for p in projects if p.department_id == department_id]

    accessible_project_ids = {p.id for p in projects}
    all_alerts = db.scalars(
        select(SystemAlert).where(SystemAlert.is_resolved.is_(False)).order_by(SystemAlert.created_at.desc())
    ).all()
    alerts = [
        a for a in all_alerts
        if (user.role in ("PMO_EXECUTIVE", "INTERNAL_DEVELOPER") and department_id is None)
        or (a.project_id in accessible_project_ids)
    ]

    hours_by_project = dict(
        db.execute(
            select(TimesheetEntry.project_id, func.coalesce(func.sum(TimesheetEntry.hours), 0.0)).group_by(
                TimesheetEntry.project_id
            )
        ).all()
    )

    project_rows = []
    for p in projects:
        actual_h = round(float(hours_by_project.get(p.id, 0.0)), 2)
        deviation_pct = round(((actual_h - p.baseline_hours) / p.baseline_hours) * 100, 1) if p.baseline_hours > 0 else 0.0
        gate = evaluate_project_next_gate(db, p)
        project_rows.append(
            {
                "id": p.id,
                "project_code": p.project_code,
                "title": p.title,
                "department_id": p.department_id,
                "department_name": depts.get(p.department_id, ""),
                "business_owner": users.get(p.business_owner_id, ""),
                "assigned_developer": users.get(p.assigned_developer_id, "") if p.assigned_developer_id else "Sin asignar",
                "flow_track": p.flow_track,
                "portfolio_priority_rank": p.portfolio_priority_rank,
                "lifecycle_phase": p.lifecycle_phase,
                "delivery_methodology": p.delivery_methodology,
                "baseline_hours": p.baseline_hours,
                "actual_hours": actual_h,
                "deviation_pct": deviation_pct,
                "baseline_cost": p.baseline_cost,
                "target_go_live_date": str(p.target_go_live_date) if p.target_go_live_date else None,
                "next_gate": gate,
            }
        )

    pending_intake_count = sum(
        1 for i in intakes if i.status in ("DRAFT_PRELIMINARY", "FIRST_REVIEW", "RETURNED_FOR_CORRECTION", "SECOND_REVIEW", "EXECUTIVE_APPROVAL")
    )
    phase_counts: dict[str, int] = {}
    for p in projects:
        phase_counts[p.lifecycle_phase] = phase_counts.get(p.lifecycle_phase, 0) + 1

    devs = db.scalars(select(User).where(User.role == "INTERNAL_DEVELOPER")).all()
    dev_loads = [compute_developer_weekly_load(db, d.id) for d in devs]

    scope_mode = "GLOBAL" if user.role == "PMO_EXECUTIVE" else ("ASSIGNED" if user.role == "INTERNAL_DEVELOPER" else "DEPARTMENT")
    return {
        "workspace_scope": {
            "mode": scope_mode,
            "department_id": user.department_id,
            "department_name": depts.get(user.department_id, "Cartera Corporativa"),
            "filtered_department_id": department_id,
        },
        "kpis": {
            "total_intakes": len(intakes),
            "pending_intakes": pending_intake_count,
            "active_projects": sum(1 for p in projects if p.lifecycle_phase not in ("CLOSED", "CANCELLED")),
            "closed_projects": sum(1 for p in projects if p.lifecycle_phase == "CLOSED"),
            "open_alerts": len(alerts),
            "fast_track_count": sum(1 for p in projects if p.flow_track == "FAST_TRACK"),
            "full_flow_count": sum(1 for p in projects if p.flow_track == "FULL_FLOW"),
        },
        "phase_counts": phase_counts,
        "projects": project_rows,
        "alerts": [
            {
                "id": a.id,
                "project_id": a.project_id,
                "alert_type": a.alert_type,
                "severity": a.severity,
                "message": a.message,
                "created_at": a.created_at.isoformat(),
            }
            for a in alerts
        ],
        "developer_capacity": dev_loads,
    }


@router.get("/capacity")
def get_consolidated_capacity(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    devs = db.scalars(select(User).where(User.role == "INTERNAL_DEVELOPER")).all()
    return {"developers": [compute_developer_weekly_load(db, d.id) for d in devs]}


def _validate_outbound_url(raw_url: str, field_name: str) -> None:
    """Protección OWASP API7 (SSRF): bloquea esquemas no HTTP(S), metadatos cloud (IMDS) e IPs reservadas."""
    url = str(raw_url or "").strip()
    if not url:
        return
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"URL inválida en {field_name}: solo se permiten esquemas http:// o https://",
        )
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"URL inválida en {field_name}: falta el nombre de host.",
        )
    blocked_hosts = {"metadata.google.internal", "metadata.goog", "169.254.169.254", "169.254.170.2"}
    if host in blocked_hosts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"URL bloqueada por política anti-SSRF en {field_name}: host restringido ({host}).",
        )
    try:
        ip_obj = ipaddress.ip_address(host)
        if ip_obj.is_link_local or ip_obj.is_unspecified or ip_obj.is_multicast:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"URL bloqueada por política anti-SSRF en {field_name}: dirección IP restringida ({host}).",
            )
    except ValueError:
        pass


@router.get("/config")
def get_system_config(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(SystemConfig).order_by(SystemConfig.key)).all()
    result = {}
    for r in rows:
        if r.key == "ai_agent_settings":
            continue
        try:
            val = json.loads(r.value_json)
        except json.JSONDecodeError:
            val = r.value_json
        result[r.key] = {"value": val, "description": r.description, "updated_at": r.updated_at.isoformat()}
    return result


@router.put("/config")
def update_system_config(
    payload: ConfigUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_roles(user, ["PMO_EXECUTIVE", "INTERNAL_DEVELOPER"], "modificar umbrales y configuración del sistema")
    for key, val in payload.updates.items():
        if key == "integrations_settings" and isinstance(val, dict):
            for url_field in ("jira_base_url", "trello_callback_url", "github_webhook_url", "webhook_url"):
                if url_field in val:
                    _validate_outbound_url(val.get(url_field, ""), url_field)
        set_config_value(db, key, val)
    db.commit()
    return {"status": "ok", "updated_keys": list(payload.updates.keys())}


@router.get("/integrations/outbox")
def list_integration_outbox(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(IntegrationOutbox).order_by(IntegrationOutbox.created_at.desc()).limit(100)).all()
    if user.role == "DEPARTMENT_REQUESTER":
        allowed_pids = {p.id for p in db.scalars(select(Project)).all() if can_access_project(user, p)}
        rows = [r for r in rows if r.project_id in allowed_pids]
    return [
        {
            "id": r.id,
            "channel": r.channel,
            "event_type": r.event_type,
            "recipient_or_target": r.recipient_or_target,
            "subject": r.subject,
            "payload": json.loads(r.payload_json or "{}"),
            "status": r.status,
            "response_detail": r.response_detail,
            "project_id": r.project_id,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.get("/audit-logs")
def list_audit_logs(project_id: int | None = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc()).limit(150)
    if project_id is not None:
        stmt = stmt.where(AuditLog.project_id == project_id)
    rows = db.scalars(stmt).all()
    if user.role == "DEPARTMENT_REQUESTER":
        allowed_pids = {p.id for p in db.scalars(select(Project)).all() if can_access_project(user, p)}
        rows = [r for r in rows if (r.project_id in allowed_pids) or (r.actor_id == user.id)]
    users = {u.id: u.full_name for u in db.scalars(select(User)).all()}
    return [
        {
            "id": r.id,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "project_id": r.project_id,
            "action": r.action,
            "actor_name": users.get(r.actor_id, "Sistema"),
            "previous_state": r.previous_state,
            "new_state": r.new_state,
            "metadata": json.loads(r.metadata_json or "{}"),
            "created_at": r.created_at.isoformat(),
        }
        for r in rows[:100]
    ]


@router.get("/search")
def global_search(q: str = "", user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Búsqueda global instantánea estilo Jira, estrictamente aislada al espacio de trabajo del usuario."""
    term = q.strip().lower()
    if len(term) < 2:
        return {"projects": [], "tasks": [], "requirements": [], "intakes": [], "change_requests": []}

    from app.models import ChangeRequest, Requirement, WbsTask

    accessible_projects = [p for p in db.scalars(select(Project)).all() if can_access_project(user, p)]
    accessible_pids = {p.id for p in accessible_projects}
    proj_map = {p.id: p.project_code for p in accessible_projects}

    projects = [
        {"id": p.id, "code": p.project_code, "title": p.title, "phase": p.lifecycle_phase}
        for p in accessible_projects
        if term in p.project_code.lower() or term in p.title.lower()
    ][:8]

    tasks = [
        {
            "id": t.id,
            "project_id": t.project_id,
            "key": f"{proj_map.get(t.project_id, 'PRJ')}-T{t.id}",
            "title": t.title,
            "status": t.kanban_status,
            "phase": t.sdlc_phase,
        }
        for t in db.scalars(select(WbsTask)).all()
        if t.project_id in accessible_pids
        and (term in t.title.lower() or term in (t.description or "").lower() or term in f"t{t.id}")
    ][:10]

    reqs = [
        {
            "id": r.id,
            "project_id": r.project_id,
            "code": r.req_code,
            "title": r.title,
            "priority": r.moscow_priority,
        }
        for r in db.scalars(select(Requirement)).all()
        if r.project_id in accessible_pids
        and (term in r.req_code.lower() or term in r.title.lower() or term in r.description.lower())
    ][:10]

    intakes = [
        {"id": i.id, "title": i.title, "status": i.status}
        for i in db.scalars(select(ProjectIntake)).all()
        if can_access_intake(user, i)
        and (term in i.title.lower() or term in i.problem_description.lower())
    ][:8]

    crs = [
        {"id": c.id, "project_id": c.project_id, "code": c.cr_code, "title": c.title, "status": c.status}
        for c in db.scalars(select(ChangeRequest)).all()
        if c.project_id in accessible_pids
        and (term in c.cr_code.lower() or term in c.title.lower())
    ][:8]

    return {
        "projects": projects,
        "tasks": tasks,
        "requirements": reqs,
        "intakes": intakes,
        "change_requests": crs,
    }
