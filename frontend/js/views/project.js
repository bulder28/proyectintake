import { apiFetch } from '../api.js';
import { PHASE_LABELS, escapeHtml, navigate, refreshSidebarProjects, showToast, state } from '../app.js';
import { renderM2Scope } from './m2_scope.js';
import { renderM3Planning } from './m3_planning.js';
import { renderM4Execution } from './m4_execution.js';
import { renderM5Closure } from './m5_closure.js';

const ORDERED_PHASES = [
  'M2_INITIATION',
  'M3_PLANNING',
  'M4_EXECUTION',
  'M5_UAT',
  'M5_DEPLOYMENT',
  'M5_HANDOFF',
  'M5_ADOPTION',
  'CLOSED',
];

export async function renderProjectView(root, projectId) {
  const overview = await apiFetch(`/api/projects/${projectId}/overview`);

  document.getElementById('page-title').textContent = `${overview.project_code} · ${overview.title}`;
  document.getElementById('page-subtitle').textContent = `Propietario: ${overview.business_owner} · Desarrollador: ${overview.assigned_developer} · Carril: ${overview.flow_track === 'FAST_TRACK' ? 'Ligero' : 'Completo'}`;

  // Sincronizar botón activo en la barra lateral
  document.querySelectorAll('.nav-item[data-route="module"]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.projectTab);
  });

  const currentIdx = ORDERED_PHASES.indexOf(overview.lifecycle_phase);
  const gate = overview.next_gate;

  root.innerHTML = `
    <div class="flex-between mb-12" style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:10px 14px;">
      <div class="flex">
        <strong style="font-size:13px;">Proyecto activo:</strong>
        <select id="project-inline-switcher" style="width:auto;min-width:300px;padding:6px 10px;">
          ${state.projects
            .map(
              (p) =>
                `<option value="${p.id}" ${p.id === overview.id ? 'selected' : ''}>${escapeHtml(p.project_code)} — ${escapeHtml(p.title)} (${escapeHtml(PHASE_LABELS[p.lifecycle_phase] || p.lifecycle_phase)})</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="flex">
        <span class="badge ${overview.flow_track === 'FAST_TRACK' ? 'badge-green' : 'badge-purple'}">${overview.flow_track === 'FAST_TRACK' ? '⚡ Carril Ligero' : '🏛️ Flujo Completo'}</span>
        <span class="badge badge-blue">Prioridad #${overview.portfolio_priority_rank}</span>
      </div>
    </div>

    <div class="stepper">
      ${ORDERED_PHASES.slice(0, 7)
        .map((ph, idx) => {
          const cls = idx < currentIdx || overview.lifecycle_phase === 'CLOSED' ? 'done' : idx === currentIdx ? 'current' : '';
          return `<div class="step-pill ${cls}">${escapeHtml(PHASE_LABELS[ph])}</div>`;
        })
        .join('')}
    </div>

    ${
      gate.next_phase
        ? `<div class="banner ${gate.can_advance ? 'banner-success' : 'banner-warning'}">
            <div class="flex-between">
              <div>
                <strong>${gate.can_advance ? '✅ Puerta de Revisión Lista:' : '🔒 Puerta de Revisión Bloqueada:'} ${escapeHtml(gate.gate_name)}</strong>
                ${
                  gate.blockers.length
                    ? `<ul style="margin:6px 0 0 18px;padding:0;">${gate.blockers.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
                    : `<div class="muted" style="color:inherit;margin-top:4px;">Todos los requisitos obligatorios están cumplidos. Puede avanzar a <strong>${escapeHtml(PHASE_LABELS[gate.next_phase])}</strong>.</div>`
                }
              </div>
              <button class="btn ${gate.can_advance ? 'btn-success' : 'btn-ghost'}" id="btn-advance-phase" ${gate.can_advance ? '' : 'disabled'}>
                Avanzar a ${escapeHtml(PHASE_LABELS[gate.next_phase])} →
              </button>
            </div>
          </div>`
        : `<div class="banner banner-success"><strong>🏁 Proyecto Cerrado y Auditado:</strong> Se completaron los 5 módulos, UAT Sign-Off, despliegue con rollback, handoff en 6 ejes, Acta SHA-256 y adopción operativa verificada.</div>`
    }

    <div class="tabs" id="project-tabs">
      <button class="tab-btn ${state.projectTab === 'm2' ? 'active' : ''}" data-tab="m2">Módulo 2 · Charter, Requisitos y RTM</button>
      <button class="tab-btn ${state.projectTab === 'm3' ? 'active' : ''}" data-tab="m3">Módulo 3 · Planificación, Costes y Planes</button>
      <button class="tab-btn ${state.projectTab === 'm4' ? 'active' : ''}" data-tab="m4">Módulo 4 · Ejecución y Control de Cambios</button>
      <button class="tab-btn ${state.projectTab === 'm5' ? 'active' : ''}" data-tab="m5">Módulo 5 · UAT, Despliegue, Handoff y Cierre</button>
    </div>

    <div id="project-tab-body"></div>
  `;

  root.querySelector('#project-inline-switcher')?.addEventListener('change', (e) => {
    navigate('project', { projectId: Number(e.target.value), tab: state.projectTab });
  });

  root.querySelector('#btn-advance-phase')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch(`/api/projects/${projectId}/advance-phase`, { method: 'POST' });
      showToast(`Gate superado: proyecto avanzado a ${PHASE_LABELS[res.lifecycle_phase] || res.lifecycle_phase}`, 'success');
      if (res.lifecycle_phase === 'M3_PLANNING') state.projectTab = 'm3';
      else if (res.lifecycle_phase === 'M4_EXECUTION') state.projectTab = 'm4';
      else if (res.lifecycle_phase.startsWith('M5_') || res.lifecycle_phase === 'CLOSED') state.projectTab = 'm5';
      await refreshSidebarProjects();
      await renderProjectView(root, projectId);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelectorAll('#project-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.projectTab = btn.dataset.tab;
      renderProjectView(root, projectId);
    });
  });

  const body = root.querySelector('#project-tab-body');
  const reloadAll = () => renderProjectView(root, projectId);

  if (state.projectTab === 'm2') await renderM2Scope(body, overview, reloadAll);
  else if (state.projectTab === 'm3') await renderM3Planning(body, overview, reloadAll);
  else if (state.projectTab === 'm4') await renderM4Execution(body, overview, reloadAll);
  else await renderM5Closure(body, overview, reloadAll);
}
