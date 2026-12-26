// Tablero Kanban Pro (estilo Jira + vídeo Cris Rúa):
// Drag & Drop nativo, Carriles Horizontales (Swimlanes por Prioridad/Componente/Responsable/Fase),
// Prioridades, Componentes, Semáforo SLA, Alerta de Cuello de Botella y ajuste rápido de Límites WIP.

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, getInitials, openGlobalCreateModal, openModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const BOARD_COLS = [
  ['BACKLOG', 'Backlog'],
  ['READY', 'Listo'],
  ['IN_PROGRESS', 'En Curso'],
  ['CODE_REVIEW', 'Code Review'],
  ['QA_INTERNAL', 'QA Interno'],
  ['DONE', 'Hecho'],
];

const PRIO_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIO_META = {
  CRITICAL: { label: 'CRÍTICA', ico: '🔴', cls: 'prio-critical' },
  HIGH: { label: 'ALTA', ico: '🟠', cls: 'prio-high' },
  MEDIUM: { label: 'MEDIA', ico: '🟡', cls: 'prio-medium' },
  LOW: { label: 'BAJA', ico: '⚪', cls: 'prio-low' },
};

let boardSearch = '';
let boardQuickFilter = 'ALL'; // ALL | CRITICAL | SLA_RISK | BLOCKED | CR | RTM
let boardComponentFilter = 'ALL';
let swimlaneMode = 'PRIORITY'; // NONE | PRIORITY | COMPONENT | ASSIGNEE | PHASE
let collapsedLanes = new Set();

function slaBadgeHtml(sla) {
  if (!sla || sla.status === 'COMPLETED') return '';
  if (sla.status === 'BREACHED') {
    return `<span class="badge badge-red" title="SLA incumplido (${sla.elapsed_hours}h / ${sla.target_hours}h)">⏱ Vencido ${Math.abs(sla.remaining_hours)}h</span>`;
  }
  if (sla.status === 'AT_RISK') {
    return `<span class="badge badge-amber" title="SLA en riesgo (${sla.remaining_hours}h restantes)">⏱ ${sla.remaining_hours}h SLA</span>`;
  }
  return `<span class="badge badge-green" title="SLA en plazo (${sla.remaining_hours}h restantes)">⏱ ${sla.remaining_hours}h</span>`;
}

