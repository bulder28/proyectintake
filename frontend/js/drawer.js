// Jira-style Slide-Over Issue Detail Drawer (editar tarea, estado, fechas, sprint, RTM y timesheets)

import { apiFetch } from './api.js';
import { escapeHtml, getInitials, showToast, state } from './app.js';

const STATUS_OPTS = [
  ['BACKLOG', 'BACKLOG', 'badge-gray'],
  ['READY', 'LISTO', 'badge-blue'],
  ['IN_PROGRESS', 'EN CURSO', 'badge-blue'],
  ['CODE_REVIEW', 'CODE REVIEW', 'badge-purple'],
  ['QA_INTERNAL', 'QA INTERNO', 'badge-amber'],
  ['DONE', 'HECHO', 'badge-green'],
  ['BLOCKED', 'BLOQUEADA', 'badge-red'],
];

export function closeDrawer() {
  document.getElementById('drawer-backdrop').classList.add('hidden');
  document.getElementById('issue-drawer').classList.add('hidden');
}

export async function openTaskDrawer(projectId, taskId, onUpdated) {
  const [overview, exec, plan, collab] = await Promise.all([
    apiFetch(`/api/projects/${projectId}/overview`),
    apiFetch(`/api/projects/${projectId}/execution`),
    apiFetch(`/api/projects/${projectId}/planning`),
    apiFetch(`/api/projects/${projectId}/tasks/${taskId}/collab`).catch(() => ({
      subtasks: [],
      checklist_progress_pct: 0,
      comments: [],
      attachments: [],
      mentionable_users: [],
    })),
  ]);

  const task = exec.tasks.find((t) => t.id === Number(taskId));
  if (!task) {
    showToast('Tarea no encontrada', 'error');
    return;
  }

  const isDev = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const taskLogs = exec.timesheets.filter((ts) => ts.task_id === task.id);
  const pct = task.estimated_hours > 0 ? Math.min(Math.round((task.actual_hours / task.estimated_hours) * 100), 100) : 0;
  const today = new Date().toISOString().slice(0, 10);

  document.getElementById('drawer-key').textContent = `${overview.project_code}-T${task.id}`;
  document.getElementById('drawer-type-badge').textContent = task.is_critical_bugfix
    ? '🐞 Bugfix Crítico'
    : task.change_request_id
    ? '🛡️ Solicitud Cambio'
    : '✅ Tarea EDT';

  const body = document.getElementById('drawer-content');
  body.innerHTML = `
    <form id="drawer-task-form">
      <div class="form-group">
        <label>Resumen / Título de la incidencia</label>
        <input type="text" name="title" value="${escapeHtml(task.title)}" ${!isDev ? 'disabled' : ''} required />
      </div>
      <div class="form-group">
        <label>Descripción técnica</label>
        <textarea name="description" ${!isDev ? 'disabled' : ''}>${escapeHtml(task.description || '')}</textarea>
      </div>

      <div class="card mb-12" style="background:var(--bg-subtle);padding:12px;">
        <div class="form-grid">
          <div class="form-group">
            <label>Estado</label>
            <select name="kanban_status" ${!isDev ? 'disabled' : ''}>
              ${STATUS_OPTS.map(([k, lbl]) => `<option value="${k}" ${task.kanban_status === k ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Fase SDLC</label>
            <select name="sdlc_phase" ${!isDev ? 'disabled' : ''}>
              ${['PLANNING', 'ANALYSIS', 'DESIGN', 'CODING', 'TESTING', 'DEPLOYMENT', 'MAINTENANCE']
                .map((ph) => `<option value="${ph}" ${task.sdlc_phase === ph ? 'selected' : ''}>${ph}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Fecha inicio</label>
            <input type="date" name="start_date" value="${task.start_date}" ${!isDev ? 'disabled' : ''} />
          </div>
          <div class="form-group">
            <label>Fecha vencimiento</label>
            <input type="date" name="end_date" value="${task.end_date}" ${!isDev ? 'disabled' : ''} />
          </div>
          <div class="form-group">
            <label>Estimación original (horas)</label>
            <input type="number" step="0.5" min="0.5" name="estimated_hours" value="${task.estimated_hours}" ${!isDev ? 'disabled' : ''} />
          </div>
          <div class="form-group">
            <label>Sprint asignado</label>
            <select name="sprint_id" ${!isDev ? 'disabled' : ''}>
              <option value="">(Backlog sin Sprint)</option>
              ${exec.sprints.map((s) => `<option value="${s.id}" ${task.sprint_id === s.id ? 'selected' : ''}>Sprint #${s.sprint_number}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="flex-between mt-8">
          <div class="flex">
            <span class="avatar avatar-sm avatar-blue">${getInitials(task.assignee_name)}</span>
            <span class="muted">Responsable: <strong>${escapeHtml(task.assignee_name)}</strong></span>
          </div>
          ${
            isDev
              ? `<div class="flex" style="gap:6px;">
                   <button type="button" class="btn btn-outline btn-sm" id="btn-drawer-delete-task" style="color:#E30613;border-color:#E30613;">🗑️ Eliminar</button>
                   <button type="submit" class="btn btn-primary btn-sm">Guardar Cambios</button>
                 </div>`
              : '<span class="muted">Modo lectura (cambia a Desarrollador o PMO para editar)</span>'
          }
        </div>
      </div>
    </form>

    <!-- Trazabilidad RTM y Sincronización Bidireccional Jira / Trello -->
    <div class="card mb-12" style="padding:12px;">
      <div style="font-size:12px;font-weight:700;color:var(--text-sub);margin-bottom:6px;">TRAZABILIDAD RTM Y SINCRONIZACIÓN EXTERNA</div>
      <div class="flex mb-12">
        ${
          task.rtm_requirements.length
            ? task.rtm_requirements.map((rc) => `<span class="badge badge-purple">🔗 ${escapeHtml(rc)}</span>`).join('')
            : '<span class="muted">Sin requisitos RTM enlazados</span>'
        }
        ${task.change_request_id ? `<span class="badge badge-amber">🛡️ Autorizada vía CR #${task.change_request_id}</span>` : ''}
      </div>
      <div class="flex-between" style="border-top:1px solid var(--border);padding-top:10px;">
        <div class="flex">
          ${task.external_jira_key ? `<span class="badge badge-blue">Jira: ${escapeHtml(task.external_jira_key)}</span>` : '<span class="muted">Jira: sin vincular</span>'}
          ${task.external_trello_card_id ? `<span class="badge badge-purple">Trello: ${escapeHtml(task.external_trello_card_id.slice(0, 10))}…</span>` : '<span class="muted">Trello: sin vincular</span>'}
        </div>
        ${
          ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role)
            ? `<div class="flex">
                <button type="button" class="btn btn-outline btn-sm" id="btn-sync-jira">↻ Jira v3</button>
                <button type="button" class="btn btn-outline btn-sm" id="btn-sync-trello">↻ Trello v1</button>
              </div>`
            : ''
        }
      </div>
    </div>

    <!-- Seguimiento de Tiempo (Time Tracking estilo Jira) -->
    <div class="card mb-12" style="padding:12px;">
      <div class="flex-between mb-12">
        <strong style="font-size:12.5px;">⏱️ Seguimiento de Tiempo</strong>
        <span class="muted"><strong>${task.actual_hours}h</strong> registradas de <strong>${task.estimated_hours}h</strong> (${pct}%)</span>
      </div>
      <div class="progress-track mb-12">
        <div class="progress-fill ${task.actual_hours > task.estimated_hours ? 'danger' : 'ok'}" style="width:${pct}%"></div>
      </div>
      ${
        isDev
          ? `<form id="drawer-ts-form" class="flex" style="margin-bottom:10px;">
              <input type="date" name="work_date" value="${today}" style="width:130px;" required />
              <input type="number" step="0.5" min="0.5" max="24" name="hours" value="2" style="width:72px;" required />
              <input type="text" name="notes" placeholder="¿Qué avanzaste?" style="flex:1;" />
              <button type="submit" class="btn btn-ghost btn-sm">+ Registrar</button>
            </form>`
          : ''
      }
      <div>
        ${
          taskLogs.length
            ? taskLogs
                .map(
                  (l) => `<div class="flex-between" style="padding:4px 0;border-top:1px solid var(--border);font-size:12px;">
                    <span>${l.work_date} · ${escapeHtml(l.notes || 'Trabajo registrado')}</span>
                    <strong>${l.hours}h</strong>
                  </div>`
                )
                .join('')
            : '<div class="muted">Sin registros de tiempo en esta tarea.</div>'
        }
      </div>
    </div>

    <!-- BLOQUE 5A · SUBTAREAS / CHECKLIST -->
    <div class="card mb-12" style="padding:12px;">
      <div class="flex-between mb-8">
        <strong style="font-size:12.5px;">☑️ Subtareas / Checklist (${collab.subtasks.length})</strong>
        <span class="badge badge-blue">${collab.checklist_progress_pct}% completado</span>
      </div>
      <div class="progress-track mb-10" style="height:6px;"><div class="progress-fill ok" style="width:${collab.checklist_progress_pct}%"></div></div>
      <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px;">
        ${
          collab.subtasks.length
            ? collab.subtasks
                .map(
                  (s) => `<div class="flex-between" style="font-size:12.5px;padding:4px 6px;border-radius:3px;background:var(--bg-subtle);">
                    <label class="check-row" style="margin:0;flex:1;${s.is_done ? 'text-decoration:line-through;opacity:0.65;' : ''}">
                      <input type="checkbox" class="chk-subtask" data-sid="${s.id}" ${s.is_done ? 'checked' : ''} /> ${escapeHtml(s.title)}
                    </label>
                    <button type="button" class="btn btn-ghost btn-sm btn-del-subtask" data-sid="${s.id}">✕</button>
                  </div>`
                )
                .join('')
            : '<div class="muted" style="font-size:12px;">Sin subtareas todavía. Divide esta tarea en pasos pequeños.</div>'
        }
      </div>
      <form id="drawer-subtask-form" class="flex" style="gap:6px;">
        <input type="text" name="title" placeholder="+ Añadir paso o subtarea..." style="flex:1;" required />
        <button type="submit" class="btn btn-outline btn-sm">Añadir</button>
      </form>
    </div>

    <!-- BLOQUE 5B · ADJUNTOS, PLANOS CAD Y EVIDENCIAS -->
    <div class="card mb-12" style="padding:12px;">
      <div class="flex-between mb-8">
        <strong style="font-size:12.5px;">📎 Adjuntos, Planos y Evidencias (${collab.attachments.length})</strong>
      </div>
      <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px;">
        ${
          collab.attachments.length
            ? collab.attachments
                .map(
                  (a) => `<div class="flex-between" style="font-size:12px;padding:5px 7px;border:1px solid var(--border);border-radius:3px;">
                    <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                      <span class="badge badge-blue">${escapeHtml(a.category)}</span>
                      <a href="${escapeHtml(a.url_or_path)}" target="_blank" rel="noopener" style="margin-left:5px;font-weight:600;color:var(--blue-text);">${escapeHtml(a.file_name)}</a>
                    </div>
                    <button type="button" class="btn btn-ghost btn-sm btn-del-att" data-aid="${a.id}">🗑️</button>
                  </div>`
                )
                .join('')
            : '<div class="muted" style="font-size:12px;">Sin adjuntos ni enlaces técnicos.</div>'
        }
      </div>
      <form id="drawer-att-form" class="form-grid" style="gap:6px;">
        <input type="text" name="file_name" placeholder="Nombre (ej. Plano_RevB.pdf)" required />
        <select name="category">
          <option value="EVIDENCIA">Evidencia</option>
          <option value="PLANO_CAD">Plano CAD</option>
          <option value="MANUAL">Manual</option>
          <option value="ACTA">Acta</option>
        </select>
        <input type="text" name="url_or_path" placeholder="Enlace o ruta de red (https://... o \\\\servidor\\...)" style="grid-column:1/-1;" required />
        <button type="submit" class="btn btn-outline btn-sm" style="grid-column:1/-1;">+ Adjuntar Referencia</button>
      </form>
    </div>

    <!-- BLOQUE 5C · COMENTARIOS CON @MENCIONES -->
    <div class="card mb-12" style="padding:12px;">
      <strong style="font-size:12.5px;display:block;margin-bottom:6px;">💬 Comentarios y @menciones (${collab.comments.length})</strong>
      <div class="flex mb-8" style="flex-wrap:wrap;gap:4px;">
        ${collab.mentionable_users
          .slice(0, 6)
          .map((u) => `<button type="button" class="help-term-pill btn-insert-mention" data-h="@${escapeHtml(u.handle)}">@${escapeHtml(u.handle)}</button>`)
          .join('')}
      </div>
      <form id="drawer-comment-form" class="mb-10">
        <textarea name="body" id="drawer-comment-input" rows="2" placeholder="Escribe una nota o menciona con @usuario..." required></textarea>
        <button type="submit" class="btn btn-primary btn-sm mt-6">Publicar Comentario</button>
      </form>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${
          collab.comments.length
            ? collab.comments
                .map((c) => {
                  const formatted = escapeHtml(c.body).replace(/@([a-zA-Z0-9._-]+)/g, '<span class="badge badge-red">@$1</span>');
                  return `<div style="padding:8px 10px;border:1px solid var(--border);border-radius:4px;background:var(--bg-subtle);font-size:12.5px;">
                    <div class="flex-between mb-4"><strong>${escapeHtml(c.author_name)}</strong><span class="muted" style="font-size:11px;">${new Date(c.created_at).toLocaleString()}</span></div>
                    <div>${formatted}</div>
                  </div>`;
                })
                .join('')
            : '<div class="muted" style="font-size:12px;">Sin comentarios en esta incidencia.</div>'
        }
      </div>
    </div>
  `;

  document.getElementById('drawer-backdrop').classList.remove('hidden');
  document.getElementById('issue-drawer').classList.remove('hidden');

  body.querySelector('#btn-drawer-delete-task')?.addEventListener('click', async () => {
    if (!confirm(`¿Eliminar permanentemente la tarea ${overview.project_code}-T${task.id} ("${task.title}")?`)) return;
    try {
      await apiFetch(`/api/projects/${projectId}/execution/tasks/${task.id}`, { method: 'DELETE' });
      closeDrawer();
      showToast(`Tarea ${overview.project_code}-T${task.id} eliminada`, 'success');
      if (onUpdated) onUpdated();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  body.querySelector('#drawer-task-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const sp = fd.get('sprint_id');
    try {
      await apiFetch(`/api/projects/${projectId}/execution/tasks/${task.id}`, {
        method: 'PATCH',
        body: {
          title: fd.get('title'),
          description: fd.get('description'),
          kanban_status: fd.get('kanban_status'),
          sdlc_phase: fd.get('sdlc_phase'),
          start_date: fd.get('start_date'),
          end_date: fd.get('end_date'),
          estimated_hours: Number(fd.get('estimated_hours')),
          sprint_id: sp ? Number(sp) : null,
        },
      });
      showToast(`${overview.project_code}-T${task.id} actualizada (capacidad verificada)`, 'success');
      if (onUpdated) await onUpdated();
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  body.querySelector('#btn-sync-jira')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch(`/api/integrations/tasks/${task.id}/sync/jira`, { method: 'POST' });
      showToast(`Jira (${res.sync_status}): ${res.external_jira_key} — ${res.detail}`, 'success');
      if (onUpdated) await onUpdated();
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  body.querySelector('#btn-sync-trello')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch(`/api/integrations/tasks/${task.id}/sync/trello`, { method: 'POST' });
      showToast(`Trello (${res.sync_status}): lista ${res.target_list_id} — ${res.detail}`, 'success');
      if (onUpdated) await onUpdated();
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  body.querySelector('#drawer-ts-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch(`/api/projects/${projectId}/execution/timesheets`, {
        method: 'POST',
        body: {
          task_id: task.id,
          work_date: fd.get('work_date'),
          hours: Number(fd.get('hours')),
          notes: fd.get('notes'),
        },
      });
      showToast(
        res.alerts_triggered?.length ? `Tiempo registrado. ⚠️ ${res.alerts_triggered[0]}` : 'Horas registradas en la incidencia',
        res.alerts_triggered?.length ? 'error' : 'success'
      );
      if (onUpdated) await onUpdated();
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Eventos Bloque 5: Subtareas, Adjuntos y Comentarios con @menciones
  body.querySelector('#drawer-subtask-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${projectId}/tasks/${task.id}/subtasks`, {
        method: 'POST',
        body: { title: String(fd.get('title') || '') },
      });
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  body.querySelectorAll('.chk-subtask').forEach((chk) => {
    chk.addEventListener('change', async () => {
      try {
        await apiFetch(`/api/projects/${projectId}/tasks/${task.id}/subtasks/${chk.dataset.sid}`, {
          method: 'PATCH',
          body: { is_done: chk.checked },
        });
        await openTaskDrawer(projectId, taskId, onUpdated);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  body.querySelectorAll('.btn-del-subtask').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${projectId}/tasks/${task.id}/subtasks/${b.dataset.sid}`, { method: 'DELETE' });
        await openTaskDrawer(projectId, taskId, onUpdated);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  body.querySelector('#drawer-att-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${projectId}/tasks/${task.id}/attachments`, {
        method: 'POST',
        body: {
          file_name: String(fd.get('file_name') || ''),
          url_or_path: String(fd.get('url_or_path') || ''),
          category: String(fd.get('category') || 'EVIDENCIA'),
        },
      });
      showToast('Adjunto añadido a la tarea', 'success');
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  body.querySelectorAll('.btn-del-att').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${projectId}/tasks/${task.id}/attachments/${b.dataset.aid}`, { method: 'DELETE' });
        await openTaskDrawer(projectId, taskId, onUpdated);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  body.querySelectorAll('.btn-insert-mention').forEach((b) => {
    b.addEventListener('click', () => {
      const ta = body.querySelector('#drawer-comment-input');
      if (ta) {
        ta.value = `${ta.value}${ta.value && !ta.value.endsWith(' ') ? ' ' : ''}${b.dataset.h} `;
        ta.focus();
      }
    });
  });

  body.querySelector('#drawer-comment-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch(`/api/projects/${projectId}/tasks/${task.id}/comments`, {
        method: 'POST',
        body: { body: String(fd.get('body') || '') },
      });
      showToast(res.mentions?.length ? `Comentario publicado y notificado a @${res.mentions.join(', @')}` : 'Comentario publicado', 'success');
      await openTaskDrawer(projectId, taskId, onUpdated);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
