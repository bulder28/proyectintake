import { apiFetch, clearAccessToken, getAccessToken, getActiveUserId, setAccessToken, setActiveUserId } from './api.js';
import { closeDrawer, openTaskDrawer } from './drawer.js';
import { isGuideModeEnabled, openHelpCenterModal, renderContextualHelpBanner, setGuideModeEnabled, syncGuideToggleButton } from './help_guide.js';
import { setupCommandPalette } from './command_palette.js';
import { setupFocusZoom } from './focus_zoom.js';
import { renderDashboard } from './views/dashboard.js';
import { renderIntakeView } from './views/intake.js';
import { renderCapacityView } from './views/capacity.js';
import { renderSettingsView } from './views/settings.js';
import { renderSummaryView } from './views/summary.js';
import { renderTimelineView } from './views/timeline.js';
import { renderBoardView } from './views/board.js';
import { renderBacklogView } from './views/backlog.js';
import { renderListView } from './views/list.js';
import { renderM2Scope } from './views/m2_scope.js';
import { renderCostsPlansView } from './views/costs_plans.js';
import { renderChangesView } from './views/changes.js';
import { renderUatView } from './views/uat.js';
import { renderReleasesView } from './views/releases.js';
import { renderAutomationsView } from './views/automations.js';
import { renderAnalyticsView } from './views/analytics.js';
import { renderCalendarView } from './views/calendar.js';
import { renderSlaQueuesView } from './views/sla_queues.js';
import { renderFormsBuilderView } from './views/forms_builder.js';
import { renderWikiView } from './views/wiki.js';
import { renderOkrsView } from './views/okrs.js';
import { INTAKE_CATEGORIES, guessCategoryForDepartment } from './intake_catalog.js';

export const state = {
  users: [],
  departments: [],
  currentUser: null,
  projects: [],
  activeProjectId: null,
  activeView: 'dashboard', // Inicia en Vista Inicial adaptada a cada Rol (Role-Based Home View)
  alerts: [],
  lastUpdated: null,
  dashboardDeptFilter: null,
  securityMode: { app_env: 'demo', demo_impersonation_allowed: true },
};

export const ROLE_LABELS = {
  DEPARTMENT_REQUESTER: 'Departamento',
  INTERNAL_DEVELOPER: 'Desarrollador',
  PMO_EXECUTIVE: 'PMO / Dirección',
};

export const PHASE_LABELS = {
  M2_INITIATION: 'M2 · Inicio y Requisitos',
  M3_PLANNING: 'M3 · Planificación',
  M4_EXECUTION: 'M4 · Ejecución',
  M5_UAT: 'M5 · Pruebas UAT',
  M5_DEPLOYMENT: 'M5 · Despliegue',
  M5_HANDOFF: 'M5 · Handoff y Acta',
  M5_ADOPTION: 'M5 · Adopción',
  CLOSED: 'Cerrado',
};

export const INTAKE_STATUS_LABELS = {
  DRAFT_PRELIMINARY: ['Borrador / Inv. Preliminar', 'badge-gray'],
  FIRST_REVIEW: ['Primera Revisión (PMO)', 'badge-amber'],
  RETURNED_FOR_CORRECTION: ['Devuelto para Corrección', 'badge-red'],
  SECOND_REVIEW: ['Segunda Revisión (Técnica)', 'badge-purple'],
  EXECUTIVE_APPROVAL: ['Aprobación Ejecutiva', 'badge-blue'],
  REJECTED: ['Rechazado', 'badge-red'],
  APPROVED_IN_PORTFOLIO: ['Aprobado en Cartera', 'badge-green'],
};

const GLOBAL_VIEWS = new Set(['dashboard', 'intake', 'forms', 'okrs', 'sla', 'capacity', 'automations', 'settings']);

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function getInitials(name) {
  const clean = String(name || 'US')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^A-Za-zÀ-ÿ0-9\s]/g, ' ')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (!parts.length) return 'US';
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.style.whiteSpace = 'pre-line';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 6500 : 3600);
}

export function openModal(title, htmlContent) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = htmlContent;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

export function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
}

const VIEW_LABELS = {
  dashboard: 'Inicio (Mi Perfil)',
  intake: 'Módulo 1 · Admisión',
  forms: 'Formularios y Portal',
  okrs: 'OKRs y Cartera',
  sla: 'Colas SLA',
  capacity: 'Capacidad Equipo',
  automations: 'Automatizaciones No-Code',
  settings: 'Configuración',
  summary: 'Resumen',
  timeline: 'Cronograma Gantt',
  calendar: 'Calendario Mensual',
  analytics: 'Analítica EVM, CFD y Control',
  wiki: 'Wiki y Procedimientos',
  board: 'Tablero Kanban',
  backlog: 'Backlog y Sprints',
  list: 'Lista de Tareas',
  m2: 'Requisitos y RTM',
  costs: 'Costes y Riesgos',
  changes: 'Control de Cambios',
  uat: 'Pruebas UAT',
  releases: 'Lanzamiento y Acta',
};

function _userStorageKey(suffix) {
  return `pi_u${state.currentUser?.id || 0}_${suffix}`;
}

export function getStarredProjects() {
  try {
    return JSON.parse(localStorage.getItem(_userStorageKey('starred')) || '[]');
  } catch {
    return [];
  }
}

export function toggleStarProject(pid) {
  const cur = new Set(getStarredProjects());
  if (cur.has(pid)) cur.delete(pid);
  else cur.add(pid);
  localStorage.setItem(_userStorageKey('starred'), JSON.stringify([...cur]));
  renderStarredAndRecent();
}

