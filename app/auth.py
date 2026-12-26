"""Autenticación HMAC-SHA256, hashing PBKDF2-HMAC-SHA256 con salt por usuario, modo producción estricto y utilidades RBAC/SoD."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Iterable

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, Project, ProjectIntake, User

APP_ENV = os.getenv("APP_ENV", "production").strip().lower()  # production (defecto seguro) | demo
SECRET_KEY = os.getenv("APP_SECRET_KEY", "proyectintake-local-dev-secret-key-2026")
TOKEN_TTL_SECONDS = int(os.getenv("TOKEN_TTL_SECONDS", str(60 * 60 * 12)))  # 12 horas por defecto
PBKDF2_ITERATIONS = 310_000
LOGIN_MAX_ATTEMPTS = int(os.getenv("LOGIN_MAX_ATTEMPTS", "5"))
LOGIN_WINDOW_SECONDS = int(os.getenv("LOGIN_WINDOW_SECONDS", "300"))
_FAILED_LOGIN_ATTEMPTS: dict[str, list[float]] = {}


def reset_login_rate_limits() -> None:
    """Reinicia los contadores en memoria (útil para aislamiento en pruebas)."""
    _FAILED_LOGIN_ATTEMPTS.clear()


def check_login_rate_limit(client_ip: str, email: str) -> None:
    """Bloquea fuerza bruta sobre /api/auth/login tras LOGIN_MAX_ATTEMPTS intentos fallidos en la ventana."""
    now = time.time()
    key = f"{client_ip}:{email.strip().lower()}"
    recent = [ts for ts in _FAILED_LOGIN_ATTEMPTS.get(key, []) if now - ts < LOGIN_WINDOW_SECONDS]
    _FAILED_LOGIN_ATTEMPTS[key] = recent
    if len(recent) >= LOGIN_MAX_ATTEMPTS:
        retry_after = max(1, int(LOGIN_WINDOW_SECONDS - (now - recent[0])))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Demasiados intentos fallidos de acceso. Cuenta bloqueada temporalmente ({retry_after}s).",
            headers={"Retry-After": str(retry_after)},
        )


def record_failed_login(client_ip: str, email: str) -> None:
    key = f"{client_ip}:{email.strip().lower()}"
    _FAILED_LOGIN_ATTEMPTS.setdefault(key, []).append(time.time())


def clear_failed_logins(client_ip: str, email: str) -> None:
    _FAILED_LOGIN_ATTEMPTS.pop(f"{client_ip}:{email.strip().lower()}", None)


def is_demo_impersonation_allowed() -> bool:
    """Por defecto SIEMPRE exige autenticación real (Bearer Token). Solo en APP_ENV=demo con ALLOW_DEMO_IMPERSONATION=true permite cambio rápido."""
    env = os.getenv("APP_ENV", APP_ENV).strip().lower()
    if env == "production":
        return False
    override = os.getenv("ALLOW_DEMO_IMPERSONATION", "false").strip().lower()
    return override in ("1", "true", "yes")


def hash_password(password: str) -> str:
    """Genera hash PBKDF2-HMAC-SHA256 con salt aleatorio de 16 bytes (estándar OWASP)."""
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, password_hash: str) -> bool:
    """Verifica PBKDF2-HMAC-SHA256 (y mantiene compatibilidad de transición con hashes demo antiguos)."""
    if password_hash.startswith("pbkdf2_sha256$"):
        try:
            _, iter_str, salt, expected_hex = password_hash.split("$", 3)
            dk = hashlib.pbkdf2_hmac(
                "sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iter_str)
            )
            return hmac.compare_digest(dk.hex(), expected_hex)
        except ValueError:
            return False
    # Compatibilidad con hashes SHA-256 heredados de seeds previos
    legacy = hashlib.sha256(f"proyectintake-salt-v1:{password}".encode("utf-8")).hexdigest()
    return hmac.compare_digest(legacy, password_hash)


def create_access_token(user: User) -> str:
    key = os.getenv("APP_SECRET_KEY", SECRET_KEY)
    payload = {
        "sub": user.id,
        "email": user.email,
        "role": user.role,
        "iat": int(time.time()),
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii")
    sig = hmac.new(key.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def decode_access_token(token: str) -> dict:
    key = os.getenv("APP_SECRET_KEY", SECRET_KEY)
    try:
        b64, sig = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token malformado") from exc
    expected = hmac.new(key.encode("utf-8"), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Firma de token inválida")
    payload = json.loads(base64.urlsafe_b64decode(b64.encode("ascii")).decode("utf-8"))
    if payload.get("exp", 0) < int(time.time()):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesión expirada. Inicie sesión nuevamente.")
    return payload


def get_current_user(
    authorization: str | None = Header(default=None),
    x_demo_user_id: int | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    """Obtiene el usuario autenticado por Bearer token. En APP_ENV=production bloquea X-Demo-User-Id."""
    user: User | None = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        payload = decode_access_token(token)
        user = db.get(User, payload["sub"])
    elif x_demo_user_id is not None:
        if not is_demo_impersonation_allowed():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Modo producción activo: el cambio rápido de perfil demo está deshabilitado. Autentíquese con Bearer Token (/api/auth/login).",
            )
        user = db.get(User, x_demo_user_id)

    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Autenticación requerida. Inicie sesión con sus credenciales corporativas.",
        )
    return user


def require_roles(user: User, allowed_roles: Iterable[str], action_desc: str = "esta acción") -> None:
    # PMO_EXECUTIVE actúa como Administrador Global (puede desbloquear cualquier puerta operativa).
    # Los roles INTERNAL_DEVELOPER y DEPARTMENT_REQUESTER mantienen estrictamente su Separación de Funciones (SoD).
    if user.role == "PMO_EXECUTIVE":
        return
    if user.role not in set(allowed_roles):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Permiso denegado (RBAC): el rol '{user.role}' no está autorizado para {action_desc}. "
                f"Roles permitidos: {', '.join(allowed_roles)}."
            ),
        )


def can_access_project(user: User, project: Project) -> bool:
    """Aislamiento multi-espacio por departamento/usuario.

    - PMO_EXECUTIVE: visión global corporativa de todos los departamentos.
    - INTERNAL_DEVELOPER: proyectos asignados a él, sin desarrollador asignado o de su departamento.
    - DEPARTMENT_REQUESTER: EXCLUSIVAMENTE proyectos de su departamento o donde es business_owner.
    """
    if user.role == "PMO_EXECUTIVE":
        return True
    if user.role == "INTERNAL_DEVELOPER":
        if project.assigned_developer_id is None or project.assigned_developer_id == user.id:
            return True
        return user.department_id is not None and project.department_id == user.department_id
    # DEPARTMENT_REQUESTER: estrictamente aislado a su departamento / propiedad
    if project.business_owner_id == user.id:
        return True
    return user.department_id is not None and project.department_id == user.department_id


def can_access_intake(user: User, intake: ProjectIntake) -> bool:
    """Aislamiento de solicitudes M1: cada departamento solo ve sus propias solicitudes."""
    if user.role in ("PMO_EXECUTIVE", "INTERNAL_DEVELOPER"):
        return True
    if intake.initiator_id == user.id:
        return True
    return user.department_id is not None and intake.department_id == user.department_id


def assert_project_access(user: User, project: Project) -> None:
    if not can_access_project(user, project):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "Acceso restringido al espacio de trabajo: este proyecto pertenece a otro departamento. "
                "Solo los miembros de ese departamento, el desarrollador asignado o PMO pueden consultarlo."
            ),
        )


def assert_intake_access(user: User, intake: ProjectIntake) -> None:
    if not can_access_intake(user, intake):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso restringido: esta solicitud pertenece a otro departamento.",
        )


def verify_project_path_access(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Project:
    """Dependencia de router que blinda todos los endpoints /api/projects/{project_id}/* por espacio de usuario."""
    project = db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Proyecto no encontrado")
    assert_project_access(user, project)
    return project


def log_audit(
    db: Session,
    *,
    entity_type: str,
    entity_id: int,
    action: str,
    actor_id: int | None,
    project_id: int | None = None,
    previous_state: str | None = None,
    new_state: str | None = None,
    metadata: dict | None = None,
) -> AuditLog:
    entry = AuditLog(
        entity_type=entity_type,
        entity_id=entity_id,
        project_id=project_id,
        action=action,
        actor_id=actor_id,
        previous_state=previous_state,
        new_state=new_state,
        metadata_json=json.dumps(metadata or {}, ensure_ascii=False, default=str),
    )
    db.add(entry)
    return entry
