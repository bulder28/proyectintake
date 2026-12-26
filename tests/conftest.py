"""Fixtures de pruebas con base de datos SQLite aislada y usuarios de los 3 roles."""

from __future__ import annotations

import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth import reset_login_rate_limits
from app.automations import ensure_default_automation_rules
from app.database import Base, get_db
from app.main import app
from app.models import User
from app.seed import ensure_jira_pro_seed_data, ensure_multi_department_workspaces, seed_initial_data


@pytest.fixture()
def test_env(monkeypatch):
    # En pruebas funcionales E2E habilitamos cabecera X-Demo-User-Id; test_production_hardening prueba APP_ENV=production estricto
    reset_login_rate_limits()
    monkeypatch.setenv("APP_ENV", "demo")
    monkeypatch.setenv("ALLOW_DEMO_IMPERSONATION", "true")
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _fk(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    seed_initial_data(db)
    ensure_multi_department_workspaces(db)
    ensure_default_automation_rules(db)
    ensure_jira_pro_seed_data(db)
    all_users = db.query(User).order_by(User.id).all()
    users = {}
    for u in all_users:
        users.setdefault(u.role, u.id)
    by_email = {u.email: u.id for u in all_users}
    db.close()

    def override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield {
            "client": client,
            "dept_hdr": {"X-Demo-User-Id": str(users["DEPARTMENT_REQUESTER"])},
            "dev_hdr": {"X-Demo-User-Id": str(users["INTERNAL_DEVELOPER"])},
            "pmo_hdr": {"X-Demo-User-Id": str(users["PMO_EXECUTIVE"])},
            "mant_hdr": {"X-Demo-User-Id": str(by_email["mantenimiento@empresa.local"])},
            "ing_hdr": {"X-Demo-User-Id": str(by_email["ingenieria@empresa.local"])},
        }
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
