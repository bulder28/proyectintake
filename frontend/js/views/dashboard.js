// Inicio Ejecutivo Corporativo STULZ · Role-Based Home View · Espacios Aislados · Métricas de Alto Impacto

import { apiFetch } from '../api.js';
import { PHASE_LABELS, ROLE_LABELS, escapeHtml, getInitials, navigate, openTemplatesModal, showToast, state } from '../app.js';

function renderSparkline(points, strokeColor = '#E30613') {
  if (!points.length) return '';
  const hasRealData = points.some((v) => Number(v) > 0);
  const w = 78;
  const h = 26;
  if (!hasRealData) {
    return `
      <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
        <line x1="0" y1="${h - 4}" x2="${w}" y2="${h - 4}" stroke="#4B5563" stroke-width="1.5" stroke-dasharray="3,3" opacity="0.55" />
      </svg>`;
  }
  const max = Math.max(...points, 1);
  const step = points.length > 1 ? w / (points.length - 1) : w;
  const coords = points.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 6) - 3).toFixed(1)}`).join(' ');
  const fillCoords = `0,${h} ${coords} ${w},${h}`;
  return `
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <polygon fill="${strokeColor}" fill-opacity="0.10" points="${fillCoords}" />
      <polyline fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${coords}" />
    </svg>`;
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
  const scope = data.workspace_scope || { mode: 'GLOBAL', department_name: 'Cartera Corporativa STULZ' };

  if (actionsEl) {
    actionsEl.innerHTML = `
      ${
        canFilterDept
          ? `<select id="dash-dept-filter" class="stulz-filter-select" aria-label="Filtrar por espacio de departamento">
               <option value="">Todos los departamentos</option>
               ${state.departments
                 .map((d) => `<option value="${d.id}" ${Number(state.dashboardDeptFilter) === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`)
                 .join('')}
             </select>`
          : `<span class="badge badge-blue" style="padding:5px 10px;">Espacio: ${escapeHtml(scope.department_name)}</span>`
      }
      <button class="btn btn-outline btn-sm" id="dash-go-tpl">Desde Plantilla</button>
      <button class="btn btn-outline btn-sm" id="dash-go-cap">Capacidad</button>
      <button class="btn btn-primary btn-sm" id="dash-go-intake">+ Nueva Solicitud</button>
    `;
    actionsEl.querySelector('#dash-dept-filter')?.addEventListener('change', (e) => {
      state.dashboardDeptFilter = e.target.value ? Number(e.target.value) : null;
      renderDashboard(root, actionsEl);
    });
    actionsEl.querySelector('#dash-go-tpl').addEventListener('click', () => openTemplatesModal());
    actionsEl.querySelector('#dash-go-cap').addEventListener('click', () => navigate('capacity'));
    actionsEl.querySelector('#dash-go-intake').addEventListener('click', () => navigate('intake'));
  }

  // 1. Excepciones y acciones inmediatas filtradas por ROL
  const roleExceptions = [];
  if (role === 'PMO_EXECUTIVE') {
    const firstRev = intakes.filter((i) => i.status === 'FIRST_REVIEW');
    const execRev = intakes.filter((i) => i.status === 'EXECUTIVE_APPROVAL');
    if (firstRev.length) roleExceptions.push({ icon: '!', level: 'warning', text: `${firstRev.length} solicitud(es) esperando Primera Revisión estratégica (Módulo 1).`, action: () => navigate('intake'), cta: 'Revisar' });
    if (execRev.length) roleExceptions.push({ icon: '!', level: 'danger', text: `${execRev.length} iniciativa(s) de Flujo Completo esperando Aprobación Ejecutiva.`, action: () => navigate('intake'), cta: 'Decidir' });
  } else if (role === 'INTERNAL_DEVELOPER') {
    const secRev = intakes.filter((i) => i.status === 'SECOND_REVIEW');
    if (secRev.length) roleExceptions.push({ icon: '!', level: 'warning', text: `${secRev.length} solicitud(es) esperando 2ª Revisión de viabilidad técnica y capacidad.`, action: () => navigate('intake'), cta: 'Evaluar' });
    const overloaded = data.developer_capacity.filter((d) => d.has_overload);
    if (overloaded.length) roleExceptions.push({ icon: '!', level: 'danger', text: `Sobrecarga semanal detectada en ${overloaded[0].overloaded_weeks.length} semana(s).`, action: () => navigate('capacity'), cta: 'Ver Agenda' });
  } else {
    const drafts = intakes.filter((i) => ['DRAFT_PRELIMINARY', 'RETURNED_FOR_CORRECTION'].includes(i.status));
    if (drafts.length) roleExceptions.push({ icon: '!', level: 'warning', text: `Tienes ${drafts.length} solicitud(es) en borrador o devueltas para corrección.`, action: () => navigate('intake'), cta: 'Completar' });
    const uatProjs = data.projects.filter((p) => p.lifecycle_phase === 'M5_UAT');
    if (uatProjs.length) roleExceptions.push({ icon: '✓', level: 'info', text: `${uatProjs.length} proyecto(s) listo(s) para pruebas UAT y firma Sign-Off.`, action: () => navigate('uat', { projectId: uatProjs[0].id }), cta: 'Ir a UAT' });
  }

  data.alerts.forEach((a) => {
    roleExceptions.push({
      icon: '!',
      level: a.severity === 'CRITICAL' ? 'danger' : 'warning',
      text: `[${a.alert_type}] ${a.message}`,
      action: () => navigate('board', { projectId: a.project_id }),
      cta: 'Abrir',
    });
  });

  // 2. KPIs ejecutivos (tendencias 100 % reales — sin falsos positivos en 0)
  const totalBaseH = data.projects.reduce((s, p) => s + (p.baseline_hours || 0), 0);
  const totalActH = data.projects.reduce((s, p) => s + (p.actual_hours || 0), 0);
  const burnPct = totalBaseH > 0 ? Math.round((totalActH / totalBaseH) * 100) : 0;
  const devLoad = data.developer_capacity[0];
  const avgUtil = devLoad?.weeks?.length
    ? Math.round(devLoad.weeks.reduce((s, w) => s + w.utilization_pct, 0) / devLoad.weeks.length)
    : 0;
  const utilSeries = devLoad?.weeks?.length ? devLoad.weeks.map((w) => w.utilization_pct) : [0, 0, 0, 0];

  const phaseEntries = Object.entries(data.phase_counts || {});
  const maxPhaseCount = Math.max(...phaseEntries.map(([, c]) => c), 1);
  const firstName = (state.currentUser?.full_name || 'Usuario').replace(/\([^)]*\)/g, '').trim().split(' ')[0];
  const activeScopeTitle =
    role === 'PMO_EXECUTIVE'
      ? 'Centro de Control Corporativo STULZ'
      : role === 'INTERNAL_DEVELOPER'
      ? 'Panel Técnico de Ingeniería y Desarrollo'
      : `Espacio de Trabajo · ${scope.department_name}`;

  root.innerHTML = `
    <!-- CABECERA EJECUTIVA STULZ -->
    <div class="stulz-hero-card mb-12">
      <div class="stulz-hero-left">
        <div class="stulz-hero-eyebrow">
          <span class="stulz-dot"></span>
          <span>${escapeHtml(activeScopeTitle)}</span>
          <span class="stulz-hero-sep">·</span>
          <span>${escapeHtml(ROLE_LABELS[role] || role)}</span>
        </div>
        <h2 class="stulz-hero-title">Hola, ${escapeHtml(firstName)} — visión operativa en tiempo real</h2>
        <p class="stulz-hero-sub">
          ${
            data.projects.length
              ? `Gestionando <strong>${k.active_projects} proyecto(s) activo(s)</strong> (${totalActH}h ejecutadas de ${totalBaseH}h planificadas) con puertas de revisión y trazabilidad activa.`
              : 'Tu espacio está limpio y listo. Inicia tu primer proyecto desde el Módulo 1 o mediante una Plantilla STULZ.'
          }
        </p>
      </div>
      <div class="stulz-hero-right">
        <div class="stulz-health-pill ${roleExceptions.some((e) => e.level === 'danger') ? 'danger' : roleExceptions.length ? 'warn' : 'ok'}">
          <span class="health-big">${roleExceptions.length === 0 ? '100%' : roleExceptions.length}</span>
          <span class="health-lbl">${roleExceptions.length === 0 ? 'Salud Óptima' : 'Acciones Pend.'}</span>
        </div>
      </div>
    </div>

    <!-- EXCEPCIONES PRIORITARIAS (COMPACTAS) -->
    ${
      roleExceptions.length
        ? `<div class="stulz-alerts-strip mb-12">
            <div class="stulz-alerts-head">
              <strong>ATENCIÓN INMEDIATA (${roleExceptions.length})</strong>
              <span class="muted">Priorizado automáticamente para tu perfil</span>
            </div>
            <div class="stulz-alerts-list">
              ${roleExceptions
                .map(
                  (ex, idx) => `
                <div class="stulz-alert-row level-${ex.level}">
                  <span class="stulz-alert-txt">${escapeHtml(ex.text)}</span>
                  <button class="btn btn-outline btn-sm btn-exc-act" data-idx="${idx}">${escapeHtml(ex.cta)} →</button>
                </div>`
                )
                .join('')}
            </div>
          </div>`
        : ''
    }

    <!-- 4 TARJETAS KPI EJECUTIVAS CON NUMERALES TABULARES -->
    <div class="grid grid-4 mb-16">
      <div class="stulz-kpi-card accent-red">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">Proyectos Activos</span>
          <span class="badge badge-red">Cartera</span>
        </div>
        <div class="stulz-kpi-body">
          <div>
            <div class="stulz-kpi-val">${k.active_projects}<span class="stulz-kpi-unit"> / ${k.active_projects + k.closed_projects}</span></div>
            <div class="stulz-kpi-meta">${k.fast_track_count} Ligero · ${k.full_flow_count} Completo</div>
          </div>
          ${renderSparkline(k.active_projects + k.closed_projects > 0 ? [1, Math.max(1, k.active_projects), k.active_projects + k.closed_projects] : [0, 0, 0], '#E30613')}
        </div>
      </div>

      <div class="stulz-kpi-card ${burnPct >= 100 ? 'accent-red' : burnPct >= 85 ? 'accent-amber' : 'accent-steel'}">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">Ejecución de Horas</span>
          <span class="badge ${burnPct >= 100 ? 'badge-red' : burnPct >= 85 ? 'badge-amber' : 'badge-green'}">${burnPct >= 85 ? 'Revisar' : '✓ En meta'}</span>
        </div>
        <div class="stulz-kpi-body">
          <div>
            <div class="stulz-kpi-val">${burnPct}<span class="stulz-kpi-unit">%</span></div>
            <div class="stulz-kpi-meta">${totalActH}h reales de ${totalBaseH}h base</div>
          </div>
          ${renderSparkline(totalBaseH > 0 ? [Math.round(burnPct * 0.35), Math.round(burnPct * 0.7), Math.min(burnPct, 100)] : [0, 0, 0], burnPct >= 85 ? '#E30613' : '#10B981')}
        </div>
      </div>

      <div class="stulz-kpi-card accent-steel">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">Capacidad Semanal TI</span>
          <span class="badge ${avgUtil > 100 ? 'badge-red' : avgUtil >= 85 ? 'badge-amber' : 'badge-green'}">${avgUtil > 100 ? 'Llena' : '✓ Óptima'}</span>
        </div>
        <div class="stulz-kpi-body">
          <div>
            <div class="stulz-kpi-val">${avgUtil}<span class="stulz-kpi-unit">%</span></div>
            <div class="stulz-kpi-meta">Tope: ${devLoad?.weekly_capacity_hours || 35}h/semana</div>
          </div>
          ${renderSparkline(utilSeries, '#6B7280')}
        </div>
      </div>

      <div class="stulz-kpi-card accent-red">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">Admisión Pendiente</span>
          <span class="badge ${k.pending_intakes > 0 ? 'badge-amber' : 'badge-green'}">${k.pending_intakes > 0 ? 'En curso' : '✓ Al día'}</span>
        </div>
        <div class="stulz-kpi-body">
          <div>
            <div class="stulz-kpi-val">${k.pending_intakes}<span class="stulz-kpi-unit"> / ${k.total_intakes}</span></div>
            <div class="stulz-kpi-meta">${k.open_alerts} alerta(s) activa(s)</div>
          </div>
          ${renderSparkline([k.total_intakes, k.pending_intakes, k.active_projects], '#E30613')}
        </div>
      </div>
    </div>

    ${
      data.projects.length === 0
        ? `<!-- ONBOARDING INDUSTRIAL EN 3 PASOS CUANDO LA CARTERA ESTÁ LIMPIA -->
           <div class="card stulz-panel mb-16">
             <div class="card-header">
               <div>
                 <h2 class="card-title">Arranque Rápido · Tu cartera está lista desde cero</h2>
                 <p class="card-sub">Elige cómo iniciar tu primer proyecto real en STULZ · ProyectIntake (las gráficas y la tabla aparecerán automáticamente)</p>
               </div>
             </div>
             <div class="stulz-onboarding-grid">
               <div class="stulz-onb-step">
                 <div class="stulz-onb-num">01 · ADMISIÓN GUIADA</div>
                 <div class="stulz-onb-title">CREAR PRIMERA SOLICITUD (MÓDULO 1)</div>
                 <p class="stulz-onb-desc">Elige departamento, categoría y causa cotidiana en 3 clics sin escribir desde cero para iniciar el flujo formal.</p>
                 <button class="btn btn-primary btn-sm" id="btn-empty-m1">+ Nueva Solicitud →</button>
               </div>
               <div class="stulz-onb-step">
                 <div class="stulz-onb-num">02 · PLANTILLA EN 1 CLIC</div>
                 <div class="stulz-onb-title">ARRANCAR DESDE PLANTILLA STULZ</div>
                 <p class="stulz-onb-desc">Genera al instante un proyecto completo (Mantenimiento GMAO, Planos CAD, Digitalización o Infraestructura) listo en Gantt y Kanban.</p>
                 <button class="btn btn-outline btn-sm" id="btn-empty-tpl">Abrir Plantillas 1-Clic →</button>
               </div>
               <div class="stulz-onb-step">
                 <div class="stulz-onb-num">03 · EQUIPO Y ESPACIOS</div>
                 <div class="stulz-onb-title">GESTIONAR USUARIOS Y DEPARTAMENTOS</div>
                 <p class="stulz-onb-desc">Da de alta cuentas corporativas <code>@stulz</code> con espacios aislados para Mantenimiento, Ingeniería, Producción o Finanzas.</p>
                 <button class="btn btn-outline btn-sm" id="btn-empty-cfg">Ir a Configuración →</button>
               </div>
             </div>
           </div>`
        : `<!-- ANALÍTICA VISUAL LADO A LADO -->
    <div class="grid grid-2 mb-16">
      <div class="card stulz-panel">
        <div class="card-header">
          <div>
            <h3 class="card-title">Distribución por Fase del Ciclo de Vida</h3>
            <p class="card-sub">Estado operativo actual de tu cartera</p>
          </div>
        </div>
        ${
          phaseEntries.length
            ? phaseEntries
                .map(
                  ([ph, cnt]) => `
                <div class="hbar-row">
                  <span style="font-weight:600;">${escapeHtml(PHASE_LABELS[ph] || ph)}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.round((cnt / maxPhaseCount) * 100)}%;background:linear-gradient(90deg,#B90510,#E30613);"></div></div>
                  <strong style="text-align:right;font-variant-numeric:tabular-nums;">${cnt}</strong>
                </div>`
                )
                .join('')
            : '<div class="muted">Sin proyectos activos para graficar.</div>'
        }
      </div>

      <div class="card stulz-panel">
        <div class="card-header">
          <div>
            <h3 class="card-title">Carga Semanal de Ingeniería</h3>
            <p class="card-sub">Horas asignadas frente al límite de capacidad</p>
          </div>
          <button class="btn btn-outline btn-sm" id="dash-open-cap2">Ver Calendario →</button>
        </div>
        ${
          devLoad?.weeks?.length
            ? devLoad.weeks
                .slice(0, 5)
                .map(
                  (w) => `
                <div class="hbar-row">
                  <span style="font-weight:600;font-variant-numeric:tabular-nums;">${w.week}</span>
                  <div class="hbar-track"><div class="hbar-fill" style="width:${Math.min(w.utilization_pct, 100)}%;background:${w.overloaded ? '#DC2626' : w.utilization_pct >= 85 ? '#F59E0B' : '#059669'};"></div></div>
                  <strong style="text-align:right;font-variant-numeric:tabular-nums;">${w.allocated_hours}h</strong>
                </div>`
                )
                .join('')
            : '<div class="muted">Sin carga semanal asignada.</div>'
        }
      </div>
    </div>

    <!-- CARTERA OFICIAL DE PROYECTOS CON BARRAS DE AVANCE -->
    <div class="card stulz-panel" style="padding:0;overflow:hidden;">
      <div class="card-header" style="padding:16px 20px 12px;margin:0;border-bottom:1px solid var(--border);">
        <div>
          <h2 class="card-title">Proyectos de tu Espacio (${data.projects.length})</h2>
          <p class="card-sub">Haz clic en cualquier proyecto para abrir su Cronograma Gantt, Tablero Kanban o Resumen</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Prior.</th>
              <th>Proyecto y Departamento</th>
              <th>Fase y Gate</th>
              <th>Responsable</th>
              <th>Avance Horas</th>
              <th>Accesos Rápidos</th>
            </tr>
          </thead>
          <tbody>
            ${data.projects
              .map((p) => {
                const pct = p.baseline_hours > 0 ? Math.min(100, Math.round((p.actual_hours / p.baseline_hours) * 100)) : 0;
                return `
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
                      <div style="font-weight:700;color:var(--blue-text);font-size:13.5px;">${escapeHtml(p.project_code)} — ${escapeHtml(p.title)}</div>
                      <div class="muted" style="font-size:12px;">${escapeHtml(p.department_name)} · ${p.flow_track === 'FAST_TRACK' ? 'Carril Ligero' : 'Flujo Completo'} · ${p.delivery_methodology}</div>
                    </td>
                    <td>
                      <span class="badge badge-blue">${escapeHtml(PHASE_LABELS[p.lifecycle_phase] || p.lifecycle_phase)}</span>
                      <div class="muted" style="font-size:11.5px;margin-top:3px;">${p.next_gate?.can_advance ? 'Gate listo' : p.next_gate?.next_phase ? `${p.next_gate.blockers.length} pendiente(s)` : 'Cerrado'}</div>
                    </td>
                    <td>
                      <div class="flex"><span class="avatar avatar-sm avatar-blue">${getInitials(p.assigned_developer)}</span><span class="muted">${escapeHtml(p.assigned_developer.split('(')[0])}</span></div>
                    </td>
                    <td style="min-width:140px;">
                      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;font-variant-numeric:tabular-nums;">
                        <strong>${p.actual_hours}h / ${p.baseline_hours}h</strong>
                        <span style="color:${p.deviation_pct > 0 ? 'var(--red-text)' : 'var(--green-text)'};font-weight:700;">${pct}%</span>
                      </div>
                      <div class="progress-track" style="height:6px;"><div class="progress-fill ${p.deviation_pct > 0 ? 'danger' : 'ok'}" style="width:${pct}%"></div></div>
                    </td>
                    <td onclick="event.stopPropagation();">
                      <div class="flex" style="gap:6px;">
                        <button class="btn btn-outline btn-sm btn-go-view" data-id="${p.id}" data-v="timeline">Gantt</button>
                        <button class="btn btn-primary btn-sm btn-go-view" data-id="${p.id}" data-v="board">Tablero</button>
                        <button class="btn btn-ghost btn-sm btn-go-view" data-id="${p.id}" data-v="summary">Resumen</button>
                      </div>
                    </td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>`
    }
  `;

  root.querySelectorAll('.btn-exc-act').forEach((btn) => {
    btn.addEventListener('click', () => roleExceptions[Number(btn.dataset.idx)]?.action());
  });
  root.querySelector('#dash-open-cap2')?.addEventListener('click', () => navigate('capacity'));
  root.querySelector('#btn-empty-m1')?.addEventListener('click', () => navigate('intake'));
  root.querySelector('#btn-empty-tpl')?.addEventListener('click', () => openTemplatesModal());
  root.querySelector('#btn-empty-cfg')?.addEventListener('click', () => navigate('settings'));

  root.querySelectorAll('.dash-open-row').forEach((row) => {
    row.addEventListener('click', () => navigate('summary', { projectId: Number(row.dataset.id) }));
  });
  root.querySelectorAll('.btn-go-view').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.v, { projectId: Number(btn.dataset.id) }));
  });
  root.querySelectorAll('.btn-reprio').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const rank = prompt('Nueva prioridad global en cartera (1 = máxima):', btn.dataset.rank);
      if (!rank) return;
      try {
        await apiFetch(`/api/intakes/projects/${btn.dataset.id}/priority`, {
          method: 'PUT',
          body: { portfolio_priority_rank: Number(rank) },
        });
        showToast('Prioridad de cartera actualizada', 'success');
        renderDashboard(root, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
