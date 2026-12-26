// Vista Lista Operativa: Cabeceras Fijas, Filtros Visibles, Acciones en Lote (Bulk Actions) y Vistas Guardadas por Usuario

import { apiFetch } from '../api.js';
import { escapeHtml, getInitials, openGlobalCreateModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const ALL_STATUSES = ['BACKLOG', 'READY', 'IN_PROGRESS', 'CODE_REVIEW', 'QA_INTERNAL', 'DONE', 'BLOCKED'];
const ALL_PHASES = ['PLANNING', 'ANALYSIS', 'DESIGN', 'CODING', 'TESTING', 'DEPLOYMENT', 'MAINTENANCE'];

let listFilter = '';
let listStatus = 'ALL';
let listPhase = 'ALL';
let selectedIds = new Set();

function _savedViewsKey() {
  return `pi_u${state.currentUser?.id || 0}_list_views`;
}

function getSavedViews() {
  try {
    return JSON.parse(localStorage.getItem(_savedViewsKey()) || '[]');
  } catch {
    return [];
  }
}

function saveView(name) {
  const views = getSavedViews().filter((v) => v.name !== name);
  views.push({ name, q: listFilter, status: listStatus, phase: listPhase });
  localStorage.setItem(_savedViewsKey(), JSON.stringify(views));
}

function deleteSavedView(name) {
  const views = getSavedViews().filter((v) => v.name !== name);
  localStorage.setItem(_savedViewsKey(), JSON.stringify(views));
}

export async function renderListView(root, overview, actionsEl, reload) {
  const exec = await apiFetch(`/api/projects/${overview.id}/execution`);
  const isDev = state.currentUser?.role === 'INTERNAL_DEVELOPER';
  const activeSprint = exec.sprints.find((s) => s.status === 'ACTIVE') || exec.sprints[0] || null;

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="list-save-view">💾 Guardar Vista Actual</button>
    <button class="btn btn-primary btn-sm" id="list-new-task">+ Crear Tarea</button>
  `;
  actionsEl.querySelector('#list-new-task').addEventListener('click', () => openGlobalCreateModal('task'));
  actionsEl.querySelector('#list-save-view').addEventListener('click', () => {
    const name = prompt('Nombre para esta vista guardada (ej. "QA Pendiente" o "Codificación en curso"):');
    if (!name || !name.trim()) return;
    saveView(name.trim());
    showToast(`Vista "${name.trim()}" guardada para tu perfil`, 'success');
    renderListView(root, overview, actionsEl, reload);
  });

  const tasks = exec.tasks.filter((t) => {
    if (listStatus !== 'ALL' && t.kanban_status !== listStatus) return false;
    if (listPhase !== 'ALL' && t.sdlc_phase !== listPhase) return false;
    if (listFilter && !t.title.toLowerCase().includes(listFilter.toLowerCase())) return false;
    return true;
  });

  // Limpiar selecciones que ya no estén visibles
  const visibleSet = new Set(tasks.map((t) => t.id));
  selectedIds = new Set([...selectedIds].filter((id) => visibleSet.has(id)));
  const savedViews = getSavedViews();

  root.innerHTML = `
    <!-- Vistas Guardadas por Usuario -->
    <div class="flex mb-12" aria-label="Vistas guardadas">
      <span class="muted" style="font-weight:700;">Vistas guardadas:</span>
      <button class="filter-pill ${listStatus === 'ALL' && listPhase === 'ALL' && !listFilter ? 'active' : ''}" id="preset-all">Todas (${exec.tasks.length})</button>
      <button class="filter-pill ${listStatus === 'IN_PROGRESS' ? 'active' : ''}" id="preset-inprog">⚡ En Curso</button>
      <button class="filter-pill ${listStatus === 'BLOCKED' ? 'active' : ''}" id="preset-blocked">⛔ Bloqueadas</button>
      ${savedViews
        .map(
          (v, idx) => `<span class="flex" style="gap:2px;">
            <button class="filter-pill btn-load-sv" data-idx="${idx}">★ ${escapeHtml(v.name)}</button>
            <button class="btn-icon btn-del-sv" data-name="${escapeHtml(v.name)}" aria-label="Eliminar vista ${escapeHtml(v.name)}" style="font-size:12px;">✕</button>
          </span>`
        )
        .join('')}
    </div>

    <!-- Filtros Visibles (Respuesta instantánea < 200ms INP) -->
    <div class="jira-toolbar">
      <div class="toolbar-left">
        <input type="text" id="list-search" class="filter-search" aria-label="Filtrar tareas por texto" placeholder="Buscar por resumen..." value="${escapeHtml(listFilter)}" />
        <select id="list-status-sel" aria-label="Filtrar por estado" style="width:auto;height:32px;padding:2px 8px;">
          <option value="ALL">Todos los estados</option>
          ${ALL_STATUSES.map((s) => `<option value="${s}" ${listStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
        </select>
        <select id="list-phase-sel" aria-label="Filtrar por fase SDLC" style="width:auto;height:32px;padding:2px 8px;">
          <option value="ALL">Todas las fases SDLC</option>
          ${ALL_PHASES.map((ph) => `<option value="${ph}" ${listPhase === ph ? 'selected' : ''}>${ph}</option>`).join('')}
        </select>
      </div>
      <div class="toolbar-right"><span class="muted">Mostrando <strong>${tasks.length}</strong> de ${exec.tasks.length} tareas</span></div>
    </div>

    <!-- Barra de Acciones en Lote (Bulk Actions) -->
    ${
      selectedIds.size > 0
        ? `<div class="bulk-bar" role="region" aria-label="Acciones en lote">
            <div><strong>✓ ${selectedIds.size} tarea(s) seleccionada(s)</strong></div>
            <div class="flex">
              <select id="bulk-status-sel" style="width:auto;height:30px;padding:2px 8px;" ${!isDev ? 'disabled' : ''}>
                <option value="">Cambiar estado en lote...</option>
                ${ALL_STATUSES.map((st) => `<option value="${st}">${st}</option>`).join('')}
              </select>
              <button class="btn btn-primary btn-sm" id="btn-bulk-apply-status" ${!isDev ? 'disabled' : ''}>Aplicar Estado</button>
              ${activeSprint ? `<button class="btn btn-outline btn-sm" id="btn-bulk-sprint" ${!isDev ? 'disabled' : ''}>→ Asignar a Sprint #${activeSprint.sprint_number}</button>` : ''}
              <button class="btn btn-ghost btn-sm" id="btn-bulk-clear">Limpiar selección</button>
            </div>
          </div>`
        : ''
    }

    <div class="card" style="padding:0;overflow:hidden;">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th style="width:36px;"><input type="checkbox" id="chk-select-all" aria-label="Seleccionar todas las filas" ${tasks.length && selectedIds.size === tasks.length ? 'checked' : ''} /></th>
              <th>Clave</th>
              <th>Resumen</th>
              <th>Estado</th>
              <th>Fase SDLC</th>
              <th>RTM</th>
              <th>Responsable</th>
              <th>Inicio → Fin</th>
              <th>Progreso Horas</th>
            </tr>
          </thead>
          <tbody>
            ${
              tasks.length
                ? tasks
                    .map((t) => {
                      const pct = t.estimated_hours > 0 ? Math.min(100, Math.round((t.actual_hours / t.estimated_hours) * 100)) : 0;
                      return `
                        <tr class="clickable-row list-row-open" data-tid="${t.id}">
                          <td onclick="event.stopPropagation();">
                            <input type="checkbox" class="row-chk" data-tid="${t.id}" aria-label="Seleccionar ${overview.project_code}-T${t.id}" ${selectedIds.has(t.id) ? 'checked' : ''} />
                          </td>
                          <td><span class="issue-key">${overview.project_code}-T${t.id}</span></td>
                          <td>
                            <strong>${escapeHtml(t.title)}</strong>
                            ${t.blocks_downstream_count > 0 ? `<span class="badge badge-amber" style="margin-left:4px;">⛓️ Bloquea ${t.blocks_downstream_count}</span>` : ''}
                          </td>
                          <td onclick="event.stopPropagation();">
                            <select class="inline-status-sel" data-tid="${t.id}" aria-label="Estado de ${overview.project_code}-T${t.id}" style="width:auto;padding:3px 6px;font-size:12px;" ${!isDev ? 'disabled' : ''}>
                              ${ALL_STATUSES.map((st) => `<option value="${st}" ${t.kanban_status === st ? 'selected' : ''}>${st}</option>`).join('')}
                            </select>
                          </td>
                          <td><span class="badge badge-gray">${t.sdlc_phase}</span></td>
                          <td>${t.rtm_requirements.map((rc) => `<span class="badge badge-purple">${rc}</span>`).join(' ') || '—'}</td>
                          <td><div class="flex"><span class="avatar avatar-sm avatar-blue">${getInitials(t.assignee_name)}</span><span>${escapeHtml(t.assignee_name.split('(')[0])}</span></div></td>
                          <td class="muted">${t.start_date} → ${t.end_date}</td>
                          <td style="min-width:130px;">
                            <div class="flex-between"><span class="muted">${t.actual_hours}/${t.estimated_hours}h</span><span class="muted">${pct}%</span></div>
                            <div class="progress-track"><div class="progress-fill ${t.actual_hours > t.estimated_hours ? 'danger' : 'ok'}" style="width:${pct}%"></div></div>
                          </td>
                        </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="9"><div class="empty-state"><div class="empty-state-icon">📑</div><h3 class="empty-state-title">Sin tareas con los filtros actuales</h3><p class="empty-state-desc">Ajusta los filtros o crea una nueva tarea EDT vinculada a tus requisitos RTM.</p><button class="btn btn-outline btn-sm" id="btn-reset-filters">Limpiar filtros</button></div></td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Vistas guardadas y presets
  root.querySelector('#preset-all').addEventListener('click', () => {
    listFilter = '';
    listStatus = 'ALL';
    listPhase = 'ALL';
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelector('#preset-inprog').addEventListener('click', () => {
    listStatus = 'IN_PROGRESS';
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelector('#preset-blocked').addEventListener('click', () => {
    listStatus = 'BLOCKED';
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelectorAll('.btn-load-sv').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = savedViews[Number(btn.dataset.idx)];
      if (!v) return;
      listFilter = v.q || '';
      listStatus = v.status || 'ALL';
      listPhase = v.phase || 'ALL';
      renderListView(root, overview, actionsEl, reload);
    });
  });
  root.querySelectorAll('.btn-del-sv').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteSavedView(btn.dataset.name);
      renderListView(root, overview, actionsEl, reload);
    });
  });
  root.querySelector('#btn-reset-filters')?.addEventListener('click', () => {
    listFilter = '';
    listStatus = 'ALL';
    listPhase = 'ALL';
    renderListView(root, overview, actionsEl, reload);
  });

  // Filtros
  root.querySelector('#list-search').addEventListener('input', (e) => {
    listFilter = e.target.value;
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelector('#list-status-sel').addEventListener('change', (e) => {
    listStatus = e.target.value;
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelector('#list-phase-sel').addEventListener('change', (e) => {
    listPhase = e.target.value;
    renderListView(root, overview, actionsEl, reload);
  });

  // Checkboxes & Bulk Actions
  root.querySelector('#chk-select-all')?.addEventListener('change', (e) => {
    if (e.target.checked) tasks.forEach((t) => selectedIds.add(t.id));
    else selectedIds.clear();
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelectorAll('.row-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      const id = Number(chk.dataset.tid);
      if (chk.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      renderListView(root, overview, actionsEl, reload);
    });
  });
  root.querySelector('#btn-bulk-clear')?.addEventListener('click', () => {
    selectedIds.clear();
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelector('#btn-bulk-apply-status')?.addEventListener('click', async () => {
    const targetSt = root.querySelector('#bulk-status-sel').value;
    if (!targetSt) return;
    let ok = 0;
    for (const id of selectedIds) {
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/tasks/${id}/status`, { method: 'PATCH', body: { kanban_status: targetSt } });
        ok++;
      } catch (err) {
        showToast(`Tarea #${id}: ${err.message}`, 'error');
      }
    }
    selectedIds.clear();
    if (ok) showToast(`${ok} tarea(s) actualizadas a ${targetSt}`, 'success');
    reload();
  });
  root.querySelector('#btn-bulk-sprint')?.addEventListener('click', async () => {
    if (!activeSprint) return;
    let ok = 0;
    for (const id of selectedIds) {
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/tasks/${id}`, { method: 'PATCH', body: { sprint_id: activeSprint.id } });
        ok++;
      } catch (err) {
        showToast(`Tarea #${id}: ${err.message}`, 'error');
      }
    }
    selectedIds.clear();
    if (ok) showToast(`${ok} tarea(s) asignadas al Sprint #${activeSprint.sprint_number}`, 'success');
    reload();
  });

  // Click fila y estado inline
  root.querySelectorAll('.list-row-open').forEach((tr) => {
    tr.addEventListener('click', () => openTaskDrawer(overview.id, Number(tr.dataset.tid), reload));
  });
  root.querySelectorAll('.inline-status-sel').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/tasks/${sel.dataset.tid}/status`, {
          method: 'PATCH',
          body: { kanban_status: sel.value },
        });
        showToast('Estado actualizado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
