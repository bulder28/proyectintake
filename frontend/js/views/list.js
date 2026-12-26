// Vista Lista Pro tipo Excel (Jira Work Management): Edición Inline directa, Fila Rápida (+ Enter), Ordenación, Agrupación, Columnas y Exportación CSV

import { apiFetch } from '../api.js';
import { escapeHtml, openGlobalCreateModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const ALL_STATUSES = ['BACKLOG', 'READY', 'IN_PROGRESS', 'CODE_REVIEW', 'QA_INTERNAL', 'DONE', 'BLOCKED'];
const ALL_PHASES = ['PLANNING', 'ANALYSIS', 'DESIGN', 'CODING', 'TESTING', 'DEPLOYMENT', 'MAINTENANCE'];

const STATUS_LABELS = {
  BACKLOG: 'BACKLOG',
  READY: 'READY',
  IN_PROGRESS: 'EN CURSO',
  CODE_REVIEW: 'REVISIÓN',
  QA_INTERNAL: 'QA INTERNO',
  DONE: 'HECHO',
  BLOCKED: 'BLOQUEADO',
};

const ALL_PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const OPTIONAL_COLUMNS = [
  { key: 'status', label: 'Estado' },
  { key: 'priority', label: 'Prioridad' },
  { key: 'component', label: 'Componente' },
  { key: 'phase', label: 'Fase SDLC' },
  { key: 'rtm', label: 'RTM' },
  { key: 'assignee', label: 'Responsable' },
  { key: 'start', label: 'Inicio' },
  { key: 'end', label: 'Fin' },
  { key: 'hours', label: 'Horas Est.' },
  { key: 'progress', label: 'Avance' },
];

let listFilter = '';
let listStatus = 'ALL';
let listPhase = 'ALL';
let groupBy = 'NONE'; // NONE | kanban_status | sdlc_phase | assignee_name
let sortCol = 'id';
let sortDir = 'asc';
let selectedIds = new Set();
let collapsedGroups = new Set();
let showColMenu = false;

function _savedViewsKey() {
  return `pi_u${state.currentUser?.id || 0}_list_views`;
}

function _colsStorageKey() {
  return `pi_u${state.currentUser?.id || 0}_list_cols`;
}

function getVisibleCols() {
  try {
    const raw = JSON.parse(localStorage.getItem(_colsStorageKey()) || 'null');
    if (Array.isArray(raw) && raw.length) return new Set(raw);
  } catch {
    /* noop */
  }
  return new Set(OPTIONAL_COLUMNS.map((c) => c.key));
}

function setVisibleCols(set) {
  localStorage.setItem(_colsStorageKey(), JSON.stringify([...set]));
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
  views.push({ name, q: listFilter, status: listStatus, phase: listPhase, groupBy });
  localStorage.setItem(_savedViewsKey(), JSON.stringify(views));
}

function deleteSavedView(name) {
  const views = getSavedViews().filter((v) => v.name !== name);
  localStorage.setItem(_savedViewsKey(), JSON.stringify(views));
}

function flashSaved(el) {
  const td = el?.closest('td');
  if (!td) return;
  td.classList.remove('xl-cell-saved');
  void td.offsetWidth;
  td.classList.add('xl-cell-saved');
}

function safeCsvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
}

