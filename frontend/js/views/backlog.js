// Vista Backlog y Sprints Scrum estilo Jira Software (con los 5 eventos de Agile Academy)

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, getInitials, openGlobalCreateModal, openModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const SCRUM_EVENTS = {
  SPRINT_PLANNING: '1. Planificación del Sprint',
  DAILY_LOG: '2. Registro Diario (Daily)',
  INCREMENT_DEV: '3. Desarrollo del Incremento',
  SPRINT_REVIEW: '4. Revisión con Departamento',
  RETROSPECTIVE: '5. Retrospectiva',
};

export async function renderBacklogView(root, overview, actionsEl, reload) {
  const exec = await apiFetch(`/api/projects/${overview.id}/execution`);
  const isDev = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const today = new Date().toISOString().slice(0, 10);

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="bl-new-sprint" ${!isDev ? 'disabled' : ''}>+ Crear Sprint</button>
    <button class="btn btn-primary btn-sm" id="bl-new-task">+ Crear Incidencia</button>
  `;
  actionsEl.querySelector('#bl-new-task').addEventListener('click', () => openGlobalCreateModal('task'));
  actionsEl.querySelector('#bl-new-sprint')?.addEventListener('click', () => {
    const endDef = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    openModal(
      'Crear Nuevo Sprint Scrum',
      `<form id="bl-sprint-form">
        <div class="form-group"><label>Objetivo del Sprint *</label><input type="text" name="goal" required placeholder="Ej. Entregar módulo de reportes y pruebas de integración" /></div>
        <div class="form-grid">
          <div class="form-group"><label>Fecha inicio *</label><input type="date" name="start_date" value="${today}" required /></div>
          <div class="form-group"><label>Fecha fin *</label><input type="date" name="end_date" value="${endDef}" required /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Iniciar Sprint</button>
      </form>`
    );
    document.getElementById('bl-sprint-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/sprints`, {
          method: 'POST',
          body: Object.fromEntries(fd.entries()),
        });
        closeModal();
        showToast('Sprint creado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  const activeSprint = exec.sprints.find((s) => s.status === 'ACTIVE') || exec.sprints[exec.sprints.length - 1] || null;

  const renderTaskRow = (t, showSprintPull = false) => `
    <div class="backlog-row bl-open-task" data-tid="${t.id}">
      <span class="issue-key">${overview.project_code}-T${t.id}</span>
      <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;">
        ${t.is_critical_bugfix ? '🐞 ' : t.change_request_id ? '🛡️ ' : '✅ '}${escapeHtml(t.title)}
        ${t.blocks_downstream_count > 0 ? `<span class="badge badge-amber" style="margin-left:4px;">⛓️ Bloquea ${t.blocks_downstream_count}</span>` : ''}
        ${t.rtm_requirements.map((rc) => `<span class="badge badge-purple" style="margin-left:4px;">${rc}</span>`).join('')}
      </div>
      <span class="badge badge-gray">${t.sdlc_phase}</span>
      <div class="flex" onclick="event.stopPropagation();">
        <span class="badge ${t.kanban_status === 'DONE' ? 'badge-green' : t.kanban_status === 'BLOCKED' ? 'badge-red' : 'badge-blue'}">${t.kanban_status}</span>
        ${
          showSprintPull && activeSprint && isDev
            ? `<button class="btn btn-outline btn-sm btn-pull-sprint" data-tid="${t.id}" data-sid="${activeSprint.id}" title="Asignar al Sprint activo">→ S${activeSprint.sprint_number}</button>`
            : ''
        }
      </div>
      <span class="story-pts" style="text-align:center;">${t.actual_hours}/${t.estimated_hours}h</span>
      <span class="avatar avatar-sm avatar-blue" title="${escapeHtml(t.assignee_name)}">${getInitials(t.assignee_name)}</span>
    </div>`;

  const unassignedTasks = exec.tasks.filter((t) => !t.sprint_id);

  root.innerHTML = `
    ${exec.sprints
      .map((s) => {
        const sTasks = exec.tasks.filter((t) => t.sprint_id === s.id);
        const totalH = sTasks.reduce((acc, t) => acc + t.estimated_hours, 0);
        const doneH = sTasks.filter((t) => t.kanban_status === 'DONE').reduce((acc, t) => acc + t.estimated_hours, 0);
        return `
          <div class="sprint-box">
            <div class="flex-between mb-12">
              <div>
                <strong>Sprint #${s.sprint_number}</strong> <span class="badge badge-green">${s.status}</span>
                <span class="muted" style="margin-left:8px;">${s.start_date} → ${s.end_date} · ${sTasks.length} incidencia(s) · <strong>${doneH}/${totalH}h</strong></span>
                <div class="muted" style="margin-top:2px;">🎯 Objetivo: ${escapeHtml(s.goal)}</div>
              </div>
              <button class="btn btn-outline btn-sm btn-add-scrum-ev" data-sid="${s.id}">+ Registrar Evento Scrum</button>
            </div>
            ${sTasks.length ? sTasks.map(renderTaskRow).join('') : '<div class="muted" style="padding:10px;">Sin incidencias asignadas a este sprint. Haz clic en una incidencia del backlog para asignarla.</div>'}

            <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border);">
              <div style="font-size:11.5px;font-weight:700;color:var(--text-sub);margin-bottom:6px;">EVENTOS SCRUM REGISTRADOS (AGILE ACADEMY · 5 EVENTOS)</div>
              ${
                s.events.length
                  ? s.events
                      .map(
                        (ev) => `<div style="font-size:12.5px;padding:4px 0;">
                          <span class="badge badge-blue">${SCRUM_EVENTS[ev.event_type] || ev.event_type}</span>
                          <strong>${ev.event_date}</strong> · ${escapeHtml(ev.summary)}
                        </div>`
                      )
                      .join('')
                  : '<div class="muted">Sin ceremonias registradas en este sprint.</div>'
              }
            </div>
          </div>`;
      })
      .join('')}

    <div class="sprint-box" style="background:#fff;">
      <div class="flex-between mb-12">
        <div><strong>Backlog del Producto (Sin asignar a Sprint)</strong> <span class="muted">(${unassignedTasks.length} incidencias)</span></div>
      </div>
      ${unassignedTasks.length ? unassignedTasks.map((t) => renderTaskRow(t, true)).join('') : '<div class="muted">Todas las tareas EDT están asignadas a un Sprint activo.</div>'}
    </div>
  `;

  root.querySelectorAll('.bl-open-task').forEach((row) => {
    row.addEventListener('click', () => openTaskDrawer(overview.id, Number(row.dataset.tid), reload));
  });

  root.querySelectorAll('.btn-pull-sprint').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/tasks/${btn.dataset.tid}`, {
          method: 'PATCH',
          body: { sprint_id: Number(btn.dataset.sid) },
        });
        showToast('Incidencia asignada al Sprint activo', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelectorAll('.btn-add-scrum-ev').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sid = btn.dataset.sid;
      openModal(
        'Registrar Evento Scrum (Agile Academy)',
        `<form id="scrum-ev-modal-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Evento *</label>
              <select name="event_type">
                ${Object.entries(SCRUM_EVENTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Fecha *</label><input type="date" name="event_date" value="${today}" required /></div>
            <div class="form-group full"><label>Asistentes (separados por coma)</label><input type="text" name="attendees" placeholder="Diego Ramírez, Laura Mendoza" /></div>
            <div class="form-group full"><label>Acuerdos / Avance / Retrospectiva *</label><textarea name="summary" required></textarea></div>
          </div>
          <button type="submit" class="btn btn-primary mt-8">Guardar Evento</button>
        </form>`
      );
      document.getElementById('scrum-ev-modal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${overview.id}/execution/sprints/${sid}/events`, {
            method: 'POST',
            body: {
              event_type: fd.get('event_type'),
              event_date: fd.get('event_date'),
              summary: fd.get('summary'),
              attendees: String(fd.get('attendees') || '').split(',').map((x) => x.trim()).filter(Boolean),
            },
          });
          closeModal();
          showToast('Evento Scrum registrado', 'success');
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });
}
