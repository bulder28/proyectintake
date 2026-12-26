# ProyectIntake — Plataforma de Gestión de Proyectos de Digitalización Internos

Aplicación web full-stack (FastAPI + SQLAlchemy + SQLite/PostgreSQL + SPA modular) que implementa de extremo a extremo los **5 módulos operativos**, **3 roles RBAC con Separación de Funciones (SoD)** y **puertas de revisión estrictas (Gates)** definidos en el Prompt Maestro.

## Características Implementadas

- **Módulo 1 · Recepción de Peticiones (Project Intake):** Puerta de entrada única con investigación preliminar obligatoria (comentarios del equipo), caso de negocio en 3 pilares, usuarios finales UAT, fecha límite obligatoria si urgente, máquina de estados completa (`DRAFT_PRELIMINARY → FIRST_REVIEW → SECOND_REVIEW → EXECUTIVE_APPROVAL → APPROVED_IN_PORTFOLIO`) y enrutamiento automático en **Carril Ligero (`FAST_TRACK` ≤ 40h, 1 depto, sin gasto externo)** vs. **Flujo Completo (`FULL_FLOW`)**.
- **Módulo 2 · Inicio Formal, Alcance e Ingeniería de Requisitos:** Acta de Proyecto (Charter) con exclusiones explícitas y confirmación digital del departamento (SoD), catálogo tipificado (Comercial, Historia de Usuario, Funcional, No Funcional), validador de los **6 criterios de calidad**, **detector en vivo de términos ambiguos** sin métrica numérica, matriz MoSCoW e Impacto vs. Esfuerzo, artefactos SDD y **Matriz de Trazabilidad de Requisitos (RTM)**.
- **Módulo 3 · Planificación, Hitos SDLC y Costes Internos:** Selector Cascada / Scrum (2–4 semanas) + fecha de congelación de funciones (*Feature Freeze*), hitos alineados a las 7 fases del SDLC, EDT con cronograma Gantt visual, **bloqueo automático ante sobrecarga semanal consolidada del desarrollador**, calculadora financiera interna y los 3 planes obligatorios (Riesgos, Comunicación Asincrónica con grabaciones de pantalla y Calidad).
- **Módulo 4 · Ejecución Técnica y Escudo de Control de Cambios:** Tablero Kanban conectado a la RTM, gestión de Sprints y los 5 eventos Scrum (Agile Academy), registro de timesheets con alertas automáticas de desviación y cuellos de botella, y **Escudo formal de Control de Cambios** que bloquea tareas fuera de alcance, consulta automáticamente la RTM para calcular impacto y exige aprobación formal (ampliar plazo o intercambiar requisito).
- **Módulo 5 · UAT, Despliegue Seguro, Handoff en 6 Ejes, Acta SHA-256 y Adopción:** Gestor UAT con participantes por destreza tecnológica, guiones RTM, defectos uniformes, reserva bugfix y **UAT Sign-Off (SoD)**; checklist de despliegue seguro (CI/CD, clean-room staging, rollback probado y monitoreo); paquete de **handoff en 6 ejes** + **matriz 5×5 de riesgos heredados** + soporte post-handoff; **Acta de Aceptación certificable con hash SHA-256** y firmas; y seguimiento de gestión del cambio y adopción antes del cierre.
- **Integraciones Corporativas:** Conectores configurables para webhooks de GitHub, Jira y correo SMTP con bandeja local simulada (`integration_outbox`) para pruebas inmediatas.

## Arranque Rápido (Desarrollo / Demo Local)

```powershell
# 1. Instalar dependencias (entorno gestionado por uv)
uv sync

# 2. Ejecutar el servidor local (modo demo por defecto: APP_ENV=demo)
uv run uvicorn app.main:app --reload --port 8000
```

Abra [http://127.0.0.1:8000](http://127.0.0.1:8000) en su navegador (o [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) para la documentación OpenAPI/Swagger).

> **⚠️ Aviso de Seguridad (Red Compartida / VM On-Premise):** En modo local (`APP_ENV=demo`), la barra superior permite alternar instantáneamente entre los **3 perfiles RBAC** precargados para pruebas. **Antes de desplegar en una VM o red local compartida**, arranque siempre con `APP_ENV=production` y una `APP_SECRET_KEY` aleatoria (≥32 caracteres), lo cual deshabilita automáticamente `/api/demo-users` y `X-Demo-User-Id` y activa el **Login Corporativo Bearer (PBKDF2-HMAC-SHA256)**.

Perfiles precargados (rotar contraseñas tras el primer inicio en producción):
- **Laura Mendoza / Carlos Navarro** — `DEPARTMENT_REQUESTER` (Departamento Solicitante)
- **Diego Ramírez** — `INTERNAL_DEVELOPER` (Desarrollador Interno)
- **Elena Torres** — `PMO_EXECUTIVE` (PMO / Dirección)

## Despliegue Endurecido On-Premise (Docker + TLS + Hardening VM)

El proyecto incluye Infraestructura como Código lista para VM en red local:
- `Dockerfile` (usuario no-root + `HEALTHCHECK`) y `docker-compose.yml` (red interna + `cap_drop: [ALL]` + proxy inverso TLS **Caddy**).
- `.env.example`, `deploy/Caddyfile`, `deploy/backup_sqlite.sh` (backup online WAL-safe con `PRAGMA integrity_check` y SHA-256) y la guía completa en `deploy/GUIA_HARDENING_VM_ONPREM.md`.

```bash
cp .env.example .env && chmod 600 .env
# Edite APP_SECRET_KEY y CORS_ORIGINS en .env
docker compose up -d --build
```

## Pruebas Automatizadas (Validación Sección 8 y Hardening)

```powershell
uv run pytest -v
```
