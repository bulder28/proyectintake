// Módulo 3 · Costes Internos, Matriz de Riesgos 5x5, Plan de Comunicación Asincrónica y Plan de Calidad

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, openModal, showToast, state } from '../app.js';

function renderHeatmap5x5(risks) {
  let html = '<div class="heatmap-5x5">';
  for (let p = 5; p >= 1; p--) {
    html += `<div class="hm-axis">P${p}</div>`;
    for (let i = 1; i <= 5; i++) {
      const score = p * i;
      const cls = score <= 4 ? 'hm-low' : score <= 9 ? 'hm-mod' : score <= 14 ? 'hm-high' : 'hm-crit';
      const cellRisks = risks.filter((r) => r.probability === p && r.impact === i);
      html += `<div class="hm-cell ${cls}" title="Prob ${p} × Imp ${i} = ${score}">${cellRisks.length ? `<span>${cellRisks.length} riesgo(s)</span>` : `<span style="opacity:0.55;">${score}</span>`}</div>`;
    }
  }
  html += '<div></div>' + [1, 2, 3, 4, 5].map((i) => `<div class="hm-axis">I${i}</div>`).join('');
  html += '</div>';
  return html;
}

export async function renderCostsPlansView(root, overview, actionsEl, reload) {
  const plan = await apiFetch(`/api/projects/${overview.id}/planning`);
  const isDevOrPmo = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="cp-btn-budget" ${!isDevOrPmo ? 'disabled' : ''}>+ Partida Presupuesto</button>
    <button class="btn btn-outline btn-sm" id="cp-btn-seed-risks" ${!isDevOrPmo ? 'disabled' : ''}>⚡ Cargar 4 Riesgos Recurrentes</button>
    <button class="btn btn-outline btn-sm" id="cp-btn-risk" ${!isDevOrPmo ? 'disabled' : ''}>+ Nuevo Riesgo</button>
    <button class="btn btn-primary btn-sm" id="cp-btn-video" ${!isDevOrPmo ? 'disabled' : ''}>🎥 Video Asincrónico</button>
  `;

  root.innerHTML = `
    <!-- Plan Financiero y Costes Internos -->
    <div class="card mb-16">
      <div class="card-header">
        <div>
          <h3 class="card-title">💰 Plan Financiero y Línea Base de Costes Internos</h3>
          <p class="card-sub">Horas estimadas por perfil × tarifa interna + infraestructura</p>
        </div>
        <div class="flex">
          <span class="badge badge-blue">Línea Base: ${plan.budget.baseline_hours}h</span>
          <span class="badge badge-green">Presupuesto Total: $${plan.budget.total_cost.toLocaleString()}</span>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Perfil / Concepto</th><th>Descripción</th><th>Horas Est.</th><th>Tarifa / Coste Unit.</th><th>Subtotal</th></tr></thead>
          <tbody>
            ${
              plan.budget.lines.length
                ? plan.budget.lines
                    .map(
                      (b) => `<tr><td><span class="badge badge-gray">${b.line_type}</span></td><td>${escapeHtml(b.description)}</td><td>${b.estimated_hours}h</td><td>$${b.unit_rate}</td><td><strong>$${b.estimated_subtotal.toLocaleString()}</strong></td></tr>`
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted">Sin partidas financieras registradas.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>

    <!-- Matriz de Riesgos 5x5 + Listado -->
    <div class="grid grid-2 mb-16">
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Mapa de Calor de Riesgos (P × I)</h3><p class="card-sub">Probabilidad (1–5) frente a Impacto (1–5)</p></div>
        </div>
        ${renderHeatmap5x5(plan.risks || [])}
      </div>
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">Registro Continuo de Riesgos SDLC y Dependencias (${plan.risks.length})</h3><p class="card-sub">Matriz 5×5 + riesgo por dependencias técnicas + revisión post-implantación</p></div>
        </div>
        ${
          plan.risks.length
            ? plan.risks
                .map(
                  (r) => `<div style="border-bottom:1px solid var(--border);padding:8px 0;">
                    <div class="flex-between">
                      <div>
                        <span class="badge badge-gray">${escapeHtml(r.category || 'OPERATIONAL')}</span>
                        <span class="badge badge-blue">${escapeHtml(r.sdlc_phase || 'PLANNING')}</span>
                        <strong>${escapeHtml(r.title)}</strong>
                      </div>
                      <div class="flex">
                        <span class="badge ${r.score >= 15 ? 'badge-red' : r.score >= 10 ? 'badge-amber' : 'badge-green'}">${r.classification || ''} (${r.score})</span>
                        <span class="badge ${r.status === 'MITIGATED' || r.status === 'CLOSED' ? 'badge-green' : 'badge-amber'}">${r.status}</span>
                        <button class="btn btn-ghost btn-sm btn-edit-risk" data-rid="${r.id}">✏️ Evaluar</button>
                      </div>
                    </div>
                    <div class="muted mt-8">
                      <strong>Propietario:</strong> ${escapeHtml(r.owner_name)} ·
                      <strong>Dependencias:</strong> ${r.dependent_components_count} comp. (<span class="badge ${r.dependency_risk_level === 'HIGH' ? 'badge-red' : r.dependency_risk_level === 'MEDIUM' ? 'badge-amber' : 'badge-green'}">${r.dependency_risk_level}</span> — ${escapeHtml(r.deployment_channel_recommendation || '')})
                    </div>
                    ${r.sop_procedure ? `<div class="muted"><strong>SOP:</strong> ${escapeHtml(r.sop_procedure)}</div>` : ''}
                    <div class="muted"><strong>Mitigación:</strong> ${escapeHtml(r.response_protocol)}</div>
                    ${r.post_impl_verified ? `<div class="muted" style="color:var(--green-text);">✓ <strong>Post-implantación verificada:</strong> ${escapeHtml(r.post_impl_unexpected_impact || 'Sin impactos inesperados')} ${r.post_impl_action_plan ? `· Plan acción: ${escapeHtml(r.post_impl_action_plan)}` : ''}</div>` : ''}
                  </div>`
                )
                .join('')
            : '<div class="muted">Registre riesgos o pulse ⚡ Cargar 4 Riesgos Recurrentes para aplicar las mitigaciones estándar.</div>'
        }
      </div>
    </div>

    <!-- Comunicación Asincrónica y Plan de Calidad -->
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">🎥 Plan de Comunicación Asincrónica</h3>
            <p class="card-sub">Canal único y repositorio de grabaciones de pantalla para proteger bloques de código</p>
          </div>
          <button class="btn btn-outline btn-sm" id="cp-btn-comm" ${!isDevOrPmo ? 'disabled' : ''}>Editar Canal</button>
        </div>
        ${
          plan.communication_plan
            ? `
            <div class="banner banner-info">
              <strong>Canal único:</strong> ${escapeHtml(plan.communication_plan.single_channel_name)} ·
              <strong>Cadencia:</strong> ${escapeHtml(plan.communication_plan.async_cadence)}
            </div>
            ${plan.communication_plan.async_updates
              .map(
                (u) => `<div style="border-bottom:1px solid var(--border);padding:8px 0;">
                  <div class="flex-between">
                    <strong>🎥 ${escapeHtml(u.title)}</strong>
                    <a href="${escapeHtml(u.screen_recording_url)}" target="_blank" class="btn btn-ghost btn-sm">Ver Video ↗</a>
                  </div>
                  <div class="muted">${escapeHtml(u.summary)} · ${escapeHtml(u.author_name)}</div>
                </div>`
              )
              .join('') || '<div class="muted">Sin grabaciones publicadas todavía.</div>'}`
            : '<div class="muted">Configure el canal único de comunicación asincrónica antes de pasar a ejecución.</div>'
        }
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">✅ Plan de Calidad y KPIs del SRS</h3>
            <p class="card-sub">Criterios objetivos y estrategia de pruebas técnicas internas</p>
          </div>
          <button class="btn btn-outline btn-sm" id="cp-btn-qual" ${!isDevOrPmo ? 'disabled' : ''}>Editar Plan</button>
        </div>
        ${
          plan.quality_plan
            ? `
            <div class="mb-12"><strong>Estrategia de Pruebas Internas:</strong><div class="muted" style="margin-top:4px;">${escapeHtml(plan.quality_plan.internal_testing_strategy)}</div></div>
            <div class="mb-12"><strong>Umbrales de Aceptación:</strong><div class="muted" style="margin-top:4px;">${escapeHtml(plan.quality_plan.acceptance_thresholds_summary)}</div></div>
            <div class="flex">${(plan.quality_plan.kpis || []).map((k) => `<span class="badge badge-blue">${escapeHtml(k.kpi)}: ${escapeHtml(k.target)}</span>`).join('')}</div>`
            : '<div class="muted">Configure el Plan de Calidad antes de iniciar ejecución.</div>'
        }
      </div>
    </div>
  `;

  actionsEl.querySelector('#cp-btn-budget')?.addEventListener('click', () => {
    openModal(
      'Añadir Partida al Plan Financiero Interno',
      `<form id="m-budget-form">
        <div class="form-grid">
          <div class="form-group">
            <label>Perfil / Concepto</label>
            <select name="line_type">
              <option value="DEVELOPER">Desarrollador Interno</option>
              <option value="DEPT_REFERENT">Referente Departamental</option>
              <option value="SYSADMIN_SECURITY">Sistemas / Seguridad</option>
              <option value="INFRASTRUCTURE">Infraestructura / Licencias (Coste Fijo)</option>
            </select>
          </div>
          <div class="form-group"><label>Descripción *</label><input type="text" name="description" required /></div>
          <div class="form-group"><label>Horas estimadas</label><input type="number" step="0.5" min="0" name="estimated_hours" value="16" /></div>
          <div class="form-group"><label>Tarifa/h o Coste Fijo ($) *</label><input type="number" step="1" min="0" name="unit_rate" value="65" required /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Partida</button>
      </form>`
    );
    document.getElementById('m-budget-form').addEventListener('submit', async (e) => {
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
        closeModal();
        showToast('Partida añadida al presupuesto interno', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  actionsEl.querySelector('#cp-btn-seed-risks')?.addEventListener('click', async () => {
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/planning/risks/seed-recurrent`, { method: 'POST' });
      showToast(`Se cargaron ${res.added_count} riesgo(s) recurrentes con sus SOPs de mitigación`, 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  actionsEl.querySelector('#cp-btn-risk')?.addEventListener('click', () => {
    openModal(
      'Registrar Riesgo en Plan de Riesgos (5×5 + Dependencias)',
      `<form id="m-risk-form">
        <div class="form-grid">
          <div class="form-group">
            <label>Categoría</label>
            <select name="category">
              <option value="OPERATIONAL">Operativo</option>
              <option value="TECHNICAL_DEBT">Deuda Técnica</option>
              <option value="SECURITY">Seguridad / Credenciales</option>
              <option value="DEPENDENCY">Dependencia Técnica</option>
              <option value="SINGLE_POINT_OF_FAILURE">Dependencia de Persona (SPOF)</option>
              <option value="DOCUMENTATION">Documentación</option>
            </select>
          </div>
          <div class="form-group">
            <label>Fase SDLC</label>
            <select name="sdlc_phase">
              <option value="PLANNING">Planificación</option>
              <option value="ANALYSIS">Análisis</option>
              <option value="DESIGN">Diseño</option>
              <option value="CODING">Codificación</option>
              <option value="TESTING">Pruebas</option>
              <option value="DEPLOYMENT">Despliegue</option>
              <option value="MAINTENANCE">Mantenimiento</option>
            </select>
          </div>
          <div class="form-group full"><label>Riesgo *</label><input type="text" name="title" required /></div>
          <div class="form-group"><label>Propietario (SOP) *</label><input type="text" name="owner_name" required /></div>
          <div class="form-group"><label>Componentes dependientes (0=Bajo, 1–4=Medio, ≥5=Alto)</label><input type="number" min="0" name="dependent_components_count" value="0" /></div>
          <div class="form-group"><label>Probabilidad (1–5)</label><input type="number" min="1" max="5" name="probability" value="3" /></div>
          <div class="form-group"><label>Impacto (1–5)</label><input type="number" min="1" max="5" name="impact" value="3" /></div>
          <div class="form-group full"><label>Procedimiento Operativo Estándar (SOP)</label><input type="text" name="sop_procedure" placeholder="Cómo se monitorea y quién escala este riesgo" /></div>
          <div class="form-group full"><label>Protocolo de mitigación / respuesta *</label><textarea name="response_protocol" required></textarea></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Registrar Riesgo</button>
      </form>`
    );
    document.getElementById('m-risk-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await apiFetch(`/api/projects/${overview.id}/planning/risks`, {
          method: 'POST',
          body: {
            category: fd.get('category'),
            sdlc_phase: fd.get('sdlc_phase'),
            title: fd.get('title'),
            owner_name: fd.get('owner_name'),
            dependent_components_count: Number(fd.get('dependent_components_count') || 0),
            probability: Number(fd.get('probability')),
            impact: Number(fd.get('impact')),
            sop_procedure: fd.get('sop_procedure'),
            response_protocol: fd.get('response_protocol'),
          },
        });
        closeModal();
        showToast(`Riesgo ${res.classification} (P×I=${res.score}) · Dependencias: ${res.dependency_risk_level}`, 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Evaluación Continua SDLC + Revisión Post-Implantación (Etapa 5)
  root.querySelectorAll('.btn-edit-risk').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = plan.risks.find((x) => x.id === Number(btn.dataset.rid));
      openModal(
        `Evaluación Continua y Post-Implantación — ${r.title}`,
        `<form id="m-risk-upd">
          <div class="form-grid">
            <div class="form-group">
              <label>Estado del Riesgo</label>
              <select name="status">
                ${['OPEN', 'MITIGATED', 'MATERIALIZED', 'CLOSED'].map((st) => `<option value="${st}" ${r.status === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
            <div class="form-group"><label>Componentes dependientes</label><input type="number" min="0" name="dependent_components_count" value="${r.dependent_components_count}" /></div>
            <div class="form-group"><label>Probabilidad actual (1–5)</label><input type="number" min="1" max="5" name="probability" value="${r.probability}" /></div>
            <div class="form-group"><label>Impacto actual (1–5)</label><input type="number" min="1" max="5" name="impact" value="${r.impact}" /></div>
            <div class="form-group full"><label class="check-row"><input type="checkbox" name="post_impl_verified" ${r.post_impl_verified ? 'checked' : ''} /> Verificado en evaluación post-implantación (Etapa 5)</label></div>
            <div class="form-group full"><label>Impactos inesperados tras el despliegue</label><input type="text" name="post_impl_unexpected_impact" value="${escapeHtml(r.post_impl_unexpected_impact || '')}" placeholder="Ninguno / describir incidencia observada tras salida a producción" /></div>
            <div class="form-group full"><label>Plan de acción post-implantación</label><textarea name="post_impl_action_plan">${escapeHtml(r.post_impl_action_plan || '')}</textarea></div>
          </div>
          <button type="submit" class="btn btn-primary mt-8">Guardar Evaluación</button>
        </form>`
      );
      document.getElementById('m-risk-upd').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/projects/${overview.id}/planning/risks/${r.id}`, {
            method: 'PUT',
            body: {
              status: fd.get('status'),
              dependent_components_count: Number(fd.get('dependent_components_count') || 0),
              probability: Number(fd.get('probability')),
              impact: Number(fd.get('impact')),
              post_impl_verified: fd.get('post_impl_verified') === 'on',
              post_impl_unexpected_impact: fd.get('post_impl_unexpected_impact'),
              post_impl_action_plan: fd.get('post_impl_action_plan'),
            },
          });
          closeModal();
          showToast('Evaluación de riesgo actualizada', 'success');
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  actionsEl.querySelector('#cp-btn-video')?.addEventListener('click', () => {
    openModal(
      'Publicar Actualización Asincrónica (Grabación de Pantalla)',
      `<form id="m-vid-form">
        <div class="form-group"><label>Título del avance *</label><input type="text" name="title" required placeholder="Demo Sprint 1 — Módulo QR" /></div>
        <div class="form-group"><label>URL de grabación (Loom / Teams / MP4) *</label><input type="url" name="screen_recording_url" required placeholder="https://..." /></div>
        <div class="form-group"><label>Resumen ejecutivo *</label><textarea name="summary" required></textarea></div>
        <button type="submit" class="btn btn-primary mt-8">Publicar Grabación</button>
      </form>`
    );
    document.getElementById('m-vid-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/async-updates`, {
          method: 'POST',
          body: Object.fromEntries(fd.entries()),
        });
        closeModal();
        showToast('Grabación asincrónica publicada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelector('#cp-btn-comm')?.addEventListener('click', () => {
    openModal(
      'Configurar Plan de Comunicación Asincrónica',
      `<form id="m-comm-form">
        <div class="form-group"><label>Canal único *</label><input type="text" name="single_channel_name" value="${escapeHtml(plan.communication_plan?.single_channel_name || '#proyecto-digital')}" required /></div>
        <div class="form-group"><label>Cadencia asincrónica *</label><input type="text" name="async_cadence" value="${escapeHtml(plan.communication_plan?.async_cadence || 'Semanal (viernes, video 5 min)')}" required /></div>
        <div class="form-group"><label>Protocolo de escalado</label><textarea name="escalation_protocol">${escapeHtml(plan.communication_plan?.escalation_protocol || '')}</textarea></div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Plan</button>
      </form>`
    );
    document.getElementById('m-comm-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/planning/communication-plan`, {
          method: 'PUT',
          body: Object.fromEntries(fd.entries()),
        });
        closeModal();
        showToast('Plan de comunicación guardado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelector('#cp-btn-qual')?.addEventListener('click', () => {
    openModal(
      'Configurar Plan de Calidad (KPIs SRS)',
      `<form id="m-qual-form">
        <div class="form-group"><label>Estrategia de pruebas internas *</label><textarea name="internal_testing_strategy" required>${escapeHtml(plan.quality_plan?.internal_testing_strategy || '')}</textarea></div>
        <div class="form-group"><label>Umbrales de aceptación</label><textarea name="acceptance_thresholds_summary">${escapeHtml(plan.quality_plan?.acceptance_thresholds_summary || '')}</textarea></div>
        <div class="form-group"><label>KPIs clave (formato Nombre: Meta | Nombre2: Meta2)</label><input type="text" name="kpi_text" value="${escapeHtml((plan.quality_plan?.kpis || []).map((k) => `${k.kpi}: ${k.target}`).join(' | '))}" /></div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Plan de Calidad</button>
      </form>`
    );
    document.getElementById('m-qual-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const raw = String(fd.get('kpi_text') || '').trim();
      const kpis = raw
        ? raw.split('|').map((ch) => {
            const [k, ...rest] = ch.split(':');
            return { kpi: k.trim(), target: rest.join(':').trim() || '100%' };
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
        closeModal();
        showToast('Plan de calidad actualizado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