function recordRecentNav(view, pid) {
  try {
    const key = _userStorageKey('recent');
    const items = JSON.parse(localStorage.getItem(key) || '[]');
    const proj = state.projects.find((p) => p.id === pid);
    const entry = {
      view,
      pid: GLOBAL_VIEWS.has(view) ? null : pid,
      label: GLOBAL_VIEWS.has(view) ? VIEW_LABELS[view] || view : `${proj ? proj.project_code + ' · ' : ''}${VIEW_LABELS[view] || view}`,
    };
    const filtered = items.filter((x) => !(x.view === entry.view && x.pid === entry.pid));
    filtered.unshift(entry);
    localStorage.setItem(key, JSON.stringify(filtered.slice(0, 4)));
  } catch {
    /* noop */
  }
}

export function renderStarredAndRecent() {
  const starredBox = document.getElementById('sidebar-starred-list');
  const recentBox = document.getElementById('sidebar-recent-list');
  const starBtn = document.getElementById('btn-star-project');
  const starredIds = getStarredProjects();

  if (starBtn) {
    const isStarred = state.activeProjectId && starredIds.includes(state.activeProjectId);
    starBtn.textContent = isStarred ? '★' : '☆';
    starBtn.style.color = isStarred ? '#ff991f' : '';
  }

  if (starredBox) {
    const starredProjs = state.projects.filter((p) => starredIds.includes(p.id));
    starredBox.innerHTML = starredProjs.length
      ? starredProjs
          .map(
            (p) =>
              `<button class="side-item btn-star-nav" data-pid="${p.id}"><span class="si-ico" style="color:#ff991f;">★</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.project_code)} · ${escapeHtml(p.title)}</span></button>`
          )
          .join('')
      : '<div class="muted" style="padding:4px 10px;font-size:11.5px;">Pulsa ☆ en un proyecto para fijarlo aquí</div>';
    starredBox.querySelectorAll('.btn-star-nav').forEach((b) => {
      b.addEventListener('click', () => navigate('summary', { projectId: Number(b.dataset.pid) }));
    });
  }

  if (recentBox) {
    let recents = [];
    try {
      recents = JSON.parse(localStorage.getItem(_userStorageKey('recent')) || '[]');
    } catch {
      recents = [];
    }
    recentBox.innerHTML = recents.length
      ? recents
          .map(
            (r) =>
              `<button class="side-item btn-rec-nav" data-v="${r.view}" data-pid="${r.pid || ''}"><span class="si-ico">🕘</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(r.label)}</span></button>`
          )
          .join('')
      : '<div class="muted" style="padding:4px 10px;font-size:11.5px;">Sin visitas recientes</div>';
    recentBox.querySelectorAll('.btn-rec-nav').forEach((b) => {
      b.addEventListener('click', () => navigate(b.dataset.v, b.dataset.pid ? { projectId: Number(b.dataset.pid) } : {}));
    });
  }
}

export function renderSkeleton(root) {
  root.innerHTML = `
    <div class="grid grid-4 mb-16" aria-busy="true" aria-label="Cargando datos">
      ${[1, 2, 3, 4].map(() => `<div class="card"><div class="skeleton" style="height:14px;width:55%;margin-bottom:10px;"></div><div class="skeleton" style="height:28px;width:40%;"></div></div>`).join('')}
    </div>
    <div class="card">
      <div class="skeleton" style="height:18px;width:32%;margin-bottom:14px;"></div>
      <div class="skeleton" style="height:140px;width:100%;"></div>
    </div>`;
}

export function navigate(view, opts = {}) {
  state.activeView = view;
  if (opts.projectId) state.activeProjectId = Number(opts.projectId);
  renderCurrentView();
}

export async function refreshPortfolioState() {
  const dash = await apiFetch('/api/dashboard');
  state.projects = dash.projects || [];
  state.alerts = dash.alerts || [];

  // Notificaciones en campana superior
  const badge = document.getElementById('notif-badge');
  if (state.alerts.length > 0) {
    badge.textContent = String(state.alerts.length);
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }

  // Proyecto activo en selector de barra lateral
  if (!state.activeProjectId || !state.projects.some((p) => p.id === state.activeProjectId)) {
    state.activeProjectId = state.projects[0]?.id || null;
  }

  const sel = document.getElementById('sidebar-project-select');
  if (state.projects.length) {
    sel.innerHTML = state.projects
      .map((p) => `<option value="${p.id}">${escapeHtml(p.project_code)} · ${escapeHtml(p.title)}</option>`)
      .join('');
    sel.value = String(state.activeProjectId);
    const active = state.projects.find((p) => p.id === state.activeProjectId);
    const codeParts = active.project_code.split('-');
    const shortBadge = codeParts[codeParts.length - 1].slice(0, 4);
    document.getElementById('sidebar-proj-avatar').textContent = shortBadge;
    document.getElementById('sidebar-proj-subtitle').textContent = `${PHASE_LABELS[active.lifecycle_phase] || active.lifecycle_phase} · ${active.delivery_methodology}`;
    const mini = document.getElementById('sidebar-gate-mini');
    if (active.next_gate.next_phase) {
      mini.innerHTML = active.next_gate.can_advance
        ? `<div class="gate-led-row"><span class="gate-led ok"></span><span><strong>Gate listo:</strong> ${escapeHtml(PHASE_LABELS[active.next_gate.next_phase])}</span></div>`
        : `<div class="gate-led-row"><span class="gate-led warn"></span><span><strong>Próximo Gate:</strong> ${active.next_gate.blockers.length} pendiente(s)</span></div>`;
    } else {
      mini.innerHTML = '<div class="gate-led-row"><span class="gate-led ok"></span><span><strong>Proyecto cerrado y auditado</strong></span></div>';
    }
  } else {
    sel.innerHTML = '<option value="">Sin proyectos aprobados</option>';
    document.getElementById('sidebar-proj-subtitle').textContent = 'Cree una solicitud en M1';
    document.getElementById('sidebar-gate-mini').textContent = 'Sin proyectos en cartera';
  }
}

