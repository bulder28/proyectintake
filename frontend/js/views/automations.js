// Bloque 3 · Motor de Reglas de Automatización No-Code (CUANDO -> SI -> ENTONCES, ilimitado)

import { apiFetch } from '../api.js';
import { escapeHtml, showToast, state } from '../app.js';

const TRIGGER_LABELS = {
  TASK_STATUS_CHANGED: 'Cuando una tarea cambie de estado en Kanban',
  CHANGE_REQUEST_CREATED: 'Cuando se registre una Solicitud de Cambio (CR)',
  RISK_CRITICAL: 'Cuando se detecte un riesgo crítico',
};

const ACTION_LABELS = {
  CREATE_ALERT: 'Crear alerta inmediata en el Panel',
  DISPATCH_WEBHOOK_SMTP: 'Notificar por bandeja SMTP / Webhook',
  AUTO_PASS_MILESTONE_GATE: 'Auto-aprobar el Hito Gate al completar el 100% de sus tareas',
};

export async function renderAutomationsView(root, actionsEl) {
  const data = await apiFetch('/api/automations');
  const canEdit = ['PMO_EXECUTIVE', 'INTERNAL_DEVELOPER'].includes(state.currentUser?.role);
  const rules = data.rules || [];
  const logs = data.logs || [];

  if (actionsEl) {
    actionsEl.innerHTML = `<span class="badge badge-green">⚡ Motor activo · Ejecuciones ilimitadas</span>`;
  }

  root.innerHTML = `
    <div class="grid grid-2 mb-16">
      <!-- Constructor Visual No-Code CUANDO -> SI -> ENTONCES -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">⚡ Nueva Regla de Automatización No-Code</h2>
            <p class="card-sub">Sin límites de ejecuciones ni código: construye flujos en lenguaje natural</p>
          </div>
        </div>
        <form id="auto-rule-form">
          <div class="form-grid">
            <div class="form-group full">
              <label>Nombre descriptivo de la regla *</label>
              <input type="text" name="name" required placeholder="Ej. Avisar si una tarea pasa a Revisión QA" />
            </div>
            <div class="form-group full">
              <label>1. CUANDO ocurra este evento *</label>
              <select name="trigger_event">
                <option value="TASK_STATUS_CHANGED">Cuando una tarea cambie de estado en Kanban</option>
                <option value="CHANGE_REQUEST_CREATED">Cuando se registre una Solicitud de Cambio (CR)</option>
                <option value="RISK_CRITICAL">Cuando se detecte un riesgo crítico</option>
              </select>
            </div>
            <div class="form-group">
              <label>2. SI el nuevo estado es (opcional)</label>
              <select name="to_status">
                <option value="">(Cualquier estado)</option>
                <option value="BLOCKED">BLOCKED (Bloqueada)</option>
                <option value="QA_INTERNAL">QA_INTERNAL (QA Interno)</option>
                <option value="CODE_REVIEW">CODE_REVIEW (Revisión)</option>
                <option value="DONE">DONE (Hecho)</option>
                <option value="IN_PROGRESS">IN_PROGRESS (En curso)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Alcance de la regla</label>
              <select name="project_id">
                <option value="">🏢 Todos los proyectos (Global)</option>
                ${state.projects.map((p) => `<option value="${p.id}">${escapeHtml(p.project_code)} · ${escapeHtml(p.title)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group full">
              <label>3. ENTONCES ejecutar automáticamente *</label>
              <select name="action_type">
                <option value="CREATE_ALERT">Crear alerta inmediata en el Panel</option>
                <option value="DISPATCH_WEBHOOK_SMTP">Notificar por bandeja SMTP / Webhook</option>
                <option value="AUTO_PASS_MILESTONE_GATE">Auto-aprobar el Hito Gate al completar el 100% de sus tareas</option>
              </select>
            </div>
            <div class="form-group full">
              <label>Mensaje personalizado de alerta / notificación</label>
              <input type="text" name="action_message" placeholder="Ej. Revisar tarea bloqueada en reunión diaria" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm mt-8" ${!canEdit ? 'disabled' : ''}>+ Activar Regla Automática</button>
        </form>
      </div>

      <!-- Reglas Activas -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Reglas Configuradas (${rules.length})</h2>
            <p class="card-sub">Activa, pausa o elimina reglas al instante</p>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:10px;">
          ${
            rules.length
              ? rules
                  .map(
                    (r) => `
                <div style="border:1px solid var(--border);border-left:4px solid ${r.is_active ? '#E30613' : '#9CA3AF'};padding:10px 12px;border-radius:4px;background:var(--bg-subtle);">
                  <div class="flex-between mb-6">
                    <strong>${escapeHtml(r.name)}</strong>
                    <div class="flex" style="gap:6px;">
                      <span class="badge ${r.is_active ? 'badge-green' : 'badge-gray'}">${r.is_active ? 'ACTIVA' : 'PAUSADA'}</span>
                      <span class="badge badge-blue">${r.executions_count} ejec.</span>
                      ${
                        canEdit
                          ? `<button class="btn btn-outline btn-sm btn-auto-toggle" data-id="${r.id}">${r.is_active ? 'Pausar' : 'Activar'}</button>
                             <button class="btn btn-ghost btn-sm btn-auto-del" data-id="${r.id}">🗑️</button>`
                          : ''
                      }
                    </div>
                  </div>
                  <div style="font-size:12px;color:var(--text-sub);line-height:1.5;">
                    <strong>CUANDO:</strong> ${escapeHtml(TRIGGER_LABELS[r.trigger_event] || r.trigger_event)}
                    ${r.condition?.to_status ? ` · <strong>SI:</strong> estado = <code>${escapeHtml(r.condition.to_status)}</code>` : ''}<br/>
                    <strong>ENTONCES:</strong> ${escapeHtml(ACTION_LABELS[r.action_type] || r.action_type)}
                  </div>
                </div>`
                  )
                  .join('')
              : '<div class="muted">Sin reglas creadas todavía.</div>'
          }
        </div>
      </div>
    </div>

    <!-- Historial de Ejecuciones -->
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Historial de Ejecuciones Automáticas (${logs.length})</h2>
          <p class="card-sub">Trazabilidad completa de cada regla disparada en tiempo real</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Regla</th><th>Evento</th><th>Resultado</th><th>Estado</th></tr></thead>
          <tbody>
            ${
              logs.length
                ? logs
                    .map(
                      (l) => `
                  <tr>
                    <td class="muted">${new Date(l.created_at).toLocaleString()}</td>
                    <td><strong>${escapeHtml(l.rule_name)}</strong></td>
                    <td class="mono">${escapeHtml(l.trigger_event)}</td>
                    <td>${escapeHtml(l.detail)}</td>
                    <td><span class="badge badge-green">${escapeHtml(l.status)}</span></td>
                  </tr>`
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted">Aún no se ha disparado ninguna regla. Mueve una tarea en Kanban a DONE o BLOCKED para verla actuar al instante.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#auto-rule-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const toStatus = String(fd.get('to_status') || '').trim();
    const pid = String(fd.get('project_id') || '').trim();
    try {
      await apiFetch('/api/automations', {
        method: 'POST',
        body: {
          name: String(fd.get('name') || ''),
          trigger_event: String(fd.get('trigger_event') || 'TASK_STATUS_CHANGED'),
          project_id: pid ? Number(pid) : null,
          condition: toStatus ? { to_status: toStatus } : {},
          action_type: String(fd.get('action_type') || 'CREATE_ALERT'),
          action_config: { message: String(fd.get('action_message') || '').trim(), severity: 'WARNING' },
        },
      });
      showToast('Regla automática activada', 'success');
      renderAutomationsView(root, actionsEl);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelectorAll('.btn-auto-toggle').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/automations/${b.dataset.id}/toggle`, { method: 'PATCH' });
        renderAutomationsView(root, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelectorAll('.btn-auto-del').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/automations/${b.dataset.id}`, { method: 'DELETE' });
        showToast('Regla eliminada', 'info');
        renderAutomationsView(root, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
