"""Configuración de base de datos relacional (SQLite por defecto, compatible con PostgreSQL vía DATABASE_URL)."""

from __future__ import annotations

import os
from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./proyectintake.db")

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    future=True,
)

if DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _enable_sqlite_fk(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        if ":memory:" not in DATABASE_URL:
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_sqlite_migrations(target_engine=engine) -> None:
    """Añade columnas nuevas en bases SQLite existentes sin perder datos previos."""
    if not str(target_engine.url).startswith("sqlite"):
        return
    migrations = {
        "uat_plans": [
            ("crit_all_scope_included", "BOOLEAN DEFAULT 1"),
            ("crit_test_list_passed", "BOOLEAN DEFAULT 1"),
            ("crit_max_response_ms", "INTEGER DEFAULT 800"),
            ("crit_zero_blockers", "BOOLEAN DEFAULT 1"),
            ("acceptance_criteria_notes", "TEXT DEFAULT ''"),
            ("env_independent_verified", "BOOLEAN DEFAULT 0"),
            ("env_workload_realistic", "BOOLEAN DEFAULT 0"),
            ("env_security_privacy_ok", "BOOLEAN DEFAULT 0"),
            ("env_infra_perf_ok", "BOOLEAN DEFAULT 0"),
            ("risks_covered", "TEXT DEFAULT ''"),
            ("resources_needed", "TEXT DEFAULT ''"),
            ("evaluation_method", "TEXT DEFAULT ''"),
            ("shared_with_stakeholders", "BOOLEAN DEFAULT 0"),
            ("uat_cadence", "VARCHAR(30) DEFAULT 'PRE_RELEASE'"),
            ("revalidation_protocol", "TEXT DEFAULT ''"),
            ("contingency_rollback_validated", "BOOLEAN DEFAULT 0"),
        ],
        "uat_participants": [
            ("is_independent_from_dev", "BOOLEAN DEFAULT 1"),
            ("usage_profile_notes", "TEXT DEFAULT ''"),
        ],
        "uat_scripts": [
            ("description", "TEXT DEFAULT ''"),
            ("sprint_cycle", "VARCHAR(60) DEFAULT ''"),
            ("improvement_comments", "TEXT DEFAULT ''"),
        ],
        "uat_signoffs": [
            ("tested_version", "VARCHAR(50) DEFAULT '1.0.0'"),
            ("reservations_json", "TEXT DEFAULT '[]'"),
        ],
        "wbs_tasks": [
            ("external_jira_key", "VARCHAR(40)"),
            ("external_trello_card_id", "VARCHAR(64)"),
            ("priority", "VARCHAR(20) DEFAULT 'MEDIUM'"),
            ("component", "VARCHAR(80) DEFAULT ''"),
            ("sla_hours", "INTEGER DEFAULT 0"),
            ("status_changed_at", "DATETIME"),
            ("completed_at", "DATETIME"),
        ],
        "acceptance_certificates": [
            ("package_file_name", "VARCHAR(200) DEFAULT ''"),
            ("modules_included_json", "TEXT DEFAULT '[]'"),
            ("changelog_summary", "TEXT DEFAULT ''"),
            ("certification_method", "VARCHAR(40) DEFAULT 'LOCAL_CLIENT_HASH'"),
            ("tsa_provider", "VARCHAR(120) DEFAULT ''"),
            ("qualified_seal_id", "VARCHAR(120) DEFAULT ''"),
            ("certified_at_utc", "DATETIME"),
            ("acceptance_disposition", "VARCHAR(30) DEFAULT 'ACCEPTED'"),
            ("open_risks_snapshot_json", "TEXT DEFAULT '[]'"),
            ("attached_docs_json", "TEXT DEFAULT '[]'"),
            ("business_owner_org", "VARCHAR(140) DEFAULT ''"),
            ("business_owner_resolution", "VARCHAR(60) DEFAULT 'Aceptado'"),
            ("incoming_tech_lead_name", "VARCHAR(140) DEFAULT ''"),
            ("incoming_tech_lead_org", "VARCHAR(140) DEFAULT 'Operaciones TI / Sistemas'"),
            ("incoming_tech_resolution", "VARCHAR(60) DEFAULT 'Verificado'"),
            ("outgoing_tech_org", "VARCHAR(140) DEFAULT 'Desarrollo Interno'"),
            ("outgoing_tech_resolution", "VARCHAR(60) DEFAULT 'Traspaso entregado'"),
            ("post_handoff_support_clause", "TEXT DEFAULT ''"),
            ("tacit_acceptance_days", "INTEGER DEFAULT 10"),
            ("production_use_implies_acceptance", "BOOLEAN DEFAULT 1"),
        ],
        "project_risks": [
            ("category", "VARCHAR(40) DEFAULT 'OPERATIONAL'"),
            ("sdlc_phase", "VARCHAR(30) DEFAULT 'PLANNING'"),
            ("dependent_components_count", "INTEGER DEFAULT 0"),
            ("sop_procedure", "TEXT DEFAULT ''"),
            ("last_reviewed_at", "DATETIME"),
            ("post_impl_verified", "BOOLEAN DEFAULT 0"),
            ("post_impl_unexpected_impact", "TEXT DEFAULT ''"),
            ("post_impl_action_plan", "TEXT DEFAULT ''"),
        ],
        "deployment_checklists": [
            ("contingency_plan_documented", "BOOLEAN DEFAULT 0"),
            ("contingency_tested_at", "DATETIME"),
            ("contingency_plan_notes", "TEXT DEFAULT ''"),
            ("cutover_plan_documented", "BOOLEAN DEFAULT 0"),
            ("cutover_plan_notes", "TEXT DEFAULT ''"),
            ("outage_plan_documented", "BOOLEAN DEFAULT 0"),
            ("outage_plan_notes", "TEXT DEFAULT ''"),
        ],
        "handoff_packages": [
            ("outgoing_transition_lead", "VARCHAR(120) DEFAULT ''"),
            ("incoming_transition_lead", "VARCHAR(120) DEFAULT ''"),
            ("secondary_technical_backup", "VARCHAR(120) DEFAULT ''"),
            ("planned_from_discovery", "BOOLEAN DEFAULT 1"),
            ("incremental_sessions_json", "TEXT DEFAULT '[]'"),
            ("shadow_deploy_completed", "BOOLEAN DEFAULT 0"),
            ("shadow_alerts_validated", "BOOLEAN DEFAULT 0"),
            ("shadow_backup_restore_verified", "BOOLEAN DEFAULT 0"),
        ],
        "inherited_risks": [
            ("item_category", "VARCHAR(30) DEFAULT 'TECHNICAL_DEBT'"),
        ],
    }
    with target_engine.begin() as conn:
        for table, cols in migrations.items():
            existing = {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()}
            if not existing:
                continue
            for col_name, col_def in cols:
                if col_name not in existing:
                    conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}")