function renderGateStrip(overview) {
  const strip = document.getElementById('project-gate-strip');
  if (!overview) {
    strip.classList.add('hidden');
    return;
  }
  strip.classList.remove('hidden');
  const gate = overview.next_gate;
  if (!gate.next_phase) {
    strip.className = 'gate-strip closed';
    strip.innerHTML = `<div><strong>🏁 Proyecto Cerrado y Auditado</strong> · Cumple todos los controles de UAT, Rollback, Handoff en 6 ejes, Acta SHA-256 y Adopción.</div>`;
    return;
  }

  strip.className = `gate-strip ${gate.can_advance ? 'ready' : 'blocked'}`;
  strip.innerHTML = `
    <div style="flex:1;min-width:260px;">
      <strong>${gate.can_advance ? '✅ Puerta de Revisión Lista:' : '🔒 Control de Fase Activo:'} ${escapeHtml(gate.gate_name)}</strong>
      ${
        gate.blockers.length
          ? `<div class="muted" style="color:var(--amber-text);margin-top:2px;">• ${escapeHtml(gate.blockers.slice(0, 2).join(' · '))}${gate.blockers.length > 2 ? ` (+${gate.blockers.length - 2} más)` : ''}</div>`
          : `<div class="muted" style="color:var(--green-text);margin-top:2px;">Todos los criterios obligatorios verificados. Listo para avanzar.</div>`
      }
    </div>
    <button class="btn ${gate.can_advance ? 'btn-success' : 'btn-outline'} btn-sm" id="btn-strip-advance" ${gate.can_advance ? '' : 'disabled'}>
      Avanzar a ${escapeHtml(PHASE_LABELS[gate.next_phase])} →
    </button>
  `;

  strip.querySelector('#btn-strip-advance')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/advance-phase`, { method: 'POST' });
      showToast(`Gate superado → ${PHASE_LABELS[res.lifecycle_phase] || res.lifecycle_phase}`, 'success');
      renderCurrentView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

export async function renderCurrentView() {
  const root = document.getElementById('view-root');
  renderSkeleton(root);

  await refreshPortfolioState();
  recordRecentNav(state.activeView, state.activeProjectId);
  renderStarredAndRecent();

  state.lastUpdated = new Date();
  const freshEl = document.getElementById('last-updated-pill');
  if (freshEl) freshEl.textContent = `Actualizado: ${state.lastUpdated.toLocaleTimeString()}`;

  // Resaltar menú lateral
  document.querySelectorAll('.side-item[data-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === state.activeView);
  });

  const bc = document.getElementById('breadcrumbs');
  const titleEl = document.getElementById('page-title');
  const badgesEl = document.getElementById('header-badges');
  const actionsEl = document.getElementById('workspace-actions');
  badgesEl.innerHTML = '';
  actionsEl.innerHTML = '';

  const isGlobal = GLOBAL_VIEWS.has(state.activeView);
  renderContextualHelpBanner(state.activeView);

  try {
    if (isGlobal) {
      renderGateStrip(null);
      if (state.activeView === 'dashboard') {
        bc.textContent = `ProyectIntake / Inicio · ${ROLE_LABELS[state.currentUser?.role] || ''}`;
        titleEl.textContent = `Inicio — ${ROLE_LABELS[state.currentUser?.role] || 'Cartera'}`;
        await renderDashboard(root, actionsEl);
      } else if (state.activeView === 'intake') {
        bc.textContent = 'ProyectIntake / Módulo 1';
        titleEl.textContent = 'Admisión de Proyectos (Project Intake)';
        await renderIntakeView(root, actionsEl);
      } else if (state.activeView === 'forms') {
        bc.textContent = 'ProyectIntake / Portal de Autoservicio';
        titleEl.textContent = 'Formularios a Medida y Portal por Departamento';
        await renderFormsBuilderView(root, actionsEl);
      } else if (state.activeView === 'okrs') {
        bc.textContent = 'ProyectIntake / Estrategia y Dirección';
        titleEl.textContent = 'Objetivos Estratégicos (OKRs) y Roadmap de Cartera';
        await renderOkrsView(root, actionsEl);
      } else if (state.activeView === 'sla') {
        bc.textContent = 'ProyectIntake / Acuerdos de Nivel de Servicio';
        titleEl.textContent = 'Colas SLA Visuales con Cuenta Atrás';
        await renderSlaQueuesView(root, actionsEl);
      } else if (state.activeView === 'capacity') {
        bc.textContent = 'ProyectIntake / Recursos';
        titleEl.textContent = 'Capacidad Consolidada del Equipo';
        await renderCapacityView(root, actionsEl);
      } else if (state.activeView === 'automations') {
        bc.textContent = 'ProyectIntake / Automatización';
        titleEl.textContent = 'Motor de Automatizaciones No-Code';
        await renderAutomationsView(root, actionsEl);
      } else if (state.activeView === 'settings') {
        bc.textContent = 'ProyectIntake / Administración';
        titleEl.textContent = 'Umbrales, Integraciones y Auditoría';
        await renderSettingsView(root, actionsEl);
      }
      return;
    }

    // Vistas de espacio de proyecto
    if (!state.activeProjectId) {
      renderGateStrip(null);
      bc.textContent = 'Proyectos / Sin seleccionar';
      titleEl.textContent = 'Sin proyectos aprobados en cartera';
      root.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon" aria-hidden="true">📥</div>
          <h3 class="empty-state-title">Aún no hay proyectos aprobados en cartera</h3>
          <p class="empty-state-desc">Cuando una solicitud supere la evaluación en el Módulo 1 aparecerá aquí con su código único, tablero Kanban, cronograma Gantt, UAT y acta SHA-256.</p>
          <button class="btn btn-primary" id="btn-empty-intake">Ir a Admisión (Módulo 1) →</button>
        </div>`;
      root.querySelector('#btn-empty-intake')?.addEventListener('click', () => navigate('intake'));
      return;
    }

    const overview = await apiFetch(`/api/projects/${state.activeProjectId}/overview`);
    renderGateStrip(overview);

    const viewTitles = {
      summary: 'Resumen del Proyecto',
      timeline: 'Cronograma (Gantt · Ruta Crítica CPM)',
      calendar: 'Calendario Mensual de Entregas e Hitos',
      analytics: 'Analítica · EVM, Velocidad, CFD y Gráfica de Control',
      wiki: 'Base de Conocimiento · Wiki y Procedimientos',
      board: 'Tablero Kanban Pro (Swimlanes y WIP)',
      backlog: 'Backlog y Sprints Scrum',
      list: 'Lista Pro tipo Excel (Edición Inline)',
      m2: 'Módulo 2 · Alcance, Requisitos y RTM',
      costs: 'Módulo 3 · Costes Internos, Riesgos y Planes',
      changes: 'Módulo 4 · Escudo de Control de Cambios',
      uat: 'Módulo 5 · Pruebas UAT (6 Pasos) y Sign-Off',
      releases: 'Módulo 5 · Lanzamiento, Handoff, Acta y Adopción',
    };

    bc.textContent = `Proyectos / ${overview.project_code} · ${overview.title}`;
    titleEl.textContent = viewTitles[state.activeView] || overview.title;
    badgesEl.innerHTML = `
      <span class="badge ${overview.flow_track === 'FAST_TRACK' ? 'badge-green' : 'badge-purple'}">${overview.flow_track === 'FAST_TRACK' ? '⚡ Ligero' : '🏛️ Completo'}</span>
      <span class="badge badge-blue">📌 ${escapeHtml(PHASE_LABELS[overview.lifecycle_phase] || overview.lifecycle_phase)}</span>
      ${overview.scope_baseline_locked ? '<span class="badge badge-amber">🛡️ Alcance Bloqueado</span>' : ''}
    `;

    const reload = () => renderCurrentView();

    if (state.activeView === 'summary') await renderSummaryView(root, overview, actionsEl, reload);
    else if (state.activeView === 'timeline') await renderTimelineView(root, overview, actionsEl, reload);
    else if (state.activeView === 'calendar') await renderCalendarView(root, overview, actionsEl, reload);
    else if (state.activeView === 'analytics') await renderAnalyticsView(root, overview, actionsEl, reload);
    else if (state.activeView === 'wiki') await renderWikiView(root, overview, actionsEl, reload);
    else if (state.activeView === 'board') await renderBoardView(root, overview, actionsEl, reload);
    else if (state.activeView === 'backlog') await renderBacklogView(root, overview, actionsEl, reload);
    else if (state.activeView === 'list') await renderListView(root, overview, actionsEl, reload);
    else if (state.activeView === 'm2') await renderM2Scope(root, overview, reload);
    else if (state.activeView === 'costs') await renderCostsPlansView(root, overview, actionsEl, reload);
    else if (state.activeView === 'changes') await renderChangesView(root, overview, actionsEl, reload);
    else if (state.activeView === 'uat') await renderUatView(root, overview, actionsEl, reload);
    else if (state.activeView === 'releases') await renderReleasesView(root, overview, actionsEl, reload);
  } catch (err) {
    showToast(err.message, 'error');
    root.innerHTML = `
      <div class="banner banner-danger flex-between">
        <div><strong>⚠️ No se pudo cargar la vista:</strong> ${escapeHtml(err.message)}</div>
        <button class="btn btn-outline btn-sm" id="btn-retry-view">🔄 Reintentar</button>
      </div>`;
    root.querySelector('#btn-retry-view')?.addEventListener('click', () => renderCurrentView());
  }
}

