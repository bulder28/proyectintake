// Inicio Adaptado por Rol (Role-Based Home View · Exceptions First · KPIs con Objetivo/Sparkline · Barras Horizontales)

import { apiFetch } from '../api.js';
import { PHASE_LABELS, escapeHtml, getInitials, navigate, showToast, state } from '../app.js';

function renderSparkline(points, strokeColor = '#0052cc') {
  if (!points.length) return '';
  const max = Math.max(...points, 1);
  const w = 72;
  const h = 24;
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const coords = points.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 4) - 2).toFixed(1)}`).join(' ');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords}" /></svg>`;
}

export async function renderDashboard(root, actionsEl) {
  const role = state.currentUser?.role || 'INTERNAL_DEVELOPER';
  const canFilterDept = ['PMO_EXECUTIVE', 'INTERNAL_DEVELOPER'].includes(role);
  const deptParam = canFilterDept && state.dashboardDeptFilter ? `?department_id=${state.dashboardDeptFilter}` : '';
  const [data, intakes] = await Promise.all([
    apiFetch(`/api/dashboard${deptParam}`),
    apiFetch(`/api/intakes${deptParam}`),
  ]);
  const k = data.kpis;
  const scope = data.workspace_scope || { mode: 'GLOBAL', department_name: 'Cartera Corporativa' };

  if (actionsEl) {
    actionsEl.innerHTML = `
      ${
        canFilterDept
          ? `<select id="dash-dept-filter" class="top-role-select" aria-label="Filtrar por espacio de departamento" style="min-width:190px;">
               <option value="">🏢 Todos los espacios</option>
               ${state.departments
                 .map((d) => `<option value="${d.id}" ${Number(state.dashboardDeptFilter) === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`)
                 .join('')}
             </select>`
          : `<span class="badge badge-blue">🔒 Espacio: ${escapeHtml(scope.department_name)}</span>`
      }
      <button class="btn btn-outline btn-sm" id="dash-go-cap">🗓️ Capacidad</button>
      <button class="btn btn-primary btn-sm" id="dash-go-intake">+ Nueva Solicitud (M1)</button>
    `;
    actionsEl.querySelector('#dash-dept-filter')?.addEventListener('change', (e) => {
      state.dashboardDeptFilter = e.target.value ? Number(e.target.value) : null;
      renderDashboard(root, actionsEl);
    });
    actionsEl.querySelector('#dash-go-cap').addEventListener('click', () => navigate('capacity'));
    actionsEl.querySelector('#dash-go-intake').addEventListener('click', () => navigate('intake'));
  }

  // 1. Excepciones y acciones inmediatas filtradas por ROL (Exceptions First)
  const roleExceptions = [];
  if (role === 'PMO_EXECUTIVE') {
    const firstRev = intakes.filter((i) => i.status === 'FIRST_REVIEW');
    const execRev = intakes.filter((i) => i.status === 'EXECUTIVE_APPROVAL');
    if (firstRev.length) roleExceptions.push({ icon: '📥', level: 'warning', text: `${firstRev.length} solicitud(es) esperando tu Primera Revisión estratégica (Módulo 1).`, action: () => navigate('intake'), cta: 'Revisar Intake' });
    if (execRev.length) roleExceptions.push({ icon: '🏛️', level: 'danger', text: `${execRev.length} iniciativa(s) de Flujo Completo esperando Aprobación Ejecutiva.`, action: () => navigate('intake'), cta: 'Decidir en Comité' });
  } else if (role === 'INTERNAL_DEVELOPER') {
    const secRev = intakes.filter((i) => i.status === 'SECOND_REVIEW');
    if (secRev.length) roleExceptions.push({ icon: '🔍', level: 'warning', text: `${secRev.length} solicitud(es) esperando tu 2ª Revisión de viabilidad técnica y capacidad.`, action: () => navigate('intake'), cta: 'Evaluar Capacidad' });
    const overloaded = data.developer_capacity.filter((d) => d.has_overload);
    if (overloaded.length) roleExceptions.push({ icon: '⛔', level: 'danger', text: `Sobrecarga semanal detectada en ${overloaded[0].overloaded_weeks.length} semana(s).`, action: () => navigate('capacity'), cta: 'Ajustar Agenda' });
  } else {
    const drafts = intakes.filter((i) => ['DRAFT_PRELIMINARY', 'RETURNED_FOR_CORRECTION'].includes(i.status));
    if (drafts.length) roleExceptions.push({ icon: '📝', level: 'warning', text: `Tienes ${drafts.length} solicitud(es) en borrador o devueltas para corrección.`, action: () => navigate('intake'), cta: 'Completar Solicitud' });
    const uatProjs = data.projects.filter((p) => p.lifecycle_phase === 'M5_UAT');
    if (uatProjs.length) roleExceptions.push({ icon: '🧪', level: 'info', text: `${uatProjs.length} proyecto(s) listo(s) para que ejecutes pruebas UAT y Sign-Off.`, action: () => navigate('uat', { projectId: uatProjs[0].id }), cta: 'Ir a UAT' });
  }

  data.alerts.forEach((a) => {
    roleExceptions.push({
      icon: a.severity === 'CRITICAL' ? '🚨' : '⚠️',
      level: a.severity === 'CRITICAL' ? 'danger' : 'warning',
      text: `[${a.alert_type}] ${a.message}`,
      action: () => navigate('board', { projectId: a.project_id }),
      cta: 'Abrir Proyecto',
    });
  });

  // 2. Setup Checklist guiado (se oculta al completarse o descartarse)
  const setupDone = localStorage.getItem('pi_setup_dismissed') === '1';
  const setupSteps = [
    { done: k.total_intakes > 0, label: 'Registrar primera solicitud de digitalización (M1)' },
    { done: k.active_projects > 0, label: 'Aprobar proyecto en cartera con código único' },
    { done: data.projects.some((p) => p.actual_hours > 0), label: 'Imputar horas reales y supervisar desviación' },
    { done: k.closed_projects > 0, label: 'Completar UAT, Acta SHA-256 y adopción real' },
  ];
  const setupPct = Math.round((setupSteps.filter((s) => s.done).length / setupSteps.length) * 100);

  // 3. KPIs con contexto, umbral claro y mini línea de tendencia (Sparkline)
  const totalBaseH = data.projects.reduce((s, p) => s + (p.baseline_hours || 0), 0);
  const totalActH = data.projects.reduce((s, p) => s + (p.actual_hours || 0), 0);
  const burnPct = totalBaseH > 0 ? Math.round((totalActH / totalBaseH) * 100) : 0;
  const devLoad = data.developer_capacity[0];
  const avgUtil = devLoad?.weeks?.length
    ? Math.round(devLoad.weeks.reduce((s, w) => s + w.utilization_pct, 0) / devLoad.weeks.length)
    : 0;
  const utilSeries = devLoad?.weeks?.length ? devLoad.weeks.map((w) => w.utilization_pct) : [25, 40, 35, 50];

  // 4. Datos para gráfico de barras horizontal (proyectos por fase)
  const phaseEntries = Object.entries(data.phase_counts || {});
  const maxPhaseCount = Math.max(...phaseEntries.map(([, c]) => c), 1);

  root.innerHTML = `
    <!-- EXCEPCIONES PRIMERO (Exceptions First) -->
    ${
      roleExceptions.length
        ? `<div class="card mb-16" style="border-left:4px solid var(--color-status-warning);">
            <div class="card-header" style="margin-bottom:8px;">
              <div><h2 class="card-title">🔔 Requiere tu Atención Inmediata (${roleExceptions.length})</h2><p class="card-sub">Alertas, aprobaciones pendientes y excepciones priorizadas para tu rol</p></div>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${roleExceptions
                .map(
                  (ex, idx) => `<div class="flex-between" style="padding:8px 10px;border-radius:4px;background:var(--color-status-${ex.level === 'danger' ? 'danger' : ex.level === 'info' ? 'success' : 'warning'}-soft);">
                    <div><strong>${ex.icon} ${escapeHtml(ex.text)}</strong></div>
                    <button class="btn btn-outline btn-sm btn-exc-act" data-idx="${idx}">${escapeHtml(ex.cta)} →</button>
                  </div>`
                )
                .join('')}
            </div>
          </div>`
        : `<div class="banner banner-success">✓ <strong>Sin excepciones críticas pendientes</strong> para tu perfil en este momento.</div>`
    }

    <!-- FILA SUPERIOR DE 4 KPIs CON CONTEXTO, UMBRAL Y TENDENCIA -->
    <div class="grid grid-4 mb-16">
      <div class="kpi-tile" style="justify-content:space-between;">
        <div>
          <div class="kpi-lbl">Cartera Activa</div>
          <div class="kpi-num">${k.active_projects} <span class="muted" style="font-size:12px;">/ ${k.active_projects + k.closed_projects} total</span></div>
          <div class="muted">⚡ ${k.fast_track_count} Ligero · 🏛️ ${k.full_flow_count} Completo</div>
        </div>
        ${renderSparkline([1, Math.max(1, k.active_projects), k.active_projects + k.closed_projects], '#0052cc')}
      </div>

      <div class="kpi-tile" style="justify-content:space-between;">
        <div>
          <div class="kpi-lbl">Consumo Horas vs Base</div>
          <div class="kpi-num">${burnPct}% <span class="badge ${burnPct >= 100 ? 'badge-red' : burnPct >= 85 ? 'badge-amber' : 'badge-green'}">${burnPct >= 85 ? '▲ Alerta' : '✓ En meta'}</span></div>
          <div class="muted">${totalActH}h reales / ${totalBaseH}h base (Umbral 85%)</div>
        </div>
        ${renderSparkline([15, 30, Math.min(burnPct, 100)], burnPct >= 85 ? '#bf2600' : '#006644')}
      </div>

      <div class="kpi-tile" style="justify-content:space-between;">
        <div>
          <div class="kpi-lbl">Carga Media Desarrollador</div>
          <div class="kpi-num">${avgUtil}% <span class="badge ${avgUtil > 100 ? 'badge-red' : avgUtil >= 85 ? 'badge-amber' : 'badge-green'}">${avgUtil > 100 ? '⛔ Excedida' : '✓ Saludable'}</span></div>
          <div class="muted">Límite: ${devLoad?.weekly_capacity_hours || 35}h/semana</div>
        </div>
        ${renderSparkline(utilSeries, avgUtil >= 85 ? '#974f0c' : '#0052cc')}
      </div>

      <div class="kpi-tile" style="justify-content:space-between;">
        <div>
          <div class="kpi-lbl">Cola de Admisión (M1)</div>
          <div class="kpi-num">${k.pending_intakes} <span class="badge ${k.pending_intakes > 0 ? 'badge-amber' : 'badge-green'}">${k.pending_intakes > 0 ? '⏳ Pendiente' : '✓ Al día'}</span></div>
          <div class="muted">${k.total_intakes} solicitudes totales · ${k.open_alerts} alertas</div>
        </div>
        ${renderSparkline([k.total_intakes, k.pending_intakes, k.active_projects], '#5243aa')}
      </div>
    </div>

    <!-- DOS GRÁFICOS PRINCIPALES (BARRAS HORIZONTALES — CERO DONUTS/VELOCÍMETROS) -->
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Distribución de Cartera por Fase (Barras)</h3><p class="card-sub">¿Qué está pasando? Volumen de proyectos por etapa del ciclo de vida</p></div>
        </div>
        ${
          phaseEntries.length
            ? phaseEntries
                .map(
                  ([ph, cnt]) => `
                <div class="hbar-row">
                  <span style="font-weight:600;">${escapeHtml(PHASE_LABELS[ph] || ph)}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.round((cnt / maxPhaseCount) * 100)}%;background:var(--color-primary);"></div></div>
                  <strong style="text-align:right;">${cnt}</strong>
                </div>`
                )
                .join('')
            : '<div class="muted">Sin proyectos activos para graficar.</div>'
        }
      </div>

      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Utilización Semanal de Capacidad (Barras)</h3><p class="card-sub">¿Qué requiere atención? Horas comprometidas frente al límite semanal</p></div>
          <button class="btn btn-outline btn-sm" id="dash-open-cap2">Ver Detalle →</button>
        </div>
        ${
          devLoad?.weeks?.length
            ? devLoad.weeks
                .slice(0, 5)
                .map(
                  (w) => `
                <div class="hbar-row">
                  <span style="font-weight:600;">${w.week}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(w.utilization_pct, 100)}%;background:${w.overloaded ? 'var(--color-status-danger)' : w.utilization_pct >= 85 ? '#ff991f' : 'var(--color-status-success)'};"></div></div>
                  <strong style="text-align:right;">${w.allocated_hours}h</strong>
                </div>`
                )
                .join('')
            : '<div class="muted">Sin carga semanal asignada.</div>'
        }
      </div>
    </div>

    <!-- SETUP CHECKLIST DE PRIMER USO (OCULTABLE) -->
    ${
      !setupDone && setupPct < 100
        ? `<div class="card mb-16" style="background:var(--color-surface-subtle);">
            <div class="flex-between mb-12">
              <div><strong>🚀 Guía de Arranque de Cartera (${setupPct}% completado)</strong></div>
              <button class="btn btn-ghost btn-sm" id="btn-dismiss-setup">Ocultar guía ✕</button>
            </div>
            <div class="progress-track mb-12"><div class="progress-fill ok" style="width:${setupPct}%"></div></div>
            <div class="grid grid-4">
              ${setupSteps.map((s) => `<div style="font-size:12.5px;">${s.done ? '✅' : '⬜'} ${escapeHtml(s.label)}</div>`).join('')}
            </div>
          </div>`
        : ''
    }

    <!-- TABLA OPERATIVA DE CARTERA CON CABECERA FIJA -->
    <div class="card" style="padding:0;overflow:hidden;">
      <div class="card-header" style="padding:14px 18px 10px;margin:0;border-bottom:1px solid var(--border);">
        <div><h2 class="card-title">Cartera Oficial de Proyectos Priorizados</h2><p class="card-sub">¿Qué hacer después? Acceso directo al Tablero Kanban, Cronograma Gantt y Resumen</p></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Prioridad</th>
              <th>Clave y Proyecto</th>
              <th>Carril</th>
              <th>Fase Actual</th>
              <th>Responsable</th>
              <th>Horas (Real/Base)</th>
              <th>Accesos Directos</th>
            </tr>
          </thead>
          <tbody>
            ${
              data.projects.length
                ? data.projects
                    .map(
                      (p) => `
                  <tr class="clickable-row dash-open-row" data-id="${p.id}">
                    <td onclick="event.stopPropagation();">
                      <span class="badge badge-blue">#${p.portfolio_priority_rank}</span>
                      ${
                        role === 'PMO_EXECUTIVE'
                          ? `<button class="btn btn-ghost btn-sm btn-reprio" data-id="${p.id}" data-rank="${p.portfolio_priority_rank}" aria-label="Cambiar prioridad">↕</button>`
                          : ''
                      }
                    </td>
                    <td>
                      <div style="font-weight:700;color:var(--blue-text);">${escapeHtml(p.project_code)} — ${escapeHtml(p.title)}</div>
                      <div class="muted">${escapeHtml(p.department_name)} · ${p.delivery_methodology}</div>
                    </td>
                    <td><span class="badge ${p.flow_track === 'FAST_TRACK' ? 'badge-green' : 'badge-purple'}">${p.flow_track === 'FAST_TRACK' ? '⚡ Ligero' : '🏛️ Completo'}</span></td>
                    <td><span class="badge badge-blue">📌 ${escapeHtml(PHASE_LABELS[p.lifecycle_phase] || p.lifecycle_phase)}</span></td>
                    <td><div class="flex"><span class="avatar avatar-sm avatar-blue">${getInitials(p.assigned_developer)}</span><span class="muted">${escapeHtml(p.assigned_developer.split('(')[0])}</span></div></td>
                    <td>
                      <strong>${p.actual_hours}h</strong> / ${p.baseline_hours}h
                      <span class="badge ${p.deviation_pct > 0 ? 'badge-red' : 'badge-green'}">${p.deviation_pct > 0 ? '▲ +' : '✓ '}${p.deviation_pct}%</span>
                    </td>
                    <td onclick="event.stopPropagation();">
                      <div class="flex">
                        <button class="btn btn-outline btn-sm btn-go-view" data-id="${p.id}" data-v="summary">📊 Resumen</button>
                        <button class="btn btn-outline btn-sm btn-go-view" data-id="${p.id}" data-v="timeline">📅 Gantt</button>
                        <button class="btn btn-primary btn-sm btn-go-view" data-id="${p.id}" data-v="board">📌 Tablero</button>
                      </div>
                    </td>
                  </tr>`
                    )
                    .join('')
                : `<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">📥</div><h3 class="empty-state-title">Sin proyectos aprobados todavía</h3><p class="empty-state-desc">Crea una solicitud en el Módulo 1 para comenzar el ciclo de vida.</p><button class="btn btn-primary btn-sm" id="btn-empty-m1">Crear Solicitud →</button></div></td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelectorAll('.btn-exc-act').forEach((btn) => {
    btn.addEventListener('click', () => roleExceptions[Number(btn.dataset.idx)]?.action());
  });
  root.querySelector('#dash-open-cap2')?.addEventListener('click', () => navigate('capacity'));
  root.querySelector('#btn-empty-m1')?.addEventListener('click', () => navigate('intake'));
  root.querySelector('#btn-dismiss-setup')?.addEventListener('click', () => {
    localStorage.setItem('pi_setup_dismissed', '1');
    renderDashboard(root, actionsEl);
  });
  root.querySelectorAll('.dash-open-row').forEach((tr) => {
    tr.addEventListener('click', () => navigate('board', { projectId: Number(tr.dataset.id) }));
  });
  root.querySelectorAll('.btn-go-view').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.v, { projectId: Number(btn.dataset.id) }));
  });
  root.querySelectorAll('.btn-reprio').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const r = prompt('Nueva prioridad en cartera (1 = máxima):', btn.dataset.rank);
      if (!r) return;
      try {
        await apiFetch(`/api/intakes/projects/${btn.dataset.id}/priority`, { method: 'PUT', body: { portfolio_priority_rank: Number(r) } });
        showToast('Prioridad actualizada', 'success');
        renderDashboard(root, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
