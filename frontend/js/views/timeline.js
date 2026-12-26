// Cronograma Interactivo (Gantt) STULZ · Motor Real de Ruta Crítica (CPM), Dependencias FS/SS/FF y Simulador What-If Sandbox

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, getInitials, openModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const PHASE_COLORS = {
  PLANNING: '#5e6c84',
  ANALYSIS: '#0f766e',
  DESIGN: '#4f46e5',
  CODING: '#181c22',
  TESTING: '#d97706',
  DEPLOYMENT: '#059669',
  MAINTENANCE: '#475569',
};

let timelineZoom = 'days'; // 'days' | 'weeks'
let phaseFilter = 'ALL';
let showCriticalPath = true;
let activeSimulation = null; // { project_id, result, task_id, shift_days }

export async function renderTimelineView(root, overview, actionsEl, reload) {
  const [plan, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/planning`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);

  if (activeSimulation && activeSimulation.project_id !== overview.id) {
    activeSimulation = null;
  }

  const role = state.currentUser?.role;
  const isDevOrPmo = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role);
  const todayStr = new Date().toISOString().slice(0, 10);
  const cpm = plan.cpm || { tasks_cpm: {}, critical_task_ids: [], total_duration_days: 0, project_end: null };
  const deps = plan.dependencies || [];
  const allTasks = plan.tasks || [];
  const tasks = phaseFilter === 'ALL' ? allTasks : allTasks.filter((t) => t.sdlc_phase === phaseFilter);
  const milestones = plan.milestones || [];

  const simMap = {};
  if (activeSimulation?.result?.affected_tasks) {
    activeSimulation.result.affected_tasks.forEach((a) => {
      simMap[a.task_id] = a;
    });
  }

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="tl-btn-whatif" ${!allTasks.length ? 'disabled' : ''}>🧪 Simulador What-If</button>
    <button class="btn btn-outline btn-sm" id="tl-btn-deps" ${!isDevOrPmo || allTasks.length < 2 ? 'disabled' : ''}>🔗 Dependencias (${deps.length})</button>
    <button class="btn btn-outline btn-sm" id="tl-btn-meth" ${!isDevOrPmo ? 'disabled' : ''}>⚙️ Cadencia</button>
    <button class="btn btn-outline btn-sm" id="tl-btn-ms" ${!isDevOrPmo ? 'disabled' : ''}>◆ Hito Gate</button>
    <button class="btn btn-primary btn-sm" id="tl-btn-task" ${role !== 'INTERNAL_DEVELOPER' ? 'disabled' : ''}>+ Tarea EDT</button>
  `;

  // Ventana temporal del cronograma (incluye fechas simuladas si hay What-If activo)
  const datePool = [new Date(todayStr).getTime()];
  tasks.forEach((t) => {
    datePool.push(new Date(t.start_date).getTime(), new Date(t.end_date).getTime());
    if (simMap[t.id]) {
      datePool.push(new Date(simMap[t.id].new_start).getTime(), new Date(simMap[t.id].new_end).getTime());
    }
  });
  milestones.forEach((m) => datePool.push(new Date(m.due_date).getTime()));
  if (plan.methodology.feature_freeze_date) datePool.push(new Date(plan.methodology.feature_freeze_date).getTime());
  if (plan.methodology.target_go_live_date) datePool.push(new Date(plan.methodology.target_go_live_date).getTime());

  const DAY_MS = 86400000;
  const minTs = Math.min(...datePool) - 3 * DAY_MS;
  const maxTs = Math.max(...datePool, minTs + 21 * DAY_MS) + 6 * DAY_MS;
  const totalDays = Math.max(14, Math.ceil((maxTs - minTs) / DAY_MS));

  const cols = [];
  if (timelineZoom === 'days') {
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(minTs + i * DAY_MS);
      const wd = d.getDay();
      cols.push({ label: `${d.getDate()}/${d.getMonth() + 1}`, weekend: wd === 0 || wd === 6, ts: d.getTime() });
    }
  } else {
    const numWeeks = Math.ceil(totalDays / 7);
    for (let w = 0; w < numWeeks; w++) {
      const d = new Date(minTs + w * 7 * DAY_MS);
      cols.push({ label: `Sem ${d.getDate()}/${d.getMonth() + 1}`, weekend: false, ts: d.getTime() });
    }
  }

  const totalSpanMs = totalDays * DAY_MS;
  const toPct = (dateStr) => {
    const t = new Date(dateStr).getTime();
    return Math.max(0, Math.min(100, ((t - minTs) / totalSpanMs) * 100));
  };
  const todayPct = toPct(todayStr);
  const freezePct = plan.methodology.feature_freeze_date ? toPct(plan.methodology.feature_freeze_date) : null;

  const taskMap = Object.fromEntries(allTasks.map((t) => [t.id, t]));
  const simRes = activeSimulation?.result;

  root.innerHTML = `
    <!-- TARJETAS CPM INDUSTRIALES -->
    <div class="grid grid-4 mb-12">
      <div class="stulz-kpi-card accent-red" style="padding:10px 14px;">
        <div class="stulz-kpi-label">🔥 Ruta Crítica (0d holgura)</div>
        <div class="stulz-kpi-val" style="font-size:21px;margin-top:4px;">${cpm.critical_task_ids.length}<span class="stulz-kpi-unit"> / ${allTasks.length} tareas</span></div>
        <div class="stulz-kpi-meta">Cualquier retraso mueve la fecha final</div>
      </div>
      <div class="stulz-kpi-card accent-steel" style="padding:10px 14px;">
        <div class="stulz-kpi-label">📅 Duración Proyectada</div>
        <div class="stulz-kpi-val" style="font-size:21px;margin-top:4px;">${cpm.total_duration_days}<span class="stulz-kpi-unit"> días</span></div>
        <div class="stulz-kpi-meta">Fin CPM: <strong>${cpm.project_end || '—'}</strong></div>
      </div>
      <div class="stulz-kpi-card accent-steel" style="padding:10px 14px;">
        <div class="stulz-kpi-label">🔗 Dependencias Activas</div>
        <div class="stulz-kpi-val" style="font-size:21px;margin-top:4px;">${deps.length}<span class="stulz-kpi-unit"> enlaces</span></div>
        <div class="stulz-kpi-meta">Propagación en cadena FS/SS/FF</div>
      </div>
      <div class="stulz-kpi-card ${plan.capacity?.has_overload ? 'accent-red' : 'accent-steel'}" style="padding:10px 14px;">
        <div class="stulz-kpi-label">🎯 Objetivo Go-Live</div>
        <div class="stulz-kpi-val" style="font-size:18px;margin-top:6px;">${plan.methodology.target_go_live_date || 'Sin definir'}</div>
        <div class="stulz-kpi-meta">${plan.methodology.feature_freeze_date ? `❄️ Freeze: ${plan.methodology.feature_freeze_date}` : 'Sin congelación definida'}</div>
      </div>
    </div>

    <!-- PANEL SANDBOX WHAT-IF (SOLO VISIBLE CUANDO HAY SIMULACIÓN ACTIVA) -->
    ${
      simRes
        ? `<div class="whatif-sandbox-banner mb-12">
            <div class="flex-between" style="flex-wrap:wrap;gap:10px;margin-bottom:10px;">
              <div>
                <span class="badge badge-red">🧪 SIMULACIÓN WHAT-IF ACTIVA (SIN GUARDAR)</span>
                <strong style="margin-left:8px;">Si <code>${overview.project_code}-T${simRes.target_task_id}</code> se desplaza ${simRes.shift_days > 0 ? '+' : ''}${simRes.shift_days} día(s):</strong>
              </div>
              <div class="flex" style="gap:8px;">
                ${
                  isDevOrPmo
                    ? `<button class="btn btn-primary btn-sm" id="btn-whatif-apply">✅ Aplicar y Propagar al Plan Real</button>`
                    : `<span class="muted" style="font-size:12px;">Modo consulta (Dev/PMO aplica al plan oficial)</span>`
                }
                <button class="btn btn-outline btn-sm" id="btn-whatif-discard">✕ Descartar Simulación</button>
              </div>
            </div>
            <div class="grid grid-4 mb-10" style="gap:8px;">
              <div class="whatif-stat"><span>Fin Base</span><strong>${simRes.baseline_end_date || '—'}</strong></div>
              <div class="whatif-stat"><span>Fin Simulado</span><strong style="color:${simRes.project_delay_days > 0 ? '#E30613' : '#059669'};">${simRes.simulated_end_date || '—'}</strong></div>
              <div class="whatif-stat"><span>Impacto Fecha Final</span><strong style="color:${simRes.project_delay_days > 0 ? '#E30613' : '#059669'};">${simRes.project_delay_days > 0 ? '+' : ''}${simRes.project_delay_days} día(s)</strong></div>
              <div class="whatif-stat"><span>Tareas Desplazadas</span><strong>${simRes.affected_count} en cadena</strong></div>
            </div>
            ${simRes.exceeds_target_go_live ? '<div class="banner banner-danger mb-8" style="padding:6px 10px;font-size:12px;">🚨 <strong>Alerta Go-Live:</strong> Este escenario supera la fecha objetivo de salida a producción (' + escapeHtml(plan.methodology.target_go_live_date) + ').</div>' : ''}
            ${simRes.exceeds_feature_freeze ? '<div class="banner banner-warning mb-8" style="padding:6px 10px;font-size:12px;">❄️ <strong>Alerta Feature Freeze:</strong> Una o más tareas invaden la fecha de congelación (' + escapeHtml(plan.methodology.feature_freeze_date) + ').</div>' : ''}
            <div class="muted" style="font-size:12px;">
              Las barras punteadas en el Gantt muestran la nueva posición simulada de cada tarea afectada:
              ${simRes.affected_tasks.map((a) => `<span class="badge ${a.is_source ? 'badge-red' : 'badge-amber'}" style="margin:2px;">T${a.task_id}: ${a.old_end} → ${a.new_end} (${a.delta_days > 0 ? '+' : ''}${a.delta_days}d)</span>`).join(' ')}
            </div>
          </div>`
        : ''
    }

    <div class="jira-toolbar">
      <div class="toolbar-left">
        <button class="filter-pill ${showCriticalPath ? 'active' : ''}" id="toggle-cpm" title="Resalta en rojo STULZ las tareas con 0 días de holgura">🔥 Ruta Crítica (CPM): ${showCriticalPath ? 'ON' : 'OFF'}</button>
        <span class="badge badge-blue">${plan.methodology.delivery_methodology}${plan.methodology.delivery_methodology === 'SCRUM' ? ` (${plan.methodology.sprint_length_weeks} sem)` : ''}</span>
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
        <div class="gantt-table" style="min-width:${Math.max(960, cols.length * (timelineZoom === 'days' ? 38 : 90) + 360)}px;">
          <div class="gantt-header-row">
            <div class="gantt-left-cell" style="min-width:340px;">
              <span>ELEMENTO EDT · RUTA CRÍTICA Y HOLGURA</span>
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
              <div class="gantt-item-row" style="background:var(--color-surface-subtle);">
                <div class="gantt-left-cell" style="min-width:340px;">
                  <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                    <span style="color:${m.gate_status === 'PASSED' ? 'var(--green)' : '#E30613'};font-weight:800;">◆</span>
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

          <!-- Tareas EDT con Ruta Crítica (CPM), Dependencias y Barras Fantasma What-If -->
          ${
            tasks.length
              ? tasks
                  .map((t) => {
                    const cpmInfo = cpm.tasks_cpm?.[String(t.id)] || cpm.tasks_cpm?.[t.id] || { slack_days: 0, is_critical: false, predecessor_ids: [] };
                    const isCrit = showCriticalPath && cpmInfo.is_critical;
                    const left = toPct(t.start_date);
                    const right = toPct(t.end_date);
                    const width = Math.max(2.5, right - left + (DAY_MS / totalSpanMs) * 100);
                    const barColor = isCrit
                      ? '#E30613'
                      : t.kanban_status === 'DONE'
                      ? '#059669'
                      : t.kanban_status === 'BLOCKED'
                      ? '#b91c1c'
                      : PHASE_COLORS[t.sdlc_phase] || '#181c22';
                    const progress = t.estimated_hours > 0 ? Math.min(100, Math.round((t.actual_hours / t.estimated_hours) * 100)) : 0;

                    const sim = simMap[t.id];
                    let ghostHtml = '';
                    if (sim) {
                      const gLeft = toPct(sim.new_start);
                      const gRight = toPct(sim.new_end);
                      const gWidth = Math.max(2.5, gRight - gLeft + (DAY_MS / totalSpanMs) * 100);
                      ghostHtml = `<div class="gantt-ghost-bar" style="left:${gLeft}%;width:${Math.min(gWidth, 100 - gLeft)}%;" title="Simulación What-If: ${sim.new_start} → ${sim.new_end} (${sim.delta_days > 0 ? '+' : ''}${sim.delta_days}d)">+${sim.delta_days}d → ${sim.new_end.slice(5)}</div>`;
                    }

                    const predBadges = (cpmInfo.predecessor_ids || [])
                      .map((pid) => `<span class="dep-mini-tag" title="Depende de ${escapeHtml(taskMap[pid]?.title || 'T' + pid)}">↳ T${pid}</span>`)
                      .join('');

                    return `
                    <div class="gantt-item-row ${isCrit ? 'gantt-row-critical' : ''}">
                      <div class="gantt-left-cell tl-open-task" data-tid="${t.id}" style="cursor:pointer;min-width:340px;">
                        <div style="display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;">
                          <span class="avatar avatar-sm avatar-blue">${getInitials(t.assignee_name)}</span>
                          <div style="min-width:0;overflow:hidden;">
                            <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                              <span class="issue-key">${overview.project_code}-T${t.id}</span> ${escapeHtml(t.title)}
                            </div>
                            <div class="muted" style="font-size:11px;display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                              <span>${t.start_date.slice(5)} → ${t.end_date.slice(5)}</span>
                              ${
                                isCrit
                                  ? '<span class="cpm-pill-crit">🔥 CRÍTICA · 0d</span>'
                                  : `<span class="cpm-pill-slack">+${cpmInfo.slack_days}d holgura</span>`
                              }
                              ${predBadges}
                            </div>
                          </div>
                        </div>
                        <span class="story-pts">${t.estimated_hours}h</span>
                      </div>
                      <div class="gantt-grid-area">
                        ${cols.map((c) => `<div class="gantt-col-cell ${c.weekend ? 'weekend' : ''}"></div>`).join('')}
                        <div class="gantt-today-line" style="left:${todayPct}%;"></div>
                        ${freezePct !== null ? `<div class="gantt-freeze-line" style="left:${freezePct}%;"></div>` : ''}
                        <div class="gantt-bar-item ${isCrit ? 'gantt-bar-critical' : ''} tl-open-task" data-tid="${t.id}" style="left:${left}%;width:${Math.min(width, 100 - left)}%;background:${barColor};" title="${escapeHtml(t.title)} (${t.actual_hours}h/${t.estimated_hours}h) · Holgura: ${cpmInfo.slack_days}d">
                          <div class="gantt-bar-progress" style="width:${progress}%;"></div>
                          <span style="position:relative;z-index:2;overflow:hidden;text-overflow:ellipsis;">${isCrit ? '🔥 ' : ''}${escapeHtml(t.title)}</span>
                          <span style="position:relative;z-index:2;opacity:0.9;">${t.actual_hours}/${t.estimated_hours}h</span>
                        </div>
                        ${ghostHtml}
                      </div>
                    </div>`;
                  })
                  .join('')
              : `<div style="padding:20px;text-align:center;" class="muted">Sin tareas EDT en esta vista.</div>`
          }
        </div>
      </div>
    </div>

    <!-- Leyenda CPM y Capacidad Semanal -->
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header"><h3 class="card-title">Leyenda Industrial (CPM y What-If)</h3></div>
        <div class="flex" style="flex-wrap:wrap;gap:6px;">
          <span class="badge badge-red">🔥 Ruta Crítica (0 días holgura)</span>
          <span class="badge badge-amber">┄ Barra punteada = Escenario What-If</span>
          <span class="badge badge-green">■ Completado / Gate OK</span>
          <span class="badge badge-purple">❄️ Congelación (Freeze) / ◆ Hito</span>
        </div>
        <p class="muted mt-12">Usa <strong>🧪 Simulador What-If</strong> para probar retrasos o adelantos en cualquier tarea y ver la propagación automática en cadena antes de modificar el plan real.</p>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Capacidad Semanal Consolidada</h3>
            <p class="card-sub">Bloqueo activo si supera ${plan.capacity?.weekly_capacity_hours || 35}h/semana</p>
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
              : '<div class="muted">Sin carga programada para desarrollador asignado.</div>'
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('#toggle-cpm')?.addEventListener('click', () => {
    showCriticalPath = !showCriticalPath;
    renderTimelineView(root, overview, actionsEl, reload);
  });
  root.querySelector('#zoom-days')?.addEventListener('click', () => {
    timelineZoom = 'days';
    renderTimelineView(root, overview, actionsEl, reload);
  });
  root.querySelector('#zoom-weeks')?.addEventListener('click', () => {
    timelineZoom = 'weeks';
    renderTimelineView(root, overview, actionsEl, reload);
  });
  root.querySelector('#tl-phase-filter')?.addEventListener('change', (e) => {
    phaseFilter = e.target.value;
    renderTimelineView(root, overview, actionsEl, reload);
  });

  root.querySelector('#btn-whatif-discard')?.addEventListener('click', () => {
    activeSimulation = null;
    renderTimelineView(root, overview, actionsEl, reload);
  });

  root.querySelector('#btn-whatif-apply')?.addEventListener('click', async () => {
    if (!activeSimulation) return;
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/planning/apply-shift`, {
        method: 'POST',
        body: { task_id: activeSimulation.task_id, shift_days: activeSimulation.shift_days },
      });
      activeSimulation = null;
      showToast(`✅ Plan actualizado: ${res.affected_count} tarea(s) reprogramada(s) en cadena`, 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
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

  // Modal Simulador What-If Sandbox
  actionsEl.querySelector('#tl-btn-whatif')?.addEventListener('click', () => {
    openModal(
      '🧪 Simulador What-If («¿Qué pasa si...?»)',
      `
      <div class="banner banner-info mb-12" style="font-size:12.5px;">
        Prueba sin riesgo qué ocurre si una tarea se retrasa o se adelanta. El motor calcula la propagación automática en todas las dependencias y la nueva Ruta Crítica sin tocar el plan real hasta que tú lo decidas.
      </div>
      <form id="tl-whatif-form">
        <div class="form-grid">
          <div class="form-group full">
            <label>Tarea a desplazar *</label>
            <select name="task_id" required>
              ${allTasks.map((t) => `<option value="${t.id}">${overview.project_code}-T${t.id} — ${escapeHtml(t.title)} (${t.start_date} → ${t.end_date})</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label>Desplazamiento en días (+ retraso / - adelanto) *</label>
            <input type="number" name="shift_days" min="-60" max="120" value="5" required />
          </div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Simular Escenario en Gantt →</button>
      </form>`
    );
    document.getElementById('tl-whatif-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const taskId = Number(fd.get('task_id'));
      const shiftDays = Number(fd.get('shift_days'));
      try {
        const res = await apiFetch(`/api/projects/${overview.id}/planning/simulate`, {
          method: 'POST',
          body: { task_id: taskId, shift_days: shiftDays },
        });
        activeSimulation = { project_id: overview.id, task_id: taskId, shift_days: shiftDays, result: res };
        closeModal();
        showToast(`Simulación lista: impacto final ${res.project_delay_days > 0 ? '+' : ''}${res.project_delay_days} día(s)`, 'info');
        renderTimelineView(root, overview, actionsEl, reload);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Gestor de Dependencias (FS / SS / FF)
  actionsEl.querySelector('#tl-btn-deps')?.addEventListener('click', () => {
    openModal(
      '🔗 Dependencias entre Tareas (Ruta Crítica CPM)',
      `
      <form id="tl-dep-form" class="mb-16">
        <div class="form-grid">
          <div class="form-group">
            <label>Tarea Predecesora (debe ocurrir antes) *</label>
            <select name="predecessor_task_id" required>
              ${allTasks.map((t) => `<option value="${t.id}">T${t.id} · ${escapeHtml(t.title)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Tarea Sucesora (depende de la anterior) *</label>
            <select name="successor_task_id" required>
              ${allTasks.map((t, i) => `<option value="${t.id}" ${i === 1 ? 'selected' : ''}>T${t.id} · ${escapeHtml(t.title)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label>Tipo de enlace</label>
            <select name="dependency_type">
              <option value="FS">FS — Fin a Inicio (la sucesora empieza al terminar la predecesora)</option>
              <option value="SS">SS — Inicio a Inicio (arrancan en paralelo)</option>
              <option value="FF">FF — Fin a Fin (terminan juntas)</option>
            </select>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Añadir Dependencia</button>
      </form>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Predecesora</th><th>Tipo</th><th>Sucesora</th><th></th></tr></thead>
          <tbody>
            ${
              deps.length
                ? deps
                    .map(
                      (d) => `
                  <tr>
                    <td><strong>T${d.predecessor_task_id}</strong> · ${escapeHtml(taskMap[d.predecessor_task_id]?.title || '')}</td>
                    <td><span class="badge badge-blue">${d.dependency_type}</span></td>
                    <td><strong>T${d.successor_task_id}</strong> · ${escapeHtml(taskMap[d.successor_task_id]?.title || '')}</td>
                    <td><button type="button" class="btn btn-ghost btn-sm btn-del-dep" data-did="${d.id}">🗑️</button></td>
                  </tr>`
                    )
                    .join('')
                : '<tr><td colspan="4" class="muted">Sin dependencias registradas.</td></tr>'
            }
          </tbody>
        </table>
      </div>`
    );

    document.getElementById('tl-dep-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/dependencies`, {
          method: 'POST',
          body: {
            predecessor_task_id: Number(fd.get('predecessor_task_id')),
            successor_task_id: Number(fd.get('successor_task_id')),
            dependency_type: String(fd.get('dependency_type') || 'FS'),
          },
        });
        closeModal();
        showToast('Dependencia creada y Ruta Crítica recalculada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.querySelectorAll('.btn-del-dep').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await apiFetch(`/api/projects/${overview.id}/planning/dependencies/${b.dataset.did}`, { method: 'DELETE' });
          closeModal();
          showToast('Dependencia eliminada', 'info');
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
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