// ==================== MODAL UNIVERSAL "+ CREAR" ESTILO JIRA ====================
export function openGlobalCreateModal(defaultType = 'task', intakeDraft = null) {
  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const activeProj = state.projects.find((p) => p.id === state.activeProjectId);

  openModal(
    'Crear elemento en ProyectIntake',
    `
    <div class="form-group">
      <label>Tipo de elemento a crear</label>
      <select id="global-create-type">
        <option value="task" ${defaultType === 'task' ? 'selected' : ''}>✅ Tarea EDT / Incidencia (en proyecto activo)</option>
        <option value="cr" ${defaultType === 'cr' ? 'selected' : ''}>🛡️ Solicitud de Cambio — Escudo de Alcance (Módulo 4)</option>
        <option value="intake" ${defaultType === 'intake' ? 'selected' : ''}>📥 Nueva Solicitud de Digitalización (Módulo 1)</option>
      </select>
    </div>
    <div id="global-create-fields"></div>
    `
  );

  const renderFields = () => {
    const kind = document.getElementById('global-create-type').value;
    const box = document.getElementById('global-create-fields');
    if (kind === 'task') {
      if (!activeProj) {
        box.innerHTML = '<div class="banner banner-warning">Seleccione o apruebe un proyecto primero.</div>';
        return;
      }
      box.innerHTML = `
        <form id="gc-task-form">
          <div class="muted mb-12">Proyecto: <strong>${escapeHtml(activeProj.project_code)} — ${escapeHtml(activeProj.title)}</strong></div>
          <div class="form-grid">
            <div class="form-group full"><label>Resumen / Título *</label><input type="text" name="title" required placeholder="Ej. Implementar validación de sesiones JWT" /></div>
            <div class="form-group full"><label>Descripción</label><textarea name="description"></textarea></div>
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
            <div class="form-group"><label>Estimación (horas) *</label><input type="number" step="0.5" min="0.5" name="estimated_hours" value="6" required /></div>
            <div class="form-group"><label>Fecha inicio *</label><input type="date" name="start_date" value="${today}" required /></div>
            <div class="form-group"><label>Fecha vencimiento *</label><input type="date" name="end_date" value="${nextWeek}" required /></div>
            <div class="form-group full">
              <label class="check-row"><input type="checkbox" name="is_critical_bugfix" /> Es corrección de error crítico (permitida tras congelación / línea base)</label>
            </div>
          </div>
          <div class="flex mt-12"><button type="submit" class="btn btn-primary">Crear Tarea</button></div>
        </form>`;
      document.getElementById('gc-task-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${activeProj.id}/planning/tasks`, {
            method: 'POST',
            body: {
              title: fd.get('title'),
              description: fd.get('description'),
              sdlc_phase: fd.get('sdlc_phase'),
              start_date: fd.get('start_date'),
              end_date: fd.get('end_date'),
              estimated_hours: Number(fd.get('estimated_hours')),
              is_critical_bugfix: fd.get('is_critical_bugfix') === 'on',
            },
          });
          closeModal();
          showToast('Tarea creada correctamente', 'success');
          renderCurrentView();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    } else if (kind === 'cr') {
      if (!activeProj) {
        box.innerHTML = '<div class="banner banner-warning">Seleccione un proyecto primero.</div>';
        return;
      }
      box.innerHTML = `
        <form id="gc-cr-form">
          <div class="muted mb-12">Proyecto: <strong>${escapeHtml(activeProj.project_code)}</strong> · Consultará automáticamente la RTM.</div>
          <div class="form-group"><label>Título del cambio *</label><input type="text" name="title" required /></div>
          <div class="form-group"><label>Descripción detallada *</label><textarea name="description" required></textarea></div>
          <div class="form-group"><label>Justificación de negocio *</label><textarea name="justification" required></textarea></div>
          <button type="submit" class="btn btn-warning">Enviar Solicitud de Cambio</button>
        </form>`;
      document.getElementById('gc-cr-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const res = await apiFetch(`/api/projects/${activeProj.id}/execution/change-requests`, {
            method: 'POST',
            body: { title: fd.get('title'), description: fd.get('description'), justification: fd.get('justification'), affected_requirement_ids: [] },
          });
          closeModal();
          showToast(`Solicitud ${res.cr_code} registrada`, 'success');
          navigate('changes');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    } else {
      const availDepts =
        state.currentUser?.role === 'DEPARTMENT_REQUESTER' && state.currentUser?.department_id
          ? state.departments.filter((d) => d.id === state.currentUser.department_id)
          : state.departments;
      const defDept = availDepts.find((d) => d.id === state.currentUser?.department_id) || availDepts[0];
      const defCatId = guessCategoryForDepartment(defDept?.name || '');
      box.innerHTML = `
        <form id="gc-intake-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Departamento *</label>
              <select name="department_id" id="gc-in-dept">
                ${availDepts
                  .map((d) => `<option value="${d.id}" data-name="${escapeHtml(d.name)}" ${d.id === defDept?.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-group"><label>Deptos afectados</label><input type="number" min="1" name="affected_departments_count" id="gc-in-dcnt" value="1" /></div>
            <div class="form-group">
              <label>Categoría cotidiana *</label>
              <select id="gc-in-cat">
                ${INTAKE_CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === defCatId ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Causa / Caso de uso *</label>
              <select id="gc-in-cause"></select>
            </div>
            <div class="form-group full"><label>Título de la iniciativa *</label><input type="text" name="title" id="gc-in-title" required value="${escapeHtml(intakeDraft?.title || '')}" /></div>
            <div class="form-group full"><label>Problema operativo *</label><textarea name="problem_description" id="gc-in-prob" required>${escapeHtml(intakeDraft?.problem_description || '')}</textarea></div>
            <div class="form-group"><label>Ahorro de tiempo *</label><input type="text" name="business_case_time_saved" id="gc-in-time" required value="${escapeHtml(intakeDraft?.business_case_time_saved || '')}" /></div>
            <div class="form-group"><label>Valor añadido</label><input type="text" name="business_case_value_added" id="gc-in-val" value="${escapeHtml(intakeDraft?.business_case_value_added || '')}" /></div>
            <div class="form-group"><label>Mitigación de riesgos</label><input type="text" name="business_case_risk_mitigation" id="gc-in-risk" value="${escapeHtml(intakeDraft?.business_case_risk_mitigation || '')}" /></div>
            <div class="form-group"><label>Usuarios UAT (coma) *</label><input type="text" name="expected_end_users" id="gc-in-uat" required /></div>
          </div>
          <button type="submit" class="btn btn-primary mt-8">Crear Borrador en Módulo 1</button>
        </form>`;

      const gcCat = document.getElementById('gc-in-cat');
      const gcCause = document.getElementById('gc-in-cause');
      const gcDept = document.getElementById('gc-in-dept');
      const applyGcCause = (catId, causeId) => {
        const cat = INTAKE_CATEGORIES.find((c) => c.id === catId) || INTAKE_CATEGORIES[0];
        const cause = cat.causes.find((x) => x.id === causeId) || cat.causes[0];
        document.getElementById('gc-in-title').value = cause.title;
        document.getElementById('gc-in-prob').value = cause.problem;
        document.getElementById('gc-in-time').value = cause.timeSaved;
        document.getElementById('gc-in-val').value = cause.valueAdded;
        document.getElementById('gc-in-risk').value = cause.riskMitigation;
        document.getElementById('gc-in-dcnt').value = String(cause.affectedDepts || 1);
        document.getElementById('gc-in-uat').value = (cat.defaultUsers || []).join(', ');
      };
      const fillGcCauses = (catId) => {
        const cat = INTAKE_CATEGORIES.find((c) => c.id === catId) || INTAKE_CATEGORIES[0];
        gcCause.innerHTML = cat.causes.map((c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join('');
        applyGcCause(cat.id, cat.causes[0].id);
      };
      gcCat.addEventListener('change', () => fillGcCauses(gcCat.value));
      gcCause.addEventListener('change', () => applyGcCause(gcCat.value, gcCause.value));
      gcDept.addEventListener('change', () => {
        const opt = gcDept.options[gcDept.selectedIndex];
        const cId = guessCategoryForDepartment(opt?.dataset?.name || '');
        gcCat.value = cId;
        fillGcCauses(cId);
      });
      if (!intakeDraft?.title) fillGcCauses(defCatId);

      document.getElementById('gc-intake-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch('/api/intakes', {
            method: 'POST',
            body: {
              department_id: Number(fd.get('department_id')),
              title: fd.get('title'),
              problem_description: fd.get('problem_description'),
              business_case_time_saved: fd.get('business_case_time_saved'),
              business_case_value_added: fd.get('business_case_value_added') || '',
              business_case_risk_mitigation: fd.get('business_case_risk_mitigation') || '',
              expected_end_users: String(fd.get('expected_end_users') || '').split(',').map((x) => x.trim()).filter(Boolean),
              affected_departments_count: Number(fd.get('affected_departments_count') || 1),
            },
          });
          closeModal();
          showToast('Borrador de solicitud creado en Módulo 1', 'success');
          navigate('intake');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  };

  document.getElementById('global-create-type').addEventListener('change', renderFields);
  renderFields();
}

// ==================== BÚSQUEDA GLOBAL (CTRL+K) ====================
function setupGlobalSearch() {
  const input = document.getElementById('global-search-input');
  const drop = document.getElementById('global-search-results');
  let timer = null;

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      drop.classList.add('hidden');
      closeDrawer();
      closeModal();
    }
  });

  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) {
      drop.classList.add('hidden');
      return;
    }
    timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
        const total = res.projects.length + res.tasks.length + res.requirements.length + res.intakes.length + res.change_requests.length;
        if (!total) {
          drop.innerHTML = '<div class="muted" style="padding:10px;">Sin resultados para esta búsqueda.</div>';
        } else {
          drop.innerHTML = `
            ${res.tasks.length ? `<div class="search-group-title">Tareas / Incidencias</div>${res.tasks.map((t) => `<div class="search-hit" data-kind="task" data-pid="${t.project_id}" data-id="${t.id}"><span><strong>${escapeHtml(t.key)}</strong> ${escapeHtml(t.title)}</span><span class="badge badge-blue">${t.status}</span></div>`).join('')}` : ''}
            ${res.projects.length ? `<div class="search-group-title">Proyectos</div>${res.projects.map((p) => `<div class="search-hit" data-kind="project" data-pid="${p.id}"><span><strong>${escapeHtml(p.code)}</strong> ${escapeHtml(p.title)}</span><span class="badge badge-gray">${p.phase}</span></div>`).join('')}` : ''}
            ${res.requirements.length ? `<div class="search-group-title">Requisitos RTM</div>${res.requirements.map((r) => `<div class="search-hit" data-kind="req" data-pid="${r.project_id}"><span><strong>${escapeHtml(r.code)}</strong> ${escapeHtml(r.title)}</span><span class="badge badge-purple">${r.priority}</span></div>`).join('')}` : ''}
            ${res.change_requests.length ? `<div class="search-group-title">Solicitudes de Cambio</div>${res.change_requests.map((c) => `<div class="search-hit" data-kind="cr" data-pid="${c.project_id}"><span><strong>${escapeHtml(c.code)}</strong> ${escapeHtml(c.title)}</span><span class="badge badge-amber">${c.status}</span></div>`).join('')}` : ''}
            ${res.intakes.length ? `<div class="search-group-title">Solicitudes Módulo 1</div>${res.intakes.map((i) => `<div class="search-hit" data-kind="intake"><span>#${i.id} ${escapeHtml(i.title)}</span><span class="badge badge-gray">${i.status}</span></div>`).join('')}` : ''}
          `;
          drop.querySelectorAll('.search-hit').forEach((el) => {
            el.addEventListener('click', () => {
              drop.classList.add('hidden');
              input.value = '';
              const kind = el.dataset.kind;
              if (kind === 'task') {
                state.activeProjectId = Number(el.dataset.pid);
                openTaskDrawer(Number(el.dataset.pid), Number(el.dataset.id), () => renderCurrentView());
              } else if (kind === 'project') {
                navigate('summary', { projectId: Number(el.dataset.pid) });
              } else if (kind === 'req') {
                navigate('m2', { projectId: Number(el.dataset.pid) });
              } else if (kind === 'cr') {
                navigate('changes', { projectId: Number(el.dataset.pid) });
              } else {
                navigate('intake');
              }
            });
          });
        }
        drop.classList.remove('hidden');
      } catch {
        drop.classList.add('hidden');
      }
    }, 180);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.global-search-wrap')) drop.classList.add('hidden');
  });
}

async function bootstrap() {
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  document.getElementById('drawer-backdrop').addEventListener('click', closeDrawer);

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    document.getElementById('jira-body').classList.toggle('sidebar-collapsed');
  });
  document.getElementById('brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    navigate('dashboard');
  });
  document.getElementById('btn-global-create').addEventListener('click', () => openGlobalCreateModal('task'));
  document.getElementById('btn-side-templates')?.addEventListener('click', () => openTemplatesModal());
  document.getElementById('btn-notif-bell').addEventListener('click', () => {
    const html = state.alerts.length
      ? state.alerts.map((a) => `<div class="banner banner-warning"><strong>[${escapeHtml(a.alert_type)}]</strong> ${escapeHtml(a.message)}</div>`).join('')
      : '<div class="banner banner-success">Sin alertas críticas activas en cartera.</div>';
    openModal('Centro de Alertas y Supervisión', html + '<button class="btn btn-outline btn-sm" id="btn-go-outbox">Ver Bandeja de Notificaciones →</button>');
    document.getElementById('btn-go-outbox').addEventListener('click', () => {
      closeModal();
      navigate('settings');
    });
  });

  document.querySelectorAll('.side-item[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });
  document.querySelectorAll('.side-group-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const grp = btn.closest('.side-group');
      const collapsed = grp.classList.toggle('collapsed');
      btn.setAttribute('aria-expanded', String(!collapsed));
      const chev = btn.querySelector('.grp-chev');
      if (chev) chev.textContent = collapsed ? '▸' : '▾';
    });
  });
  document.getElementById('btn-star-project')?.addEventListener('click', () => {
    if (state.activeProjectId) toggleStarProject(state.activeProjectId);
  });
  document.getElementById('sidebar-project-select').addEventListener('change', (e) => {
    if (e.target.value) {
      state.activeProjectId = Number(e.target.value);
      if (GLOBAL_VIEWS.has(state.activeView)) state.activeView = 'summary';
      renderCurrentView();
    }
  });

  setupGlobalSearch();
  setupCommandPalette();
  setupFocusZoom();
  syncGuideToggleButton();

  // Tema Claro / Oscuro STULZ persistido
  const applyTheme = (theme) => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('pi_theme', theme);
    const tBtn = document.getElementById('btn-toggle-theme');
    if (tBtn) {
      tBtn.innerHTML =
        theme === 'dark'
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
    }
  };
  applyTheme(localStorage.getItem('pi_theme') || 'light');
  document.getElementById('btn-toggle-theme')?.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // Modo Pantalla Completa Industrial (auto-apertura + botón "Salir pantalla completa" siempre visible)
  const fsBtn = document.getElementById('btn-toggle-fullscreen');
  let userExitedFullscreen = false;

  const isInFullscreen = () =>
    Boolean(document.fullscreenElement || window.innerHeight >= screen.height - 2);

  const syncFsBtn = () => {
    if (!fsBtn) return;
    const isFs = Boolean(document.fullscreenElement);
    if (isFs) {
      fsBtn.textContent = '✕ Salir pantalla completa';
      fsBtn.title = 'Salir del modo pantalla completa (Esc)';
      fsBtn.classList.add('is-fullscreen-active');
    } else {
      fsBtn.textContent = '⛶ Pantalla completa';
      fsBtn.title = 'Abrir aplicación en pantalla completa';
      fsBtn.classList.remove('is-fullscreen-active');
    }
  };

  const enterFullscreenSafe = async () => {
    if (document.fullscreenElement || userExitedFullscreen) return;
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Los navegadores modernos requieren un primer clic del usuario si no se abre con --start-fullscreen
    }
    syncFsBtn();
  };

  fsBtn?.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    try {
      if (!document.fullscreenElement) {
        userExitedFullscreen = false;
        await document.documentElement.requestFullscreen();
      } else {
        userExitedFullscreen = true;
        await document.exitFullscreen();
      }
    } catch {
      showToast('Usa F11 o el lanzador abrir_stulz_pantalla_completa.bat para pantalla completa nativa', 'info');
    }
    syncFsBtn();
  });

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) {
      userExitedFullscreen = true;
    }
    syncFsBtn();
  });

  // Intento automático al abrir + activación fluida en la primera interacción si el navegador bloqueó el arranque directo
  enterFullscreenSafe();
  const autoFsOnce = () => {
    if (!document.fullscreenElement && !userExitedFullscreen && !isInFullscreen()) {
      enterFullscreenSafe();
    }
    document.removeEventListener('pointerdown', autoFsOnce, true);
  };
  document.addEventListener('pointerdown', autoFsOnce, true);
  syncFsBtn();

  document.getElementById('btn-toggle-guide')?.addEventListener('click', () => {
    setGuideModeEnabled(!isGuideModeEnabled());
    syncGuideToggleButton();
    renderContextualHelpBanner(state.activeView);
  });
  document.getElementById('btn-help-center')?.addEventListener('click', () => openHelpCenterModal('tour'));

  const secMode = await apiFetch('/api/security/mode').catch(() => ({
    app_env: 'production',
    demo_impersonation_allowed: false,
  }));
  state.securityMode = secMode;

  const topbarEl = document.getElementById('app-topbar');
  const bodyEl = document.getElementById('jira-body');
  const gateEl = document.getElementById('login-gate');
  const switcher = document.getElementById('role-switcher');
  const sessionLabel = document.getElementById('user-session-label');
  const logoutBtn = document.getElementById('btn-logout');

  const showAppShell = () => {
    gateEl?.classList.add('hidden');
    topbarEl?.classList.remove('hidden');
    bodyEl?.classList.remove('hidden');
  };

  const showLoginGateOnly = () => {
    topbarEl?.classList.add('hidden');
    bodyEl?.classList.add('hidden');
    gateEl?.classList.remove('hidden');
    setTimeout(() => document.getElementById('login-email')?.focus(), 50);
  };

  const syncAvatar = () => {
    if (!state.currentUser) return;
    const chip = document.getElementById('user-avatar-chip');
    chip.textContent = getInitials(state.currentUser.full_name);
    chip.className = `avatar ${
      state.currentUser.role === 'INTERNAL_DEVELOPER'
        ? 'avatar-blue'
        : state.currentUser.role === 'PMO_EXECUTIVE'
        ? 'avatar-purple'
        : 'avatar-green'
    }`;
    if (sessionLabel) {
      sessionLabel.textContent = `${state.currentUser.full_name.split('(')[0].trim()} · ${state.currentUser.department_name || ROLE_LABELS[state.currentUser.role] || state.currentUser.role}`;
    }
  };

  if (!secMode.demo_impersonation_allowed) {
    // Autenticación Corporativa Obligatoria nada más entrar (Bearer Token)
    switcher.classList.add('hidden');
    sessionLabel?.classList.remove('hidden');
    logoutBtn?.classList.remove('hidden');

    const ensureProductionSession = () =>
      new Promise((resolve) => {
        const form = document.getElementById('login-gate-form');
        const errBox = document.getElementById('login-gate-error');
        showLoginGateOnly();
        form.onsubmit = async (ev) => {
          ev.preventDefault();
          errBox.classList.add('hidden');
          const fd = new FormData(form);
          try {
            const res = await apiFetch('/api/auth/login', {
              method: 'POST',
              body: { email: String(fd.get('email') || ''), password: String(fd.get('password') || '') },
            });
            setAccessToken(res.access_token);
            state.currentUser = res.user;
            form.reset();
            showAppShell();
            resolve(res.user);
          } catch (err) {
            errBox.textContent = err.message || 'Credenciales inválidas. Verifica tu correo y contraseña.';
            errBox.classList.remove('hidden');
          }
        };
      });

    if (getAccessToken()) {
      try {
        state.currentUser = await apiFetch('/api/auth/me');
        showAppShell();
      } catch {
        clearAccessToken();
        await ensureProductionSession();
      }
    } else {
      await ensureProductionSession();
    }

    state.departments = await apiFetch('/api/departments');
    state.users = [state.currentUser];
    syncAvatar();

    logoutBtn?.addEventListener('click', () => {
      clearAccessToken();
      window.location.reload();
    });
  } else {
    // Modo Demo Local explícito (solo si el administrador arranca con APP_ENV=demo y ALLOW_DEMO_IMPERSONATION=true)
    showAppShell();
    clearAccessToken();
    const [users, departments] = await Promise.all([apiFetch('/api/demo-users'), apiFetch('/api/departments')]);
    state.users = users;
    state.departments = departments;

    const savedId = getActiveUserId();
    const initialUser = users.find((u) => u.id === savedId) || users.find((u) => u.role === 'INTERNAL_DEVELOPER') || users[0];
    if (initialUser) {
      setActiveUserId(initialUser.id);
      state.currentUser = initialUser;
    }

    switcher.innerHTML = users
      .map((u) => `<option value="${u.id}">${escapeHtml(u.full_name.split('(')[0].trim())} (${ROLE_LABELS[u.role]})</option>`)
      .join('');
    switcher.value = String(state.currentUser.id);
    syncAvatar();

    switcher.addEventListener('change', () => {
      const selected = state.users.find((u) => u.id === Number(switcher.value));
      if (selected) {
        clearAccessToken();
        state.currentUser = selected;
        state.activeProjectId = null;
        state.dashboardDeptFilter = null;
        setActiveUserId(selected.id);
        syncAvatar();
        showToast(`Espacio activo: ${selected.full_name} · ${selected.department_name || ROLE_LABELS[selected.role]}`, 'success');
        renderCurrentView();
      }
    });
  }

  await renderCurrentView();
}

export async function openTemplatesModal() {
  const tpls = await apiFetch('/api/templates');
  const today = new Date().toISOString().slice(0, 10);
  const allowedDepts =
    state.currentUser?.role === 'DEPARTMENT_REQUESTER' && state.currentUser?.department_id
      ? state.departments.filter((d) => d.id === state.currentUser.department_id)
      : state.departments;

  openModal(
    '📦 Crear Proyecto en 1 Clic desde Plantilla Industrial STULZ',
    `
    <div class="banner banner-info mb-12" style="font-size:12.5px;">
      Arranca en 5 segundos con <strong>Acta (Charter), Hitos Gate, Tareas EDT, Dependencias FS (Ruta Crítica CPM) y Riesgos</strong> ya estructurados dentro de tu espacio de trabajo.
    </div>
    <form id="tpl-inst-form">
      <div class="form-grid mb-12">
        <div class="form-group full">
          <label>Plantilla corporativa *</label>
          <select name="template_key" id="tpl-key-select" required>
            ${tpls.map((t) => `<option value="${t.key}">[${escapeHtml(t.category)}] ${escapeHtml(t.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group full"><label>Nombre de tu nuevo proyecto *</label><input type="text" name="title" required placeholder="Ej. Parada Preventiva Climatización Nave 2" /></div>
        <div class="form-group">
          <label>Espacio / Departamento *</label>
          <select name="department_id">
            ${allowedDepts.map((d) => `<option value="${d.id}" ${d.id === state.currentUser?.department_id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Fecha de inicio *</label><input type="date" name="start_date" value="${today}" required /></div>
      </div>
      <div id="tpl-preview-box" class="muted mb-12" style="font-size:12px;padding:8px 10px;border:1px solid var(--border);background:var(--bg-subtle);border-radius:4px;"></div>
      <button type="submit" class="btn btn-primary">🚀 Crear Proyecto Completo en 1 Clic</button>
    </form>
    `
  );

  const syncPreview = () => {
    const key = document.getElementById('tpl-key-select')?.value;
    const t = tpls.find((x) => x.key === key);
    const box = document.getElementById('tpl-preview-box');
    if (t && box) {
      box.innerHTML = `<strong>${escapeHtml(t.name)}</strong><br/>${escapeHtml(t.description)}<br/><em>Incluye ${t.milestones.length} hitos Gate y ${t.tasks.length} tareas encadenadas con Ruta Crítica.</em>`;
    }
  };
  document.getElementById('tpl-key-select')?.addEventListener('change', syncPreview);
  syncPreview();

  document.getElementById('tpl-inst-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch('/api/templates/instantiate', {
        method: 'POST',
        body: {
          template_key: String(fd.get('template_key')),
          title: String(fd.get('title')),
          department_id: Number(fd.get('department_id')) || null,
          start_date: String(fd.get('start_date')) || null,
        },
      });
      closeModal();
      showToast(`✅ Proyecto ${res.project_code} creado con ${res.tasks_created} tareas y Ruta Crítica`, 'success');
      navigate('timeline', { projectId: res.id });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

bootstrap();
