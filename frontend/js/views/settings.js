import { apiFetch } from '../api.js';
import { escapeHtml, showToast, state } from '../app.js';

export async function renderSettingsView(root) {
  const canEdit = ['PMO_EXECUTIVE', 'INTERNAL_DEVELOPER'].includes(state.currentUser?.role);
  const [cfg, outbox, audit, posture, aiStatus, userList] = await Promise.all([
    apiFetch('/api/config'),
    apiFetch('/api/integrations/outbox'),
    apiFetch('/api/audit-logs'),
    canEdit ? apiFetch('/api/security/posture').catch(() => null) : Promise.resolve(null),
    apiFetch('/api/ai/status').catch(() => ({ configured: false, local_only: true, provider: 'ollama', model: 'qwen2.5:7b', base_url: 'http://127.0.0.1:11434/v1' })),
    canEdit ? apiFetch('/api/users').catch(() => []) : Promise.resolve([]),
  ]);
  const aiCfg = cfg.ai_agent_settings?.value || {};
  const integ = cfg.integrations_settings?.value || {};
  const listMap = integ.trello_list_map || {
    BACKLOG: 'list_backlog',
    READY: 'list_ready',
    IN_PROGRESS: 'list_in_progress',
    CODE_REVIEW: 'list_review',
    QA_INTERNAL: 'list_qa',
    DONE: 'list_done',
    BLOCKED: 'list_blocked',
  };
  const dict = (cfg.ambiguous_terms_dictionary?.value || []).join(', ');
  const origin = window.location.origin;

  const badgeBool = (ok, yesText, noText) =>
    `<span class="badge ${ok ? 'badge-green' : 'badge-amber'}">${ok ? '✓ ' + yesText : '⚠ ' + noText}</span>`;

  root.innerHTML = `
    <!-- Agente IA 100% Local / On-Premise (Privacidad Estricta — Cero Nube) -->
    <div class="card mb-16">
      <div class="card-header">
        <div>
          <h2 class="card-title">🔒 Agente IA 100% Local On-Premise (Cero Nube)</h2>
          <p class="card-sub">Bloqueo estricto de APIs externas: todos los datos de STULZ permanecen en tu PC o red privada LAN (Ollama, LM Studio o vLLM interno)</p>
        </div>
        <span class="badge ${aiStatus.configured ? 'badge-green' : 'badge-amber'}">${aiStatus.configured ? `🔒 Activo Local (${escapeHtml(aiStatus.provider.toUpperCase())} · ${escapeHtml(aiStatus.model)})` : '🔒 Desactivado (Solo Local)'}</span>
      </div>
      <form id="ai-cfg-form">
        <div class="form-grid">
          <div class="form-group">
            <label>Motor LLM Local / Red Privada</label>
            <select name="provider" id="ai-provider-select">
              <option value="ollama" ${(aiCfg.provider || aiStatus.provider) === 'ollama' ? 'selected' : ''}>Ollama Local (http://127.0.0.1:11434/v1)</option>
              <option value="lmstudio" ${(aiCfg.provider || aiStatus.provider) === 'lmstudio' ? 'selected' : ''}>LM Studio Local (http://127.0.0.1:1234/v1)</option>
              <option value="lan_llm" ${(aiCfg.provider || aiStatus.provider) === 'lan_llm' ? 'selected' : ''}>Servidor LLM en Red Interna LAN (VM / vLLM / Ollama)</option>
            </select>
          </div>
          <div class="form-group">
            <label>Modelo local instalado</label>
            <input type="text" name="model" id="ai-model-input" value="${escapeHtml(aiCfg.model || aiStatus.model || 'qwen2.5:7b')}" placeholder="qwen2.5:7b / llama3.1:8b / mistral" />
          </div>
          <div class="form-group full">
            <label>URL del servidor local o LAN privada (solo localhost / 10.x / 172.16-31.x / 192.168.x / .local)</label>
            <input type="url" name="base_url" id="ai-baseurl-input" required value="${escapeHtml(aiCfg.base_url || aiStatus.base_url || 'http://127.0.0.1:11434/v1')}" placeholder="http://127.0.0.1:11434/v1" />
          </div>
          <div class="form-group full">
            <label class="check-row"><input type="checkbox" name="enabled" ${aiCfg.enabled ? 'checked' : ''} /> Activar Copiloto IA Local (desmarca para mantener la app sin IA)</label>
          </div>
        </div>
        <div id="ai-detected-models" class="muted mb-8" style="font-size:12px;"></div>
        <div class="flex" style="gap:8px;margin-top:6px;">
          <button type="submit" class="btn btn-primary btn-sm" ${!canEdit ? 'disabled' : ''}>Guardar IA Local</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-detect-local-models" ${!canEdit ? 'disabled' : ''}>🔍 Detectar modelos locales</button>
          <button type="button" class="btn btn-outline btn-sm" id="btn-test-ai" ${!canEdit ? 'disabled' : ''}>⚡ Probar Conexión Local</button>
        </div>
      </form>
    </div>

    <!-- Gestión Multi-Espacio: Departamentos y Usuarios -->
    ${
      canEdit
        ? `<div class="card mb-16">
            <div class="card-header">
              <div>
                <h2 class="card-title">👥 Espacios de Trabajo, Departamentos y Usuarios (${userList.length})</h2>
                <p class="card-sub">Cada usuario de departamento solo ve y gestiona los proyectos, cronogramas y tareas de su propio espacio</p>
              </div>
            </div>
            <div class="grid grid-2 mb-12">
              <form id="dept-create-form" style="padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-subtle);">
                <strong style="font-size:12.5px;display:block;margin-bottom:8px;">+ Nuevo Departamento / Espacio aislado</strong>
                <div class="form-grid">
                  <div class="form-group"><label>Código *</label><input type="text" name="code" required placeholder="Ej. PROD" maxlength="20" /></div>
                  <div class="form-group"><label>Centro de coste</label><input type="text" name="cost_center" placeholder="CC-600" /></div>
                  <div class="form-group full"><label>Nombre del Departamento *</label><input type="text" name="name" required placeholder="Ej. Producción y Calidad" /></div>
                </div>
                <button type="submit" class="btn btn-outline btn-sm">Crear Espacio</button>
              </form>

              <form id="user-create-form" style="padding:10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-subtle);">
                <strong style="font-size:12.5px;display:block;margin-bottom:8px;">+ Nuevo Usuario Corporativo</strong>
                <div class="form-grid">
                  <div class="form-group"><label>Nombre completo *</label><input type="text" name="full_name" required placeholder="Ej. Pedro Gil (Jefe Planta)" /></div>
                  <div class="form-group"><label>Correo *</label><input type="email" name="email" required placeholder="pedro.planta@empresa.local" /></div>
                  <div class="form-group"><label>Contraseña inicial *</label><input type="password" name="password" required minlength="6" placeholder="mín. 6 caracteres" /></div>
                  <div class="form-group">
                    <label>Rol RBAC *</label>
                    <select name="role">
                      <option value="DEPARTMENT_REQUESTER">Departamento (Espacio aislado)</option>
                      <option value="INTERNAL_DEVELOPER">Desarrollador Interno</option>
                      <option value="PMO_EXECUTIVE">PMO / Dirección (Global)</option>
                    </select>
                  </div>
                  <div class="form-group full">
                    <label>Espacio / Departamento asignado *</label>
                    <select name="department_id">
                      ${state.departments.map((d) => `<option value="${d.id}">${escapeHtml(d.code)} — ${escapeHtml(d.name)}</option>`).join('')}
                    </select>
                  </div>
                </div>
                <button type="submit" class="btn btn-primary btn-sm">Crear Usuario</button>
              </form>
            </div>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th><th>Espacio / Departamento</th><th>Estado</th></tr></thead>
                <tbody>
                  ${userList
                    .map(
                      (u) => `
                    <tr>
                      <td><strong>${escapeHtml(u.full_name)}</strong></td>
                      <td class="mono">${escapeHtml(u.email)}</td>
                      <td><span class="badge badge-blue">${escapeHtml(u.role)}</span></td>
                      <td>${escapeHtml(u.department_name || 'Global')}</td>
                      <td><span class="badge ${u.is_active ? 'badge-green' : 'badge-red'}">${u.is_active ? 'Activo' : 'Inactivo'}</span></td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>`
        : ''
    }

    <!-- Postura de Seguridad On-Premise & Rotación de Contraseña -->
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">🛡️ Postura de Seguridad On-Premise (VM / Red Local)</h2>
            <p class="card-sub">Auditoría en vivo de endurecimiento, separación de privilegios y secretos</p>
          </div>
          ${posture ? `<span class="badge ${posture.app_env === 'production' ? 'badge-green' : 'badge-amber'}">APP_ENV=${escapeHtml(posture.app_env)}</span>` : ''}
        </div>
        ${
          posture
            ? `<div style="display:grid;grid-template-columns:1fr auto;gap:8px 12px;font-size:12.5px;align-items:center;">
                <span>Selector rápido de perfiles demo bloqueado</span>${badgeBool(posture.demo_impersonation_disabled, 'Bloqueado (Producción)', 'Activo (Modo Demo)')}
                <span>Clave de firma HMAC propia (≥32 chars)</span>${badgeBool(posture.custom_secret_key_set, 'Configurada', 'Clave por defecto')}
                <span>Hashing de contraseñas</span><span class="badge badge-green">✓ PBKDF2-SHA256</span>
                <span>CORS restringido a orígenes explícitos</span>${badgeBool(posture.cors_restricted, 'Restringido', 'Abierto (*)')}
                <span>Cabeceras OWASP (X-Frame, nosniff, no-store)</span>${badgeBool(posture.security_headers_enabled, 'Activas', 'Inactivas')}
                <span>Privacidad IA (Cero envío a nube externa)</span>${badgeBool(posture.ai_local_only_enforced, 'Solo IA Local/LAN', 'Nube permitida')}
                <span>Secretos Webhooks (Jira / Trello / CI-CD)</span><span class="muted">${posture.jira_webhook_secret_configured ? '✓Jira' : '○Jira'} · ${posture.trello_hmac_secret_configured ? '✓Trello' : '○Trello'} · ${posture.cicd_ingest_token_configured ? '✓CI/CD' : '○CI/CD'}</span>
                <span>Motor de Base de Datos</span><span class="badge badge-blue">${escapeHtml(posture.db_url_type.toUpperCase())}</span>
              </div>
              ${
                !posture.demo_impersonation_disabled
                  ? `<div class="banner banner-warning mt-12" style="font-size:12px;">
                      <strong>Aviso antes de pasar a red compartida:</strong> Arranque el contenedor o servicio con <code>APP_ENV=production</code> y una <code>APP_SECRET_KEY</code> aleatoria de ≥32 caracteres (ver <code>docker-compose.yml</code> y <code>deploy/GUIA_HARDENING_VM_ONPREM.md</code>).
                    </div>`
                  : ''
              }`
            : '<div class="muted" style="font-size:12.5px;">La auditoría de postura de seguridad está reservada a los perfiles PMO y Desarrollador.</div>'
        }
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">🔑 Rotación de Contraseña Personal</h2>
            <p class="card-sub">Almacenamiento con PBKDF2-HMAC-SHA256 (310,000 iteraciones) y registro en bitácora de auditoría</p>
          </div>
        </div>
        <form id="pwd-rotate-form">
          <div class="form-grid">
            <div class="form-group full">
              <label>Contraseña actual</label>
              <input type="password" name="current_password" required autocomplete="current-password" />
            </div>
            <div class="form-group">
              <label>Nueva contraseña (mín. 8 caracteres)</label>
              <input type="password" name="new_password" minlength="8" required autocomplete="new-password" />
            </div>
            <div class="form-group">
              <label>Confirmar nueva contraseña</label>
              <input type="password" name="confirm_password" minlength="8" required autocomplete="new-password" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Rotar Contraseña</button>
        </form>
      </div>
    </div>

    <div class="grid grid-2 mb-16">
      <!-- Parámetros de Gobernanza -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Parámetros de Gobernanza y Carril Rápido</h2>
            <p class="card-sub">Reglas dinámicas del motor de enrutamiento, capacidad y calidad</p>
          </div>
        </div>
        <form id="cfg-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Máx. horas Carril Rápido (Fast-Track)</label>
              <input type="number" name="fast_track_max_hours" value="${cfg.fast_track_max_hours?.value ?? 40}" />
            </div>
            <div class="form-group">
              <label>Máx. departamentos Carril Rápido</label>
              <input type="number" name="fast_track_max_departments" value="${cfg.fast_track_max_departments?.value ?? 1}" />
            </div>
            <div class="form-group">
              <label>Capacidad semanal Desarrollador (h)</label>
              <input type="number" name="dev_weekly_capacity_hours" value="${cfg.dev_weekly_capacity_hours?.value ?? 35}" />
            </div>
            <div class="form-group">
              <label>Alerta de desviación de horas (%)</label>
              <input type="number" name="budget_alert_threshold_pct" value="${cfg.budget_alert_threshold_pct?.value ?? 85}" />
            </div>
            <div class="form-group full">
              <label>Diccionario de términos ambiguos en requisitos (separados por coma)</label>
              <textarea name="ambiguous_terms_dictionary">${escapeHtml(dict)}</textarea>
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" ${!canEdit ? 'disabled' : ''}>Guardar Parámetros</button>
        </form>
      </div>

      <!-- Conectores Bidireccionales Jira Cloud v3 + Trello v1 + SMTP -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Integración Bidireccional: Jira Cloud v3, Trello v1 y SMTP</h2>
            <p class="card-sub">Autenticación API Token (Jira Basic Auth), Key+Token (Trello) y Webhooks entrantes</p>
          </div>
        </div>
        <form id="integ-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Modo de ejecución</label>
              <select name="mode">
                <option value="SIMULATED" ${integ.mode !== 'LIVE' ? 'selected' : ''}>SIMULATED (Pruebas locales en bandeja)</option>
                <option value="LIVE" ${integ.mode === 'LIVE' ? 'selected' : ''}>LIVE (Llamadas reales a Jira / Trello / SMTP)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Jira Project Key</label>
              <input type="text" name="jira_project_key" value="${escapeHtml(integ.jira_project_key || 'DIG')}" placeholder="DIG" />
            </div>
            <div class="form-group full">
              <label>Jira Cloud Base URL (REST API v3)</label>
              <input type="url" name="jira_base_url" value="${escapeHtml(integ.jira_base_url || '')}" placeholder="https://tu-empresa.atlassian.net" />
            </div>
            <div class="form-group">
              <label>Jira Account Email</label>
              <input type="email" name="jira_email" value="${escapeHtml(integ.jira_email || '')}" placeholder="dev@empresa.com" />
            </div>
            <div class="form-group">
              <label>Jira API Token (id.atlassian.com)</label>
              <input type="text" name="jira_api_token" value="${escapeHtml(integ.jira_api_token || '')}" placeholder="ATATT3x..." />
            </div>
            <div class="form-group full">
              <label>Jira Webhook Secret (Cabecera X-Jira-Webhook-Secret)</label>
              <input type="text" name="jira_webhook_secret" value="${escapeHtml(integ.jira_webhook_secret || '')}" placeholder="Opcional para validar webhooks entrantes" />
            </div>

            <div class="form-group">
              <label>Trello API Key</label>
              <input type="text" name="trello_api_key" value="${escapeHtml(integ.trello_api_key || '')}" placeholder="32 hex chars" />
            </div>
            <div class="form-group">
              <label>Trello Token</label>
              <input type="text" name="trello_token" value="${escapeHtml(integ.trello_token || '')}" placeholder="ATTA..." />
            </div>
            <div class="form-group">
              <label>Trello API Secret (HMAC-SHA1 webhook)</label>
              <input type="text" name="trello_api_secret" value="${escapeHtml(integ.trello_api_secret || '')}" />
            </div>
            <div class="form-group">
              <label>Trello Callback URL pública</label>
              <input type="url" name="trello_callback_url" value="${escapeHtml(integ.trello_callback_url || '')}" placeholder="https://tu-dominio.com/api/webhooks/trello" />
            </div>
            <div class="form-group full">
              <label>Mapeo Trello (Estado → idList JSON)</label>
              <textarea name="trello_list_map" class="mono">${escapeHtml(JSON.stringify(listMap))}</textarea>
            </div>
            <div class="form-group">
              <label>Servidor SMTP Host</label>
              <input type="text" name="smtp_host" value="${escapeHtml(integ.smtp_host || '')}" placeholder="smtp.empresa.com" />
            </div>
            <div class="form-group">
              <label>Remitente SMTP</label>
              <input type="email" name="smtp_from" value="${escapeHtml(integ.smtp_from || 'noreply@proyectintake.local')}" />
            </div>
          </div>
          <div class="banner banner-info mt-8" style="font-size:12px;">
            <strong>Endpoints Webhooks Entrantes (listos para registrar):</strong><br/>
            • Jira Cloud (Settings → System → Webhooks): <code class="mono">POST ${origin}/api/webhooks/jira</code><br/>
            • Trello (Handshake <code>HEAD 200 OK</code> + eventos): <code class="mono">POST ${origin}/api/webhooks/trello</code>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" ${!canEdit ? 'disabled' : ''}>Guardar Configuración de Conectores</button>
        </form>
      </div>
    </div>

    <div class="card mb-16">
      <div class="card-header">
        <div>
          <h2 class="card-title">Bandeja de Salida y Sincronización (${outbox.length})</h2>
          <p class="card-sub">Registro trazable de eventos salientes y entrantes hacia/desde Jira v3, Trello v1, GitHub y SMTP</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Canal</th><th>Evento</th><th>Destino</th><th>Asunto / Detalle</th><th>Estado</th><th>Fecha</th></tr>
          </thead>
          <tbody>
            ${
              outbox.length
                ? outbox
                    .slice(0, 25)
                    .map(
                      (o) => `
                  <tr>
                    <td><span class="badge badge-purple">${escapeHtml(o.channel)}</span></td>
                    <td class="mono">${escapeHtml(o.event_type)}</td>
                    <td class="muted">${escapeHtml(o.recipient_or_target)}</td>
                    <td><strong>${escapeHtml(o.subject)}</strong><div class="muted">${escapeHtml(o.response_detail)}</div></td>
                    <td><span class="badge ${o.status === 'FAILED' ? 'badge-red' : 'badge-green'}">${escapeHtml(o.status)}</span></td>
                    <td class="muted">${new Date(o.created_at).toLocaleString()}</td>
                  </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" class="muted">Sin eventos registrados todavía.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Bitácora de Auditoría Trazable (${audit.length})</h2>
          <p class="card-sub">Historial inmutable de aprobaciones, sincronizaciones y cambios de estado</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Fecha</th><th>Actor</th><th>Acción</th><th>Entidad</th><th>Transición</th></tr>
          </thead>
          <tbody>
            ${audit
              .slice(0, 25)
              .map(
                (a) => `
              <tr>
                <td class="muted">${new Date(a.created_at).toLocaleString()}</td>
                <td>${escapeHtml(a.actor_name)}</td>
                <td class="mono">${escapeHtml(a.action)}</td>
                <td>${escapeHtml(a.entity_type)} #${a.entity_id}</td>
                <td>${a.previous_state ? `${escapeHtml(a.previous_state)} → ` : ''}<strong>${escapeHtml(a.new_state || '—')}</strong></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#dept-create-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch('/api/departments', {
        method: 'POST',
        body: {
          code: String(fd.get('code') || '').trim(),
          name: String(fd.get('name') || '').trim(),
          cost_center: String(fd.get('cost_center') || '').trim(),
        },
      });
      state.departments = await apiFetch('/api/departments');
      showToast('Nuevo departamento / espacio creado', 'success');
      renderSettingsView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#user-create-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: {
          full_name: String(fd.get('full_name') || '').trim(),
          email: String(fd.get('email') || '').trim(),
          password: String(fd.get('password') || ''),
          role: String(fd.get('role') || 'DEPARTMENT_REQUESTER'),
          department_id: Number(fd.get('department_id')) || null,
        },
      });
      showToast('Usuario corporativo creado y asignado a su espacio', 'success');
      renderSettingsView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#ai-provider-select')?.addEventListener('change', (e) => {
    const p = e.target.value;
    const mEl = root.querySelector('#ai-model-input');
    const uEl = root.querySelector('#ai-baseurl-input');
    if (p === 'ollama') {
      if (mEl) mEl.value = 'qwen2.5:7b';
      if (uEl) uEl.value = 'http://127.0.0.1:11434/v1';
    } else if (p === 'lmstudio') {
      if (mEl) mEl.value = 'local-model';
      if (uEl) uEl.value = 'http://127.0.0.1:1234/v1';
    } else if (p === 'lan_llm') {
      if (mEl) mEl.value = 'qwen2.5:7b';
      if (uEl) uEl.value = 'http://192.168.1.100:11434/v1';
    }
  });

  root.querySelector('#btn-detect-local-models')?.addEventListener('click', async () => {
    const uEl = root.querySelector('#ai-baseurl-input');
    const out = root.querySelector('#ai-detected-models');
    try {
      const res = await apiFetch(`/api/ai/local-models?base_url=${encodeURIComponent(uEl.value.trim())}`);
      if (!res.reachable) {
        out.innerHTML = `<span style="color:var(--red-text);">⚠️ No responde ningún servidor LLM en <code>${escapeHtml(res.base_url)}</code>. Arranca Ollama o LM Studio primero.</span>`;
        return;
      }
      if (!res.models.length) {
        out.innerHTML = `<span style="color:var(--amber-text);">✓ Servidor local conectado (${escapeHtml(res.engine)}), pero no hay modelos descargados. Ejecuta <code>ollama pull qwen2.5:7b</code>.</span>`;
        return;
      }
      out.innerHTML = `<strong>✓ Modelos locales encontrados (clic para elegir):</strong> ` +
        res.models.map((m) => `<button type="button" class="help-term-pill pick-local-model" data-m="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join(' ');
      out.querySelectorAll('.pick-local-model').forEach((b) => {
        b.addEventListener('click', () => {
          root.querySelector('#ai-model-input').value = b.dataset.m;
          showToast(`Modelo local seleccionado: ${b.dataset.m}`, 'success');
        });
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#ai-cfg-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch('/api/config', {
        method: 'PUT',
        body: {
          updates: {
            ai_agent_settings: {
              enabled: fd.get('enabled') === 'on',
              provider: String(fd.get('provider') || 'ollama'),
              model: String(fd.get('model') || '').trim(),
              base_url: String(fd.get('base_url') || '').trim(),
            },
          },
        },
      });
      showToast('Configuración de IA 100% Local guardada', 'success');
      renderSettingsView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#btn-test-ai')?.addEventListener('click', async () => {
    try {
      showToast('Probando conexión real con el modelo IA...', 'info');
      const res = await apiFetch('/api/ai/test-connection', { method: 'POST' });
      showToast(`✅ Conexión OK (${res.provider}/${res.model}): ${res.sample_reply.slice(0, 120)}`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#pwd-rotate-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const cur = String(fd.get('current_password') || '');
    const nw = String(fd.get('new_password') || '');
    const conf = String(fd.get('confirm_password') || '');
    if (nw !== conf) {
      showToast('La nueva contraseña y su confirmación no coinciden', 'error');
      return;
    }
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: { current_password: cur, new_password: nw },
      });
      e.target.reset();
      showToast('Contraseña rotada correctamente y registrada en auditoría', 'success');
      renderSettingsView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#cfg-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const terms = String(fd.get('ambiguous_terms_dictionary') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch('/api/config', {
        method: 'PUT',
        body: {
          updates: {
            fast_track_max_hours: Number(fd.get('fast_track_max_hours')),
            fast_track_max_departments: Number(fd.get('fast_track_max_departments')),
            dev_weekly_capacity_hours: Number(fd.get('dev_weekly_capacity_hours')),
            budget_alert_threshold_pct: Number(fd.get('budget_alert_threshold_pct')),
            ambiguous_terms_dictionary: terms,
          },
        },
      });
      showToast('Parámetros de gobernanza actualizados', 'success');
      renderSettingsView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#integ-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    let parsedListMap = listMap;
    try {
      parsedListMap = JSON.parse(String(fd.get('trello_list_map') || '{}'));
    } catch {
      showToast('El mapeo Trello JSON tiene un error de sintaxis', 'error');
      return;
    }
    try {
      await apiFetch('/api/config', {
        method: 'PUT',
        body: {
          updates: {
            integrations_settings: {
              ...integ,
              mode: fd.get('mode'),
              jira_base_url: fd.get('jira_base_url'),
              jira_email: fd.get('jira_email'),
              jira_api_token: fd.get('jira_api_token'),
              jira_project_key: fd.get('jira_project_key'),
              jira_webhook_secret: fd.get('jira_webhook_secret'),
              trello_api_key: fd.get('trello_api_key'),
              trello_token: fd.get('trello_token'),
              trello_api_secret: fd.get('trello_api_secret'),
              trello_callback_url: fd.get('trello_callback_url'),
              trello_list_map: parsedListMap,
              smtp_host: fd.get('smtp_host'),
              smtp_from: fd.get('smtp_from'),
            },
          },
        },
      });
      showToast('Configuración de integraciones Jira/Trello/SMTP guardada', 'success');
      renderSettingsView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
