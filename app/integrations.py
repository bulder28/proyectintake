"""Conectores corporativos configurables (GitHub/Jira Webhooks + SMTP) con bandeja local simulada."""

from __future__ import annotations

import json
import smtplib
from email.message import EmailMessage
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.models import IntegrationOutbox, SystemConfig


def get_config_value(db: Session, key: str, default: Any) -> Any:
    row = db.get(SystemConfig, key)
    if not row:
        return default
    try:
        return json.loads(row.value_json)
    except json.JSONDecodeError:
        return default


def set_config_value(db: Session, key: str, value: Any, description: str = "") -> SystemConfig:
    row = db.get(SystemConfig, key)
    encoded = json.dumps(value, ensure_ascii=False)
    if row:
        row.value_json = encoded
        if description:
            row.description = description
    else:
        row = SystemConfig(key=key, value_json=encoded, description=description)
        db.add(row)
    return row


def dispatch_event(
    db: Session,
    *,
    event_type: str,
    subject: str,
    payload: dict[str, Any],
    recipients: list[str] | None = None,
    project_id: int | None = None,
) -> list[IntegrationOutbox]:
    """Despacha notificaciones por SMTP y webhooks configurados, registrando todo en `integration_outbox`."""
    created: list[IntegrationOutbox] = []
    integrations_cfg = get_config_value(
        db,
        "integrations_settings",
        {
            "mode": "SIMULATED",  # SIMULATED | LIVE
            "smtp_host": "",
            "smtp_port": 587,
            "smtp_user": "",
            "smtp_from": "noreply@proyectintake.local",
            "github_webhook_url": "",
            "jira_webhook_url": "",
        },
    )
    mode = integrations_cfg.get("mode", "SIMULATED")

    # 1. Correo electrónico / Notificación corporativa
    target_emails = recipients or ["pmo@empresa.local"]
    email_entry = IntegrationOutbox(
        channel="EMAIL_SMTP",
        event_type=event_type,
        recipient_or_target=", ".join(target_emails),
        subject=subject,
        payload_json=json.dumps(payload, ensure_ascii=False, default=str),
        project_id=project_id,
    )
    if mode == "LIVE" and integrations_cfg.get("smtp_host"):
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = integrations_cfg.get("smtp_from", "noreply@proyectintake.local")
            msg["To"] = ", ".join(target_emails)
            msg.set_content(json.dumps(payload, indent=2, ensure_ascii=False, default=str))
            with smtplib.SMTP(
                integrations_cfg["smtp_host"], int(integrations_cfg.get("smtp_port", 587)), timeout=5
            ) as server:
                server.send_message(msg)
            email_entry.status = "SENT"
            email_entry.response_detail = "Enviado por SMTP"
        except Exception as exc:  # pragma: no cover
            email_entry.status = "FAILED"
            email_entry.response_detail = str(exc)
    else:
        email_entry.status = "SIMULATED"
        email_entry.response_detail = "Capturado en bandeja local simulada (listo para SMTP en producción)"
    db.add(email_entry)
    created.append(email_entry)

    # 2. Webhooks técnicos (GitHub y Jira)
    for channel, cfg_key, default_target in [
        ("GITHUB_WEBHOOK", "github_webhook_url", "https://api.github.com/repos/org/internal-apps/dispatches (simulado)"),
        ("JIRA_WEBHOOK", "jira_webhook_url", "https://empresa.atlassian.net/rest/api/3/webhook (simulado)"),
    ]:
        url = integrations_cfg.get(cfg_key) or ""
        entry = IntegrationOutbox(
            channel=channel,
            event_type=event_type,
            recipient_or_target=url or default_target,
            subject=subject,
            payload_json=json.dumps(payload, ensure_ascii=False, default=str),
            project_id=project_id,
        )
        if mode == "LIVE" and url:
            try:
                resp = httpx.post(url, json={"event": event_type, "subject": subject, "data": payload}, timeout=5.0)
                entry.status = "SENT" if resp.is_success else "FAILED"
                entry.response_detail = f"HTTP {resp.status_code}"
            except Exception as exc:  # pragma: no cover
                entry.status = "FAILED"
                entry.response_detail = str(exc)
        else:
            entry.status = "SIMULATED"
            entry.response_detail = "Evento webhook registrado en modo local simulado"
        db.add(entry)
        created.append(entry)

    return created
