#!/usr/bin/env bash
# ==============================================================================
# Backup Online WAL-Safe + Verificación de Integridad + Huella SHA-256
# Para SQLite de ProyectIntake en VM On-Premise (cron diario recomendado)
#
# Uso manual:
#   ./deploy/backup_sqlite.sh /ruta/proyectintake.db /var/backups/proyectintake 30
# Uso con Docker (volumen proyectintake_data):
#   docker exec proyectintake-app sqlite3 /data/proyectintake.db ".backup /tmp/snap.db"
# ==============================================================================

set -euo pipefail

DB_PATH="${1:-/var/lib/proyectintake/proyectintake.db}"
BACKUP_DIR="${2:-/var/backups/proyectintake}"
RETENTION_DAYS="${3:-30}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DB="${BACKUP_DIR}/proyectintake_${STAMP}.db"
OUT_GZ="${OUT_DB}.gz"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

if [[ ! -f "${DB_PATH}" ]]; then
  echo "[ERROR] Base de datos no encontrada en: ${DB_PATH}" >&2
  exit 1
fi

echo "[1/4] Ejecutando snapshot consistente online (sqlite3 .backup)..."
sqlite3 "${DB_PATH}" ".timeout 5000" ".backup '${OUT_DB}'"

echo "[2/4] Verificando integridad en copia aislada (PRAGMA integrity_check)..."
INTEGRITY="$(sqlite3 "${OUT_DB}" "PRAGMA integrity_check;")"
if [[ "${INTEGRITY}" != "ok" ]]; then
  echo "[ERROR] Falló PRAGMA integrity_check: ${INTEGRITY}" >&2
  rm -f "${OUT_DB}"
  exit 2
fi

echo "[3/4] Comprimiendo y generando huella SHA-256 (FIPS 180-4)..."
gzip -9 "${OUT_DB}"
chmod 600 "${OUT_GZ}"
sha256sum "${OUT_GZ}" > "${OUT_GZ}.sha256"
chmod 600 "${OUT_GZ}.sha256"

echo "[4/4] Aplicando retención de ${RETENTION_DAYS} días..."
find "${BACKUP_DIR}" -type f -name "proyectintake_*.db.gz*" -mtime "+${RETENTION_DAYS}" -delete

echo "[OK] Backup verificado: ${OUT_GZ}"
cat "${OUT_GZ}.sha256"
