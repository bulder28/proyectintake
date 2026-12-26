# Guía Técnica de Integración Bidireccional: Jira Cloud (REST API v3) y Trello (REST API v1)

Esta guía documenta la integración técnica oficial ya implementada en [integrations_sync.py](file:///c:/Desktop/proyectintake/app/routers/integrations_sync.py) para sincronizar **ProyectIntake** de forma bidireccional con **Jira Cloud** y **Trello**.

---

## 1. Integración con Jira Cloud (REST API v3)

### 1.1 Autenticación (Basic Auth con API Token)
1. Genere un API Token en su cuenta de Atlassian: `https://id.atlassian.com/manage-profile/security/api-tokens`.
2. Codifique `email:api_token` en Base64 y envíelo en la cabecera:
   ```http
   Authorization: Basic <base64(email:api_token)>
   Accept: application/json
   Content-Type: application/json
   ```

### 1.2 Sincronización Saliente (ProyectIntake → Jira Cloud)
- **Crear Issue** (`POST https://{tu-dominio}.atlassian.net/rest/api/3/issue`):
  - Jira REST API v3 requiere el formato **Atlassian Document Format (ADF)** en `fields.description` (`type: "doc", version: 1`).
  - ProyectIntake guarda el `key` devuelto (ej. `DIG-101`) en `wbs_tasks.external_jira_key`.
- **Transicionar Estado**:
  1. Consultar transiciones válidas: `GET /rest/api/3/issue/{issueKey}/transitions`
  2. Ejecutar transición: `POST /rest/api/3/issue/{issueKey}/transitions` con `{"transition": {"id": "<id>"}}`.

### 1.3 Sincronización Entrante vía Webhooks (Jira Cloud → ProyectIntake)
> **Nota importante de Atlassian:** El endpoint `POST /rest/api/3/webhook` está restringido exclusivamente a apps OAuth 2.0 (3LO) o Atlassian Connect/Forge. Si usa un API Token de usuario (Basic Auth), registre el webhook directamente en la consola web de Jira:
1. Vaya a **Jira Settings → System → Webhooks → Create a WebHook**.
2. URL de destino: `https://<tu-servidor>/api/webhooks/jira`
3. Eventos: marque `Issue → updated` (`jira:issue_updated`).
4. (Recomendado) Configure el secreto compartido `X-Jira-Webhook-Secret` en **Configuración** de ProyectIntake.
5. Cuando el equipo técnico mueve el ticket en Jira (`In Progress`, `In Review`, `Done`, etc.), ProyectIntake actualiza automáticamente el estado de la tarea vinculada y registra el evento en `audit_logs`.

---

## 2. Integración con Trello (REST API v1)

### 2.1 Autenticación (API Key + Token)
1. Obtenga su **API Key** y genere un **Token** autorizado en el portal de Power-Ups / desarrolladores de Trello.
2. Envíelos como parámetros de consulta (`?key={API_KEY}&token={TOKEN}`).

### 2.2 Sincronización Saliente (ProyectIntake → Trello)
- **Crear Tarjeta** (`POST https://api.trello.com/1/cards`):
  - Parámetros: `idList` (mapeado desde el estado Kanban), `name`, `desc`, `key`, `token`.
  - ProyectIntake guarda el `id` de tarjeta devuelto en `wbs_tasks.external_trello_card_id`.
- **Mover Tarjeta de Lista / Actualizar** (`PUT https://api.trello.com/1/cards/{cardId}`):
  - Envía el nuevo `idList` correspondiente al estado actual del tablero Kanban en ProyectIntake.

### 2.3 Sincronización Entrante vía Webhooks (Trello → ProyectIntake)
1. **Handshake obligatorio (`HEAD 200 OK`):** Al registrar un webhook en Trello (`POST https://api.trello.com/1/tokens/{TOKEN}/webhooks?key={API_KEY}`), Trello realiza una petición `HEAD` a `callbackURL` esperando `HTTP 200 OK`. ProyectIntake ya implementa `@router.head("/api/webhooks/trello")`.
2. **Ejemplo de registro de Webhook en Trello:**
   ```bash
   curl --request POST \
     --url 'https://api.trello.com/1/tokens/TU_TOKEN/webhooks?key=TU_API_KEY' \
     --header 'Content-Type: application/json' \
     --data '{
       "description": "ProyectIntake Sync",
       "callbackURL": "https://tu-servidor.com/api/webhooks/trello",
       "idModel": "ID_DEL_TABLERO_TRELLO"
     }'
   ```
3. **Verificación criptográfica (HMAC-SHA1):** Si configura `trello_api_secret` y `trello_callback_url` en ProyectIntake, cada `POST /api/webhooks/trello` valida la cabecera `x-trello-webhook` comparándola contra `Base64(HMAC-SHA1(raw_body + callbackURL, api_secret))`.
4. Al mover una tarjeta en Trello (`action.type = updateCard`, `listAfter.id`), ProyectIntake invierte el mapa `trello_list_map` y actualiza automáticamente el estado de la tarea en el tablero y cronograma.

---

## 3. Cómo Probarlo Ahora Mismo en Local (Modo `SIMULATED`)

1. Abre cualquier tarea en el **Tablero Kanban** o **Cronograma** para abrir el panel lateral (*Drawer*).
2. Pulsa **`↻ Jira v3`** o **`↻ Trello v1`** para crear el vínculo externo y registrar el payload oficial en **Configuración → Bandeja de Salida**.
3. Cuando dispongas de credenciales reales de tu empresa, cambia el modo a **`LIVE`** en **Configuración**, rellena las credenciales y los mismos botones ejecutarán la sincronización real sin cambiar una sola línea de código.
