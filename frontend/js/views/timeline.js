// Cronograma Interactivo (Gantt) estilo Jira Plans / Timeline con Hitos ◆, Feature Freeze y Capacidad Semanal

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, getInitials, openModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const PHASE_COLORS = {
  PLANNING: '#5e6c84',
  ANALYSIS: '#008da6',
  DESIGN: '#6554c0',
  CODING: '#0052cc',
  TESTING: '#ff8b00',
  DEPLOYMENT: '#00875a',
  MAINTENANCE: '#42526e',
};

let timelineZoom = 'days'; // 'days' | 'weeks'
let phaseFilter = 'ALL';

export async function renderTimelineView(root, overview, actionsEl, reload) {
  const [plan, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/planning`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);

  const role = state.currentUser?.role;
  const isDevOrPmo = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role);
  const todayStr = new Date().toISOString().slice(0, 10);

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="tl-btn-meth" ${!isDevOrPmo ? 'disabled' : ''}>⚙️ Cadencia y Freeze</button>
    <button class="btn btn-outline btn-sm" id="tl-btn-ms" ${!isDevOrPmo ? 'disabled' : ''}>◆ Nuevo Hito Gate</button>
    <button class="btn btn-primary btn-sm" id="tl-btn-task" ${role !== 'INTERNAL_DEVELOPER' ? 'disabled' : ''}>+ Nueva Tarea EDT</button>
  `;

  const allTasks = plan.tasks || [];
  const tasks = phaseFilter === 'ALL' ? allTasks : allTasks.filter((t) => t.sdlc_phase === phaseFilter);
  const milestones = plan.milestones || [];

  // Calcular ventana temporal del cronograma (con margen de -3 días y +7 días)
  const datePool = [new Date(todayStr).getTime()];
  tasks.forEach((t) => {
    datePool.push(new Date(t.start_date).getTime(), new Date(t.end_date).getTime());
  });
  milestones.forEach((m) => datePool.push(new Date(m.due_date).getTime()));
  if (plan.methodology.feature_freeze_date) datePool.push(new Date(plan.methodology.feature_freeze_date).getTime());
  if (plan.methodology.target_go_live_date) datePool.push(new Date(plan.methodology.target_go_live_date).getTime());

  const DAY_MS = 86400000;
  const minTs = Math.min(...datePool) - 3 * DAY_MS;
  const maxTs = Math.max(...datePool, minTs + 21 * DAY_MS) + 6 * DAY_MS;
  const totalDays = Math.max(14, Math.ceil((maxTs - minTs) / DAY_MS));

  // Construir columnas de calendario
  const cols = [];
  if (timelineZoom === 'days') {
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(minTs + i * DAY_MS);
      const wd = d.getDay();
      cols.push({
        label: `${d.getDate()}/${d.getMonth() + 1}`,
        weekend: wd === 0 || wd === 6,
        ts: d.getTime(),
      });
    }
  } else {
    const numWeeks = Math.ceil(totalDays / 7);
    for (let w = 0; w < numWeeks; w++) {
      const d = new Date(minTs + w * 7 * DAY_MS);
      cols.push({
        label: `Sem ${d.getDate()}/${d.getMonth() + 1}`,
        weekend: false,
        ts: d.getTime(),
      });
    }
  }

  const totalSpanMs = totalDays * DAY_MS;
  const toPct = (dateStr) => {
    const t = new Date(dateStr).getTime();
    return Math.max(0, Math.min(100, ((t - minTs) / totalSpanMs) * 100));
  };
  const todayPct = toPct(todayStr);
  const freezePct = plan.methodology.feature_freeze_date ? toPct(plan.methodology.feature_freeze_date) : null;

  root.innerHTML = `
    <div class="jira-toolbar">
      <div class="toolbar-left">
        <span class="badge badge-blue">Metodología: ${plan.methodology.delivery_methodology}${plan.methodology.delivery_methodology === 'SCRUM' ? ` (${plan.methodology.sprint_length_weeks} sem)` : ''}</span>
        ${plan.methodology.feature_freeze_date ? `<span class="badge badge-purple">❄️ Congelación: ${plan.methodology.feature_freeze_date}</span>` : ''}
        ${plan.methodology.target_go_live_date ? `<span class="badge badge-green">🎯 Go-Live: ${plan.methodology.target_go_live_date}</span>` : ''}
        <select id="tl-phase-filter" style="width:auto;height:30px;padding:2px 8px;">
          <option value="ALL">Todas las fases SDLC</option>
          ${Object.keys(PHASE_COLORS).map((ph) => `<option value="${ph}" ${phaseFilter === ph ? 'selected' : ''}>${ph}</option>`).join('')}
        </select>
      </div>
      <div class="toolbar-right">
        <button class="filter-pill ${timelineZoom === 'days' ? 'active' : ''}" id="zoom-days">Vista Días</button>
        <button class="filter-pill ${timelineZoom === 'weeks' ? 'active' : ''}" id="zoom-weeks">Vista Semanas</button>
      </div>
    </div>

    <div class="gantt-shell mb-16">
      <div class="gantt-scroller">
        <div class="gantt-table" style="min-width:${Math.max(960, cols.length * (timelineZoom === 'days' ? 38 : 90) + 320)}px;">
          <!-- Encabezado de Fechas -->
          <div class="gantt-header-row">
            <div class="gantt-left-cell">
              <span>ELEMENTO EDT / HITO SDLC</span>
              <span>EST.</span>
            </div>
            <div class="gantt-grid-area">
              ${cols.map((c) => `<div class="gantt-col-cell ${c.weekend ? 'weekend' : ''}">${c.label}</div>`).join('')}
            </div>
          </div>

          <!-- Hitos / Gates SDLC -->
          ${milestones
            .map((m) => {
              const pos = toPct(m.due_date);
              return `
              <div class="gantt-item-row" style="background:#faf9ff;">
                <div class="gantt-left-cell">
                  <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                    <span style="color:${m.gate_status === 'PASSED' ? 'var(--green)' : 'var(--purple)'};font-weight:800;">◆</span>
                    <strong>${escapeHtml(m.name)}</strong>
                    <span class="badge ${m.gate_status === 'PASSED' ? 'badge-green' : 'badge-purple'}" style="margin-left:4px;">${m.gate_status}</span>
                  </div>
                  ${
                    m.gate_status !== 'PASSED' && isDevOrPmo
                      ? `<button class="btn btn-ghost btn-sm btn-tl-pass-gate" data-mid="${m.id}" title="Aprobar Hito Gate">✓</button>`
                      : `<span class="muted">${m.due_date.slice(5)}</span>`
                  }
                </div>
                <div class="gantt-grid-area">
                  ${cols.map((c) => `<div class="gantt-col-cell ${c.weekend ? 'weekend' : ''}"></div>`).join('')}
                  <div class="gantt-today-line" style="left:${todayPct}%;" title="Hoy (${todayStr})"></div>
                  ${freezePct !== null ? `<div class="gantt-freeze-line" style="left:${freezePct}%;" title="Feature Freeze (${plan.methodology.feature_freeze_date})"></div>` : ''}
                  <div class="gantt-diamond ${m.gate_status === 'PASSED' ? 'passed' : ''}" style="left:${pos}%;" title="${escapeHtml(m.name)} (${m.due_date})"></div>
                </div>
              </div>`;
            })
            .join('')}

          <!-- Tareas EDT (Click para abrir Drawer) -->
          ${
            tasks.length
              ? tasks
                  .map((t) => {
                    const left = toPct(t.start_date);
                    const right = toPct(t.end_date);
                    const width = Math.max(2.5, right - left + (DAY_MS / totalSpanMs) * 100);
                    const barColor =
                      t.kanban_status === 'DONE'
                        ? '#00875a'
                        : t.kanban_status === 'BLOCKED'
                        ? '#de350b'
                        : PHASE_COLORS[t.sdlc_phase] || '#0052cc';
                    const progress = t.estimated_hours > 0 ? Math.min(100, Math.round((t.actual_hours / t.estimated_hours) * 100)) : 0;

                    return `
                    <div class="gantt-item-row">
                      <div class="gantt-left-cell tl-open-task" data-tid="${t.id}" style="cursor:pointer;">
                        <div style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">
                          <span class="avatar avatar-sm avatar-blue">${getInitials(t.assignee_name)}</span>
                          <div style="min-width:0;overflow:hidden;">
                            <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                              <span class="issue-key">${overview.project_code}-T${t.id}</span> ${escapeHtml(t.title)}
                            </div>
                            <div class="muted">${t.sdlc_phase} · ${t.start_date} → ${t.end_date}</div>
                          </div>
                        </div>
                        <span class="story-pts">${t.estimated_hours}h</span>
                      </div>
                      <div class="gantt-grid-area">
                        ${cols.map((c) => `<div class="gantt-col-cell ${c.weekend ? 'weekend' : ''}"></div>`).join('')}
                        <div class="gantt-today-line" style="left:${todayPct}%;"></div>
                        ${freezePct !== null ? `<div class="gantt-freeze-line" style="left:${freezePct}%;"></div>` : ''}
                        <div class="gantt-bar-item tl-open-task" data-tid="${t.id}" style="left:${left}%;width:${Math.min(width, 100 - left)}%;background:${barColor};" title="${escapeHtml(t.title)} (${t.actual_hours}h/${t.estimated_hours}h) — Clic para editar">
                          <div class="gantt-bar-progress" style="width:${progress}%;"></div>
                          <span style="position:relative;z-index:2;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(t.title)}</span>
                          <span style="position:relative;z-index:2;opacity:0.9;">${t.actual_hours}/${t.estimated_hours}h</span>
                        </div>
                      </div>
                    </div>`;
                  })
                  .join('')
              : `<div style="padding:20px;text-align:center;" class="muted">Sin tareas EDT en esta vista. Pulse <strong>+ Nueva Tarea EDT</strong> para construir el cronograma.</div>`
          }
        </div>
      </div>
    </div>

    <!-- Leyenda y Capacidad Semanal Consolidada del Desarrollador -->
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header"><h3 class="card-title">Leyenda del Cronograma</h3></div>
        <div class="flex">
          <span class="badge badge-blue">■ Codificación</span>
          <span class="badge badge-purple">■ Diseño / ◆ Hito Gate</span>
          <span class="badge badge-amber">■ Pruebas</span>
          <span class="badge badge-green">■ Completado / Gate OK</span>
          <span class="badge badge-red">■ Bloqueada / Línea Hoy</span>
        </div>
        <p class="muted mt-12">Haz clic en cualquier barra del cronograma para abrir el panel lateral de detalles, ajustar fechas o imputar horas (con validación automática de sobrecarga).</p>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Capacidad Semanal Consolidada del Desarrollador</h3>
            <p class="card-sub">Bloqueo activo si supera ${plan.capacity?.weekly_capacity_hours || 35}h/semana entre todos los proyectos</p>
          </div>
          ${plan.capacity ? `<span class="badge ${plan.capacity.has_overload ? 'badge-red' : 'badge-green'}">${plan.capacity.has_overload ? '⚠️ Sobrecarga' : '✓ Capacidad OK'}</span>` : ''}
        </div>
        <div style="display:flex;gap:8px;overflow-x:auto;">
          ${
            plan.capacity?.weeks?.length
              ? plan.capacity.weeks
                  .map(
                    (w) => `
                  <div style="min-width:120px;border:1px solid var(--border);border-radius:4px;padding:8px;background:var(--bg-subtle);">
                    <div class="flex-between"><strong>${w.week}</strong><span class="muted">${w.allocated_hours}h</span></div>
                    <div class="progress-track mt-8">
                      <div class="progress-fill ${w.overloaded ? 'danger' : w.utilization_pct >= 85 ? 'warn' : 'ok'}" style="width:${Math.min(w.utilization_pct, 100)}%"></div>
                    </div>
                  </div>`
                  )
                  .join('')
              : '<div class="muted">Sin carga programada.</div>'
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('#zoom-days').addEventListener('click', () => {
    timelineZoom = 'days';
    renderTimelineView(root, overview, actionsEl, reload);
  });
  root.querySelector('#zoom-weeks').addEventListener('click', () => {
    timelineZoom = 'weeks';
    renderTimelineView(root, overview, actionsEl, reload);
  });
  root.querySelector('#tl-phase-filter').addEventListener('change', (e) => {
    phaseFilter = e.target.value;
    renderTimelineView(root, overview, actionsEl, reload);
  });

  root.querySelectorAll('.tl-open-task').forEach((el) => {
    el.addEventListener('click', () => openTaskDrawer(overview.id, Number(el.dataset.tid), reload));
  });

  root.querySelectorAll('.btn-tl-pass-gate').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/milestones/${btn.dataset.mid}/gate`, {
          method: 'PUT',
          body: { gate_status: 'PASSED', gate_notes: 'Gate verificado desde cronograma' },
        });
        showToast('Hito Gate SDLC aprobado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Metodología y Feature Freeze
  actionsEl.querySelector('#tl-btn-meth')?.addEventListener('click', () => {
    openModal(
      'Configurar Metodología, Cadencia y Congelación de Funciones',
      `<form id="tl-meth-form">
        <div class="form-grid">
          <div class="form-group">
            <label>Metodología de ejecución</label>
            <select name="delivery_methodology">
              <option value="SCRUM" ${plan.methodology.delivery_methodology === 'SCRUM' ? 'selected' : ''}>Scrum (Sprints 2–4 semanas)</option>
              <option value="WATERFALL" ${plan.methodology.delivery_methodology === 'WATERFALL' ? 'selected' : ''}>Cascada (Fases SDLC fijas)</option>
            </select>
          </div>
          <div class="form-group"><label>Duración Sprint (semanas)</label><input type="number" min="2" max="4" name="sprint_length_weeks" value="${plan.methodology.sprint_length_weeks}" /></div>
          <div class="form-group"><label>Fecha Feature Freeze (congelación)</label><input type="date" name="feature_freeze_date" value="${plan.methodology.feature_freeze_date || ''}" /></div>
          <div class="form-group"><label>Fecha objetivo Go-Live</label><input type="date" name="target_go_live_date" value="${plan.methodology.target_go_live_date || ''}" /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Cadencia</button>
      </form>`
    );
    document.getElementById('tl-meth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/methodology`, {
          method: 'PUT',
          body: {
            delivery_methodology: fd.get('delivery_methodology'),
            sprint_length_weeks: Number(fd.get('sprint_length_weeks')),
            feature_freeze_date: fd.get('feature_freeze_date') || null,
            target_go_live_date: fd.get('target_go_live_date') || null,
          },
        });
        closeModal();
        showToast('Metodología y fechas actualizadas', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Nuevo Hito SDLC
  actionsEl.querySelector('#tl-btn-ms')?.addEventListener('click', () => {
    openModal(
      'Nuevo Hito / Gate de Fase SDLC',
      `<form id="tl-ms-form">
        <div class="form-grid">
          <div class="form-group full"><label>Nombre del Hito Gate *</label><input type="text" name="name" required placeholder="Ej. Gate Pruebas de Integración" /></div>
          <div class="form-group">
            <label>Fase SDLC (IBM)</label>
            <select name="sdlc_phase">
              <option value="PLANNING">1. Planificación</option>
              <option value="ANALYSIS">2. Análisis</option>
              <option value="DESIGN">3. Diseño</option>
              <option value="CODING">4. Codificación</option>
              <option value="TESTING">5. Pruebas</option>
              <option value="DEPLOYMENT">6. Implementación</option>
              <option value="MAINTENANCE">7. Mantenimiento</option>
            </select>
          </div>
          <div class="form-group"><label>Fecha límite *</label><input type="date" name="due_date" value="${todayStr}" required /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Crear Hito Gate</button>
      </form>`
    );
    document.getElementById('tl-ms-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/milestones`, {
          method: 'POST',
          body: { name: fd.get('name'), sdlc_phase: fd.get('sdlc_phase'), due_date: fd.get('due_date'), is_phase_gate: true },
        });
        closeModal();
        showToast('Hito Gate añadido al cronograma', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Nueva Tarea EDT
  actionsEl.querySelector('#tl-btn-task')?.addEventListener('click', () => {
    openModal(
      'Nueva Tarea EDT en Cronograma (Valida Capacidad)',
      `<form id="tl-task-form">
        <div class="form-grid">
          <div class="form-group full"><label>Título de tarea *</label><input type="text" name="title" required /></div>
          <div class="form-group">
            <label>Fase SDLC</label>
            <select name="sdlc_phase">
              <option value="ANALYSIS">Análisis</option>
              <option value="DESIGN">Diseño</option>
              <option value="CODING" selected>Codificación</option>
              <option value="TESTING">Pruebas</option>
              <option value="DEPLOYMENT">Implementación</option>
            </select>
          </div>
          <div class="form-group"><label>Horas estimadas *</label><input type="number" step="0.5" min="0.5" name="estimated_hours" value="8" required /></div>
          <div class="form-group"><label>Fecha inicio *</label><input type="date" name="start_date" value="${todayStr}" required /></div>
          <div class="form-group"><label>Fecha fin *</label><input type="date" name="end_date" value="${new Date(Date.now() + 4 * DAY_MS).toISOString().slice(0, 10)}" required /></div>
          <div class="form-group full">
            <label>Vincular a Requisito RTM</label>
            <select name="requirement_id">
              <option value="">(Ninguno)</option>
              ${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full"><label class="check-row"><input type="checkbox" name="is_critical_bugfix" /> Corrección de error crítico (permitida tras congelación)</label></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Añadir al Cronograma</button>
      </form>`
    );
    document.getElementById('tl-task-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const reqId = fd.get('requirement_id');
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/tasks`, {
          method: 'POST',
          body: {
            title: fd.get('title'),
            sdlc_phase: fd.get('sdlc_phase'),
            start_date: fd.get('start_date'),
            end_date: fd.get('end_date'),
            estimated_hours: Number(fd.get('estimated_hours')),
            requirement_ids: reqId ? [Number(reqId)] : [],
            is_critical_bugfix: fd.get('is_critical_bugfix') === 'on',
          },
        });
        closeModal();
        showToast('Tarea añadida al cronograma (capacidad validada)', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
