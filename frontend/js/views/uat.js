// Módulo 5 (Parte A) · Centro de Pruebas de Aceptación de Usuario (UAT) en 6 Pasos + Exportación Excel/Word

import { apiFetch, getAuthHeaders } from '../api.js';
import { closeModal, escapeHtml, openModal, showToast, state } from '../app.js';

const PROF_LABELS = { BASIC: 'Básica', INTERMEDIATE: 'Intermedia', ADVANCED: 'Avanzada' };

async function downloadWithAuth(url, filename) {
  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) throw new Error(`Error al exportar (${resp.status})`);
  const blob = await resp.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

export async function renderUatView(root, overview, actionsEl, reload) {
  const [closure, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/closure`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);

  const role = state.currentUser?.role;
  const uat = closure.uat;

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="uat-btn-plan">${uat ? '⚙️ Plan, Criterios y Entorno' : '+ Iniciar Plan UAT (Paso 1)'}</button>
    ${
      uat
        ? `<button class="btn btn-outline btn-sm" id="uat-btn-export-xlsx">📊 Plantilla Excel (.csv)</button>
           <button class="btn btn-outline btn-sm" id="uat-btn-export-doc">📄 Acta Word (.doc)</button>
           <button class="btn btn-primary btn-sm" id="uat-btn-script">+ Guión (5 campos)</button>`
        : ''
    }
  `;

  if (!uat) {
    root.innerHTML = `
      <div class="banner banner-info">
        <strong>Pruebas de Aceptación de Usuario (UAT) en 6 Pasos:</strong>
        Valide usabilidad y funcionalidad en escenarios reales y utilice esta fase como entrenamiento práctico del departamento.
        <ol style="margin:8px 0 0 18px;padding:0;line-height:1.7;">
          <li><strong>Criterios de aceptación y entorno realista</strong> (alcance, tiempos, seguridad e infraestructura independiente).</li>
          <li><strong>Plan UAT y guiones paso a paso</strong> con los 5 campos básicos (Nombre, Descripción, Estado inicial, Acciones, Resultado esperado).</li>
          <li><strong>Grupo de usuarios independientes del desarrollo</strong> con destreza tecnológica variada.</li>
          <li><strong>Ejecución controlada y reporte uniforme</strong> de resultados, incidencias y comentarios de mejora.</li>
          <li><strong>Corrección con capacidad reservada y punto de control previo a producción</strong> (incl. contingencia/reversión).</li>
          <li><strong>Formalización con Sign-Off / Acta de Aceptación</strong> (versión, resultados, reservas con plazo y firmas) exportable a Excel y Word.</li>
        </ol>
      </div>`;
  } else {
    const scripts = uat.scripts || [];
    const participants = uat.participants || [];
    const defects = uat.defects || [];
    const cp = uat.checkpoint || {};

    const passedCnt = scripts.filter((s) => ['PASSED', 'RETEST_PASSED'].includes(s.execution_status)).length;
    const failedCnt = scripts.filter((s) => s.execution_status === 'FAILED').length;
    const bugPct = uat.bugfix_capacity_hours ? Math.min(100, Math.round((uat.bugfix_hours_used / uat.bugfix_capacity_hours) * 100)) : 0;

    // Estado de los 6 pasos
    const stepsStatus = [
      { num: 1, title: 'Criterios y Entorno', done: uat.env_ready && uat.crit_all_scope_included },
      { num: 2, title: 'Plan y Guiones (5 campos)', done: scripts.length > 0 && uat.shared_with_stakeholders },
      { num: 3, title: 'Usuarios del Depto', done: participants.length > 0 },
      { num: 4, title: 'Ejecución e Incidencias', done: cp.all_scripts_executed },
      { num: 5, title: 'Corrección y Checkpoint', done: cp.all_scripts_passed && cp.zero_open_blockers && cp.contingency_rollback_validated },
      { num: 6, title: 'Acta Sign-Off', done: Boolean(uat.signoff) },
    ];

    // Desglose por nivel de destreza tecnológica (Paso 3)
    const profCounts = {
      BASIC: participants.filter((p) => p.tech_proficiency === 'BASIC').length,
      INTERMEDIATE: participants.filter((p) => p.tech_proficiency === 'INTERMEDIATE').length,
      ADVANCED: participants.filter((p) => p.tech_proficiency === 'ADVANCED').length,
    };

    root.innerHTML = `
      <!-- Barra visual de los 6 Pasos UAT -->
      <div class="card mb-16" style="padding:12px 14px;">
        <div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;">
          ${stepsStatus
            .map(
              (st) => `
            <div style="padding:8px 10px;border-radius:5px;border:1px solid ${st.done ? '#57d9a3' : 'var(--border)'};background:${st.done ? 'var(--green-soft)' : 'var(--bg-subtle)'};font-size:12px;">
              <div style="font-weight:800;color:${st.done ? 'var(--green-text)' : 'var(--blue-text)'};">${st.done ? '✓ ' : ''}Paso ${st.num}</div>
              <div style="color:var(--text);font-weight:600;">${st.title}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <!-- PASO 1: Criterios de Aceptación + Entorno Realista -->
      <div class="grid grid-2 mb-16">
        <div class="card">
          <div class="card-header">
            <div><h3 class="card-title">Paso 1A · Criterios de Aceptación y Plan UAT</h3><p class="card-sub">Condiciones pactadas antes de iniciar las pruebas y cadencia (${uat.uat_cadence === 'ITERATIVE_PER_SPRINT' ? 'Iterativa por Sprint' : 'Concentrada Pre-Lanzamiento'})</p></div>
            <span class="badge ${uat.shared_with_stakeholders ? 'badge-green' : 'badge-amber'}">${uat.shared_with_stakeholders ? '✓ Plan compartido' : 'Sin compartir'}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;font-size:12.5px;">
            <div>${uat.crit_all_scope_included ? '✅' : '⬜'} Incluye todas las funciones del alcance pactado</div>
            <div>${uat.crit_test_list_passed ? '✅' : '⬜'} Supera el 100% de la lista de guiones UAT en entorno definido</div>
            <div>✅ Tiempo de respuesta máximo permitido: <strong>≤ ${uat.crit_max_response_ms} ms</strong></div>
            <div>${uat.crit_zero_blockers ? '✅' : '⬜'} Cero defectos bloqueantes o críticos abiertos</div>
            ${uat.acceptance_criteria_notes ? `<div class="muted mt-8"><strong>Notas:</strong> ${escapeHtml(uat.acceptance_criteria_notes)}</div>` : ''}
            <div class="muted mt-8"><strong>Método evaluación:</strong> ${escapeHtml(uat.evaluation_method)}</div>
            ${uat.risks_covered ? `<div class="muted"><strong>Riesgos cubiertos:</strong> ${escapeHtml(uat.risks_covered)}</div>` : ''}
            ${uat.resources_needed ? `<div class="muted"><strong>Recursos necesarios:</strong> ${escapeHtml(uat.resources_needed)}</div>` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div><h3 class="card-title">Paso 1B · Preparación del Entorno de Pruebas Realista</h3><p class="card-sub">URL: ${escapeHtml(uat.environment_url || 'Sin definir')}</p></div>
            <span class="badge ${uat.env_ready ? 'badge-green' : 'badge-amber'}">${uat.env_ready ? '✓ Entorno Listo' : 'Pendiente verificar'}</span>
          </div>
          <div class="grid grid-2" style="gap:8px;font-size:12.5px;">
            <div style="padding:8px;border-radius:4px;background:${uat.env_independent_verified ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${uat.env_independent_verified ? '✅' : '⏳'} Ambiente independiente</div>
            <div style="padding:8px;border-radius:4px;background:${uat.env_workload_realistic ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${uat.env_workload_realistic ? '✅' : '⏳'} Carga de trabajo realista</div>
            <div style="padding:8px;border-radius:4px;background:${uat.env_security_privacy_ok ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${uat.env_security_privacy_ok ? '✅' : '⏳'} Seguridad y privacidad</div>
            <div style="padding:8px;border-radius:4px;background:${uat.env_infra_perf_ok ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${uat.env_infra_perf_ok ? '✅' : '⏳'} Infraestructura y rendimiento</div>
          </div>
          <div class="mt-12 muted"><strong>Objetivo:</strong> ${escapeHtml(uat.objective)}</div>
        </div>
      </div>

      <!-- PASO 2 & 4: Guiones de Prueba UAT (5 Campos Básicos) y Ejecución Controlada -->
      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Pasos 2 y 4 · Guiones de Prueba UAT (5 Campos Básicos) y Ejecución Controlada</h3>
            <p class="card-sub">Nombre · Descripción · Estado inicial · Acciones paso a paso · Resultado esperado + Comentarios de mejora</p>
          </div>
          <div class="flex">
            <span class="badge badge-green">✓ Aprobados: ${passedCnt}/${scripts.length}</span>
            ${failedCnt ? `<span class="badge badge-red">✗ Fallidos: ${failedCnt}</span>` : ''}
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>1. Nombre y RTM</th>
                <th>2. Descripción</th>
                <th>3. Estado Inicial</th>
                <th>4. Acciones por Realizar</th>
                <th>5. Resultado Esperado</th>
                <th>Ejecución y Mejoras</th>
              </tr>
            </thead>
            <tbody>
              ${
                scripts.length
                  ? scripts
                      .map(
                        (s) => `
                    <tr>
                      <td>
                        <strong>${s.script_code}</strong> <span class="badge badge-purple">${s.req_code}</span>
                        <div style="font-weight:700;margin-top:2px;">${escapeHtml(s.title)}</div>
                        ${s.assigned_participant_name ? `<div class="muted">👤 ${escapeHtml(s.assigned_participant_name)} (${PROF_LABELS[s.assigned_participant_proficiency] || ''})</div>` : ''}
                        ${s.sprint_cycle ? `<span class="badge badge-gray">${escapeHtml(s.sprint_cycle)}</span>` : ''}
                      </td>
                      <td class="muted">${escapeHtml(s.description || 'Validación de flujo operativo')}</td>
                      <td class="muted">${escapeHtml(s.preconditions || 'Usuario autenticado y datos de prueba cargados')}</td>
                      <td style="font-size:12px;">
                        ${s.steps.length ? `<ol style="margin:0;padding-left:16px;">${s.steps.map((st) => `<li>${escapeHtml(st)}</li>`).join('')}</ol>` : '—'}
                      </td>
                      <td style="font-size:12.5px;">${escapeHtml(s.expected_result)}</td>
                      <td>
                        <div class="mb-12">
                          <span class="badge ${s.execution_status.includes('PASSED') ? 'badge-green' : s.execution_status === 'FAILED' ? 'badge-red' : 'badge-gray'}">${s.execution_status}</span>
                        </div>
                        ${s.evidence_notes ? `<div class="muted"><strong>Evidencia:</strong> ${escapeHtml(s.evidence_notes)}</div>` : ''}
                        ${s.improvement_comments ? `<div class="muted" style="color:var(--blue-text);">💡 <strong>Mejora:</strong> ${escapeHtml(s.improvement_comments)}</div>` : ''}
                        <button class="btn btn-primary btn-sm mt-8 btn-exec-modal" data-sid="${s.id}" ${role !== 'DEPARTMENT_REQUESTER' ? 'disabled title="Solo usuarios del Departamento (independientes del desarrollo) ejecutan UAT"' : ''}>
                          Registrar Resultado
                        </button>
                      </td>
                    </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="6" class="muted" style="text-align:center;padding:20px;">Sin guiones UAT todavía. Pulse <strong>+ Guión (5 campos)</strong> para diseñar los casos de prueba.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- PASO 3 (Usuarios) y PASO 4/5 (Incidencias + Capacidad Bugfix + Checkpoint) -->
      <div class="grid grid-2 mb-16">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Paso 3 · Grupo de Usuarios del Departamento (${participants.length})</h3>
              <p class="card-sub">Independientes del desarrollo · Perfiles variados para interpretar resultados</p>
            </div>
            <button class="btn btn-outline btn-sm" id="uat-btn-part">+ Añadir Usuario</button>
          </div>
          <div class="flex mb-12">
            <span class="badge badge-amber">Básica: ${profCounts.BASIC}</span>
            <span class="badge badge-blue">Intermedia: ${profCounts.INTERMEDIATE}</span>
            <span class="badge badge-purple">Avanzada: ${profCounts.ADVANCED}</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Colaborador</th><th>Rol de Negocio</th><th>Destreza</th><th>Independiente Dev</th></tr></thead>
              <tbody>
                ${participants
                  .map(
                    (p) => `<tr>
                      <td><strong>${escapeHtml(p.full_name)}</strong>${p.usage_profile_notes ? `<div class="muted">${escapeHtml(p.usage_profile_notes)}</div>` : ''}</td>
                      <td>${escapeHtml(p.department_role)}</td>
                      <td><span class="badge badge-blue">${PROF_LABELS[p.tech_proficiency] || p.tech_proficiency}</span></td>
                      <td><span class="badge badge-green">✓ Sí</span></td>
                    </tr>`
                  )
                  .join('') || '<tr><td colspan="4" class="muted">Perfile usuarios finales con distinta destreza tecnológica.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Paso 4 y 5 · Incidencias UAT y Capacidad de Corrección</h3>
              <p class="card-sub">Reserva bugfix: <strong>${uat.bugfix_hours_used}h / ${uat.bugfix_capacity_hours}h</strong> (${bugPct}%)</p>
            </div>
            <button class="btn btn-warning btn-sm" id="uat-btn-defect">🐞 Reportar Incidencia</button>
          </div>
          <div class="progress-track mb-12">
            <div class="progress-fill ${bugPct >= 100 ? 'danger' : bugPct >= 80 ? 'warn' : 'ok'}" style="width:${bugPct}%"></div>
          </div>
          <div class="muted mb-12"><strong>Protocolo de revalidación conjunta:</strong> ${escapeHtml(uat.revalidation_protocol)}</div>
          ${
            defects.length
              ? defects
                  .map(
                    (d) => `<div style="border-top:1px solid var(--border);padding:8px 0;" class="flex-between">
                      <div>
                        <span class="badge ${['BLOCKER', 'CRITICAL'].includes(d.severity) ? 'badge-red' : 'badge-amber'}">${d.severity}</span>
                        <strong>DEF-${String(d.id).padStart(3, '0')} · ${escapeHtml(d.title)}</strong>
                        <span class="badge badge-gray">${d.status}</span>
                        <div class="muted">Reportó: ${escapeHtml(d.reported_by_name)} · Real: ${escapeHtml(d.actual_behavior)}</div>
                      </div>
                      <div class="flex">
                        ${d.status !== 'VERIFIED_CLOSED' && ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role) ? `<button class="btn btn-outline btn-sm btn-def-upd" data-id="${d.id}" data-st="READY_FOR_RETEST">Corregido</button>` : ''}
                        ${d.status === 'READY_FOR_RETEST' && ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(role) ? `<button class="btn btn-success btn-sm btn-def-upd" data-id="${d.id}" data-st="VERIFIED_CLOSED">✓ Revalidar y Cerrar</button>` : ''}
                      </div>
                    </div>`
                  )
                  .join('')
              : '<div class="muted">Sin incidencias UAT abiertas.</div>'
          }
        </div>
      </div>

      <!-- PASO 5 (Punto de Control) y PASO 6 (Formalización Sign-Off / Acta) -->
      <div class="grid grid-2">
        <div class="card">
          <div class="card-header">
            <div><h3 class="card-title">Paso 5 · Punto de Control Previo a Producción</h3><p class="card-sub">Verificación objetiva antes de formalizar el Sign-Off</p></div>
            <span class="badge ${cp.ready_for_signoff ? 'badge-green' : 'badge-amber'}">${cp.ready_for_signoff ? '✓ Punto de Control OK' : 'En progreso'}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
            <div>${cp.all_scripts_executed ? '✅' : '⏳'} Se han recogido los resultados de todos los guiones UAT</div>
            <div>${cp.all_scripts_passed ? '✅' : '⏳'} Todas las pruebas tienen resultado satisfactorio (PASSED / RETEST_PASSED)</div>
            <div>${cp.zero_open_blockers ? '✅' : '❌'} Cero defectos bloqueantes o críticos abiertos (${cp.open_blockers_count || 0})</div>
            <div>${cp.contingency_rollback_validated ? '✅' : '⏳'} Planes de contingencia / reversión de cambios validados</div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div><h3 class="card-title">Paso 6 · Formalización de Aprobación (Sign-Off / Acta UAT)</h3><p class="card-sub">Versión probada, resultados, reservas con plazo de corrección y firma</p></div>
          </div>
          ${
            uat.signoff
              ? `<div class="banner banner-success">
                  <div><strong>✅ Aprobado formalmente por:</strong> ${escapeHtml(uat.signoff.authorized_rep)}</div>
                  <div><strong>Versión probada:</strong> v${escapeHtml(uat.signoff.tested_version)} · <strong>Decisión:</strong> ${escapeHtml(uat.signoff.decision)}</div>
                  <div class="mt-8">${escapeHtml(uat.signoff.comments)}</div>
                  ${
                    uat.signoff.reservations?.length
                      ? `<div class="mt-8"><strong>Reservas / Defectos menores con plazo:</strong>
                          <ul style="margin:4px 0 0 18px;padding:0;">
                            ${uat.signoff.reservations.map((r) => `<li>${escapeHtml(r.defect)} — Plazo: <strong>${escapeHtml(r.deadline)}</strong> (${escapeHtml(r.owner || 'Dev')})</li>`).join('')}
                          </ul>
                        </div>`
                      : ''
                  }
                  <div class="mono mt-8">Sello Sign-Off: ${uat.signoff.signature_hash.slice(0, 32)}…</div>
                </div>`
              : `<div class="banner banner-warning">
                  <strong>🔒 Pendiente de Sign-Off del Departamento Solicitante.</strong>
                  Al emitirlo se desbloquea el paso a producción (Módulo 5B) y queda incluido en el Acta Word/Excel exportable.
                </div>
                <button class="btn btn-success" id="uat-btn-signoff" ${!['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(role) ? 'disabled title="Solo el Departamento Solicitante o Administrador puede firmar el Sign-Off"' : ''}>
                  ✍️ Formalizar Aprobación (Sign-Off UAT)
                </button>`
          }
        </div>
      </div>
    `;
  }

  // Exportar Excel y Word
  actionsEl.querySelector('#uat-btn-export-xlsx')?.addEventListener('click', async () => {
    try {
      await downloadWithAuth(`/api/projects/${overview.id}/closure/uat/export/excel`, `Plantilla_UAT_${overview.project_code}.csv`);
      showToast('Plantilla UAT Excel (.csv) descargada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  actionsEl.querySelector('#uat-btn-export-doc')?.addEventListener('click', async () => {
    try {
      await downloadWithAuth(`/api/projects/${overview.id}/closure/uat/export/word`, `Acta_y_Plan_UAT_${overview.project_code}.doc`);
      showToast('Documento Word (.doc) con Plan, Guiones y Acta Sign-Off descargado', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Modal Plan UAT, Criterios y Entorno (Pasos 1, 2 y 5)
  actionsEl.querySelector('#uat-btn-plan').addEventListener('click', () => {
    openModal(
      'Configurar Plan UAT, Criterios de Aceptación y Entorno Realista',
      `<form id="m-uat-plan">
        <div class="form-grid">
          <div class="form-group full"><label>Objetivo del Plan UAT *</label><input type="text" name="objective" value="${escapeHtml(uat?.objective || 'Validar usabilidad, funcionalidad y entrenar a usuarios del departamento en escenarios reales')}" required /></div>
          <div class="form-group"><label>URL Entorno de Pruebas *</label><input type="url" name="environment_url" value="${escapeHtml(uat?.environment_url || 'https://staging.empresa.local')}" /></div>
          <div class="form-group">
            <label>Cadencia UAT (Paso 4)</label>
            <select name="uat_cadence">
              <option value="PRE_RELEASE" ${uat?.uat_cadence !== 'ITERATIVE_PER_SPRINT' ? 'selected' : ''}>Concentrada previa al lanzamiento</option>
              <option value="ITERATIVE_PER_SPRINT" ${uat?.uat_cadence === 'ITERATIVE_PER_SPRINT' ? 'selected' : ''}>Iterativa al cierre de cada Sprint (Ágil)</option>
            </select>
          </div>
          <div class="form-group"><label>Tiempo máx. respuesta aceptado (ms)</label><input type="number" min="50" name="crit_max_response_ms" value="${uat?.crit_max_response_ms ?? 800}" /></div>
          <div class="form-group"><label>Reserva horas Dev para corrección UAT *</label><input type="number" step="0.5" min="1" name="bugfix_capacity_hours" value="${uat?.bugfix_capacity_hours || 8}" required /></div>

          <div class="form-group full">
            <label>Paso 1 · Criterios de Aceptación y Preparación del Entorno Realista</label>
            <div class="check-grid">
              <label class="check-row"><input type="checkbox" name="crit_all_scope_included" ${uat?.crit_all_scope_included !== false ? 'checked' : ''} /> Alcance pactado completo</label>
              <label class="check-row"><input type="checkbox" name="crit_test_list_passed" ${uat?.crit_test_list_passed !== false ? 'checked' : ''} /> Lista de pruebas aprobada</label>
              <label class="check-row"><input type="checkbox" name="crit_zero_blockers" ${uat?.crit_zero_blockers !== false ? 'checked' : ''} /> Cero bloqueantes</label>
              <label class="check-row"><input type="checkbox" name="env_independent_verified" ${uat?.env_independent_verified ? 'checked' : ''} /> Ambiente independiente</label>
              <label class="check-row"><input type="checkbox" name="env_workload_realistic" ${uat?.env_workload_realistic ? 'checked' : ''} /> Carga de trabajo realista</label>
              <label class="check-row"><input type="checkbox" name="env_security_privacy_ok" ${uat?.env_security_privacy_ok ? 'checked' : ''} /> Seguridad y privacidad</label>
              <label class="check-row"><input type="checkbox" name="env_infra_perf_ok" ${uat?.env_infra_perf_ok ? 'checked' : ''} /> Infraestructura y rendimiento</label>
              <label class="check-row"><input type="checkbox" name="shared_with_stakeholders" ${uat?.shared_with_stakeholders ? 'checked' : ''} /> Plan compartido con partes</label>
              <label class="check-row"><input type="checkbox" name="contingency_rollback_validated" ${uat?.contingency_rollback_validated ? 'checked' : ''} /> Contingencia/reversión OK</label>
            </div>
          </div>

          <div class="form-group"><label>Riesgos del proyecto cubiertos</label><input type="text" name="risks_covered" value="${escapeHtml(uat?.risks_covered || '')}" placeholder="Ej. Pérdida de red en muelle, permisos de usuario" /></div>
          <div class="form-group"><label>Recursos necesarios</label><input type="text" name="resources_needed" value="${escapeHtml(uat?.resources_needed || '')}" placeholder="Ej. 3 cuentas sandbox, 2 tabletas, datos anónimos" /></div>
          <div class="form-group full"><label>Método de evaluación</label><input type="text" name="evaluation_method" value="${escapeHtml(uat?.evaluation_method || 'Ejecución controlada de guiones por usuarios finales con reporte uniforme')}" /></div>
          <div class="form-group full"><label>Protocolo de revalidación conjunta de incidencias (Paso 5)</label><input type="text" name="revalidation_protocol" value="${escapeHtml(uat?.revalidation_protocol || 'El usuario reportante reejecuta el guión en staging tras la corrección antes de cerrar')}" /></div>
          <div class="form-group full"><label>Notas de criterios de aceptación</label><textarea name="acceptance_criteria_notes">${escapeHtml(uat?.acceptance_criteria_notes || '')}</textarea></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Plan UAT</button>
      </form>`
    );
    document.getElementById('m-uat-plan').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/plan`, {
          method: 'PUT',
          body: {
            objective: fd.get('objective'),
            environment_url: fd.get('environment_url'),
            uat_cadence: fd.get('uat_cadence'),
            crit_max_response_ms: Number(fd.get('crit_max_response_ms') || 800),
            bugfix_capacity_hours: Number(fd.get('bugfix_capacity_hours')),
            crit_all_scope_included: fd.get('crit_all_scope_included') === 'on',
            crit_test_list_passed: fd.get('crit_test_list_passed') === 'on',
            crit_zero_blockers: fd.get('crit_zero_blockers') === 'on',
            env_independent_verified: fd.get('env_independent_verified') === 'on',
            env_workload_realistic: fd.get('env_workload_realistic') === 'on',
            env_security_privacy_ok: fd.get('env_security_privacy_ok') === 'on',
            env_infra_perf_ok: fd.get('env_infra_perf_ok') === 'on',
            shared_with_stakeholders: fd.get('shared_with_stakeholders') === 'on',
            contingency_rollback_validated: fd.get('contingency_rollback_validated') === 'on',
            risks_covered: fd.get('risks_covered'),
            resources_needed: fd.get('resources_needed'),
            evaluation_method: fd.get('evaluation_method'),
            revalidation_protocol: fd.get('revalidation_protocol'),
            acceptance_criteria_notes: fd.get('acceptance_criteria_notes'),
          },
        });
        closeModal();
        showToast('Plan UAT, criterios y entorno guardados', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Guión UAT con los 5 campos básicos exactos (Paso 2)
  actionsEl.querySelector('#uat-btn-script')?.addEventListener('click', () => {
    openModal(
      'Nuevo Guión de Prueba UAT (5 Campos Básicos)',
      `<form id="m-uat-script">
        <div class="form-grid">
          <div class="form-group">
            <label>Requisito RTM vinculado *</label>
            <select name="requirement_id">${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')}</select>
          </div>
          <div class="form-group">
            <label>Usuario asignado (opcional)</label>
            <select name="assigned_participant_id">
              <option value="">(Cualquier tester del depto)</option>
              ${(uat?.participants || []).map((p) => `<option value="${p.id}">${escapeHtml(p.full_name)} (${PROF_LABELS[p.tech_proficiency]})</option>`).join('')}
            </select>
          </div>
          <div class="form-group full"><label>1. Nombre de la prueba *</label><input type="text" name="title" placeholder="Ej. Registro completo de albarán con generación de QR" required /></div>
          <div class="form-group full"><label>2. Descripción (Propósito de la validación) *</label><input type="text" name="description" placeholder="Verificar que el operario puede registrar mercancía sin transcripción manual" required /></div>
          <div class="form-group full"><label>3. Estado inicial (Condiciones previas necesarias) *</label><input type="text" name="preconditions" placeholder="Usuario de almacén autenticado y pedido #PO-104 abierto en staging" required /></div>
          <div class="form-group full"><label>4. Acciones por realizar (un paso por línea) *</label><textarea name="steps" required placeholder="1. Abrir pantalla de Recepción&#10;2. Escanear pedido #PO-104&#10;3. Introducir 10 unidades y pulsar Confirmar"></textarea></div>
          <div class="form-group full"><label>5. Resultado esperado (Comportamiento exacto) *</label><textarea name="expected_result" required placeholder="Se crea el albarán en <= 800ms, se genera etiqueta PDF con QR y el stock sube +10 unidades"></textarea></div>
          <div class="form-group full"><label>Ciclo / Sprint (si UAT iterativa)</label><input type="text" name="sprint_cycle" placeholder="Ej. Sprint 1 / Pre-Lanzamiento v1.0" /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Crear Guión UAT</button>
      </form>`
    );
    document.getElementById('m-uat-script').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const steps = String(fd.get('steps') || '')
        .split('\n')
        .map((x) => x.replace(/^\d+[\.\)]\s*/, '').trim())
        .filter(Boolean);
      const partId = fd.get('assigned_participant_id');
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/scripts`, {
          method: 'POST',
          body: {
            requirement_id: Number(fd.get('requirement_id')),
            assigned_participant_id: partId ? Number(partId) : null,
            title: fd.get('title'),
            description: fd.get('description'),
            preconditions: fd.get('preconditions'),
            steps,
            expected_result: fd.get('expected_result'),
            sprint_cycle: fd.get('sprint_cycle'),
          },
        });
        closeModal();
        showToast('Guión UAT con 5 campos creado y enlazado a RTM', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Añadir Participante (Paso 3)
  root.querySelector('#uat-btn-part')?.addEventListener('click', () => {
    openModal(
      'Perfilar Colaborador del Departamento (Paso 3)',
      `<form id="m-uat-part">
        <div class="form-grid">
          <div class="form-group"><label>Nombre completo *</label><input type="text" name="full_name" required /></div>
          <div class="form-group"><label>Rol de negocio en el departamento *</label><input type="text" name="department_role" required /></div>
          <div class="form-group">
            <label>Nivel de destreza tecnológica *</label>
            <select name="tech_proficiency">
              <option value="BASIC">Básica</option>
              <option value="INTERMEDIATE" selected>Intermedia</option>
              <option value="ADVANCED">Avanzada</option>
            </select>
          </div>
          <div class="form-group"><label>Notas de perfil de uso</label><input type="text" name="usage_profile_notes" placeholder="Ej. Uso diario en tableta en almacén" /></div>
          <div class="form-group full">
            <label class="check-row"><input type="checkbox" name="is_independent_from_dev" checked /> Confirmo que es ajeno al desarrollo del software (Independencia SoD)</label>
          </div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Añadir al Grupo UAT</button>
      </form>`
    );
    document.getElementById('m-uat-part').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/participants`, {
          method: 'POST',
          body: {
            full_name: fd.get('full_name'),
            department_role: fd.get('department_role'),
            tech_proficiency: fd.get('tech_proficiency'),
            usage_profile_notes: fd.get('usage_profile_notes'),
            is_independent_from_dev: fd.get('is_independent_from_dev') === 'on',
          },
        });
        closeModal();
        showToast('Colaborador perfilado en grupo UAT', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Uniforme de Ejecución de Guión + Comentarios de Mejora (Paso 4)
  root.querySelectorAll('.btn-exec-modal').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = uat.scripts.find((x) => x.id === Number(btn.dataset.sid));
      openModal(
        `Ejecutar ${s.script_code} · Formato Único de Reporte`,
        `<form id="m-exec-script">
          <div class="muted mb-12"><strong>${escapeHtml(s.title)}</strong><br/>Esperado: ${escapeHtml(s.expected_result)}</div>
          <div class="form-group">
            <label>Resultado de la prueba *</label>
            <select name="execution_status">
              <option value="PASSED">✅ Satisfactorio (PASSED)</option>
              <option value="RETEST_PASSED">🔄 Revalidado Satisfactorio tras corrección (RETEST_PASSED)</option>
              <option value="FAILED">❌ Falló (FAILED — requiere incidencia)</option>
            </select>
          </div>
          <div class="form-group"><label>Evidencia / Resultado observado *</label><textarea name="evidence_notes" required placeholder="Describa lo observado o adjunte referencia de captura...">${escapeHtml(s.evidence_notes || '')}</textarea></div>
          <div class="form-group"><label>Comentarios opcionales de mejora / usabilidad (para revisión conjunta)</label><textarea name="improvement_comments" placeholder="Ej. Sugerimos ampliar el botón Confirmar para uso táctil con guantes...">${escapeHtml(s.improvement_comments || '')}</textarea></div>
          <button type="submit" class="btn btn-primary mt-8">Guardar Resultado</button>
        </form>`
      );
      document.getElementById('m-exec-script').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const statusRes = fd.get('execution_status');
        try {
          await apiFetch(`/api/projects/${overview.id}/closure/uat/scripts/${s.id}/execute`, {
            method: 'POST',
            body: {
              execution_status: statusRes,
              evidence_notes: fd.get('evidence_notes'),
              improvement_comments: fd.get('improvement_comments'),
            },
          });
          closeModal();
          showToast(`Guión ${s.script_code} registrado como ${statusRes}`, statusRes === 'FAILED' ? 'error' : 'success');
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  // Modal Reporte Uniforme de Incidencias (Paso 4)
  root.querySelector('#uat-btn-defect')?.addEventListener('click', () => {
    openModal(
      'Reporte Uniforme de Incidencia UAT',
      `<form id="m-uat-def">
        <div class="form-grid">
          <div class="form-group"><label>Título incidencia *</label><input type="text" name="title" required /></div>
          <div class="form-group">
            <label>Severidad *</label>
            <select name="severity"><option value="BLOCKER">Blocker</option><option value="CRITICAL">Crítica</option><option value="MAJOR" selected>Mayor</option><option value="MINOR">Menor</option></select>
          </div>
          <div class="form-group full">
            <label>Guión UAT asociado (opcional)</label>
            <select name="uat_script_id">
              <option value="">(General)</option>
              ${(uat?.scripts || []).map((s) => `<option value="${s.id}">${s.script_code} — ${escapeHtml(s.title)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full"><label>Pasos para reproducir *</label><textarea name="steps_to_reproduce" required></textarea></div>
          <div class="form-group"><label>Comportamiento esperado *</label><input type="text" name="expected_behavior" required /></div>
          <div class="form-group"><label>Comportamiento real observado *</label><input type="text" name="actual_behavior" required /></div>
        </div>
        <button type="submit" class="btn btn-warning mt-8">Registrar Incidencia</button>
      </form>`
    );
    document.getElementById('m-uat-def').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const sid = fd.get('uat_script_id');
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/defects`, {
          method: 'POST',
          body: {
            uat_script_id: sid ? Number(sid) : null,
            reported_by_name: state.currentUser.full_name,
            severity: fd.get('severity'),
            title: fd.get('title'),
            steps_to_reproduce: fd.get('steps_to_reproduce'),
            expected_behavior: fd.get('expected_behavior'),
            actual_behavior: fd.get('actual_behavior'),
          },
        });
        closeModal();
        showToast('Incidencia UAT registrada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelectorAll('.btn-def-upd').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/defects/${btn.dataset.id}`, {
          method: 'PUT',
          body: { status: btn.dataset.st, fix_hours_logged: btn.dataset.st === 'READY_FOR_RETEST' ? 2 : 0 },
        });
        showToast('Incidencia UAT actualizada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Formalización Sign-Off con versión y reservas con plazo (Paso 6)
  root.querySelector('#uat-btn-signoff')?.addEventListener('click', () => {
    openModal(
      'Paso 6 · Formalizar Aprobación UAT (Sign-Off / Acta)',
      `<form id="m-uat-so">
        <div class="form-grid">
          <div class="form-group"><label>Versión probada *</label><input type="text" name="tested_version" value="1.0.0" required /></div>
          <div class="form-group">
            <label>Resolución del Departamento *</label>
            <select name="decision">
              <option value="APPROVED">Aprobado sin reservas para producción</option>
              <option value="APPROVED_WITH_MINOR_RESERVATIONS">Aprobado con reservas menores con plazo</option>
            </select>
          </div>
          <div class="form-group full"><label>Comentarios de conformidad</label><textarea name="comments">Validación funcional y entrenamiento práctico UAT completados satisfactoriamente.</textarea></div>
          <div class="form-group"><label>Reserva / defecto menor pendiente (opcional)</label><input type="text" name="res_defect" placeholder="Ej. Ajustar margen de impresión en etiqueta" /></div>
          <div class="form-group"><label>Plazo acordado de corrección</label><input type="date" name="res_deadline" /></div>
        </div>
        <button type="submit" class="btn btn-success mt-8">✍️ Emitir Firma Sign-Off Oficial</button>
      </form>`
    );
    document.getElementById('m-uat-so').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const resDef = String(fd.get('res_defect') || '').trim();
      const reservations = resDef
        ? [{ defect: resDef, deadline: fd.get('res_deadline') || 'Próximo parche', owner: overview.assigned_developer }]
        : [];
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/signoff`, {
          method: 'POST',
          body: {
            tested_version: fd.get('tested_version'),
            decision: fd.get('decision'),
            comments: fd.get('comments'),
            reservations,
          },
        });
        closeModal();
        showToast('Sign-Off UAT firmado. Puedes descargar el Acta Word/Excel.', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