function exportVisibleToCsv(overview, tasks) {
  const headers = ['Clave', 'Resumen', 'Estado', 'Fase SDLC', 'RTM', 'Responsable', 'Inicio', 'Fin', 'Horas Reales', 'Horas Estimadas'];
  const lines = [
    headers.map(safeCsvCell).join(';'),
    ...tasks.map((t) =>
      [
        `${overview.project_code}-T${t.id}`,
        t.title,
        t.kanban_status,
        t.sdlc_phase,
        (t.rtm_requirements || []).join(', '),
        t.assignee_name,
        t.start_date,
        t.end_date,
        t.actual_hours,
        t.estimated_hours,
      ]
        .map(safeCsvCell)
        .join(';')
    ),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${overview.project_code}_lista_tareas.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function compareTasks(a, b) {
  const dir = sortDir === 'asc' ? 1 : -1;
  const va = a[sortCol];
  const vb = b[sortCol];
  if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
  return String(va ?? '').localeCompare(String(vb ?? ''), 'es', { numeric: true }) * dir;
}

export async function renderListView(root, overview, actionsEl, reload) {
  const exec = await apiFetch(`/api/projects/${overview.id}/execution`);
  const canEdit = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const activeSprint = exec.sprints.find((s) => s.status === 'ACTIVE') || exec.sprints[0] || null;
  const assignable = exec.assignable_users || [];
  const approvedCrs = (exec.change_requests || []).filter((cr) => ['APPROVED_EXTEND', 'APPROVED_SWAP'].includes(cr.status));
  const visCols = getVisibleCols();

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="list-export-csv" title="Exportar las filas visibles a CSV compatible con Excel">⬇ Exportar Excel (.csv)</button>
    <button class="btn btn-outline btn-sm" id="list-save-view">💾 Guardar Vista</button>
    <button class="btn btn-primary btn-sm" id="list-new-task">+ Crear Tarea</button>
  `;
  actionsEl.querySelector('#list-new-task').addEventListener('click', () => openGlobalCreateModal('task'));
  actionsEl.querySelector('#list-save-view').addEventListener('click', () => {
    const name = prompt('Nombre para esta vista guardada (ej. "QA Pendiente" o "Mis tareas críticas"):');
    if (!name || !name.trim()) return;
    saveView(name.trim());
    showToast(`Vista "${name.trim()}" guardada para tu perfil`, 'success');
    renderListView(root, overview, actionsEl, reload);
  });

  const tasks = exec.tasks
    .filter((t) => {
      if (listStatus !== 'ALL' && t.kanban_status !== listStatus) return false;
      if (listPhase !== 'ALL' && t.sdlc_phase !== listPhase) return false;
      if (
        listFilter &&
        !t.title.toLowerCase().includes(listFilter.toLowerCase()) &&
        !`${overview.project_code}-T${t.id}`.toLowerCase().includes(listFilter.toLowerCase()) &&
        !t.assignee_name.toLowerCase().includes(listFilter.toLowerCase())
      ) {
        return false;
      }
      return true;
    })
    .sort(compareTasks);

  actionsEl.querySelector('#list-export-csv').addEventListener('click', () => {
    exportVisibleToCsv(overview, tasks);
    showToast(`Exportadas ${tasks.length} tareas a CSV (Excel)`, 'success');
  });

  const visibleSet = new Set(tasks.map((t) => t.id));
  selectedIds = new Set([...selectedIds].filter((id) => visibleSet.has(id)));
  const savedViews = getSavedViews();

  const totalEst = tasks.reduce((acc, t) => acc + (Number(t.estimated_hours) || 0), 0);
  const totalAct = tasks.reduce((acc, t) => acc + (Number(t.actual_hours) || 0), 0);
  const totalPct = totalEst > 0 ? Math.min(100, Math.round((totalAct / totalEst) * 100)) : 0;

  const colCount = 3 + OPTIONAL_COLUMNS.filter((c) => visCols.has(c.key)).length;
  const sortArrow = (col) => (sortCol === col ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ' ↕');

  const todayStr = new Date().toISOString().slice(0, 10);
  const plus5Str = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);

  const renderTaskRow = (t) => {
    const pct = t.estimated_hours > 0 ? Math.min(100, Math.round((t.actual_hours / t.estimated_hours) * 100)) : 0;
    const stClass =
      t.kanban_status === 'DONE'
        ? 'xl-st-done'
        : t.kanban_status === 'BLOCKED'
        ? 'xl-st-blocked'
        : t.kanban_status === 'IN_PROGRESS'
        ? 'xl-st-inprog'
        : 'xl-st-neutral';

    return `
      <tr class="xl-row" data-tid="${t.id}">
        <td class="xl-td-center">
          <input type="checkbox" class="row-chk" data-tid="${t.id}" aria-label="Seleccionar ${overview.project_code}-T${t.id}" ${selectedIds.has(t.id) ? 'checked' : ''} />
        </td>
        <td class="xl-td-key">
          <button type="button" class="xl-key-btn" data-tid="${t.id}" title="Abrir panel lateral de detalle, subtareas y comentarios">
            <span class="issue-key">${overview.project_code}-T${t.id}</span>
            <span class="xl-open-ico" aria-hidden="true">↗</span>
          </button>
        </td>
        <td class="xl-td-title">
          ${
            canEdit
              ? `<div class="xl-title-wrap">
                   <input type="text" class="xl-cell-input xl-edit-title" data-tid="${t.id}" data-orig="${escapeHtml(t.title)}" value="${escapeHtml(t.title)}" aria-label="Título tarea ${t.id}" />
                   ${t.blocks_downstream_count > 0 ? `<span class="badge badge-amber" title="Bloquea ${t.blocks_downstream_count} tarea(s) dependiente(s)">⛓️ ${t.blocks_downstream_count}</span>` : ''}
                   ${t.is_critical_bugfix ? `<span class="badge badge-red" title="Corrección de error crítico">🐞</span>` : ''}
                 </div>`
              : `<button type="button" class="xl-ro-title xl-key-btn" data-tid="${t.id}">
                   <strong>${escapeHtml(t.title)}</strong>
                   ${t.blocks_downstream_count > 0 ? `<span class="badge badge-amber" style="margin-left:4px;">⛓️ ${t.blocks_downstream_count}</span>` : ''}
                 </button>`
          }
        </td>
        ${
          visCols.has('status')
            ? `<td>
                 <select class="xl-cell-select ${stClass} xl-edit-field" data-tid="${t.id}" data-field="kanban_status" data-orig="${t.kanban_status}" aria-label="Estado tarea ${t.id}" ${!canEdit ? 'disabled' : ''}>
                   ${ALL_STATUSES.map((st) => `<option value="${st}" ${t.kanban_status === st ? 'selected' : ''}>${STATUS_LABELS[st] || st}</option>`).join('')}
                 </select>
               </td>`
            : ''
        }
        ${
          visCols.has('priority')
            ? `<td>
                 <select class="xl-cell-select ${(t.priority || 'MEDIUM') === 'CRITICAL' ? 'xl-st-blocked' : (t.priority || 'MEDIUM') === 'HIGH' ? 'xl-st-inprog' : 'xl-st-neutral'} xl-edit-field" data-tid="${t.id}" data-field="priority" data-orig="${t.priority || 'MEDIUM'}" aria-label="Prioridad tarea ${t.id}" ${!canEdit ? 'disabled' : ''}>
                   ${ALL_PRIORITIES.map((p) => `<option value="${p}" ${(t.priority || 'MEDIUM') === p ? 'selected' : ''}>${p}</option>`).join('')}
                 </select>
               </td>`
            : ''
        }
        ${
          visCols.has('component')
            ? `<td>
                 <input type="text" class="xl-cell-input xl-edit-field" style="font-weight:500;font-size:11.5px;" data-tid="${t.id}" data-field="component" data-orig="${escapeHtml(t.component || '')}" value="${escapeHtml(t.component || '')}" placeholder="Componente..." aria-label="Componente tarea ${t.id}" ${!canEdit ? 'disabled' : ''} />
               </td>`
            : ''
        }
        ${
          visCols.has('phase')
            ? `<td>
                 <select class="xl-cell-select xl-edit-field" data-tid="${t.id}" data-field="sdlc_phase" data-orig="${t.sdlc_phase}" aria-label="Fase SDLC tarea ${t.id}" ${!canEdit ? 'disabled' : ''}>
                   ${ALL_PHASES.map((ph) => `<option value="${ph}" ${t.sdlc_phase === ph ? 'selected' : ''}>${ph}</option>`).join('')}
                 </select>
               </td>`
            : ''
        }
        ${
          visCols.has('rtm')
            ? `<td>${t.rtm_requirements.map((rc) => `<span class="badge badge-purple">${rc}</span>`).join(' ') || '<span class="muted">—</span>'}</td>`
            : ''
        }
        ${
          visCols.has('assignee')
            ? `<td>
                 <select class="xl-cell-select xl-edit-field" data-tid="${t.id}" data-field="assignee_id" data-orig="${t.assignee_id || ''}" aria-label="Responsable tarea ${t.id}" ${!canEdit ? 'disabled' : ''}>
                   <option value="">Sin asignar</option>
                   ${assignable
                     .map(
                       (u) =>
                         `<option value="${u.id}" ${Number(t.assignee_id) === Number(u.id) ? 'selected' : ''}>${escapeHtml(u.full_name.split('(')[0].trim())}</option>`
                     )
                     .join('')}
                 </select>
               </td>`
            : ''
        }
        ${
          visCols.has('start')
            ? `<td>
                 <input type="date" class="xl-date-input xl-edit-field" data-tid="${t.id}" data-field="start_date" data-orig="${t.start_date}" value="${t.start_date}" aria-label="Inicio tarea ${t.id}" ${!canEdit ? 'disabled' : ''} />
               </td>`
            : ''
        }
        ${
          visCols.has('end')
            ? `<td>
                 <input type="date" class="xl-date-input xl-edit-field" data-tid="${t.id}" data-field="end_date" data-orig="${t.end_date}" value="${t.end_date}" aria-label="Fin tarea ${t.id}" ${!canEdit ? 'disabled' : ''} />
               </td>`
            : ''
        }
        ${
          visCols.has('hours')
            ? `<td class="xl-td-num">
                 <input type="number" step="0.5" min="0.5" class="xl-num-input xl-edit-field" data-tid="${t.id}" data-field="estimated_hours" data-orig="${t.estimated_hours}" value="${t.estimated_hours}" aria-label="Horas estimadas tarea ${t.id}" ${!canEdit ? 'disabled' : ''} />
               </td>`
            : ''
        }
        ${
          visCols.has('progress')
            ? `<td style="min-width:120px;">
                 <div class="flex-between" style="font-size:11px;"><span class="muted">${t.actual_hours}/${t.estimated_hours}h</span><span class="muted">${pct}%</span></div>
                 <div class="progress-track"><div class="progress-fill ${t.actual_hours > t.estimated_hours ? 'danger' : 'ok'}" style="width:${pct}%"></div></div>
               </td>`
            : ''
        }
      </tr>`;
  };

  let tbodyHtml = '';
  if (!tasks.length) {
    tbodyHtml = `<tr><td colspan="${colCount}"><div class="empty-state"><div class="empty-state-icon">📑</div><h3 class="empty-state-title">Sin tareas con los filtros actuales</h3><p class="empty-state-desc">Ajusta los filtros o añade una tarea rápida directamente en la fila inferior.</p><button class="btn btn-outline btn-sm" id="btn-reset-filters">Limpiar filtros</button></div></td></tr>`;
  } else if (groupBy === 'NONE') {
    tbodyHtml = tasks.map(renderTaskRow).join('');
  } else {
    const groups = new Map();
    tasks.forEach((t) => {
      const k = String(t[groupBy] || 'Sin clasificar');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    });
    for (const [gKey, gItems] of groups.entries()) {
      const gEst = gItems.reduce((a, x) => a + (Number(x.estimated_hours) || 0), 0);
      const gAct = gItems.reduce((a, x) => a + (Number(x.actual_hours) || 0), 0);
      const isCol = collapsedGroups.has(gKey);
      tbodyHtml += `
        <tr class="xl-group-row" data-gkey="${escapeHtml(gKey)}">
          <td colspan="${colCount}">
            <div class="flex-between">
              <div>
                <span class="xl-group-caret">${isCol ? '▸' : '▾'}</span>
                <strong>${escapeHtml(STATUS_LABELS[gKey] || gKey)}</strong>
                <span class="badge badge-gray" style="margin-left:6px;">${gItems.length} tarea(s)</span>
              </div>
              <span class="muted" style="font-size:11.5px;font-variant-numeric:tabular-nums;">Σ ${gAct.toFixed(1)}h reales / ${gEst.toFixed(1)}h estimadas</span>
            </div>
          </td>
        </tr>`;
      if (!isCol) tbodyHtml += gItems.map(renderTaskRow).join('');
    }
  }

  root.innerHTML = `
    <!-- Vistas Guardadas por Usuario -->
    <div class="flex mb-12" style="flex-wrap:wrap;" aria-label="Vistas guardadas">
      <span class="muted" style="font-weight:700;">Vistas:</span>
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

    <!-- Barra de Herramientas Excel: Búsqueda, Filtros, Agrupación y Selector de Columnas -->
    <div class="jira-toolbar">
      <div class="toolbar-left" style="flex-wrap:wrap;">
        <input type="text" id="list-search" class="filter-search" aria-label="Filtrar tareas por texto" placeholder="Filtrar por clave, título o responsable..." value="${escapeHtml(listFilter)}" />
        <select id="list-status-sel" aria-label="Filtrar por estado" style="width:auto;height:32px;padding:2px 8px;">
          <option value="ALL">Todos los estados</option>
          ${ALL_STATUSES.map((s) => `<option value="${s}" ${listStatus === s ? 'selected' : ''}>${STATUS_LABELS[s] || s}</option>`).join('')}
        </select>
        <select id="list-phase-sel" aria-label="Filtrar por fase SDLC" style="width:auto;height:32px;padding:2px 8px;">
          <option value="ALL">Todas las fases</option>
          ${ALL_PHASES.map((ph) => `<option value="${ph}" ${listPhase === ph ? 'selected' : ''}>${ph}</option>`).join('')}
        </select>
        <select id="list-group-sel" aria-label="Agrupar filas por" style="width:auto;height:32px;padding:2px 8px;">
          <option value="NONE" ${groupBy === 'NONE' ? 'selected' : ''}>Sin agrupar</option>
          <option value="kanban_status" ${groupBy === 'kanban_status' ? 'selected' : ''}>Agrupar por Estado</option>
          <option value="sdlc_phase" ${groupBy === 'sdlc_phase' ? 'selected' : ''}>Agrupar por Fase SDLC</option>
          <option value="assignee_name" ${groupBy === 'assignee_name' ? 'selected' : ''}>Agrupar por Responsable</option>
        </select>
        <div class="xl-col-picker-wrap">
          <button type="button" class="btn btn-outline btn-sm" id="btn-toggle-col-menu">⚙ Columnas (${visCols.size}/${OPTIONAL_COLUMNS.length})</button>
          ${
            showColMenu
              ? `<div class="xl-col-menu" id="xl-col-menu">
                   <div class="muted" style="font-size:11px;font-weight:700;margin-bottom:6px;text-transform:uppercase;">Columnas visibles</div>
                   ${OPTIONAL_COLUMNS.map(
                     (c) => `<label class="xl-col-opt"><input type="checkbox" class="xl-col-chk" data-col="${c.key}" ${visCols.has(c.key) ? 'checked' : ''} /> ${c.label}</label>`
                   ).join('')}
                 </div>`
              : ''
          }
        </div>
      </div>
      <div class="toolbar-right">
        <span class="badge ${canEdit ? 'badge-green' : 'badge-gray'}" title="${canEdit ? 'Haz clic directo en cualquier celda para editar y guarda automáticamente' : 'Tu perfil Departamento consulta en modo lectura; haz clic en la clave ↗ para comentar'}">
          ${canEdit ? '✎ Edición directa tipo Excel activa' : '👁 Solo lectura (clic en clave ↗ para comentar)'}
        </span>
      </div>
    </div>

    <!-- Barra de Acciones en Lote (Bulk Actions) -->
    ${
      selectedIds.size > 0
        ? `<div class="bulk-bar" role="region" aria-label="Acciones en lote">
            <div><strong>✓ ${selectedIds.size} tarea(s) seleccionada(s)</strong></div>
            <div class="flex">
              <select id="bulk-status-sel" style="width:auto;height:30px;padding:2px 8px;" ${!canEdit ? 'disabled' : ''}>
                <option value="">Cambiar estado en lote...</option>
                ${ALL_STATUSES.map((st) => `<option value="${st}">${STATUS_LABELS[st] || st}</option>`).join('')}
              </select>
              <button class="btn btn-primary btn-sm" id="btn-bulk-apply-status" ${!canEdit ? 'disabled' : ''}>Aplicar Estado</button>
              ${activeSprint ? `<button class="btn btn-outline btn-sm" id="btn-bulk-sprint" ${!canEdit ? 'disabled' : ''}>→ Sprint #${activeSprint.sprint_number}</button>` : ''}
              <button class="btn btn-ghost btn-sm" id="btn-bulk-clear">Limpiar</button>
            </div>
          </div>`
        : ''
    }

    <div class="card" style="padding:0;overflow:visible;">
      <div class="table-wrap xl-table-wrap">
        <table class="xl-grid">
          <thead>
            <tr>
              <th style="width:34px;" class="xl-td-center"><input type="checkbox" id="chk-select-all" aria-label="Seleccionar todas las filas" ${tasks.length && selectedIds.size === tasks.length ? 'checked' : ''} /></th>
              <th class="xl-th-sort" data-col="id" style="width:128px;">Clave${sortArrow('id')}</th>
              <th class="xl-th-sort" data-col="title" style="min-width:240px;">Resumen (clic para editar)${sortArrow('title')}</th>
              ${visCols.has('status') ? `<th class="xl-th-sort" data-col="kanban_status" style="width:130px;">Estado${sortArrow('kanban_status')}</th>` : ''}
              ${visCols.has('priority') ? `<th class="xl-th-sort" data-col="priority" style="width:104px;">Prioridad${sortArrow('priority')}</th>` : ''}
              ${visCols.has('component') ? `<th class="xl-th-sort" data-col="component" style="width:130px;">Componente${sortArrow('component')}</th>` : ''}
              ${visCols.has('phase') ? `<th class="xl-th-sort" data-col="sdlc_phase" style="width:125px;">Fase SDLC${sortArrow('sdlc_phase')}</th>` : ''}
              ${visCols.has('rtm') ? `<th style="width:95px;">RTM</th>` : ''}
              ${visCols.has('assignee') ? `<th class="xl-th-sort" data-col="assignee_name" style="width:155px;">Responsable${sortArrow('assignee_name')}</th>` : ''}
              ${visCols.has('start') ? `<th class="xl-th-sort" data-col="start_date" style="width:126px;">Inicio${sortArrow('start_date')}</th>` : ''}
              ${visCols.has('end') ? `<th class="xl-th-sort" data-col="end_date" style="width:126px;">Fin${sortArrow('end_date')}</th>` : ''}
              ${visCols.has('hours') ? `<th class="xl-th-sort xl-td-num" data-col="estimated_hours" style="width:82px;">Est. (h)${sortArrow('estimated_hours')}</th>` : ''}
              ${visCols.has('progress') ? `<th style="width:130px;">Avance</th>` : ''}
            </tr>
          </thead>
          <tbody>
            ${tbodyHtml}
            ${
              canEdit
                ? `<tr class="xl-quick-add-row" id="xl-quick-add-row">
                     <td class="xl-td-center" style="color:#E30613;font-weight:900;">+</td>
                     <td><span class="muted" style="font-size:11px;font-weight:700;">NUEVA</span></td>
                     <td>
                       <input type="text" id="qa-title" class="xl-cell-input xl-qa-input" placeholder="+ Escribe título de nueva tarea y pulsa Enter..." autocomplete="off" />
                       ${
                         exec.plan_baseline_locked
                           ? `<div class="xl-qa-shield-bar">
                                <span title="Línea base bloqueada por Escudo de Control de Cambios">🛡️ Escudo activo:</span>
                                <label><input type="checkbox" id="qa-bugfix" checked /> Bugfix crítico</label>
                                ${
                                  approvedCrs.length
                                    ? `<select id="qa-cr-id" class="xl-cell-select" style="width:auto;font-size:11px;">
                                         <option value="">(o vincular CR aprobada...)</option>
                                         ${approvedCrs.map((cr) => `<option value="${cr.id}">${escapeHtml(cr.cr_code)} · ${escapeHtml(cr.title.slice(0, 24))}</option>`).join('')}
                                       </select>`
                                    : ''
                                }
                              </div>`
                           : ''
                       }
                     </td>
                     ${visCols.has('status') ? `<td><span class="muted" style="font-size:11px;">BACKLOG</span></td>` : ''}
                     ${
                       visCols.has('priority')
                         ? `<td><select id="qa-priority" class="xl-cell-select">${ALL_PRIORITIES.map((p) => `<option value="${p}" ${p === 'MEDIUM' ? 'selected' : ''}>${p}</option>`).join('')}</select></td>`
                         : ''
                     }
                     ${visCols.has('component') ? `<td><input type="text" id="qa-component" class="xl-cell-input xl-qa-input" placeholder="Ej. PLC/ERP" style="font-size:11.5px;font-weight:500;" /></td>` : ''}
                     ${
                       visCols.has('phase')
                         ? `<td>
                              <select id="qa-phase" class="xl-cell-select">
                                ${ALL_PHASES.map((ph) => `<option value="${ph}" ${ph === 'CODING' ? 'selected' : ''}>${ph}</option>`).join('')}
                              </select>
                            </td>`
                         : ''
                     }
                     ${visCols.has('rtm') ? `<td><span class="muted">—</span></td>` : ''}
                     ${
                       visCols.has('assignee')
                         ? `<td>
                              <select id="qa-assignee" class="xl-cell-select">
                                <option value="">Auto (Dev)</option>
                                ${assignable.map((u) => `<option value="${u.id}">${escapeHtml(u.full_name.split('(')[0].trim())}</option>`).join('')}
                              </select>
                            </td>`
                         : ''
                     }
                     ${visCols.has('start') ? `<td><input type="date" id="qa-start" class="xl-date-input" value="${todayStr}" /></td>` : ''}
                     ${visCols.has('end') ? `<td><input type="date" id="qa-end" class="xl-date-input" value="${plus5Str}" /></td>` : ''}
                     ${visCols.has('hours') ? `<td class="xl-td-num"><input type="number" id="qa-hours" class="xl-num-input" step="0.5" min="0.5" value="8" /></td>` : ''}
                     ${visCols.has('progress') ? `<td><button type="button" class="btn btn-primary btn-sm" id="qa-submit-btn" style="width:100%;">+ Añadir</button></td>` : ''}
                   </tr>`
                : ''
            }
          </tbody>
          <tfoot>
            <tr class="xl-totals-row">
              <td></td>
              <td><strong>Σ TOTAL</strong></td>
              <td><strong>${tasks.length} tarea(s) visibles</strong> ${tasks.length !== exec.tasks.length ? `<span class="muted">(de ${exec.tasks.length})</span>` : ''}</td>
              ${visCols.has('status') ? `<td><span class="muted">${tasks.filter((t) => t.kanban_status === 'DONE').length} hechas</span></td>` : ''}
              ${visCols.has('priority') ? `<td></td>` : ''}
              ${visCols.has('component') ? `<td></td>` : ''}
              ${visCols.has('phase') ? `<td></td>` : ''}
              ${visCols.has('rtm') ? `<td></td>` : ''}
              ${visCols.has('assignee') ? `<td></td>` : ''}
              ${visCols.has('start') ? `<td></td>` : ''}
              ${visCols.has('end') ? `<td></td>` : ''}
              ${visCols.has('hours') ? `<td class="xl-td-num"><strong>${totalEst.toFixed(1)}h</strong></td>` : ''}
              ${
                visCols.has('progress')
                  ? `<td>
                       <div class="flex-between" style="font-size:11px;"><strong>${totalAct.toFixed(1)}/${totalEst.toFixed(1)}h</strong><strong>${totalPct}%</strong></div>
                       <div class="progress-track"><div class="progress-fill ${totalAct > totalEst ? 'danger' : 'ok'}" style="width:${totalPct}%"></div></div>
                     </td>`
                  : ''
              }
            </tr>
          </tfoot>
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
      if (v.groupBy) groupBy = v.groupBy;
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

  // Filtros, agrupación y selector de columnas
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
  root.querySelector('#list-group-sel').addEventListener('change', (e) => {
    groupBy = e.target.value;
    collapsedGroups.clear();
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelector('#btn-toggle-col-menu').addEventListener('click', (e) => {
    e.stopPropagation();
    showColMenu = !showColMenu;
    renderListView(root, overview, actionsEl, reload);
  });
  root.querySelectorAll('.xl-col-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      const next = getVisibleCols();
      if (chk.checked) next.add(chk.dataset.col);
      else next.delete(chk.dataset.col);
      setVisibleCols(next);
      renderListView(root, overview, actionsEl, reload);
    });
  });

  // Ordenación por columna
  root.querySelectorAll('.xl-th-sort').forEach((th) => {
    th.addEventListener('click', () => {
      const c = th.dataset.col;
      if (sortCol === c) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      else {
        sortCol = c;
        sortDir = 'asc';
      }
      renderListView(root, overview, actionsEl, reload);
    });
  });

  // Colapsar/expandir grupos
  root.querySelectorAll('.xl-group-row').forEach((tr) => {
    tr.addEventListener('click', () => {
      const k = tr.dataset.gkey;
      if (collapsedGroups.has(k)) collapsedGroups.delete(k);
      else collapsedGroups.add(k);
      renderListView(root, overview, actionsEl, reload);
    });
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

  // Abrir panel lateral desde la clave ↗
  root.querySelectorAll('.xl-key-btn').forEach((btn) => {
    btn.addEventListener('click', () => openTaskDrawer(overview.id, Number(btn.dataset.tid), reload));
  });

  // Guardar cualquier campo inline vía PATCH /execution/tasks/{tid}
  async function patchInlineField(el, tid, field, rawValue) {
    let val = rawValue;
    if (field === 'estimated_hours') {
      val = Number(rawValue);
      if (!val || val <= 0) {
        showToast('Las horas estimadas deben ser mayores que 0', 'error');
        el.value = el.dataset.orig;
        return;
      }
    } else if (field === 'assignee_id') {
      val = rawValue ? Number(rawValue) : null;
    } else if (field === 'title') {
      val = String(rawValue || '').trim();
      if (val.length < 2) {
        showToast('El título debe tener al menos 2 caracteres', 'error');
        el.value = el.dataset.orig;
        return;
      }
    }

    if (String(rawValue) === String(el.dataset.orig)) return;

    try {
      const res = await apiFetch(`/api/projects/${overview.id}/execution/tasks/${tid}`, {
        method: 'PATCH',
        body: { [field]: val },
      });
      el.dataset.orig = String(rawValue);
      flashSaved(el);
      if (res.automations_triggered?.length) {
        showToast(`✓ Guardado · ⚡ Automatización: ${res.automations_triggered.join(', ')}`, 'success');
      }
      if (['kanban_status', 'estimated_hours', 'assignee_id'].includes(field)) {
        // Refresco ligero para actualizar totales Σ, barras de avance y color de estado
        setTimeout(() => renderListView(root, overview, actionsEl, reload), 180);
      }
    } catch (err) {
      el.value = el.dataset.orig;
      showToast(err.message, 'error');
    }
  }

  // Edición inline de Título (Enter guarda, Escape cancela, blur guarda)
  root.querySelectorAll('.xl-edit-title').forEach((inp) => {
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        inp.blur();
      } else if (e.key === 'Escape') {
        inp.value = inp.dataset.orig;
        inp.blur();
      }
    });
    inp.addEventListener('blur', () => patchInlineField(inp, Number(inp.dataset.tid), 'title', inp.value));
  });

  // Edición inline de Estado, Fase, Responsable, Fechas y Horas
  root.querySelectorAll('.xl-edit-field').forEach((el) => {
    el.addEventListener('change', () => patchInlineField(el, Number(el.dataset.tid), el.dataset.field, el.value));
  });

  // Fila de Creación Rápida (+ Añadir tarea rápida con Enter)
  async function submitQuickAdd() {
    const titleEl = root.querySelector('#qa-title');
    if (!titleEl) return;
    const title = titleEl.value.trim();
    if (title.length < 3) {
      showToast('Escribe un título de al menos 3 caracteres para la nueva tarea', 'error');
      titleEl.focus();
      return;
    }
    const phase = root.querySelector('#qa-phase')?.value || 'CODING';
    const assigneeRaw = root.querySelector('#qa-assignee')?.value || '';
    const startDate = root.querySelector('#qa-start')?.value || todayStr;
    const endDate = root.querySelector('#qa-end')?.value || plus5Str;
    const estHours = Number(root.querySelector('#qa-hours')?.value) || 8;
    const crRaw = root.querySelector('#qa-cr-id')?.value || '';
    const isBugfix = exec.plan_baseline_locked ? (crRaw ? false : Boolean(root.querySelector('#qa-bugfix')?.checked)) : false;

    try {
      await apiFetch(`/api/projects/${overview.id}/planning/tasks`, {
        method: 'POST',
        body: {
          title,
          sdlc_phase: phase,
          priority: root.querySelector('#qa-priority')?.value || 'MEDIUM',
          component: root.querySelector('#qa-component')?.value?.trim() || '',
          assignee_id: assigneeRaw ? Number(assigneeRaw) : null,
          start_date: startDate,
          end_date: endDate,
          estimated_hours: estHours,
          is_critical_bugfix: isBugfix,
          change_request_id: crRaw ? Number(crRaw) : null,
        },
      });
      showToast(`Tarea "${title}" creada al instante`, 'success');
      await renderListView(root, overview, actionsEl, reload);
      root.querySelector('#qa-title')?.focus();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  root.querySelector('#qa-submit-btn')?.addEventListener('click', submitQuickAdd);
  root.querySelector('#xl-quick-add-row')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitQuickAdd();
    }
  });
}
