// Tablero Kanban estilo Jira Software con Drag & Drop nativo, filtros rápidos y Slide-Over Drawer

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

let boardSearch = '';
let boardQuickFilter = 'ALL'; // ALL | BLOCKED | CR | RTM

export async function renderBoardView(root, overview, actionsEl, reload) {
  const exec = await apiFetch(`/api/projects/${overview.id}/execution`);
  const isDev = state.currentUser?.role === 'INTERNAL_DEVELOPER';
  const canEditWip = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const wipLimits = exec.wip_limits || {};

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="board-wip-cfg" ${!canEditWip ? 'disabled' : ''}>⚙️ Límites WIP</button>
    <button class="btn ${exec.internal_tests_passed ? 'btn-success' : 'btn-outline'} btn-sm" id="board-toggle-qa" ${!isDev ? 'disabled' : ''}>
      ${exec.internal_tests_passed ? '✓ Pruebas Internas OK' : '⏳ Confirmar Pruebas Internas'}
    </button>
    <button class="btn btn-primary btn-sm" id="board-new-task">+ Crear Tarea</button>
  `;
  actionsEl.querySelector('#board-new-task').addEventListener('click', () => openGlobalCreateModal('task'));
  actionsEl.querySelector('#board-wip-cfg')?.addEventListener('click', () => {
    openModal(
      'Configurar Límites WIP del Tablero Kanban',
      `<p class="muted">Limitar el trabajo en curso (WIP) protege el foco de programación y evita cuellos de botella. Use <code>0</code> para desactivar límite en una columna.</p>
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
  });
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
        t.rtm_requirements.some((r) => r.toLowerCase().includes(q));
      if (!hit) return false;
    }
    if (boardQuickFilter === 'BLOCKED') return t.kanban_status === 'BLOCKED';
    if (boardQuickFilter === 'CR') return Boolean(t.change_request_id);
    if (boardQuickFilter === 'RTM') return t.rtm_requirements.length > 0;
    return true;
  });

  const ts = exec.time_summary;

  root.innerHTML = `
    ${
      exec.alerts.length
        ? `<div class="banner banner-danger">${exec.alerts.map((a) => `<div>⚠️ <strong>[${a.alert_type}]</strong> ${escapeHtml(a.message)}</div>`).join('')}</div>`
        : ''
    }

    <div class="jira-toolbar">
      <div class="toolbar-left">
        <input type="text" id="board-search" class="filter-search" placeholder="Filtrar este tablero..." value="${escapeHtml(boardSearch)}" />
        <button class="filter-pill ${boardQuickFilter === 'ALL' ? 'active' : ''}" data-qf="ALL">Todas (${exec.tasks.length})</button>
        <button class="filter-pill ${boardQuickFilter === 'RTM' ? 'active' : ''}" data-qf="RTM">🔗 Con RTM</button>
        <button class="filter-pill ${boardQuickFilter === 'CR' ? 'active' : ''}" data-qf="CR">🛡️ Con CR</button>
        <button class="filter-pill ${boardQuickFilter === 'BLOCKED' ? 'active' : ''}" data-qf="BLOCKED">⛔ Bloqueadas</button>
      </div>
      <div class="toolbar-right">
        <span class="muted">Tiempo: <strong>${ts.actual_hours}h</strong> / ${ts.baseline_hours}h (${ts.percent_consumed}%)</span>
        ${exec.plan_baseline_locked ? '<span class="badge badge-amber">🛡️ Escudo Alcance Activo</span>' : ''}
      </div>
    </div>

    <div class="jira-board" id="jira-board">
      ${BOARD_COLS.map(([colKey, colTitle]) => {
        const colTasks = filtered.filter((t) =>
          colKey === 'IN_PROGRESS' ? t.kanban_status === 'IN_PROGRESS' || t.kanban_status === 'BLOCKED' : t.kanban_status === colKey
        );
        const exactCount = exec.tasks.filter((t) => t.kanban_status === colKey).length;
        const wipCap = Number(wipLimits[colKey] || 0);
        const wipFull = wipCap > 0 && exactCount >= wipCap;
        return `
          <div class="board-col" data-col="${colKey}" style="${wipFull ? 'border-top:3px solid var(--amber);' : ''}">
            <div class="board-col-header">
              <span>${colTitle}</span>
              <span class="col-count" style="${wipFull ? 'background:var(--amber-soft);color:var(--amber-text);' : ''}" title="${wipCap ? `Límite WIP: ${wipCap}` : 'Sin límite WIP'}">
                ${wipCap ? `${exactCount} / ${wipCap} WIP` : colTasks.length}
              </span>
            </div>
            ${colTasks
              .map((t) => {
                const isBlocked = t.kanban_status === 'BLOCKED';
                const extraCls = isBlocked ? 'blocked' : t.is_critical_bugfix ? 'bugfix' : t.change_request_id ? 'cr-linked' : '';
                const typeIcon = t.is_critical_bugfix ? '🐞' : t.change_request_id ? '🛡️' : '✅';
                return `
                  <div class="issue-card ${extraCls}" draggable="${isDev}" data-tid="${t.id}">
                    <div class="issue-card-title">${escapeHtml(t.title)}</div>
                    <div class="issue-card-labels">
                      <span class="badge badge-gray">${t.sdlc_phase}</span>
                      ${isBlocked ? '<span class="badge badge-red">BLOQUEADA</span>' : ''}
                      ${t.blocks_downstream_count > 0 ? `<span class="badge badge-amber">⛓️ Bloquea ${t.blocks_downstream_count}</span>` : ''}
                      ${t.rtm_requirements.map((rc) => `<span class="badge badge-purple">${rc}</span>`).join('')}
                      ${t.change_request_id ? '<span class="badge badge-amber">CR</span>' : ''}
                    </div>
                    <div class="issue-card-footer">
                      <div class="flex" style="gap:5px;">
                        <span>${typeIcon}</span>
                        <span class="issue-key">${overview.project_code}-T${t.id}</span>
                      </div>
                      <div class="flex" style="gap:6px;">
                        <span class="story-pts" title="Registrado / Estimado">${t.actual_hours}/${t.estimated_hours}h</span>
                        <span class="avatar avatar-sm avatar-blue" title="${escapeHtml(t.assignee_name)}">${getInitials(t.assignee_name)}</span>
                      </div>
                    </div>
                  </div>`;
              })
              .join('')}
            ${
              colKey === 'BACKLOG' && isDev
                ? `<button class="quick-add-btn" id="btn-col-quick-add">+ Crear incidencia</button>`
                : ''
            }
          </div>`;
      }).join('')}
    </div>
  `;

  // Filtros
  root.querySelector('#board-search').addEventListener('input', (e) => {
    boardSearch = e.target.value;
    renderBoardView(root, overview, actionsEl, reload);
  });
  root.querySelectorAll('[data-qf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      boardQuickFilter = btn.dataset.qf;
      renderBoardView(root, overview, actionsEl, reload);
    });
  });
  root.querySelector('#btn-col-quick-add')?.addEventListener('click', () => openGlobalCreateModal('task'));

  // Click en tarjeta -> Abre Slide-Over Drawer
  root.querySelectorAll('.issue-card').forEach((card) => {
    card.addEventListener('click', () => openTaskDrawer(overview.id, Number(card.dataset.tid), reload));

    // HTML5 Drag & Drop
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', card.dataset.tid);
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
  });

  root.querySelectorAll('.board-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      if (!isDev) return;
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      if (!isDev) return;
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
