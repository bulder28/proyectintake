# Guía Técnica de Hardening On-Premise para ProyectIntake (VM Linux + FastAPI + SQLite)

Esta guía traduce los 4 frentes de seguridad *on-premise* (IaC, Autenticación/Secretos, APIs/TLS en tránsito y DevSecOps) en pasos concretos y auditables para desplegar **ProyectIntake** en una máquina virtual dentro de tu red local corporativa.

---

## 1. Infraestructura como Código (IaC) y Aislamiento de Procesos

Nunca despliegues manualmente modificando archivos sueltos en la VM. Usa los artefactos versionados del repositorio:

- **`Dockerfile`**: Compila la aplicación con usuario no-root (`appuser`, UID 1000), sin cachés y con `HEALTHCHECK` sobre `/api/health`.
- **`docker-compose.yml`**: Aísla `proyectintake` en red interna (sin exponer el puerto `8000` al host), con sistema de archivos raíz de solo lectura (`read_only: true`), `cap_drop: [ALL]`, `no-new-privileges:true` y límites de CPU/RAM.
- **`deploy/Caddyfile`**: Publica únicamente HTTPS (443) y redirige HTTP (80 → 443) con HSTS y cabeceras OWASP.

### Arranque endurecido en la VM

```bash
# 1. Copiar plantilla y restringir permisos
cp .env.example .env
chmod 600 .env

# 2. Generar secreto criptográfico fuerte (64 caracteres hex)
SECRET=$(openssl rand -hex 32)
sed -i "s|REEMPLAZAR_CON_SECRETO_ALEATORIO_MINIMO_64_HEX_CARACTERES|${SECRET}|" .env

# 3. Configurar origen CORS exacto de tu red interna
# Edita CORS_ORIGINS=https://proyectintake.empresa.local en .env

# 4. Levantar pila endurecida
docker compose up -d --build
docker compose ps
```

> **Alternativa sin Docker (systemd):** Si prefieres ejecutar `uvicorn` directamente en la VM, crea un usuario de sistema dedicado (`useradd -r -s /usr/sbin/nologin proyectintake`), enlaza Uvicorn exclusivamente a `127.0.0.1:8000` (nunca `0.0.0.0`) y aplica en la unidad systemd: `NoNewPrivileges=true`, `ProtectSystem=strict`, `PrivateTmp=true` y `ReadWritePaths=/var/lib/proyectintake`.

---

## 2. Bloqueo del Selector Demo, Autenticación y Rotación de Credenciales

1. **Bloqueo estricto de perfiles demo (`APP_ENV=production`):**
   - Al fijar `APP_ENV=production` (o `ALLOW_DEMO_IMPERSONATION=false`), el backend **deshabilita automáticamente**:
     - El listado público `GET /api/demo-users` (devuelve `HTTP 403`).
     - La cabecera `X-Demo-User-Id` (devuelve `HTTP 401`).
   - El frontend detecta `GET /api/security/mode`, oculta el selector rápido de roles y muestra la pantalla de **Acceso Corporativo** con tokens `Authorization: Bearer <token>` firmados con HMAC-SHA256.
2. **Rotación obligatoria de contraseñas iniciales:**
   - Las contraseñas se almacenan con **PBKDF2-HMAC-SHA256 (310,000 iteraciones + salt aleatorio de 16 bytes)**.
   - Tras el primer arranque en producción, cada usuario (PMO, Desarrollador y Referentes de Departamento) debe rotar su contraseña inicial en **Configuración → Rotación de Contraseña Personal** (`POST /api/auth/change-password`), evento que queda registrado en `audit_logs` (`PASSWORD_ROTATED`).
3. **Panel de Postura de Seguridad:**
   - PMO y Desarrollador pueden auditar en cualquier momento el estado real de endurecimiento en **Configuración → Postura de Seguridad On-Premise** (`GET /api/security/posture`).

---

## 3. Endurecimiento de la VM (Firewall, SSH y Parches)

