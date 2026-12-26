// Mejora 2 · Colas SLA Visuales con Cuenta Atrás y Semáforo (estilo Jira Service Management)

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, navigate, openModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

let slaTab = 'TASKS'; // TASKS | INTAKES
let slaFilter = 'ALL'; // ALL | BREACHED | AT_RISK | ON_TRACK

function renderSlaPill(sla) {
  if (sla.status === 'BREACHED') {
    return `<span class="badge badge-red">🔴 VENCIDO (${Math.abs(sla.remaining_hours)}h fuera de plazo)</span>`;
  }
  if (sla.status === 'AT_RISK') {
    return `<span class="badge badge-amber">🟠 EN RIESGO (${sla.remaining_hours}h restantes)</span>`;
  }
  return `<span class="badge badge-green">🟢 EN PLAZO (${sla.remaining_hours}h restantes)</span>`;
}

export async function renderSlaQueuesView(root, actionsEl) {
  const data = await apiFetch('/api/sla/queues');
  const canCfg = ['PMO_EXECUTIVE', 'INTERNAL_DEVELOPER'].includes(state.currentUser?.role);
  const s = data.summary;
  const tg = data.targets;

  if (actionsEl) {
    actionsEl.innerHTML = `
      <button class="btn btn-outline btn-sm" id="btn-sla-cfg" ${!canCfg ? 'disabled' : ''}>⚙️ Configurar Objetivos SLA</button>
    `;
    actionsEl.querySelector('#btn-sla-cfg')?.addEventListener('click', () => {
      openModal(
        'Configurar Acuerdos de Nivel de Servicio (SLA en horas)',
        `
        <form id="sla-targets-form">
          <div class="form-grid">
            <div class="form-group"><label>Tarea Prioridad CRÍTICA (h)</label><input type="number" name="TASK_CRITICAL" min="1" value="${tg.TASK_CRITICAL ?? 8}" required /></div>
            <div class="form-group"><label>Tarea Prioridad ALTA (h)</label><input type="number" name="TASK_HIGH" min="1" value="${tg.TASK_HIGH ?? 24}" required /></div>
            <div class="form-group"><label>Tarea Prioridad MEDIA (h)</label><input type="number" name="TASK_MEDIUM" min="1" value="${tg.TASK_MEDIUM ?? 72}" required /></div>
            <div class="form-group"><label>Tarea Prioridad BAJA (h)</label><input type="number" name="TASK_LOW" min="1" value="${tg.TASK_LOW ?? 120}" required /></div>
            <div class="form-group"><label>Admisión M1 Urgente (h)</label><input type="number" name="INTAKE_URGENT" min="1" value="${tg.INTAKE_URGENT ?? 24}" required /></div>
            <div class="form-group"><label>Admisión M1 Estándar (h)</label><input type="number" name="INTAKE_STANDARD" min="1" value="${tg.INTAKE_STANDARD ?? 72}" required /></div>
          </div>
          <button type="submit" class="btn btn-primary mt-12">Guardar Objetivos SLA</button>
        </form>`
      );
      document.getElementById('sla-targets-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch('/api/sla/targets', {
            method: 'PUT',
            body: Object.fromEntries([...fd.entries()].map(([k, v]) => [k, Number(v)])),
          });
          closeModal();
          showToast('Objetivos SLA actualizados', 'success');
          renderSlaQueuesView(root, actionsEl);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  const filterFn = (item) => slaFilter === 'ALL' || item.sla.status === slaFilter;
  const visTasks = data.tasks.filter(filterFn);
  const visIntakes = data.intakes.filter(filterFn);

  root.innerHTML = `
    <div class="grid grid-4 mb-16">
      <div class="stulz-kpi-card ${s.compliance_pct >= 85 ? 'accent-steel' : 'accent-red'}">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">Cumplimiento SLA</span><span class="badge ${s.compliance_pct >= 85 ? 'badge-green' : 'badge-red'}">${s.compliance_pct}%</span></div>
        <div class="stulz-kpi-val">${s.compliance_pct}<span class="stulz-kpi-unit">%</span></div>
        <div class="stulz-kpi-meta">${s.total_active} elemento(s) activo(s) en cola</div>
      </div>
      <div class="stulz-kpi-card accent-red">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">SLA Vencido</span><span class="badge badge-red">Acción inmediata</span></div>
        <div class="stulz-kpi-val">${s.breached}</div>
        <div class="stulz-kpi-meta">Superaron su ventana comprometida</div>
      </div>
      <div class="stulz-kpi-card accent-amber">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">En Riesgo (&lt;25%)</span><span class="badge badge-amber">Alerta previa</span></div>
        <div class="stulz-kpi-val">${s.at_risk}</div>
        <div class="stulz-kpi-meta">Próximos a vencer</div>
      </div>
      <div class="stulz-kpi-card accent-steel">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">En Plazo</span><span class="badge badge-green">OK</span></div>
        <div class="stulz-kpi-val">${s.on_track}</div>
        <div class="stulz-kpi-meta">Crítica ${tg.TASK_CRITICAL}h · Alta ${tg.TASK_HIGH}h · Adm. Urg. ${tg.INTAKE_URGENT}h</div>
      </div>
    </div>

    <div class="jira-toolbar">
      <div class="toolbar-left">
        <button class="filter-pill ${slaTab === 'TASKS' ? 'active' : ''}" data-tab="TASKS">✅ Cola Tareas Activas (${data.tasks.length})</button>
        <button class="filter-pill ${slaTab === 'INTAKES' ? 'active' : ''}" data-tab="INTAKES">📥 Cola Solicitudes Admisión M1 (${data.intakes.length})</button>
      </div>
      <div class="toolbar-right">
        <button class="filter-pill ${slaFilter === 'ALL' ? 'active' : ''}" data-sf="ALL">Todos</button>
        <button class="filter-pill ${slaFilter === 'BREACHED' ? 'active' : ''}" data-sf="BREACHED">🔴 Vencidos</button>
        <button class="filter-pill ${slaFilter === 'AT_RISK' ? 'active' : ''}" data-sf="AT_RISK">🟠 En riesgo</button>
        <button class="filter-pill ${slaFilter === 'ON_TRACK' ? 'active' : ''}" data-sf="ON_TRACK">🟢 En plazo</button>
      </div>
    </div>

    <div class="card" style="padding:0;overflow:hidden;">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Código</th>
              <th>Asunto</th>
              <th>Departamento</th>
              <th>${slaTab === 'TASKS' ? 'Prioridad / Componente' : 'Estado Admisión'}</th>
              <th>${slaTab === 'TASKS' ? 'Responsable' : 'Iniciador'}</th>
              <th style="min-width:210px;">Semáforo y Cuenta Atrás SLA</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            ${
              slaTab === 'TASKS'
                ? visTasks.length
                  ? visTasks
                      .map(
                        (t) => `
                      <tr>
                        <td><span class="issue-key">${escapeHtml(t.code)}</span></td>
                        <td><strong>${escapeHtml(t.title)}</strong><div class="muted" style="font-size:11px;">Vence: ${t.due_date} · ${t.kanban_status}</div></td>
                        <td>${escapeHtml(t.department_name)}</td>
                        <td>
                          <span class="badge ${t.priority === 'CRITICAL' ? 'badge-red' : t.priority === 'HIGH' ? 'badge-amber' : 'badge-gray'}">${t.priority}</span>
                          ${t.component ? `<span class="badge badge-blue">${escapeHtml(t.component)}</span>` : ''}
                        </td>
                        <td>${escapeHtml(t.assignee_name.split('(')[0])}</td>
                        <td>
                          ${renderSlaPill(t.sla)}
                          <div class="progress-track mt-4"><div class="progress-fill ${t.sla.status === 'BREACHED' ? 'danger' : t.sla.status === 'AT_RISK' ? 'warn' : 'ok'}" style="width:${t.sla.pct_used}%"></div></div>
                          <div class="muted" style="font-size:10.5px;">Transcurrido: ${t.sla.elapsed_hours}h / Objetivo: ${t.sla.target_hours}h</div>
                        </td>
                        <td><button class="btn btn-outline btn-sm btn-open-sla-task" data-pid="${t.project_id}" data-tid="${t.id}">Abrir →</button></td>
                      </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">⏱️</div><h3 class="empty-state-title">Sin tareas en esta cola SLA</h3></div></td></tr>`
                : visIntakes.length
                ? visIntakes
                    .map(
                      (i) => `
                    <tr>
                      <td><span class="issue-key">${escapeHtml(i.code)}</span></td>
                      <td><strong>${escapeHtml(i.title)}</strong>${i.is_urgent ? ' <span class="badge badge-red">🔥 Urgente</span>' : ''}</td>
                      <td>${escapeHtml(i.department_name)}</td>
                      <td><span class="badge badge-amber">${escapeHtml(i.status)}</span></td>
                      <td>${escapeHtml(i.initiator_name.split('(')[0])}</td>
                      <td>
                        ${renderSlaPill(i.sla)}
                        <div class="progress-track mt-4"><div class="progress-fill ${i.sla.status === 'BREACHED' ? 'danger' : i.sla.status === 'AT_RISK' ? 'warn' : 'ok'}" style="width:${i.sla.pct_used}%"></div></div>
                        <div class="muted" style="font-size:10.5px;">Transcurrido: ${i.sla.elapsed_hours}h / Objetivo: ${i.sla.target_hours}h</div>
                      </td>
                      <td><button class="btn btn-outline btn-sm btn-go-intake">Revisar M1 →</button></td>
                    </tr>`
                    )
                    .join('')
                : `<tr><td colspan="7"><div class="empty-state"><div class="empty-state-icon">📥</div><h3 class="empty-state-title">Sin solicitudes pendientes en cola SLA</h3></div></td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      slaTab = b.dataset.tab;
      renderSlaQueuesView(root, actionsEl);
    });
  });
  root.querySelectorAll('[data-sf]').forEach((b) => {
    b.addEventListener('click', () => {
      slaFilter = b.dataset.sf;
      renderSlaQueuesView(root, actionsEl);
    });
  });
  root.querySelectorAll('.btn-open-sla-task').forEach((b) => {
    b.addEventListener('click', () =>
      openTaskDrawer(Number(b.dataset.pid), Number(b.dataset.tid), () => renderSlaQueuesView(root, actionsEl))
    );
  });
  root.querySelectorAll('.btn-go-intake').forEach((b) => b.addEventListener('click', () => navigate('intake')));
}
