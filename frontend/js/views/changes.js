// Módulo 4 · Escudo Formal de Control de Cambios (Impacto Automático RTM + Aprobación Extender/Intercambiar)

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, openModal, showToast, state } from '../app.js';

export async function renderChangesView(root, overview, actionsEl, reload) {
  const [exec, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/execution`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);
  const role = state.currentUser?.role;
  const today = new Date().toISOString().slice(0, 10);

  actionsEl.innerHTML = `<button class="btn btn-warning btn-sm" id="cr-btn-new">+ Nueva Solicitud de Cambio</button>`;

  root.innerHTML = `
    <div class="banner ${exec.plan_baseline_locked ? 'banner-info' : 'banner-warning'}">
      <strong>🛡️ Escudo de Alcance (${exec.plan_baseline_locked ? 'BLOQUEO ESTRICTO ACTIVO' : 'EN PLANIFICACIÓN'}):</strong>
      Ninguna tarea o requisito fuera de la línea base aprobada puede inyectarse al tablero sin pasar por este flujo:
      <strong>1) Solicitud → 2) Consulta automática RTM + Análisis Técnico (Horas/Coste/Días) → 3) Resolución Formal (Ampliar Plazo o Intercambiar Requisito).</strong>
    </div>

    <div class="card" style="padding:0;overflow:hidden;">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Clave</th>
              <th>Solicitud de Cambio y Justificación</th>
              <th>Grafo de Impacto RTM</th>
              <th>Impacto Técnico</th>
              <th>Estado</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            ${
              exec.change_requests.length
                ? exec.change_requests
                    .map(
                      (cr) => `
                  <tr>
                    <td><strong class="issue-key">${cr.cr_code}</strong></td>
                    <td>
                      <strong>${escapeHtml(cr.title)}</strong>
                      <div class="muted">Por: ${escapeHtml(cr.requested_by)} · ${escapeHtml(cr.description)}</div>
                      <div class="muted"><em>Justificación: ${escapeHtml(cr.justification)}</em></div>
                    </td>
                    <td>
                      <span class="badge badge-purple">SDD: ${cr.impacted_design_ids.length}</span>
                      <span class="badge badge-blue">Tareas: ${cr.impacted_task_ids.length}</span>
                      <span class="badge badge-amber">UAT: ${cr.impacted_uat_ids.length}</span>
                    </td>
                    <td>
                      ${
                        cr.impact_hours > 0 || cr.technical_analysis_notes
                          ? `<strong>+${cr.impact_hours}h</strong> ($${cr.impact_cost}) · <strong>+${cr.impact_days_delay}d</strong><div class="muted">${escapeHtml(cr.technical_analysis_notes)}</div>`
                          : '<span class="muted">Pendiente análisis técnico</span>'
                      }
                    </td>
                    <td><span class="badge ${cr.status.startsWith('APPROVED') ? 'badge-green' : cr.status === 'REJECTED' ? 'badge-red' : 'badge-amber'}">${cr.status}</span></td>
                    <td>
                      ${cr.status === 'SUBMITTED' && ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role) ? `<button class="btn btn-primary btn-sm btn-cr-analyze" data-id="${cr.id}">Analizar Impacto</button>` : ''}
                      ${cr.status === 'PENDING_APPROVAL' && ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(role) ? `<button class="btn btn-success btn-sm btn-cr-decide" data-id="${cr.id}">Decidir</button>` : ''}
                      ${cr.status.startsWith('APPROVED') && ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role) ? `<button class="btn btn-outline btn-sm btn-cr-task" data-id="${cr.id}" data-code="${cr.cr_code}">+ Crear Tarea</button>` : ''}
                    </td>
                  </tr>`
                    )
                    .join('')
                : '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px;">No hay solicitudes de cambio registradas en este proyecto.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  actionsEl.querySelector('#cr-btn-new').addEventListener('click', () => {
    openModal(
      'Nueva Solicitud de Cambio (Escudo de Alcance)',
      `<form id="m-cr-create">
        <div class="form-group"><label>Título del cambio solicitado *</label><input type="text" name="title" required /></div>
        <div class="form-group">
          <label>Requisito afectado en la Matriz RTM (calcula impacto automático)</label>
          <select name="affected_requirement_id">
            <option value="">(Nuevo alcance sin requisito previo)</option>
            ${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Descripción técnica / funcional del cambio *</label><textarea name="description" required></textarea></div>
        <div class="form-group"><label>Justificación de negocio *</label><textarea name="justification" required></textarea></div>
        <button type="submit" class="btn btn-warning mt-8">Registrar y Consultar RTM</button>
      </form>`
    );
    document.getElementById('m-cr-create').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rid = fd.get('affected_requirement_id');
      try {
        const res = await apiFetch(`/api/projects/${overview.id}/execution/change-requests`, {
          method: 'POST',
          body: {
            title: fd.get('title'),
            description: fd.get('description'),
            justification: fd.get('justification'),
            affected_requirement_ids: rid ? [Number(rid)] : [],
          },
        });
        closeModal();
        showToast(`${res.cr_code} creada · Impacto RTM: ${res.rtm_impact.task_ids.length} tarea(s), ${res.rtm_impact.design_ids.length} diseño(s)`, 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelectorAll('.btn-cr-analyze').forEach((btn) => {
    btn.addEventListener('click', () => {
      openModal(
        'Análisis Técnico de Impacto (Desarrollador Interno)',
        `<form id="m-cr-an">
          <div class="form-grid">
            <div class="form-group"><label>Horas adicionales *</label><input type="number" step="0.5" min="0" name="impact_hours" value="6" required /></div>
            <div class="form-group"><label>Días de ampliación de plazo *</label><input type="number" min="0" name="impact_days_delay" value="3" required /></div>
            <div class="form-group full"><label>Notas de impacto en SDD, código y pruebas *</label><textarea name="technical_analysis_notes" required></textarea></div>
          </div>
          <button type="submit" class="btn btn-primary mt-8">Enviar a Aprobación Formal</button>
        </form>`
      );
      document.getElementById('m-cr-an').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${overview.id}/execution/change-requests/${btn.dataset.id}/analyze`, {
            method: 'POST',
            body: {
              impact_hours: Number(fd.get('impact_hours')),
              impact_days_delay: Number(fd.get('impact_days_delay')),
              technical_analysis_notes: fd.get('technical_analysis_notes'),
            },
          });
          closeModal();
          showToast('Análisis de impacto registrado', 'success');
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-cr-decide').forEach((btn) => {
    btn.addEventListener('click', async () => {
      let swapData = { candidates: [] };
      try {
        swapData = await apiFetch(`/api/projects/${overview.id}/execution/change-requests/${btn.dataset.id}/swap-candidates`);
      } catch {
        /* fallback */
      }
      const cands = swapData.candidates || [];
      openModal(
        'Resolución Formal de Cambio (Criterios Exactos de Intercambio)',
        `<form id="m-cr-dec">
          <div class="form-group">
            <label>Resolución *</label>
            <select name="decision" id="m-cr-dec-sel">
              <option value="APPROVED_EXTEND">Aprobar ampliando plazo y línea base de horas</option>
              <option value="APPROVED_SWAP">Aprobar intercambiando por un requisito existente (criterios MoSCoW y horas)</option>
              <option value="REJECTED">Rechazar cambio</option>
            </select>
          </div>
          <div class="form-group hidden" id="m-cr-swap-box">
            <label>Candidatos recomendados a diferir (ordenados por menor prioridad y equilibrio de horas)</label>
            <select name="swapped_out_requirement_id" id="m-cr-swap-sel">
              ${
                cands.length
                  ? cands
                      .map(
                        (cd) =>
                          `<option value="${cd.requirement_id}" ${!cd.eligible ? 'disabled' : ''}>${cd.req_code} [${cd.moscow_priority}] — ${escapeHtml(cd.title)} (Libera ${cd.freed_hours}h vs ${cd.cr_impact_hours}h · ${cd.capacity_balanced ? '✓ Equilibrado' : `+${cd.net_hours_delta}h`}${cd.blocks_downstream ? ' · ⛓️ Bloquea tareas' : ''})</option>`
                      )
                      .join('')
                  : reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')
              }
            </select>
            <div class="muted mt-8" style="font-size:11.5px;">
              <strong>Reglas de intercambio:</strong> 1) No se puede diferir un requisito ya verificado/completado. 2) Diferir un requisito <code>MUST</code> exige aprobación de <strong>PMO / Dirección</strong>. 3) Las tareas pendientes del requisito diferido vuelven automáticamente al Backlog para liberar capacidad real.
            </div>
          </div>
          <div class="form-group"><label>Notas de conformidad *</label><textarea name="decision_notes" required>Aprobado aceptando el impacto calculado.</textarea></div>
          <button type="submit" class="btn btn-success mt-8">Confirmar Resolución</button>
        </form>`
      );
      const sel = document.getElementById('m-cr-dec-sel');
      sel.addEventListener('change', () => {
        document.getElementById('m-cr-swap-box').classList.toggle('hidden', sel.value !== 'APPROVED_SWAP');
      });
      document.getElementById('m-cr-dec').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${overview.id}/execution/change-requests/${btn.dataset.id}/decide`, {
            method: 'POST',
            body: {
              decision: fd.get('decision'),
              swapped_out_requirement_id: fd.get('decision') === 'APPROVED_SWAP' ? Number(fd.get('swapped_out_requirement_id')) : null,
              decision_notes: fd.get('decision_notes'),
            },
          });
          closeModal();
          showToast('Resolución emitida correctamente', 'success');
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-cr-task').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const title = prompt(`Título de tarea autorizada por ${btn.dataset.code}:`, `[${btn.dataset.code}] Cambio aprobado`);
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
            change_request_id: Number(btn.dataset.id),
          },
        });
        showToast('Tarea autorizada añadida al tablero', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
