# Imagen endurecida de producción para ProyectIntake (usuario no-root, sin caché innecesaria, HEALTHCHECK)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    APP_ENV=production \
    DATABASE_URL=sqlite:////data/proyectintake.db

# Instalar sqlite3 CLI (para backups online WAL-safe) y curl (healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 curl \
    && rm -rf /var/lib/apt/lists/*

# Instalar uv desde imagen oficial o pip
RUN pip install --no-cache-dir uv

WORKDIR /app

# Instalar dependencias primero (aprovechar caché de capas)
COPY pyproject.toml uv.lock* ./
RUN uv sync --no-dev --frozen || uv sync --no-dev

# Copiar aplicación
COPY app ./app
COPY frontend ./frontend
COPY docs ./docs

# Crear usuario no-root dedicado y directorio persistente de datos
RUN groupadd -g 1000 appgroup \
    && useradd -u 1000 -g appgroup -s /usr/sbin/nologin -m appuser \
    && mkdir -p /data \
    && chown -R appuser:appgroup /app /data

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

CMD ["uv", "run", "--no-dev", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips=*"]
