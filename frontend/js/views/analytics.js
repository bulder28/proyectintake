// Bloque 4 + Mejora 4 · Analítica Predictiva Completa:
// Valor Ganado PMI (EVM: BAC, PV, EV, AC, CPI, SPI, EAC) + Burndown SVG +
// Velocidad por Sprint/Fase + Diagrama de Flujo Acumulado (CFD) + Gráfica de Control (Cycle Time)

import { apiFetch } from '../api.js';
import { escapeHtml } from '../app.js';

function renderBurndownSvg(points) {
  if (!points?.length) return '<div class="muted">Sin suficientes tareas para graficar el Burndown.</div>';
  const W = 540, H = 210, padL = 42, padR = 16, padT = 16, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxY = Math.max(...points.map((p) => Math.max(p.ideal_remaining || 0, p.actual_remaining || 0)), 1);
  const xOf = (i) => padL + (i / Math.max(1, points.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - (v / maxY) * plotH;

  const idealPath = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.ideal_remaining).toFixed(1)}`).join(' ');
  const actualPts = points.filter((p) => p.actual_remaining !== null && p.actual_remaining !== undefined);
  const actualPath = actualPts.map((p) => `${xOf(points.indexOf(p)).toFixed(1)},${yOf(p.actual_remaining).toFixed(1)}`).join(' ');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:225px;font-family:'Segoe UI',sans-serif;" role="img" aria-label="Gráfico Burndown">
      ${[0, 0.25, 0.5, 0.75, 1]
        .map((f) => {
          const y = padT + plotH * (1 - f);
          return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#E5E7EB" stroke-dasharray="3,3" />
                  <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#6B7280">${Math.round(maxY * f)}h</text>`;
        })
        .join('')}
      <polyline fill="none" stroke="#9CA3AF" stroke-width="2" stroke-dasharray="5,4" points="${idealPath}" />
      ${actualPath ? `<polyline fill="none" stroke="#E30613" stroke-width="3" points="${actualPath}" />` : ''}
      ${actualPts
        .map((p) => `<circle cx="${xOf(points.indexOf(p))}" cy="${yOf(p.actual_remaining)}" r="4" fill="#E30613" stroke="#FFFFFF" stroke-width="1.5"><title>${p.label}: ${p.actual_remaining}h restantes</title></circle>`)
        .join('')}
      ${points.map((p, i) => `<text x="${xOf(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#6B7280">${p.label}</text>`).join('')}
    </svg>
    <div class="flex mt-8" style="gap:16px;font-size:11.5px;">
      <span><strong style="color:#E30613;">━━</strong> Horas restantes reales</span>
      <span><strong style="color:#9CA3AF;">┄┄</strong> Ritmo ideal planificado</span>
    </div>`;
}

function renderVelocitySvg(bars) {
  if (!bars?.length) return '<div class="muted">Sin Sprints ni fases con horas registradas todavía.</div>';
  const W = 540, H = 210, padL = 40, padR = 16, padT = 16, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxY = Math.max(...bars.map((b) => Math.max(b.committed_hours || 0, b.completed_hours || 0)), 1);
  const groupW = plotW / bars.length;
  const bw = Math.min(28, groupW * 0.34);

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:225px;font-family:'Segoe UI',sans-serif;" role="img" aria-label="Gráfico de Velocidad">
      ${[0, 0.5, 1]
        .map((f) => {
          const y = padT + plotH * (1 - f);
          return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#E5E7EB" stroke-dasharray="3,3" />
                  <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#6B7280">${Math.round(maxY * f)}h</text>`;
        })
        .join('')}
      ${bars
        .map((b, i) => {
          const cx = padL + i * groupW + groupW / 2;
          const hComm = (b.committed_hours / maxY) * plotH;
          const hDone = (b.completed_hours / maxY) * plotH;
          return `
            <rect x="${cx - bw - 2}" y="${padT + plotH - hComm}" width="${bw}" height="${hComm}" fill="#9CA3AF"><title>${b.label} · Comprometido: ${b.committed_hours}h (${b.tasks_total} tareas)</title></rect>
            <rect x="${cx + 2}" y="${padT + plotH - hDone}" width="${bw}" height="${hDone}" fill="#E30613"><title>${b.label} · Completado: ${b.completed_hours}h (${b.tasks_done} hechas)</title></rect>
            <text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="10" fill="#6B7280">${escapeHtml(b.label.slice(0, 11))}</text>`;
        })
        .join('')}
    </svg>
    <div class="flex mt-8" style="gap:16px;font-size:11.5px;">
      <span><strong style="color:#9CA3AF;">■</strong> Comprometido (h)</span>
      <span><strong style="color:#E30613;">■</strong> Completado DONE (h)</span>
    </div>`;
}

function renderCfdSvg(rows) {
  if (!rows?.length) return '<div class="muted">Sin datos suficientes para el Diagrama de Flujo Acumulado (CFD).</div>';
  const W = 540, H = 215, padL = 36, padR = 16, padT = 16, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const totals = rows.map((r) => r.done + r.qa_review + r.in_progress + r.ready + r.backlog);
  const maxY = Math.max(...totals, 1);
  const xOf = (i) => padL + (i / Math.max(1, rows.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - (v / maxY) * plotH;

  // Bandas acumuladas de abajo hacia arriba: Done -> QA/Rev -> InProgress -> Ready -> Backlog
  const layers = [
    { key: 'done', label: 'Hecho', color: '#059669' },
    { key: 'qa_review', label: 'Review / QA', color: '#2563EB' },
    { key: 'in_progress', label: 'En Curso', color: '#F59E0B' },
    { key: 'ready', label: 'Listo', color: '#6B7280' },
    { key: 'backlog', label: 'Backlog', color: '#D1D5DB' },
  ];

  const prevUpper = rows.map(() => 0);
  const polygons = layers.map((ly) => {
    const lower = [...prevUpper];
    const upper = rows.map((r, i) => lower[i] + (r[ly.key] || 0));
    upper.forEach((v, i) => (prevUpper[i] = v));
    const topPts = upper.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
    const botPts = lower
      .map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`)
      .reverse()
      .join(' ');
    return `<polygon points="${topPts} ${botPts}" fill="${ly.color}" fill-opacity="0.82"><title>${ly.label}</title></polygon>`;
  });

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:225px;font-family:'Segoe UI',sans-serif;" role="img" aria-label="Diagrama de Flujo Acumulado CFD">
      ${polygons.join('')}
      ${rows.map((r, i) => `<text x="${xOf(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#6B7280">${r.label}</text>`).join('')}
    </svg>
    <div class="flex mt-8" style="gap:12px;flex-wrap:wrap;font-size:11px;">
      ${layers.map((ly) => `<span><strong style="color:${ly.color};">■</strong> ${ly.label}</span>`).join('')}
    </div>`;
}

function renderControlChartSvg(cc) {
  const pts = cc?.points || [];
  if (!pts.length) return '<div class="muted">Sin tareas registradas para la Gráfica de Control (Cycle Time).</div>';
  const W = 540, H = 215, padL = 42, padR = 16, padT = 16, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxY = Math.max(...pts.map((p) => p.cycle_days), cc.upper_control_limit || 1, 2) * 1.15;
  const xOf = (i) => padL + ((i + 0.5) / pts.length) * plotW;
  const yOf = (v) => padT + plotH - (v / maxY) * plotH;

  const bandTop = yOf(Math.min(maxY, cc.avg_cycle_days + cc.std_dev_days));
  const bandBot = yOf(Math.max(0, cc.avg_cycle_days - cc.std_dev_days));
  const rollPath = pts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.rolling_avg).toFixed(1)}`).join(' ');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:225px;font-family:'Segoe UI',sans-serif;" role="img" aria-label="Gráfica de Control Cycle Time">
      <!-- Banda Desviación Estándar ±1σ -->
      <rect x="${padL}" y="${bandTop}" width="${plotW}" height="${Math.max(2, bandBot - bandTop)}" fill="#E30613" fill-opacity="0.09" />
      <!-- Rejilla -->
      ${[0, 0.5, 1]
        .map((f) => {
          const y = padT + plotH * (1 - f);
          return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#E5E7EB" stroke-dasharray="3,3" />
                  <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#6B7280">${(maxY * f).toFixed(0)}d</text>`;
        })
        .join('')}
      <!-- Línea Media -->
      <line x1="${padL}" y1="${yOf(cc.avg_cycle_days)}" x2="${W - padR}" y2="${yOf(cc.avg_cycle_days)}" stroke="#E30613" stroke-width="1.8" stroke-dasharray="6,4" />
      <!-- Curva Media Móvil -->
      <polyline fill="none" stroke="#181C22" stroke-width="2.2" points="${rollPath}" />
      <!-- Puntos de cada tarea -->
      ${pts
        .map((p, i) => {
          const isOutlier = p.cycle_days > cc.upper_control_limit;
          const col = p.status === 'DONE' ? '#059669' : isOutlier ? '#E30613' : '#2563EB';
          return `<circle cx="${xOf(i)}" cy="${yOf(p.cycle_days)}" r="5" fill="${col}" stroke="#FFFFFF" stroke-width="1.5">
                    <title>${p.code} (${p.status}): ${p.cycle_days} días · ${escapeHtml(p.title)}</title>
                  </circle>
                  <text x="${xOf(i)}" y="${H - 10}" text-anchor="middle" font-size="9.5" fill="#6B7280">T${p.id}</text>`;
        })
        .join('')}
    </svg>
    <div class="flex mt-8" style="gap:14px;flex-wrap:wrap;font-size:11px;">
      <span><strong style="color:#E30613;">┄┄</strong> Media: <strong>${cc.avg_cycle_days}d</strong></span>
      <span><strong style="color:#181C22;">━━</strong> Media móvil</span>
      <span>Mediana: <strong>${cc.median_cycle_days}d</strong> · σ: <strong>±${cc.std_dev_days}d</strong></span>
    </div>`;
}

export async function renderAnalyticsView(root, overview, actionsEl) {
  const data = await apiFetch(`/api/projects/${overview.id}/analytics`);
  const evm = data.evm;
  const fl = data.flow;

  if (actionsEl) {
    actionsEl.innerHTML = `<span class="badge ${evm.verdict_level === 'ok' ? 'badge-green' : evm.verdict_level === 'danger' ? 'badge-red' : 'badge-amber'}">EVM · Avance ${evm.pct_complete}% · Cycle Time ${data.control_chart?.avg_cycle_days ?? fl.avg_cycle_days}d</span>`;
  }

  const fmtEur = (n) => `${Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €`;

  root.innerHTML = `
    <div class="banner ${evm.verdict_level === 'ok' ? 'banner-success' : evm.verdict_level === 'danger' ? 'banner-danger' : 'banner-warning'} mb-16">
      <strong>📈 Diagnóstico Predictivo EVM (${escapeHtml(overview.project_code)}):</strong> ${escapeHtml(evm.verdict)}
    </div>

    <div class="grid grid-4 mb-16">
      <div class="stulz-kpi-card ${evm.cpi >= 0.95 ? 'accent-steel' : 'accent-red'}">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">CPI · Eficiencia Coste</span><span class="badge ${evm.cpi >= 0.95 ? 'badge-green' : 'badge-red'}">${evm.cpi >= 1 ? '✓ Ahorro' : '▼ Desvío'}</span></div>
        <div class="stulz-kpi-val">${evm.cpi.toFixed(2)}</div>
        <div class="stulz-kpi-meta">≥ 1.00 = dentro de coste (EV / AC)</div>
      </div>

      <div class="stulz-kpi-card ${evm.spi >= 0.95 ? 'accent-steel' : 'accent-red'}">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">SPI · Eficiencia Plazo</span><span class="badge ${evm.spi >= 0.95 ? 'badge-green' : 'badge-amber'}">${evm.spi >= 1 ? '✓ En plazo' : '▼ Retraso'}</span></div>
        <div class="stulz-kpi-val">${evm.spi.toFixed(2)}</div>
        <div class="stulz-kpi-meta">≥ 1.00 = al ritmo previsto (EV / PV)</div>
      </div>

      <div class="stulz-kpi-card accent-red">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">EAC · Coste Previsto Final</span><span class="badge ${evm.vac >= 0 ? 'badge-green' : 'badge-red'}">${evm.vac >= 0 ? '✓ Bajo BAC' : '▲ Sobrecoste'}</span></div>
        <div class="stulz-kpi-val" style="font-size:22px;">${fmtEur(evm.eac)}</div>
        <div class="stulz-kpi-meta">Presupuesto base (BAC): ${fmtEur(evm.bac)}</div>
      </div>

      <div class="stulz-kpi-card accent-steel">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">Cycle Time Medio</span><span class="badge badge-blue">${fl.done_tasks}/${fl.total_tasks} hechas</span></div>
        <div class="stulz-kpi-val">${data.control_chart?.avg_cycle_days ?? fl.avg_cycle_days}<span class="stulz-kpi-unit"> días</span></div>
        <div class="stulz-kpi-meta">Avance ponderado: ${evm.pct_complete}% · Críticas: ${fl.critical_tasks_count}</div>
      </div>
    </div>

    <!-- FILA 1: BURNDOWN + VELOCIDAD POR SPRINT / FASE -->
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🔥 Gráfico Burndown (Horas Restantes)</h3>
            <p class="card-sub">Ritmo ideal planificado frente al consumo real de horas</p>
          </div>
        </div>
        ${renderBurndownSvg(data.burndown)}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">⚡ Velocidad (Comprometido vs. Completado)</h3>
            <p class="card-sub">Horas planificadas frente a horas cerradas (DONE) por Sprint o Fase SDLC</p>
          </div>
        </div>
        ${renderVelocitySvg(data.velocity)}
      </div>
    </div>

    <!-- FILA 2 (VÍDEO KANBAN JIRA): DIAGRAMA DE FLUJO ACUMULADO (CFD) + GRÁFICA DE CONTROL -->
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🌊 Diagrama de Flujo Acumulado (CFD)</h3>
            <p class="card-sub">Detecta en el tiempo qué columna se ensancha y genera cuellos de botella</p>
          </div>
        </div>
        ${renderCfdSvg(data.cfd)}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🎯 Gráfica de Control (Tiempos de Entrega · Cycle Time)</h3>
            <p class="card-sub">Dispersión de días por tarea, media, media móvil y banda de desviación estándar (±1σ)</p>
          </div>
        </div>
        ${renderControlChartSvg(data.control_chart)}
      </div>
    </div>

    <!-- RESUMEN ECONÓMICO EVM -->
    <div class="card">
      <div class="card-header">
        <div><h3 class="card-title">💶 Tabla Económica Valor Ganado PMI (EVM)</h3></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;font-size:12.5px;">
        <div>Valor Planificado (PV): <strong>${fmtEur(evm.pv)}</strong></div>
        <div>Valor Ganado (EV): <strong>${fmtEur(evm.ev)}</strong></div>
        <div>Coste Real (AC): <strong>${fmtEur(evm.ac)}</strong></div>
        <div>Variación al Cierre (VAC): <strong style="color:${evm.vac < 0 ? '#E30613' : '#059669'};">${evm.vac >= 0 ? '+' : ''}${fmtEur(evm.vac)}</strong></div>
        <div>Horas (Real / Est.): <strong>${fl.total_actual_hours}h / ${fl.total_estimated_hours}h</strong></div>
        <div>Tarifa interna efectiva: <strong>${evm.hourly_rate} €/h</strong></div>
      </div>
    </div>
  `;
}