export async function renderBoardView(root, overview, actionsEl, reload) {
  const exec = await apiFetch(`/api/projects/${overview.id}/execution`);
  const canMove = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const isDev = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const wipLimits = exec.wip_limits || {};

  const allComponents = [...new Set(exec.tasks.map((t) => (t.component || '').trim()).filter(Boolean))].sort();

  const openWipModal = () => {
    openModal(
      'Configurar Límites WIP del Tablero Kanban (Evitar Cuellos de Botella)',
      `<p class="muted">Limitar el trabajo en progreso (WIP) evidencia los cuellos de botella y reduce los tiempos de entrega. Usa <code>0</code> para desactivar el límite en una columna.</p>
      <form id="m-wip-form">
        <div class="form-grid">
          <div class="form-group"><label>Máx. en Listo (READY)</label><input type="number" min="0" name="READY" value="${wipLimits.READY ?? 6}" /></div>
          <div class="form-group"><label>Máx. en Curso (IN_PROGRESS)</label><input type="number" min="0" name="IN_PROGRESS" value="${wipLimits.IN_PROGRESS ?? 2}" /></div>
          <div class="form-group"><label>Máx. en Code Review</label><input type="number" min="0" name="CODE_REVIEW" value="${wipLimits.CODE_REVIEW ?? 2}" /></div>
          <div class="form-group"><label>Máx. en QA Interno</label><input type="number" min="0" name="QA_INTERNAL" value="${wipLimits.QA_INTERNAL ?? 3}" /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Límites WIP</button>
      </form>`
    );
    document.getElementById('m-wip-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch('/api/config', {
          method: 'PUT',
          body: {
            updates: {
              kanban_wip_limits: {
                READY: Number(fd.get('READY') || 0),
                IN_PROGRESS: Number(fd.get('IN_PROGRESS') || 0),
                CODE_REVIEW: Number(fd.get('CODE_REVIEW') || 0),
                QA_INTERNAL: Number(fd.get('QA_INTERNAL') || 0),
              },
            },
          },
        });
        closeModal();
        showToast('Límites WIP actualizados', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  };

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="board-wip-cfg" ${!canMove ? 'disabled' : ''}>⚙️ Límites WIP</button>
    <button class="btn ${exec.internal_tests_passed ? 'btn-success' : 'btn-outline'} btn-sm" id="board-toggle-qa" ${!isDev ? 'disabled' : ''}>
      ${exec.internal_tests_passed ? '✓ Pruebas Internas OK' : '⏳ Confirmar Pruebas Internas'}
    </button>
    <button class="btn btn-primary btn-sm" id="board-new-task">+ Crear Tarea</button>
  `;
  actionsEl.querySelector('#board-new-task').addEventListener('click', () => openGlobalCreateModal('task'));
  actionsEl.querySelector('#board-wip-cfg')?.addEventListener('click', openWipModal);
  actionsEl.querySelector('#board-toggle-qa')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${overview.id}/execution/internal-tests`, {
        method: 'PUT',
        body: { internal_tests_passed: !exec.internal_tests_passed },
      });
      showToast('Estado de pruebas técnicas internas actualizado', 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  const filtered = exec.tasks.filter((t) => {
    if (boardSearch) {
      const q = boardSearch.toLowerCase();
      const hit =
        t.title.toLowerCase().includes(q) ||
        `t${t.id}`.includes(q) ||
        (t.component || '').toLowerCase().includes(q) ||
        t.rtm_requirements.some((r) => r.toLowerCase().includes(q));
      if (!hit) return false;
    }
    if (boardComponentFilter !== 'ALL' && (t.component || '') !== boardComponentFilter) return false;
    if (boardQuickFilter === 'CRITICAL') return ['CRITICAL', 'HIGH'].includes(t.priority || 'MEDIUM');
    if (boardQuickFilter === 'SLA_RISK') return ['BREACHED', 'AT_RISK'].includes(t.sla?.status);
    if (boardQuickFilter === 'BLOCKED') return t.kanban_status === 'BLOCKED';
    if (boardQuickFilter === 'CR') return Boolean(t.change_request_id);
    if (boardQuickFilter === 'RTM') return t.rtm_requirements.length > 0;
    return true;
  });

  // Detección de cuellos de botella por columna WIP
  const bottleneckCols = BOARD_COLS.filter(([colKey]) => {
    const cap = Number(wipLimits[colKey] || 0);
    const cnt = exec.tasks.filter((t) => t.kanban_status === colKey).length;
    return cap > 0 && cnt >= cap;
  }).map(([, lbl]) => lbl);

  const renderCard = (t) => {
    const isBlocked = t.kanban_status === 'BLOCKED';
    const prio = PRIO_META[t.priority || 'MEDIUM'] || PRIO_META.MEDIUM;
    const extraCls = isBlocked ? 'blocked' : t.is_critical_bugfix ? 'bugfix' : t.change_request_id ? 'cr-linked' : '';
    const typeIcon = t.is_critical_bugfix ? '🐞' : t.change_request_id ? '🛡️' : '✅';
    return `
      <div class="issue-card ${extraCls} ${prio.cls}" draggable="${canMove}" data-tid="${t.id}">
        <div class="issue-card-title">${escapeHtml(t.title)}</div>
        <div class="issue-card-labels">
          <span class="badge ${t.priority === 'CRITICAL' ? 'badge-red' : t.priority === 'HIGH' ? 'badge-amber' : 'badge-gray'}">${prio.ico} ${prio.label}</span>
          ${t.component ? `<span class="badge badge-blue">🧩 ${escapeHtml(t.component)}</span>` : ''}
          ${slaBadgeHtml(t.sla)}
          ${isBlocked ? '<span class="badge badge-red">BLOQUEADA</span>' : ''}
          ${t.blocks_downstream_count > 0 ? `<span class="badge badge-amber">⛓️ ${t.blocks_downstream_count}</span>` : ''}
          ${t.rtm_requirements.map((rc) => `<span class="badge badge-purple">${rc}</span>`).join('')}
        </div>
        <div class="issue-card-footer">
          <div class="flex" style="gap:5px;">
            <span>${typeIcon}</span>
            <span class="issue-key">${overview.project_code}-T${t.id}</span>
            ${t.days_in_column > 0 && t.kanban_status !== 'DONE' ? `<span class="muted" style="font-size:10.5px;" title="Días en esta columna">· ${t.days_in_column}d</span>` : ''}
          </div>
          <div class="flex" style="gap:6px;">
            <span class="story-pts" title="Registrado / Estimado">${t.actual_hours}/${t.estimated_hours}h</span>
            <span class="avatar avatar-sm avatar-blue" title="${escapeHtml(t.assignee_name)}">${getInitials(t.assignee_name)}</span>
          </div>
        </div>
      </div>`;
  };

  // Construcción de Carriles (Swimlanes)
  function buildLanes() {
    if (swimlaneMode === 'NONE') return [{ key: '__all__', title: null, badge: '', accent: '', tasks: filtered }];
    const map = new Map();
    if (swimlaneMode === 'PRIORITY') {
      PRIO_ORDER.forEach((p) => map.set(p, []));
      filtered.forEach((t) => {
        const p = PRIO_ORDER.includes(t.priority) ? t.priority : 'MEDIUM';
        map.get(p).push(t);
      });
      return [...map.entries()]
        .filter(([, arr]) => arr.length > 0)
        .map(([p, arr]) => ({
          key: `prio:${p}`,
          title: `${PRIO_META[p].ico} Carril Prioridad · ${PRIO_META[p].label}`,
          badge: `${arr.length} tarea(s)`,
          accent: p === 'CRITICAL' ? 'lane-critical' : p === 'HIGH' ? 'lane-high' : '',
          tasks: arr,
        }));
    }
    if (swimlaneMode === 'COMPONENT') {
      filtered.forEach((t) => {
        const k = (t.component || '').trim() || 'Sin componente';
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(t);
      });
      return [...map.entries()].map(([k, arr]) => ({
        key: `comp:${k}`,
        title: `🧩 Componente · ${k}`,
        badge: `${arr.length} tarea(s)`,
        accent: '',
        tasks: arr,
      }));
    }
    if (swimlaneMode === 'ASSIGNEE') {
      filtered.forEach((t) => {
        const k = t.assignee_name || 'Sin asignar';
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(t);
      });
      return [...map.entries()].map(([k, arr]) => ({
        key: `asg:${k}`,
        title: `👤 Responsable · ${k}`,
        badge: `${arr.length} tarea(s)`,
        accent: '',
        tasks: arr,
      }));
    }
    // PHASE
    filtered.forEach((t) => {
      const k = t.sdlc_phase || 'CODING';
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(t);
    });
    return [...map.entries()].map(([k, arr]) => ({
      key: `ph:${k}`,
      title: `⚙️ Fase SDLC · ${k}`,
      badge: `${arr.length} tarea(s)`,
      accent: '',
      tasks: arr,
    }));
  }

  const lanes = buildLanes();
  const ts = exec.time_summary;

  root.innerHTML = `
    ${
      exec.alerts.length
        ? `<div class="banner banner-danger">${exec.alerts.map((a) => `<div>⚠️ <strong>[${a.alert_type}]</strong> ${escapeHtml(a.message)}</div>`).join('')}</div>`
        : ''
    }
    ${
      bottleneckCols.length
        ? `<div class="banner banner-warning"><strong>🚧 Cuello de botella WIP detectado:</strong> ${escapeHtml(bottleneckCols.join(', '))} alcanzó su límite máximo. Termina tareas en curso antes de iniciar nuevas.</div>`
        : ''
    }

    <div class="jira-toolbar">
      <div class="toolbar-left" style="flex-wrap:wrap;">
        <input type="text" id="board-search" class="filter-search" placeholder="Filtrar tarjeta, componente o RTM..." value="${escapeHtml(boardSearch)}" />
        <select id="board-swimlane-sel" aria-label="Carriles horizontales (Swimlanes)" style="width:auto;height:32px;padding:2px 8px;font-weight:700;">
          <option value="PRIORITY" ${swimlaneMode === 'PRIORITY' ? 'selected' : ''}>▤ Carriles: Por Prioridad</option>
          <option value="COMPONENT" ${swimlaneMode === 'COMPONENT' ? 'selected' : ''}>▤ Carriles: Por Componente</option>
          <option value="ASSIGNEE" ${swimlaneMode === 'ASSIGNEE' ? 'selected' : ''}>▤ Carriles: Por Responsable</option>
          <option value="PHASE" ${swimlaneMode === 'PHASE' ? 'selected' : ''}>▤ Carriles: Por Fase SDLC</option>
          <option value="NONE" ${swimlaneMode === 'NONE' ? 'selected' : ''}>▤ Sin carriles (Plano)</option>
        </select>
        ${
          allComponents.length
            ? `<select id="board-comp-sel" aria-label="Filtrar por componente" style="width:auto;height:32px;padding:2px 8px;">
                 <option value="ALL">Todos los componentes</option>
                 ${allComponents.map((c) => `<option value="${escapeHtml(c)}" ${boardComponentFilter === c ? 'selected' : ''}>🧩 ${escapeHtml(c)}</option>`).join('')}
               </select>`
            : ''
        }
        <button class="filter-pill ${boardQuickFilter === 'ALL' ? 'active' : ''}" data-qf="ALL">Todas (${exec.tasks.length})</button>
        <button class="filter-pill ${boardQuickFilter === 'CRITICAL' ? 'active' : ''}" data-qf="CRITICAL">🔴 Crítica/Alta</button>
        <button class="filter-pill ${boardQuickFilter === 'SLA_RISK' ? 'active' : ''}" data-qf="SLA_RISK">⏱ SLA Riesgo</button>
        <button class="filter-pill ${boardQuickFilter === 'BLOCKED' ? 'active' : ''}" data-qf="BLOCKED">⛔ Bloqueadas</button>
        <button class="filter-pill ${boardQuickFilter === 'RTM' ? 'active' : ''}" data-qf="RTM">🔗 RTM</button>
      </div>
      <div class="toolbar-right">
        <span class="muted">Tiempo: <strong>${ts.actual_hours}h</strong> / ${ts.baseline_hours}h (${ts.percent_consumed}%)</span>
        ${exec.plan_baseline_locked ? '<span class="badge badge-amber">🛡️ Escudo Alcance</span>' : ''}
      </div>
    </div>

    <!-- Cabecera fija de columnas con indicador WIP y cuello de botella -->
    <div class="kanban-col-head-bar">
      ${BOARD_COLS.map(([colKey, colTitle]) => {
        const exactCount = exec.tasks.filter((t) => t.kanban_status === colKey).length;
        const wipCap = Number(wipLimits[colKey] || 0);
        const wipFull = wipCap > 0 && exactCount >= wipCap;
        return `
          <div class="kanban-head-cell ${wipFull ? 'wip-bottleneck' : ''}">
            <span>${colTitle}</span>
            <button type="button" class="col-count btn-quick-wip" title="${wipCap ? `Límite WIP: ${wipCap} (clic para ajustar)` : 'Sin límite WIP (clic para ajustar)'}" ${!canMove ? 'disabled' : ''}>
              ${wipCap ? `${exactCount} / ${wipCap} WIP` : exactCount}
            </button>
          </div>`;
      }).join('')}
    </div>

    <!-- Carriles (Swimlanes) con Drag & Drop entre columnas -->
    <div id="kanban-lanes-host" style="display:flex;flex-direction:column;gap:12px;">
      ${
        lanes.length
          ? lanes
              .map((lane) => {
                const isCollapsed = collapsedLanes.has(lane.key);
                return `
                  <div class="kanban-swimlane ${lane.accent}">
                    ${
                      lane.title
                        ? `<button type="button" class="swimlane-header" data-lane="${escapeHtml(lane.key)}">
                             <span><strong style="color:#E30613;margin-right:6px;">${isCollapsed ? '▸' : '▾'}</strong><strong>${escapeHtml(lane.title)}</strong></span>
                             <span class="badge badge-gray">${escapeHtml(lane.badge)}</span>
                           </button>`
                        : ''
                    }
                    ${
                      !isCollapsed
                        ? `<div class="jira-board swimlane-board">
                             ${BOARD_COLS.map(([colKey]) => {
                               const colTasks = lane.tasks.filter((t) =>
                                 colKey === 'IN_PROGRESS'
                                   ? t.kanban_status === 'IN_PROGRESS' || t.kanban_status === 'BLOCKED'
                                   : t.kanban_status === colKey
                               );
                               const exactCount = exec.tasks.filter((t) => t.kanban_status === colKey).length;
                               const wipCap = Number(wipLimits[colKey] || 0);
                               const wipFull = wipCap > 0 && exactCount >= wipCap;
                               return `
                                 <div class="board-col ${wipFull ? 'board-col-bottleneck' : ''}" data-col="${colKey}">
                                   ${colTasks.map(renderCard).join('')}
                                   ${
                                     colKey === 'BACKLOG' && canMove && lane === lanes[lanes.length - 1]
                                       ? `<button class="quick-add-btn" id="btn-col-quick-add">+ Crear tarea</button>`
                                       : ''
                                   }
                                 </div>`;
                             }).join('')}
                           </div>`
                        : ''
                    }
                  </div>`;
              })
              .join('')
          : `<div class="card"><div class="empty-state"><div class="empty-state-icon">📌</div><h3 class="empty-state-title">Sin tarjetas con los filtros actuales</h3><p class="empty-state-desc">Limpia los filtros o crea una nueva tarea en el tablero.</p></div></div>`
      }
    </div>
  `;

  // Filtros & Swimlanes
  root.querySelector('#board-search').addEventListener('input', (e) => {
    boardSearch = e.target.value;
    renderBoardView(root, overview, actionsEl, reload);
  });
  root.querySelector('#board-swimlane-sel').addEventListener('change', (e) => {
    swimlaneMode = e.target.value;
    collapsedLanes.clear();
    renderBoardView(root, overview, actionsEl, reload);
  });
  root.querySelector('#board-comp-sel')?.addEventListener('change', (e) => {
    boardComponentFilter = e.target.value;
    renderBoardView(root, overview, actionsEl, reload);
  });
  root.querySelectorAll('[data-qf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      boardQuickFilter = btn.dataset.qf;
      renderBoardView(root, overview, actionsEl, reload);
    });
  });
  root.querySelectorAll('.btn-quick-wip').forEach((btn) => btn.addEventListener('click', openWipModal));
  root.querySelectorAll('.swimlane-header').forEach((hdr) => {
    hdr.addEventListener('click', () => {
      const k = hdr.dataset.lane;
      if (collapsedLanes.has(k)) collapsedLanes.delete(k);
      else collapsedLanes.add(k);
      renderBoardView(root, overview, actionsEl, reload);
    });
  });
  root.querySelector('#btn-col-quick-add')?.addEventListener('click', () => openGlobalCreateModal('task'));

  // Click tarjeta -> Slide-Over Drawer + Drag & Drop
  root.querySelectorAll('.issue-card').forEach((card) => {
    card.addEventListener('click', () => openTaskDrawer(overview.id, Number(card.dataset.tid), reload));
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', card.dataset.tid);
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
  });

  root.querySelectorAll('.board-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      if (!canMove) return;
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      if (!canMove) return;
      e.preventDefault();
      col.classList.remove('drag-over');
      const tid = Number(e.dataTransfer.getData('text/plain'));
      const newStatus = col.dataset.col;
      if (!tid || !newStatus) return;
      try {
        await apiFetch(`/api/projects/${overview.id}/execution/tasks/${tid}/status`, {
          method: 'PATCH',
          body: { kanban_status: newStatus },
        });
        showToast(`${overview.project_code}-T${tid} movida a ${newStatus}`, 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
