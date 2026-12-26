import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, openModal, showToast, state } from '../app.js';

const KANBAN_COLS = [
  ['BACKLOG', 'Backlog'],
  ['READY', 'Listo'],
  ['IN_PROGRESS', 'En Curso'],
  ['CODE_REVIEW', 'Code Review'],
  ['QA_INTERNAL', 'QA Interno'],
  ['DONE', 'Hecho'],
];

const SCRUM_EVENT_LABELS = {
  SPRINT_PLANNING: '1. Planificación del Sprint',
  DAILY_LOG: '2. Registro Diario (Daily)',
  INCREMENT_DEV: '3. Desarrollo del Incremento',
  SPRINT_REVIEW: '4. Revisión con Departamento',
  RETROSPECTIVE: '5. Retrospectiva',
};

export async function renderM4Execution(container, overview, reloadAll) {
  const [exec, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/execution`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);

  const role = state.currentUser?.role;
  const today = new Date().toISOString().slice(0, 10);
  const ts = exec.time_summary;

  container.innerHTML = `
    <div class="grid grid-3 mb-12">
      <div class="kpi-card">
        <div class="kpi-label">Horas Reales vs Línea Base</div>
        <div class="kpi-value">${ts.actual_hours}h <span class="muted" style="font-size:15px;">/ ${ts.baseline_hours}h</span></div>
        <div class="progress-track mt-12">
          <div class="progress-fill ${ts.percent_consumed >= 100 ? 'danger' : ts.percent_consumed >= 85 ? 'warn' : 'ok'}" style="width:${Math.min(ts.percent_consumed, 100)}%"></div>
        </div>
        <div class="kpi-foot">${ts.percent_consumed}% consumido · Base: $${ts.baseline_cost.toLocaleString()}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Escudo de Alcance (Scope Creep)</div>
        <div class="kpi-value" style="font-size:20px;">${exec.plan_baseline_locked ? '🛡️ ESCUDO ACTIVO' : '🔓 En Planificación'}</div>
        <div class="kpi-foot">${exec.change_requests.length} Solicitud(es) de Cambio registradas</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Pruebas Técnicas Internas</div>
        <div class="kpi-value" style="font-size:20px;">${exec.internal_tests_passed ? '✅ Aprobadas' : '⏳ Pendientes'}</div>
        <div class="mt-12">
          <button class="btn btn-sm ${exec.internal_tests_passed ? 'btn-ghost' : 'btn-success'}" id="btn-toggle-internal-tests" ${role !== 'INTERNAL_DEVELOPER' ? 'disabled' : ''}>
            ${exec.internal_tests_passed ? 'Revertir estado' : '✓ Confirmar Unitarias, Integración y Seguridad'}
          </button>
        </div>
      </div>
    </div>

    ${
      exec.alerts.length
        ? `<div class="banner banner-danger">
            <strong>⚠️ Alertas de Ejecución:</strong>
            ${exec.alerts.map((a) => `<div>• <strong>[${a.alert_type}]</strong> ${escapeHtml(a.message)}</div>`).join('')}
          </div>`
        : ''
    }

    <!-- Tablero Kanban SDLC -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">1. Tablero de Ejecución SDLC / Scrum (Conectado a RTM)</h3>
          <p class="card-sub">Ninguna tarea fuera de alcance puede añadirse directamente al tablero sin Solicitud de Cambio aprobada</p>
        </div>
        ${
          exec.feature_freeze_date
            ? `<span class="badge badge-purple">❄️ Congelación de funciones: ${exec.feature_freeze_date}</span>`
            : ''
        }
      </div>
      <div class="kanban-board">
        ${KANBAN_COLS.map(([colKey, colLabel]) => {
          const colTasks = exec.tasks.filter((t) => t.kanban_status === colKey || (colKey === 'IN_PROGRESS' && t.kanban_status === 'BLOCKED'));
          return `
            <div class="kanban-col">
              <div class="kanban-col-title"><span>${colLabel}</span><span>${colTasks.length}</span></div>
              ${colTasks
                .map(
                  (t) => `
                <div class="kanban-card" style="${t.kanban_status === 'BLOCKED' ? 'border-color:var(--danger);background:var(--danger-soft);' : ''}">
                  <div class="kanban-card-title">${escapeHtml(t.title)}</div>
                  <div class="kanban-meta">
                    <span class="badge badge-blue">${t.sdlc_phase}</span>
                    <span>${t.actual_hours}h / ${t.estimated_hours}h</span>
                    ${t.rtm_requirements.map((rc) => `<span class="badge badge-purple">${rc}</span>`).join('')}
                    ${t.change_request_id ? '<span class="badge badge-amber">CR</span>' : ''}
                  </div>
                  ${
                    role === 'INTERNAL_DEVELOPER'
                      ? `<select class="task-status-sel" data-tid="${t.id}" style="font-size:11.5px;padding:4px 6px;">
                          ${[...KANBAN_COLS, ['BLOCKED', '⛔ Bloqueada']]
                            .map(([k, lbl]) => `<option value="${k}" ${t.kanban_status === k ? 'selected' : ''}>${lbl}</option>`)
                            .join('')}
                        </select>`
                      : `<span class="badge badge-gray">${t.kanban_status}</span>`
                  }
                </div>`
                )
                .join('')}
            </div>`;
        }).join('')}
      </div>
    </div>

    <div class="grid grid-2 mb-12">
      <!-- Timesheets -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">2. Registro de Tiempos (Timesheets)</h3>
            <p class="card-sub">Imputación por tarea con alertas automáticas de desviación contra la línea base</p>
          </div>
        </div>
        <form id="ts-form" class="mb-12">
          <div class="form-grid">
            <div class="form-group full">
              <label>Tarea *</label>
              <select name="task_id" required>
                ${exec.tasks.map((t) => `<option value="${t.id}">${escapeHtml(t.title)} (${t.actual_hours}/${t.estimated_hours}h)</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Fecha *</label><input type="date" name="work_date" value="${today}" required /></div>
            <div class="form-group"><label>Horas trabajadas *</label><input type="number" step="0.5" min="0.5" max="24" name="hours" value="4" required /></div>
            <div class="form-group full"><label>Detalle del avance</label><input type="text" name="notes" placeholder="Implementación, pruebas o refactor..." /></div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" ${role !== 'INTERNAL_DEVELOPER' ? 'disabled' : ''}>Registrar Horas</button>
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Horas</th><th>Nota</th></tr></thead>
            <tbody>
              ${exec.timesheets.slice(0, 8).map((x) => `<tr><td>${x.work_date}</td><td><strong>${x.hours}h</strong></td><td>${escapeHtml(x.notes)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Sin horas imputadas.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Scrum 5 Eventos (Agile Academy) -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">3. Eventos Scrum (Agile Academy)</h3>
            <p class="card-sub">Planning, Daily, Incremento, Revisión con departamento y Retrospectiva</p>
          </div>
          ${role === 'INTERNAL_DEVELOPER' ? '<button class="btn btn-ghost btn-sm" id="btn-new-sprint">+ Nuevo Sprint</button>' : ''}
        </div>
        ${
          exec.sprints.length
            ? `
            <form id="scrum-ev-form" class="mb-12">
              <div class="form-grid">
                <div class="form-group">
                  <label>Sprint</label>
                  <select name="sprint_id">
                    ${exec.sprints.map((s) => `<option value="${s.id}">Sprint #${s.sprint_number} (${s.start_date} → ${s.end_date})</option>`).join('')}
                  </select>
                </div>
                <div class="form-group">
                  <label>Evento Scrum</label>
                  <select name="event_type">
                    ${Object.entries(SCRUM_EVENT_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group"><label>Fecha</label><input type="date" name="event_date" value="${today}" required /></div>
                <div class="form-group"><label>Asistentes (coma)</label><input type="text" name="attendees" placeholder="Diego, Laura" /></div>
                <div class="form-group full"><label>Resumen / Acuerdos *</label><textarea name="summary" required></textarea></div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Registrar Evento Scrum</button>
            </form>
            ${exec.sprints
              .map(
                (s) => `
                <div style="border-top:1px solid var(--border);padding-top:8px;margin-top:8px;">
                  <strong>Sprint #${s.sprint_number}:</strong> ${escapeHtml(s.goal)}
                  ${s.events.map((ev) => `<div class="muted" style="margin-top:4px;"><span class="badge badge-blue">${SCRUM_EVENT_LABELS[ev.event_type] || ev.event_type}</span> (${ev.event_date}) ${escapeHtml(ev.summary)}</div>`).join('')}
                </div>`
              )
              .join('')}`
            : '<div class="muted">Cree el primer Sprint para gestionar los 5 eventos de Agile Academy.</div>'
        }
      </div>
    </div>

    <!-- ESCUDO FORMAL DE CONTROL DE CAMBIOS -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">4. 🛡️ Escudo Formal de Control de Cambios (Impacto Automático vía RTM)</h3>
          <p class="card-sub">Toda nueva petición exige análisis de impacto en diseños, tareas, pruebas, plazo y costes + aprobación (ampliar plazo o intercambiar alcance)</p>
        </div>
      </div>

      <form id="cr-form" class="mb-12" style="background:var(--surface-alt);padding:12px;border-radius:8px;border:1px solid var(--border);">
        <div class="form-grid">
          <div class="form-group"><label>Título de la Solicitud de Cambio *</label><input type="text" name="title" placeholder="Ej. Añadir exportación en formato Excel además de CSV" required /></div>
          <div class="form-group">
            <label>Requisito afectado en la RTM</label>
            <select name="affected_requirement_id">
              <option value="">(Nuevo alcance sin requisito previo)</option>
              ${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Descripción del cambio *</label><textarea name="description" required></textarea></div>
          <div class="form-group"><label>Justificación de negocio *</label><textarea name="justification" required></textarea></div>
        </div>
        <button type="submit" class="btn btn-warning btn-sm">Registrar Solicitud de Cambio (Consulta RTM)</button>
      </form>

      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Código y Cambio</th><th>Impacto RTM Detectado</th><th>Impacto Técnico</th><th>Estado</th><th>Acciones</th></tr>
          </thead>
          <tbody>
            ${
              exec.change_requests.length
                ? exec.change_requests
                    .map(
                      (cr) => `
                  <tr>
                    <td>
                      <strong>${cr.cr_code}</strong> · ${escapeHtml(cr.title)}
                      <div class="muted">Solicitado por: ${escapeHtml(cr.requested_by)}</div>
                      <div class="muted">${escapeHtml(cr.description)}</div>
                    </td>
                    <td class="muted">
                      Diseños SDD: <strong>${cr.impacted_design_ids.length}</strong><br/>
                      Tareas WBS: <strong>${cr.impacted_task_ids.length}</strong><br/>
                      Guiones UAT: <strong>${cr.impacted_uat_ids.length}</strong>
                    </td>
                    <td>
                      ${
                        cr.impact_hours > 0 || cr.technical_analysis_notes
                          ? `<strong>+${cr.impact_hours}h</strong> ($${cr.impact_cost}) · <strong>+${cr.impact_days_delay} días</strong><div class="muted">${escapeHtml(cr.technical_analysis_notes)}</div>`
                          : '<span class="muted">Pendiente análisis técnico</span>'
                      }
                    </td>
                    <td><span class="badge ${cr.status.startsWith('APPROVED') ? 'badge-green' : cr.status === 'REJECTED' ? 'badge-red' : 'badge-amber'}">${cr.status}</span></td>
                    <td>
                      ${
                        cr.status === 'SUBMITTED' && role === 'INTERNAL_DEVELOPER'
                          ? `<button class="btn btn-primary btn-sm btn-analyze-cr" data-crid="${cr.id}">Analizar Impacto</button>`
                          : ''
                      }
                      ${
                        cr.status === 'PENDING_APPROVAL' && ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(role)
                          ? `<button class="btn btn-success btn-sm btn-decide-cr" data-crid="${cr.id}">Aprobar / Intercambiar / Rechazar</button>`
                          : ''
                      }
                      ${
                        cr.status.startsWith('APPROVED') && role === 'INTERNAL_DEVELOPER'
                          ? `<button class="btn btn-ghost btn-sm btn-cr-add-task" data-crid="${cr.id}" data-crcode="${cr.cr_code}">+ Crear Tarea Autorizada</button>`
                          : ''
                      }
                    </td>
                  </tr>`
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted">Sin solicitudes de cambio registradas.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Eventos Kanban
  container.querySelectorAll('.task-status-sel').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/tasks/${sel.dataset.tid}/status`, {
          method: 'PATCH',
          body: { kanban_status: sel.value },
        });
        showToast('Estado de tarea actualizado', 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Confirmar pruebas internas
  container.querySelector('#btn-toggle-internal-tests')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${overview.id}/execution/internal-tests`, {
        method: 'PUT',
        body: { internal_tests_passed: !exec.internal_tests_passed },
      });
      showToast('Estado de pruebas técnicas internas actualizado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Timesheets
  container.querySelector('#ts-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/execution/timesheets`, {
        method: 'POST',
        body: {
          task_id: Number(fd.get('task_id')),
          work_date: fd.get('work_date'),
          hours: Number(fd.get('hours')),
          notes: fd.get('notes'),
        },
      });
      showToast(
        res.alerts_triggered?.length ? `Horas imputadas. ⚠️ ${res.alerts_triggered[0]}` : 'Horas imputadas en timesheet',
        res.alerts_triggered?.length ? 'error' : 'success'
      );
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Nuevo Sprint
  container.querySelector('#btn-new-sprint')?.addEventListener('click', async () => {
    const goal = prompt('Objetivo del nuevo Sprint:', 'Entregar incremento validable del módulo principal');
    if (!goal) return;
    const end = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    try {
      await apiFetch(`/api/projects/${overview.id}/execution/sprints`, {
        method: 'POST',
        body: { goal, start_date: today, end_date: end },
      });
      showToast('Sprint creado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Evento Scrum
  container.querySelector('#scrum-ev-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/execution/sprints/${fd.get('sprint_id')}/events`, {
        method: 'POST',
        body: {
          event_type: fd.get('event_type'),
          event_date: fd.get('event_date'),
          summary: fd.get('summary'),
          attendees: String(fd.get('attendees') || '').split(',').map((x) => x.trim()).filter(Boolean),
        },
      });
      showToast('Evento Scrum registrado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Crear Change Request
  container.querySelector('#cr-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const reqId = fd.get('affected_requirement_id');
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/execution/change-requests`, {
        method: 'POST',
        body: {
          title: fd.get('title'),
          description: fd.get('description'),
          justification: fd.get('justification'),
          affected_requirement_ids: reqId ? [Number(reqId)] : [],
        },
      });
      showToast(`Solicitud ${res.cr_code} creada. Impacto RTM: ${res.rtm_impact.task_ids.length} tarea(s), ${res.rtm_impact.design_ids.length} diseño(s).`, 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Analizar CR (Desarrollador)
  container.querySelectorAll('.btn-analyze-cr').forEach((btn) => {
    btn.addEventListener('click', () => {
      const crId = btn.dataset.crid;
      openModal(
        'Análisis de Impacto Técnico (Escudo de Control de Cambios)',
        `<form id="modal-cr-analyze">
          <div class="form-grid">
            <div class="form-group"><label>Horas adicionales estimadas *</label><input type="number" step="0.5" min="0" name="impact_hours" value="6" required /></div>
            <div class="form-group"><label>Días adicionales en fecha entrega *</label><input type="number" min="0" name="impact_days_delay" value="3" required /></div>
            <div class="form-group full"><label>Análisis técnico y pruebas afectadas *</label><textarea name="technical_analysis_notes" required>Requiere ajustar modelo, endpoint y reejecutar pruebas UAT vinculadas en RTM.</textarea></div>
          </div>
          <button class="btn btn-primary" type="submit">Enviar a Aprobación Formal</button>
        </form>`
      );
      document.getElementById('modal-cr-analyze').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${overview.id}/execution/change-requests/${crId}/analyze`, {
            method: 'POST',
            body: {
              impact_hours: Number(fd.get('impact_hours')),
              impact_days_delay: Number(fd.get('impact_days_delay')),
              technical_analysis_notes: fd.get('technical_analysis_notes'),
            },
          });
          closeModal();
          showToast('Análisis de impacto enviado a aprobación formal', 'success');
          reloadAll();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  // Decidir CR (Depto / PMO)
  container.querySelectorAll('.btn-decide-cr').forEach((btn) => {
    btn.addEventListener('click', () => {
      const crId = btn.dataset.crid;
      openModal(
        'Resolución Formal de Solicitud de Cambio',
        `<form id="modal-cr-decide">
          <div class="form-group">
            <label>Decisión *</label>
            <select name="decision" id="cr-dec-sel">
              <option value="APPROVED_EXTEND">Aprobar ampliando plazo y línea base de horas</option>
              <option value="APPROVED_SWAP">Aprobar intercambiando por otro requisito de menor prioridad</option>
              <option value="REJECTED">Rechazar cambio (mantener alcance original)</option>
            </select>
          </div>
          <div class="form-group" id="swap-req-wrap" style="display:none;">
            <label>Requisito a diferir (Won't Have) para mantener plazo *</label>
            <select name="swapped_out_requirement_id">
              ${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)} (${r.moscow_priority})</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Notas de aprobación *</label><textarea name="decision_notes" required>Aprobado formalmente aceptando el impacto documentado.</textarea></div>
          <button class="btn btn-success" type="submit">Emitir Resolución</button>
        </form>`
      );
      const sel = document.getElementById('cr-dec-sel');
      sel.addEventListener('change', () => {
        document.getElementById('swap-req-wrap').style.display = sel.value === 'APPROVED_SWAP' ? 'block' : 'none';
      });
      document.getElementById('modal-cr-decide').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${overview.id}/execution/change-requests/${crId}/decide`, {
            method: 'POST',
            body: {
              decision: fd.get('decision'),
              swapped_out_requirement_id: fd.get('decision') === 'APPROVED_SWAP' ? Number(fd.get('swapped_out_requirement_id')) : null,
              decision_notes: fd.get('decision_notes'),
            },
          });
          closeModal();
          showToast('Resolución de cambio registrada', 'success');
          reloadAll();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  // Crear tarea autorizada por CR aprobada
  container.querySelectorAll('.btn-cr-add-task').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const title = prompt(`Título de la tarea autorizada por ${btn.dataset.crcode}:`, `[${btn.dataset.crcode}] Implementar cambio aprobado`);
      if (!title) return;
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/tasks`, {
          method: 'POST',
          body: {
            title,
            sdlc_phase: 'CODING',
            start_date: today,
            end_date: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
            estimated_hours: 4,
            change_request_id: Number(btn.dataset.crid),
          },
        });
        showToast('Tarea autorizada añadida al tablero', 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
