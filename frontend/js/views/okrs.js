// Mejora 6 · Objetivos Estratégicos (OKRs) y Roadmap Trimestral de Cartera (estilo Jira Align)

import { apiFetch } from '../api.js';
import { PHASE_LABELS, closeModal, escapeHtml, navigate, openModal, showToast, state } from '../app.js';

export async function renderOkrsView(root, actionsEl) {
  const data = await apiFetch('/api/okrs');
  const canEdit = ['PMO_EXECUTIVE', 'INTERNAL_DEVELOPER'].includes(state.currentUser?.role);
  const okrs = data.okrs || [];
  const roadmap = data.portfolio_roadmap || [];

  if (actionsEl) {
    actionsEl.innerHTML = canEdit
      ? `<button class="btn btn-primary btn-sm" id="btn-new-okr">+ Nuevo Objetivo Estratégico (OKR)</button>`
      : `<span class="badge badge-blue">Vista alineación estratégica</span>`;

    actionsEl.querySelector('#btn-new-okr')?.addEventListener('click', () => {
      openModal(
        'Nuevo Objetivo Estratégico Corporativo (OKR)',
        `
        <form id="okr-create-form">
          <div class="form-grid">
            <div class="form-group full"><label>Objetivo Estratégico *</label><input type="text" name="title" required placeholder="Ej. Reducir tiempos de entrega de ingeniería un 30%" /></div>
            <div class="form-group full"><label>Descripción / Alcance</label><textarea name="description" rows="2"></textarea></div>
            <div class="form-group"><label>Trimestre</label><input type="text" name="quarter" value="2026-Q2" required /></div>
            <div class="form-group"><label>Responsable</label><input type="text" name="owner_name" value="Dirección / PMO" required /></div>
            <div class="form-group full"><label>Resultado Clave (Key Result) *</label><input type="text" name="target_metric" required placeholder="Ej. % procesos digitalizados en planta" /></div>
            <div class="form-group"><label>Valor Objetivo *</label><input type="number" step="0.1" name="target_value" value="100" required /></div>
            <div class="form-group"><label>Valor Actual</label><input type="number" step="0.1" name="current_value" value="0" required /></div>
            <div class="form-group"><label>Unidad</label><input type="text" name="unit" value="%" /></div>
            <div class="form-group full">
              <label>Vincular proyectos que impulsan este OKR</label>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                ${roadmap
                  .map(
                    (p) => `<label style="font-size:12px;border:1px solid var(--border);padding:4px 8px;display:inline-flex;align-items:center;gap:4px;">
                      <input type="checkbox" name="pids" value="${p.id}" /> ${escapeHtml(p.project_code)} · ${escapeHtml(p.title.slice(0, 26))}
                    </label>`
                  )
                  .join('')}
              </div>
            </div>
          </div>
          <button type="submit" class="btn btn-primary mt-12">Crear Objetivo OKR</button>
        </form>`
      );
      document.getElementById('okr-create-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const pids = [...e.target.querySelectorAll('input[name="pids"]:checked')].map((x) => Number(x.value));
        try {
          await apiFetch('/api/okrs', {
            method: 'POST',
            body: {
              title: String(fd.get('title') || '').trim(),
              description: String(fd.get('description') || '').trim(),
              quarter: String(fd.get('quarter') || '2026-Q2'),
              owner_name: String(fd.get('owner_name') || 'Dirección / PMO'),
              target_metric: String(fd.get('target_metric') || ''),
              target_value: Number(fd.get('target_value') || 100),
              current_value: Number(fd.get('current_value') || 0),
              unit: String(fd.get('unit') || '%'),
              project_ids: pids,
            },
          });
          closeModal();
          showToast('Objetivo estratégico OKR creado', 'success');
          renderOkrsView(root, actionsEl);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  const avgOkr = okrs.length ? Math.round(okrs.reduce((a, o) => a + o.overall_progress_pct, 0) / okrs.length) : 0;

  root.innerHTML = `
    <div class="grid grid-3 mb-16">
      <div class="stulz-kpi-card accent-red">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">Objetivos Activos (OKR)</span><span class="badge badge-blue">Estrategia STULZ</span></div>
        <div class="stulz-kpi-val">${okrs.length}</div>
        <div class="stulz-kpi-meta">Alineación Dirección ↔ Departamentos</div>
      </div>
      <div class="stulz-kpi-card accent-steel">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">Avance Global OKRs</span><span class="badge ${avgOkr >= 60 ? 'badge-green' : 'badge-amber'}">${avgOkr}%</span></div>
        <div class="stulz-kpi-val">${avgOkr}<span class="stulz-kpi-unit">%</span></div>
        <div class="stulz-kpi-meta">Combinación de Key Results + avance real de proyectos</div>
      </div>
      <div class="stulz-kpi-card accent-steel">
        <div class="stulz-kpi-top"><span class="stulz-kpi-label">Proyectos en Roadmap</span><span class="badge badge-gray">Cartera</span></div>
        <div class="stulz-kpi-val">${roadmap.length}</div>
        <div class="stulz-kpi-meta">Visibles según tu espacio corporativo</div>
      </div>
    </div>

    <!-- TARJETAS DE OKRs -->
    <div class="grid grid-2 mb-16">
      ${
        okrs.length
          ? okrs
              .map(
                (o) => `
              <div class="card">
                <div class="card-header">
                  <div>
                    <div class="flex" style="gap:6px;margin-bottom:4px;">
                      <span class="badge badge-red">${escapeHtml(o.code)}</span>
                      <span class="badge badge-gray">${escapeHtml(o.quarter)}</span>
                      <span class="badge ${o.status === 'ACHIEVED' || o.status === 'ON_TRACK' ? 'badge-green' : o.status === 'AT_RISK' ? 'badge-amber' : 'badge-red'}">${escapeHtml(o.status)}</span>
                    </div>
                    <h3 class="card-title">${escapeHtml(o.title)}</h3>
                    <p class="card-sub">${escapeHtml(o.owner_name)} · ${escapeHtml(o.description)}</p>
                  </div>
                  ${
                    canEdit
                      ? `<div class="flex" style="gap:4px;">
                           <button class="btn btn-outline btn-sm btn-okr-update" data-oid="${o.id}" data-cur="${o.current_value}" data-tgt="${o.target_value}" data-unit="${escapeHtml(o.unit)}">Actualizar KR</button>
                           <button class="btn btn-outline btn-sm btn-okr-del" data-oid="${o.id}">🗑️</button>
                         </div>`
                      : ''
                  }
                </div>

                <div class="mb-12">
                  <div class="flex-between" style="font-size:12.5px;margin-bottom:4px;">
                    <span><strong>Key Result:</strong> ${escapeHtml(o.target_metric)} (${o.current_value} / ${o.target_value} ${escapeHtml(o.unit)})</span>
                    <strong>${o.overall_progress_pct}%</strong>
                  </div>
                  <div class="progress-track" style="height:10px;">
                    <div class="progress-fill ${o.overall_progress_pct >= 70 ? 'ok' : o.overall_progress_pct >= 35 ? 'warn' : 'danger'}" style="width:${Math.min(100, o.overall_progress_pct)}%"></div>
                  </div>
                </div>

                <div style="border-top:1px solid var(--border);padding-top:8px;">
                  <div class="muted" style="font-size:11px;font-weight:700;text-transform:uppercase;margin-bottom:6px;">Proyectos vinculados (${o.linked_projects.length})</div>
                  ${
                    o.linked_projects.length
                      ? o.linked_projects
                          .map(
                            (p) => `
                          <div class="flex-between" style="padding:5px 0;border-bottom:1px dashed var(--border);font-size:12px;">
                            <button type="button" class="xl-key-btn btn-okr-go-proj" data-pid="${p.project_id}">
                              <span class="issue-key">${escapeHtml(p.project_code)}</span>
                              <span>${escapeHtml(p.title)}</span>
                              <span class="muted">(${escapeHtml(p.department_name)})</span>
                            </button>
                            <div class="flex" style="gap:6px;">
                              <span class="badge badge-gray">${p.completion_pct}%</span>
                              <span class="muted" style="font-size:11px;">Go-Live: ${p.target_go_live_date || '—'}</span>
                            </div>
                          </div>`
                          )
                          .join('')
                      : '<div class="muted" style="font-size:12px;">Sin proyectos vinculados todavía.</div>'
                  }
                </div>
              </div>`
              )
              .join('')
          : '<div class="card"><div class="empty-state"><div class="empty-state-icon">🎯</div><h3 class="empty-state-title">Sin objetivos OKR registrados</h3></div></div>'
      }
    </div>

    <!-- ROADMAP CONSOLIDADO DE CARTERA -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">🗺️ Roadmap de Cartera de Proyectos</h3>
          <p class="card-sub">Vista ejecutiva consolidada por departamento, fase de gobernanza, congelación y fecha Go-Live</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Proyecto</th>
              <th>Departamento</th>
              <th>Fase Actual</th>
              <th>Carril</th>
              <th>Feature Freeze</th>
              <th>Objetivo Go-Live</th>
              <th style="min-width:160px;">Avance Real</th>
              <th>Abrir</th>
            </tr>
          </thead>
          <tbody>
            ${roadmap
              .map(
                (p) => `
              <tr>
                <td><span class="issue-key">${escapeHtml(p.project_code)}</span> <strong>${escapeHtml(p.title)}</strong></td>
                <td>${escapeHtml(p.department_name)}</td>
                <td><span class="badge badge-blue">${escapeHtml(PHASE_LABELS[p.lifecycle_phase] || p.lifecycle_phase)}</span></td>
                <td><span class="badge ${p.flow_track === 'FAST_TRACK' ? 'badge-green' : 'badge-purple'}">${p.flow_track === 'FAST_TRACK' ? '⚡ Ligero' : '🏛️ Completo'}</span></td>
                <td class="muted">${p.feature_freeze_date || '—'}</td>
                <td><strong>${p.target_go_live_date || '—'}</strong></td>
                <td>
                  <div class="flex-between" style="font-size:11px;"><span>${p.baseline_hours}h base</span><strong>${p.completion_pct}%</strong></div>
                  <div class="progress-track"><div class="progress-fill ${p.completion_pct >= 70 ? 'ok' : 'warn'}" style="width:${Math.min(100, p.completion_pct)}%"></div></div>
                </td>
                <td><button class="btn btn-outline btn-sm btn-okr-go-proj" data-pid="${p.id}">Gantt →</button></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelectorAll('.btn-okr-go-proj').forEach((b) => {
    b.addEventListener('click', () => navigate('timeline', { projectId: Number(b.dataset.pid) }));
  });
  root.querySelectorAll('.btn-okr-update').forEach((b) => {
    b.addEventListener('click', async () => {
      const val = prompt(`Nuevo valor actual (Objetivo: ${b.dataset.tgt} ${b.dataset.unit}):`, b.dataset.cur);
      if (val === null || val === '') return;
      try {
        await apiFetch(`/api/okrs/${b.dataset.oid}`, { method: 'PUT', body: { current_value: Number(val) } });
        showToast('Avance del OKR actualizado', 'success');
        renderOkrsView(root, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
  root.querySelectorAll('.btn-okr-del').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar este objetivo OKR?')) return;
      try {
        await apiFetch(`/api/okrs/${b.dataset.oid}`, { method: 'DELETE' });
        showToast('OKR eliminado', 'success');
        renderOkrsView(root, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
