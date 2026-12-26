// Vista Resumen del Proyecto (Gráficos de Barras Horizontales + Mapa de Gates + Flujo de Actividad — Sin Donut/Velocímetros)

import { apiFetch } from '../api.js';
import { escapeHtml, getInitials, navigate } from '../app.js';

export async function renderSummaryView(root, overview, actionsEl) {
  const [exec, plan, audit] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/execution`),
    apiFetch(`/api/projects/${overview.id}/planning`),
    apiFetch(`/api/audit-logs?project_id=${overview.id}`),
  ]);

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="sum-go-timeline">📅 Cronograma</button>
    <button class="btn btn-primary btn-sm" id="sum-go-board">📌 Tablero Kanban</button>
  `;
  actionsEl.querySelector('#sum-go-timeline').addEventListener('click', () => navigate('timeline'));
  actionsEl.querySelector('#sum-go-board').addEventListener('click', () => navigate('board'));

  const tasks = exec.tasks || [];
  const total = tasks.length;
  const done = tasks.filter((t) => t.kanban_status === 'DONE').length;
  const inProg = tasks.filter((t) => ['IN_PROGRESS', 'CODE_REVIEW', 'QA_INTERNAL'].includes(t.kanban_status)).length;
  const blocked = tasks.filter((t) => t.kanban_status === 'BLOCKED').length;
  const todo = total - done - inProg - blocked;

  const pctDone = total ? Math.round((done / total) * 100) : 0;
  const ts = exec.time_summary;

  const statusBars = [
    { label: '✓ Hecho', count: done, color: 'var(--color-status-success)' },
    { label: '⚡ En curso / QA', count: inProg, color: 'var(--color-primary)' },
    { label: '📋 Por hacer', count: todo, color: '#8993a4' },
    { label: '⛔ Bloqueadas', count: blocked, color: 'var(--color-status-danger)' },
  ];

  const phases = [
    ['M2_INITIATION', 'M2 · Alcance'],
    ['M3_PLANNING', 'M3 · Plan'],
    ['M4_EXECUTION', 'M4 · Ejecución'],
    ['M5_UAT', 'M5 · UAT'],
    ['M5_DEPLOYMENT', 'M5 · Deploy'],
    ['M5_HANDOFF', 'M5 · Handoff'],
    ['M5_ADOPTION', 'M5 · Adopción'],
    ['CLOSED', 'Cerrado'],
  ];
  const pIdx = phases.findIndex(([k]) => k === overview.lifecycle_phase);

  root.innerHTML = `
    <div class="grid grid-4 mb-16">
      <div class="kpi-tile">
        <div class="kpi-icon-box" style="background:var(--green-soft);color:var(--green);">✓</div>
        <div><div class="kpi-num">${done} <span class="muted" style="font-size:13px;">/ ${total}</span></div><div class="kpi-lbl">Completadas (${pctDone}% del alcance)</div></div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-icon-box" style="background:var(--blue-soft);color:var(--blue);">⚡</div>
        <div><div class="kpi-num">${inProg}</div><div class="kpi-lbl">En Curso / Review / QA</div></div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-icon-box" style="background:var(--purple-soft);color:var(--purple);">⏱️</div>
        <div>
          <div class="kpi-num">${ts.actual_hours}h <span class="muted" style="font-size:13px;">/ ${ts.baseline_hours}h</span></div>
          <div class="kpi-lbl">Consumo: ${ts.percent_consumed}% (Umbral 85%)</div>
        </div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-icon-box" style="background:${blocked ? 'var(--red-soft)' : 'var(--amber-soft)'};color:${blocked ? 'var(--red)' : 'var(--amber-text)'};">🛡️</div>
        <div><div class="kpi-num">${exec.change_requests.length}</div><div class="kpi-lbl">Cambios CR (${blocked} bloqueadas)</div></div>
      </div>
    </div>

    <!-- Mapa de Fases y Gates -->
    <div class="card mb-16">
      <div class="card-header">
        <div><h3 class="card-title">Mapa del Ciclo de Vida y Puertas de Revisión (Gates)</h3><p class="card-sub">Progresión secuencial con bloqueos automáticos</p></div>
        <span class="muted">Metodología: <strong>${overview.delivery_methodology}</strong> · Objetivo Go-Live: <strong>${overview.target_go_live_date || 'Sin definir'}</strong></span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;">
        ${phases
          .map(([, lbl], idx) => {
            const doneStep = idx < pIdx || overview.lifecycle_phase === 'CLOSED';
            const curr = idx === pIdx && overview.lifecycle_phase !== 'CLOSED';
            return `<div style="padding:8px 6px;border-radius:4px;text-align:center;font-size:11.5px;font-weight:700;background:${
              doneStep ? 'var(--green-soft)' : curr ? 'var(--color-primary)' : 'var(--bg-subtle)'
            };color:${doneStep ? 'var(--green-text)' : curr ? '#fff' : 'var(--text-sub)'};border:1px solid ${
              curr ? 'var(--color-primary)' : 'var(--border)'
            };">${doneStep ? '✓ ' : curr ? '▶ ' : ''}${lbl}</div>`;
          })
          .join('')}
      </div>
    </div>

    <div class="grid grid-2 mb-16">
      <!-- Gráfico de Barras Horizontales de Estado (Percepción 2D precisa — WCAG 2.2) -->
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Distribución de Tareas por Estado (Barras)</h3><p class="card-sub">Comparación precisa por longitud con icono, etiqueta y cifra</p></div>
          <span class="badge badge-blue">Total: ${total}</span>
        </div>
        ${statusBars
          .map((b) => {
            const pct = total ? Math.round((b.count / total) * 100) : 0;
            return `
            <div class="hbar-row">
              <span style="font-weight:600;">${b.label}</span>
              <div class="hbar-track"><div class="hbar-fill" style="width:${pct}%;background:${b.color};"></div></div>
              <strong style="text-align:right;">${b.count} (${pct}%)</strong>
            </div>`;
          })
          .join('')}
      </div>

      <!-- Actividad Reciente -->
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Actividad Reciente y Auditoría</h3><p class="card-sub">Últimas transiciones, aprobaciones y cambios del proyecto</p></div>
        </div>
        <div style="max-height:210px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
          ${
            audit.length
              ? audit
                  .slice(0, 12)
                  .map(
                    (a) => `
                <div class="flex" style="align-items:flex-start;border-bottom:1px solid var(--border);padding-bottom:7px;">
                  <span class="avatar avatar-sm avatar-blue">${getInitials(a.actor_name)}</span>
                  <div style="flex:1;font-size:12.5px;">
                    <strong>${escapeHtml(a.actor_name)}</strong> · <span class="mono">${escapeHtml(a.action)}</span>
                    ${a.new_state ? `→ <span class="badge badge-blue">${escapeHtml(a.new_state)}</span>` : ''}
                    <div class="muted">${new Date(a.created_at).toLocaleString()}</div>
                  </div>
                </div>`
                  )
                  .join('')
              : '<div class="muted">Sin actividad reciente registrada.</div>'
          }
        </div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-header"><h3 class="card-title">Hitos SDLC y Presupuesto Interno</h3></div>
        <div class="mb-12">
          <div class="flex-between"><span>Presupuesto Base Interno</span><strong>$${plan.budget.total_cost.toLocaleString()} (${plan.budget.baseline_hours}h)</strong></div>
          <div class="progress-track mt-8">
            <div class="progress-fill ${ts.percent_consumed >= 100 ? 'danger' : ts.percent_consumed >= 85 ? 'warn' : 'ok'}" style="width:${Math.min(ts.percent_consumed, 100)}%"></div>
          </div>
        </div>
        ${plan.milestones
          .map(
            (m) => `<div class="flex-between" style="padding:6px 0;border-top:1px solid var(--border);">
              <div>◆ <strong>${escapeHtml(m.name)}</strong> <span class="muted">(${m.sdlc_phase})</span></div>
              <div class="flex"><span class="muted">${m.due_date}</span><span class="badge ${m.gate_status === 'PASSED' ? 'badge-green' : 'badge-amber'}">${m.gate_status === 'PASSED' ? '✓ ' : '⏳ '}${m.gate_status}</span></div>
            </div>`
          )
          .join('') || '<div class="muted">Sin hitos SDLC definidos aún.</div>'}
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">Requisitos del Próximo Gate Obligatorio</h3></div>
        ${
          overview.next_gate.next_phase
            ? overview.next_gate.blockers.length
              ? `<ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;">
                  ${overview.next_gate.blockers.map((b) => `<li style="color:var(--red-text);font-size:13px;">⛔ ${escapeHtml(b)}</li>`).join('')}
                </ul>`
              : `<div class="banner banner-success">✓ Todos los requisitos de <strong>${escapeHtml(overview.next_gate.gate_name)}</strong> están completos.</div>`
            : '<div class="banner banner-success">🏁 El proyecto ha completado todos sus gates y se encuentra cerrado.</div>'
        }
      </div>
    </div>
  `;
}