### 3.1 Firewall (UFW en Ubuntu/Debian)
Denegar todo el tráfico entrante por defecto y permitir únicamente SSH (restringido a la subred de administración) y HTTPS/HTTP desde la LAN corporativa:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 10.0.0.0/8 to any port 22 proto tcp    # Ajusta a tu subred admin
sudo ufw allow from 10.0.0.0/8 to any port 443 proto tcp   # HTTPS ProyectIntake
sudo ufw allow from 10.0.0.0/8 to any port 80 proto tcp    # Redirección HTTP→HTTPS
sudo ufw enable
sudo ufw status verbose
```
*(Nunca abras el puerto `8000` en el firewall de la VM).*

### 3.2 Endurecimiento de SSH (`/etc/ssh/sshd_config.d/99-hardening.conf`)

```ini
PermitRootLogin no
PasswordAuthentication no
PubkeyAuthentication yes
KbdInteractiveAuthentication no
X11Forwarding no
MaxAuthTries 3
AllowUsers admin_vm
```

Reinicia SSH tras validar sintaxis (`sudo sshd -t && sudo systemctl reload ssh`) y activa `fail2ban` para bloquear intentos de fuerza bruta (`sudo apt install -y fail2ban`).

### 3.3 Actualizaciones de Seguridad Automáticas

```bash
sudo apt install -y unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades
```

---

## 4. TLS/HTTPS Interno y Protección de Webhooks/APIs

- **Cifrado en tránsito (TLS):** Caddy termina TLS en el puerto `443`.
  - Si dispones de una **PKI / CA interna corporativa** (ADCS, Step-CA, Vault), monta tu certificado en `/etc/caddy/certs/` y actualiza `deploy/Caddyfile` con `tls /etc/caddy/certs/app.crt /etc/caddy/certs/app.key`.
  - Si usas `tls internal`, exporta la raíz `root.crt` de Caddy (`/data/caddy/pki/authorities/local/root.crt`) y distribúyela por GPO/MDM en los equipos del departamento para evitar avisos de navegador.
- **Secretos de Webhooks e Ingesta CI/CD:**
  - Configura **Jira Webhook Secret** (`X-Jira-Webhook-Secret`), **Trello API Secret** (firma HMAC-SHA1 `X-Trello-Webhook`) y un **Token CI/CD** en **Configuración → Integraciones** antes de activar sincronización en vivo.
  - Rota esos secretos periódicamente y al cierre de entregas críticas (eje 6 del *Handoff Técnico*).

---

## 5. Protección de SQLite, Copias Online WAL-Safe y Simulacro de Restauración

La aplicación configura automáticamente SQLite en modo **WAL (`PRAGMA journal_mode=WAL`)** con `busy_timeout=5000` para soportar lecturas concurrentes y copias online sin corrupción.

- **Nunca copies un archivo `.db` en caliente con `cp` simple** si hay escritura activa. Usa el script incluido **`deploy/backup_sqlite.sh`** que ejecuta `sqlite3 ... ".backup ..."`, verifica `PRAGMA integrity_check`, comprime con `gzip`, calcula el hash `.sha256` y aplica retención de 30 días.
- **Programar backup diario (cron a las 02:30):**

```cron
30 2 * * * /opt/proyectintake/deploy/backup_sqlite.sh /var/lib/proyectintake/proyectintake.db /var/backups/proyectintake 30 >> /var/log/proyectintake-backup.log 2>&1
```

- **Regla 3-2-1 y cifrado off-VM:** Copia el `.db.gz` y su `.sha256` a un NAS/almacenamiento secundario fuera de la VM (idealmente cifrado con `age`, `gpg` o `restic`).
- **Simulacro trimestral de restauración:** Restaura un backup en un directorio aislado, valida `sha256sum -c` y `sqlite3 restored.db "PRAGMA integrity_check;"` y regístralo en el bloque de *Compilación y Recuperación* del Handoff.
- **Escalado a PostgreSQL:** Si superas ~25 usuarios concurrentes intensivos, cambia únicamente `DATABASE_URL` en `.env` a una instancia PostgreSQL corporativa (el modelo SQLAlchemy es 100% compatible).

---

## 6. Seguridad Continua (DevSecOps)

Antes de construir una nueva imagen o subir un cambio a la VM, ejecuta el pipeline local de verificación de seguridad y pruebas:

```bash
# 1. Suite completa E2E (incluye pruebas de bloqueo APP_ENV=production, RBAC SoD y cabeceras HTTP)
uv run pytest -v

# 2. Auditoría estática de código Python (SAST)
uvx bandit -r app/ -ll

# 3. Auditoría de vulnerabilidades en dependencias (SCA)
uvx pip-audit
```
