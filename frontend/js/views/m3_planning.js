import { apiFetch } from '../api.js';
import { escapeHtml, showToast, state } from '../app.js';

export async function renderM3Planning(container, overview, reloadAll) {
  const [plan, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/planning`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);

  const role = state.currentUser?.role;
  const isDevOrPmo = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role);
  const today = new Date().toISOString().slice(0, 10);

  // Cálculo rango Gantt
  const tasks = plan.tasks || [];
  let minTime = Infinity;
  let maxTime = -Infinity;
  tasks.forEach((t) => {
    const s = new Date(t.start_date).getTime();
    const e = new Date(t.end_date).getTime();
    if (s < minTime) minTime = s;
    if (e > maxTime) maxTime = e;
  });
  const spanMs = Math.max(maxTime - minTime, 86400000);

  container.innerHTML = `
    <div class="grid grid-2 mb-12">
      <!-- Metodología y Cadencia -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">1. Selector de Cadencia de Entrega y Congelación</h3>
            <p class="card-sub">Cascada (fechas fijas por fase SDLC) o Scrum (sprints de 2 a 4 semanas)</p>
          </div>
        </div>
        <form id="meth-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Metodología</label>
              <select name="delivery_methodology">
                <option value="SCRUM" ${plan.methodology.delivery_methodology === 'SCRUM' ? 'selected' : ''}>Scrum (Iterativo)</option>
                <option value="WATERFALL" ${plan.methodology.delivery_methodology === 'WATERFALL' ? 'selected' : ''}>Cascada (Fases SDLC fijas)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Duración Sprint (2–4 semanas)</label>
              <input type="number" name="sprint_length_weeks" min="2" max="4" value="${plan.methodology.sprint_length_weeks}" />
            </div>
            <div class="form-group">
              <label>Fecha de congelación de funciones (Feature Freeze)</label>
              <input type="date" name="feature_freeze_date" value="${plan.methodology.feature_freeze_date || ''}" />
            </div>
            <div class="form-group">
              <label>Fecha objetivo Go-Live</label>
              <input type="date" name="target_go_live_date" value="${plan.methodology.target_go_live_date || ''}" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>Guardar Metodología</button>
        </form>
      </div>

      <!-- Hitos y Gates SDLC (7 fases IBM) -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">2. Hitos y Puertas de Revisión SDLC</h3>
            <p class="card-sub">Alineados a las 7 fases del SDLC de IBM</p>
          </div>
        </div>
        <form id="milestone-form" class="mb-12">
          <div class="form-grid">
            <div class="form-group"><label>Nombre del Hito / Gate</label><input type="text" name="name" placeholder="Gate Diseño Técnico" required /></div>
            <div class="form-group">
              <label>Fase SDLC</label>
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
            <div class="form-group"><label>Fecha límite</label><input type="date" name="due_date" value="${today}" required /></div>
            <div class="form-group" style="justify-content:flex-end;">
              <button type="submit" class="btn btn-primary btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>+ Añadir Hito Gate</button>
            </div>
          </div>
        </form>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Hito</th><th>Fase</th><th>Fecha</th><th>Gate</th></tr></thead>
            <tbody>
              ${plan.milestones
                .map(
                  (m) => `
                <tr>
                  <td><strong>${escapeHtml(m.name)}</strong></td>
                  <td><span class="badge badge-blue">${m.sdlc_phase}</span></td>
                  <td>${m.due_date}</td>
                  <td>
                    <span class="badge ${m.gate_status === 'PASSED' ? 'badge-green' : 'badge-amber'}">${m.gate_status}</span>
                    ${m.gate_status !== 'PASSED' && isDevOrPmo ? `<button class="btn btn-ghost btn-sm btn-pass-gate" data-mid="${m.id}">✓ Aprobar</button>` : ''}
                  </td>
                </tr>`
                )
                .join('') || '<tr><td colspan="4" class="muted">Sin hitos definidos.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- EDT / WBS + Cronograma Gantt + Protección de Capacidad -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">3. Estructura de Desglose (EDT / WBS) y Cronograma Gantt</h3>
          <p class="card-sub">Cruza cada tarea con la capacidad semanal consolidada del desarrollador (bloqueo automático ante sobrecarga)</p>
        </div>
        ${
          plan.capacity
            ? `<span class="badge ${plan.capacity.has_overload ? 'badge-red' : 'badge-green'}">Capacidad Dev: ${plan.capacity.weekly_capacity_hours}h/sem</span>`
            : ''
        }
      </div>

      <form id="wbs-form" class="mb-12" style="background:var(--surface-alt);padding:12px;border-radius:8px;border:1px solid var(--border);">
        <div class="form-grid">
          <div class="form-group"><label>Título de tarea EDT *</label><input type="text" name="title" required /></div>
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
          <div class="form-group"><label>Fecha inicio *</label><input type="date" name="start_date" value="${today}" required /></div>
          <div class="form-group"><label>Fecha fin *</label><input type="date" name="end_date" value="${today}" required /></div>
          <div class="form-group"><label>Horas estimadas *</label><input type="number" step="0.5" min="0.5" name="estimated_hours" value="8" required /></div>
          <div class="form-group">
            <label>Vincular a Requisito RTM</label>
            <select name="requirement_id">
              <option value="">(Ninguno)</option>
              ${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')}
            </select>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" ${role !== 'INTERNAL_DEVELOPER' ? 'disabled title="Solo el Desarrollador Interno planifica tareas EDT"' : ''}>+ Añadir Tarea a EDT (Valida Capacidad)</button>
      </form>

      ${
        tasks.length
          ? `<div>
              ${tasks
                .map((t) => {
                  const leftPct = Math.max(0, ((new Date(t.start_date).getTime() - minTime) / spanMs) * 100);
                  const widthPct = Math.max(8, ((new Date(t.end_date).getTime() - new Date(t.start_date).getTime() + 86400000) / spanMs) * 100);
                  return `
                  <div class="gantt-row">
                    <div>
                      <div style="font-weight:600;font-size:12.5px;">${escapeHtml(t.title)}</div>
                      <div class="muted">${t.sdlc_phase} · ${t.start_date} → ${t.end_date}</div>
                    </div>
                    <div class="gantt-track">
                      <div class="gantt-bar" style="left:${Math.min(leftPct, 90)}%;width:${Math.min(widthPct, 100 - leftPct)}%;background:${t.kanban_status === 'DONE' ? 'var(--success)' : 'var(--primary)'};">
                        ${t.estimated_hours}h · ${t.kanban_status}
                      </div>
                    </div>
                    <div style="text-align:right;font-weight:700;">${t.estimated_hours}h</div>
                  </div>`;
                })
                .join('')}
            </div>`
          : '<div class="muted">Aún no hay tareas desglosadas en la EDT.</div>'
      }
    </div>

    <!-- Plan Financiero y Costes Internos -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">4. Plan Financiero y Costes Internos (Línea Base)</h3>
          <p class="card-sub">Horas estimadas por perfil × tarifa interna + infraestructura</p>
        </div>
        <div class="flex">
          <span class="badge badge-blue">Línea Base: ${plan.budget.baseline_hours}h</span>
          <span class="badge badge-green">Coste Interno Total: $${plan.budget.total_cost.toLocaleString()}</span>
        </div>
      </div>
      <form id="budget-form" class="mb-12">
        <div class="form-grid">
          <div class="form-group">
            <label>Perfil / Concepto</label>
            <select name="line_type">
              <option value="DEVELOPER">Desarrollador Interno</option>
              <option value="DEPT_REFERENT">Referente Departamental</option>
              <option value="SYSADMIN_SECURITY">Sistemas / Seguridad</option>
              <option value="INFRASTRUCTURE">Infraestructura / Licencias (Coste fijo)</option>
            </select>
          </div>
          <div class="form-group"><label>Descripción *</label><input type="text" name="description" required placeholder="Ej. Desarrollo backend y pruebas" /></div>
          <div class="form-group"><label>Horas estimadas (0 si infraestructura)</label><input type="number" step="0.5" min="0" name="estimated_hours" value="16" /></div>
          <div class="form-group"><label>Tarifa/h o Coste Fijo ($) *</label><input type="number" step="1" min="0" name="unit_rate" value="65" required /></div>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>+ Añadir Partida Financiera</button>
      </form>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Concepto</th><th>Descripción</th><th>Horas</th><th>Tarifa / Unit.</th><th>Subtotal</th></tr></thead>
          <tbody>
            ${plan.budget.lines
              .map(
                (b) => `<tr><td><span class="badge badge-gray">${b.line_type}</span></td><td>${escapeHtml(b.description)}</td><td>${b.estimated_hours}h</td><td>$${b.unit_rate}</td><td><strong>$${b.estimated_subtotal.toLocaleString()}</strong></td></tr>`
              )
              .join('') || '<tr><td colspan="5" class="muted">Sin partidas presupuestarias.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>

    <!-- 3 Planes Operativos Complementarios Obligatorios -->
    <div class="grid grid-3">
      <!-- Plan de Riesgos -->
      <div class="card">
        <h3 class="card-title mb-12">5A. Plan de Riesgos</h3>
        <form id="risk-form" class="mb-12">
          <div class="form-group"><label>Riesgo *</label><input type="text" name="title" required /></div>
          <div class="form-group"><label>Propietario *</label><input type="text" name="owner_name" required /></div>
          <div class="form-grid">
            <div class="form-group"><label>Prob. (1–5)</label><input type="number" min="1" max="5" name="probability" value="3" /></div>
            <div class="form-group"><label>Imp. (1–5)</label><input type="number" min="1" max="5" name="impact" value="3" /></div>
          </div>
          <div class="form-group"><label>Protocolo de respuesta *</label><textarea name="response_protocol" required></textarea></div>
          <button type="submit" class="btn btn-primary btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>+ Registrar Riesgo</button>
        </form>
        ${plan.risks
          .map(
            (r) => `<div style="border-top:1px solid var(--border);padding:8px 0;">
              <strong>${escapeHtml(r.title)}</strong> <span class="badge ${r.score >= 12 ? 'badge-red' : 'badge-amber'}">P×I: ${r.score}</span>
              <div class="muted">Resp.: ${escapeHtml(r.owner_name)} · ${escapeHtml(r.response_protocol)}</div>
            </div>`
          )
          .join('') || '<div class="muted">Sin riesgos registrados.</div>'}
      </div>

      <!-- Plan de Comunicación Asincrónica -->
      <div class="card">
        <h3 class="card-title mb-12">5B. Comunicación Asincrónica</h3>
        <form id="comm-form" class="mb-12">
          <div class="form-group"><label>Canal único del proyecto *</label><input type="text" name="single_channel_name" value="${escapeHtml(plan.communication_plan?.single_channel_name || '')}" placeholder="#proyecto-app-interna" required /></div>
          <div class="form-group"><label>Cadencia asincrónica</label><input type="text" name="async_cadence" value="${escapeHtml(plan.communication_plan?.async_cadence || 'Semanal — video pantalla 5 min')}" /></div>
          <button type="submit" class="btn btn-primary btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>Guardar Canal</button>
        </form>
        ${
          plan.communication_plan
            ? `
            <form id="async-upd-form" class="mb-12" style="border-top:1px solid var(--border);padding-top:10px;">
              <div class="form-group"><label>Nueva actualización grabada</label><input type="text" name="title" placeholder="Demo avance semana 2" required /></div>
              <div class="form-group"><label>URL grabación de pantalla *</label><input type="url" name="screen_recording_url" placeholder="https://loom.com/..." required /></div>
              <div class="form-group"><label>Resumen breve *</label><input type="text" name="summary" required /></div>
              <button type="submit" class="btn btn-ghost btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>+ Publicar Video Asincrónico</button>
            </form>
            ${plan.communication_plan.async_updates
              .map(
                (u) => `<div style="border-top:1px solid var(--border);padding:6px 0;font-size:12.5px;">
                  <strong>🎥 ${escapeHtml(u.title)}</strong> — <a href="${escapeHtml(u.screen_recording_url)}" target="_blank">Ver grabación</a>
                  <div class="muted">${escapeHtml(u.summary)}</div>
                </div>`
              )
              .join('')}`
            : ''
        }
      </div>

      <!-- Plan de Calidad -->
      <div class="card">
        <h3 class="card-title mb-12">5C. Plan de Calidad (KPIs SRS)</h3>
        <form id="qual-form">
          <div class="form-group"><label>Estrategia de pruebas técnicas internas *</label><textarea name="internal_testing_strategy" required>${escapeHtml(plan.quality_plan?.internal_testing_strategy || '')}</textarea></div>
          <div class="form-group"><label>Umbrales de aceptación objetivos</label><textarea name="acceptance_thresholds_summary">${escapeHtml(plan.quality_plan?.acceptance_thresholds_summary || '')}</textarea></div>
          <div class="form-group"><label>KPI clave del SRS</label><input type="text" name="kpi_text" placeholder="Ej. Latencia API <= 300ms | Cobertura >= 85%" value="${escapeHtml((plan.quality_plan?.kpis || []).map((x) => `${x.kpi}: ${x.target}`).join(' | '))}" /></div>
          <button type="submit" class="btn btn-primary btn-sm" ${!isDevOrPmo ? 'disabled' : ''}>Guardar Plan de Calidad</button>
        </form>
      </div>
    </div>
  `;

  container.querySelector('#meth-form')?.addEventListener('submit', async (e) => {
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
      showToast('Cadencia y fechas de congelación actualizadas', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#milestone-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/planning/milestones`, {
        method: 'POST',
        body: { name: fd.get('name'), sdlc_phase: fd.get('sdlc_phase'), due_date: fd.get('due_date'), is_phase_gate: true },
      });
      showToast('Hito SDLC registrado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelectorAll('.btn-pass-gate').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/milestones/${btn.dataset.mid}/gate`, {
          method: 'PUT',
          body: { gate_status: 'PASSED', gate_notes: 'Gate verificado y aprobado' },
        });
        showToast('Hito Gate aprobado', 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelector('#wbs-form')?.addEventListener('submit', async (e) => {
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
        },
      });
      showToast('Tarea añadida a la EDT (capacidad verificada)', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#budget-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/planning/budget`, {
        method: 'POST',
        body: {
          line_type: fd.get('line_type'),
          description: fd.get('description'),
          estimated_hours: Number(fd.get('estimated_hours') || 0),
          unit_rate: Number(fd.get('unit_rate')),
        },
      });
      showToast('Partida financiera añadida', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#risk-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/planning/risks`, {
        method: 'POST',
        body: {
          title: fd.get('title'),
          owner_name: fd.get('owner_name'),
          probability: Number(fd.get('probability')),
          impact: Number(fd.get('impact')),
          response_protocol: fd.get('response_protocol'),
        },
      });
      showToast('Riesgo registrado en el Plan de Riesgos', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#comm-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/planning/communication-plan`, {
        method: 'PUT',
        body: {
          single_channel_name: fd.get('single_channel_name'),
          async_cadence: fd.get('async_cadence'),
        },
      });
      showToast('Plan de comunicación asincrónica guardado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#async-upd-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/planning/async-updates`, {
        method: 'POST',
        body: {
          title: fd.get('title'),
          summary: fd.get('summary'),
          screen_recording_url: fd.get('screen_recording_url'),
        },
      });
      showToast('Actualización asincrónica publicada', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#qual-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const kpiRaw = String(fd.get('kpi_text') || '').trim();
    const kpis = kpiRaw
      ? kpiRaw.split('|').map((chunk) => {
          const [k, ...rest] = chunk.split(':');
          return { kpi: k.trim(), target: rest.join(':').trim() || 'Cumplimiento 100%' };
        })
      : [];
    try {
      await apiFetch(`/api/projects/${overview.id}/planning/quality-plan`, {
        method: 'PUT',
        body: {
          kpis,
          internal_testing_strategy: fd.get('internal_testing_strategy'),
          acceptance_thresholds_summary: fd.get('acceptance_thresholds_summary'),
        },
      });
      showToast('Plan de Calidad guardado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
