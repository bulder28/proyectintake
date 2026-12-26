// Bloque 4 · Analítica Predictiva: Valor Ganado PMI (EVM: BAC, PV, EV, AC, CPI, SPI, EAC) + Burndown SVG + Flujo

import { apiFetch } from '../api.js';
import { escapeHtml } from '../app.js';

function renderBurndownSvg(points) {
  if (!points?.length) return '<div class="muted">Sin suficientes tareas para graficar el Burndown.</div>';
  const W = 540;
  const H = 210;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxY = Math.max(...points.map((p) => Math.max(p.ideal_remaining || 0, p.actual_remaining || 0)), 1);

  const xOf = (i) => padL + (i / Math.max(1, points.length - 1)) * plotW;
  const yOf = (v) => padT + plotH - (v / maxY) * plotH;

  const idealPath = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.ideal_remaining).toFixed(1)}`).join(' ');
  const actualPts = points.filter((p) => p.actual_remaining !== null && p.actual_remaining !== undefined);
  const actualPath = actualPts
    .map((p) => {
      const idx = points.indexOf(p);
      return `${xOf(idx).toFixed(1)},${yOf(p.actual_remaining).toFixed(1)}`;
    })
    .join(' ');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="max-height:230px;font-family:'Segoe UI',sans-serif;" role="img" aria-label="Gráfico Burndown de horas restantes">
      <!-- Rejilla horizontal -->
      ${[0, 0.25, 0.5, 0.75, 1]
        .map((f) => {
          const y = padT + plotH * (1 - f);
          const val = Math.round(maxY * f);
          return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#E5E7EB" stroke-dasharray="3,3" />
                  <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#6B7280">${val}h</text>`;
        })
        .join('')}
      <!-- Línea Ideal -->
      <polyline fill="none" stroke="#9CA3AF" stroke-width="2" stroke-dasharray="5,4" points="${idealPath}" />
      <!-- Línea Real STULZ Red -->
      ${actualPath ? `<polyline fill="none" stroke="#E30613" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${actualPath}" />` : ''}
      ${actualPts
        .map((p) => {
          const idx = points.indexOf(p);
          return `<circle cx="${xOf(idx)}" cy="${yOf(p.actual_remaining)}" r="4" fill="#E30613" stroke="#FFFFFF" stroke-width="1.5"><title>${p.label}: ${p.actual_remaining}h restantes</title></circle>`;
        })
        .join('')}
      <!-- Eje X -->
      ${points
        .map((p, i) => `<text x="${xOf(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#6B7280">${p.label}</text>`)
        .join('')}
    </svg>
    <div class="flex mt-8" style="gap:16px;font-size:11.5px;">
      <span><strong style="color:#E30613;">━━</strong> Horas restantes reales</span>
      <span><strong style="color:#9CA3AF;">┄┄</strong> Ritmo ideal planificado</span>
    </div>`;
}

export async function renderAnalyticsView(root, overview, actionsEl) {
  const data = await apiFetch(`/api/projects/${overview.id}/analytics`);
  const evm = data.evm;
  const fl = data.flow;

  if (actionsEl) {
    actionsEl.innerHTML = `<span class="badge ${evm.verdict_level === 'ok' ? 'badge-green' : evm.verdict_level === 'danger' ? 'badge-red' : 'badge-amber'}">Valor Ganado PMI · Avance ${evm.pct_complete}%</span>`;
  }

  const fmtEur = (n) => `${Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} €`;
  const statusEntries = Object.entries(fl.status_counts || {});
  const maxSt = Math.max(...statusEntries.map(([, c]) => c), 1);

  root.innerHTML = `
    <!-- VEREDICTO PREDICTIVO EJECUTIVO -->
    <div class="banner ${evm.verdict_level === 'ok' ? 'banner-success' : evm.verdict_level === 'danger' ? 'banner-danger' : 'banner-warning'} mb-16">
      <strong>📈 Diagnóstico Predictivo EVM (${escapeHtml(overview.project_code)}):</strong> ${escapeHtml(evm.verdict)}
    </div>

    <!-- 4 INDICADORES PMI EARNED VALUE (EVM) -->
    <div class="grid grid-4 mb-16">
      <div class="stulz-kpi-card ${evm.cpi >= 0.95 ? 'accent-steel' : 'accent-red'}">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">CPI · Eficiencia Coste</span>
          <span class="badge ${evm.cpi >= 0.95 ? 'badge-green' : 'badge-red'}">${evm.cpi >= 1 ? '✓ Ahorro' : '▼ Desvío'}</span>
        </div>
        <div class="stulz-kpi-val">${evm.cpi.toFixed(2)}</div>
        <div class="stulz-kpi-meta">≥ 1.00 = dentro de coste (EV / AC)</div>
      </div>

      <div class="stulz-kpi-card ${evm.spi >= 0.95 ? 'accent-steel' : 'accent-red'}">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">SPI · Eficiencia Plazo</span>
          <span class="badge ${evm.spi >= 0.95 ? 'badge-green' : 'badge-amber'}">${evm.spi >= 1 ? '✓ En plazo' : '▼ Retraso'}</span>
        </div>
        <div class="stulz-kpi-val">${evm.spi.toFixed(2)}</div>
        <div class="stulz-kpi-meta">≥ 1.00 = al ritmo previsto (EV / PV)</div>
      </div>

      <div class="stulz-kpi-card accent-red">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">EAC · Coste Previsto Final</span>
          <span class="badge ${evm.vac >= 0 ? 'badge-green' : 'badge-red'}">${evm.vac >= 0 ? '✓ Bajo BAC' : '▲ Sobrecoste'}</span>
        </div>
        <div class="stulz-kpi-val" style="font-size:22px;">${fmtEur(evm.eac)}</div>
        <div class="stulz-kpi-meta">Presupuesto base (BAC): ${fmtEur(evm.bac)}</div>
      </div>

      <div class="stulz-kpi-card accent-steel">
        <div class="stulz-kpi-top">
          <span class="stulz-kpi-label">Avance Real Ponderado</span>
          <span class="badge badge-blue">${fl.done_tasks}/${fl.total_tasks} tareas</span>
        </div>
        <div class="stulz-kpi-val">${evm.pct_complete}<span class="stulz-kpi-unit">%</span></div>
        <div class="stulz-kpi-meta">Duración media tarea: ${fl.avg_cycle_days} días</div>
      </div>
    </div>

    <!-- BURNDOWN SVG + DISTRIBUCIÓN DE FLUJO -->
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🔥 Gráfico Burndown (Horas Restantes)</h3>
            <p class="card-sub">Comparativa entre el consumo ideal planificado y el avance real del proyecto</p>
          </div>
        </div>
        ${renderBurndownSvg(data.burndown)}
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">📊 Desglose de Flujo y Desviación EVM</h3>
            <p class="card-sub">Distribución actual de tareas y tabla de valores económicos internos</p>
          </div>
        </div>
        <div class="mb-12">
          ${
            statusEntries.length
              ? statusEntries
                  .map(
                    ([st, cnt]) => `
                  <div class="hbar-row">
                    <span style="font-weight:700;font-size:12px;">${escapeHtml(st)}</span>
                    <div class="hbar-track"><div class="hbar-fill" style="width:${Math.round((cnt / maxSt) * 100)}%;background:${st === 'DONE' ? '#059669' : st === 'BLOCKED' ? '#E30613' : '#181C22'};"></div></div>
                    <strong style="text-align:right;">${cnt}</strong>
                  </div>`
                  )
                  .join('')
              : '<div class="muted">Sin tareas registradas.</div>'
          }
        </div>
        <div style="border-top:1px solid var(--border);padding-top:10px;display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12.5px;">
          <div>Valor Planificado (PV): <strong>${fmtEur(evm.pv)}</strong></div>
          <div>Valor Ganado (EV): <strong>${fmtEur(evm.ev)}</strong></div>
          <div>Coste Real (AC): <strong>${fmtEur(evm.ac)}</strong></div>
          <div>Variación al Cierre (VAC): <strong style="color:${evm.vac < 0 ? '#E30613' : '#059669'};">${evm.vac >= 0 ? '+' : ''}${fmtEur(evm.vac)}</strong></div>
          <div>Tareas en Ruta Crítica: <strong>${fl.critical_tasks_count}</strong></div>
          <div>Horas (Real / Est.): <strong>${fl.total_actual_hours}h / ${fl.total_estimated_hours}h</strong></div>
        </div>
      </div>
    </div>
  `;
}
