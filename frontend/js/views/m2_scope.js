import { apiFetch } from '../api.js';
import { escapeHtml, showToast, state } from '../app.js';

export async function renderM2Scope(container, overview, reloadAll) {
  const [charter, reqs, designs, rtm] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/charter`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
    apiFetch(`/api/projects/${overview.id}/design-artifacts`),
    apiFetch(`/api/projects/${overview.id}/rtm`),
  ]);

  const role = state.currentUser?.role;
  const canEditCharter = ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role);
  const canConfirmCharter = ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(role);

  // Clasificación para cuadrante Impacto vs Esfuerzo
  const quickWins = reqs.filter((r) => r.impact_score >= 4 && r.effort_score <= 2);
  const majorProjects = reqs.filter((r) => r.impact_score >= 4 && r.effort_score >= 3);
  const fillIns = reqs.filter((r) => r.impact_score <= 3 && r.effort_score <= 2);
  const lowValue = reqs.filter((r) => r.impact_score <= 3 && r.effort_score >= 3);

  container.innerHTML = `
    ${
      overview.scope_baseline_locked
        ? '<div class="banner banner-info">🔒 <strong>Línea Base de Alcance Bloqueada:</strong> El catálogo está congelado. Cualquier requisito adicional debe entrar mediante el Escudo de Control de Cambios en el Módulo 4.</div>'
        : ''
    }

    <div class="grid grid-2 mb-12">
      <!-- Acta de Proyecto (Project Charter) -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">1. Acta de Proyecto (Project Charter)</h3>
            <p class="card-sub">Alcance preliminar, exclusiones explícitas y confirmación digital del departamento</p>
          </div>
          ${
            charter?.department_confirmed_at
              ? `<span class="badge badge-green">✓ Confirmado por ${escapeHtml(charter.department_confirmed_by)}</span>`
              : '<span class="badge badge-amber">Pendiente firma Depto</span>'
          }
        </div>
        <form id="charter-form">
          <div class="form-group"><label>Objetivos aprobados *</label><textarea name="objectives" required>${escapeHtml(charter?.objectives || '')}</textarea></div>
          <div class="form-group"><label>Alcance preliminar (Qué SÍ entra en v1) *</label><textarea name="preliminary_scope" required>${escapeHtml(charter?.preliminary_scope || '')}</textarea></div>
          <div class="form-group"><label>Exclusiones explícitas (Qué NO entra en v1) *</label><textarea name="explicit_exclusions" required placeholder="Indique expresamente qué queda fuera para evitar scope creep...">${escapeHtml(charter?.explicit_exclusions || '')}</textarea></div>
          <div class="form-group"><label>Finalidad / Problema de negocio *</label><input type="text" name="purpose" value="${escapeHtml(charter?.purpose || '')}" required /></div>
          <div class="form-group"><label>Partes interesadas internas (separadas por coma)</label><input type="text" name="stakeholders" value="${escapeHtml((charter?.stakeholders || []).join(', '))}" /></div>
          <div class="flex">
            <button type="submit" class="btn btn-primary btn-sm" ${!canEditCharter ? 'disabled' : ''}>Guardar Acta</button>
            <button type="button" class="btn btn-success btn-sm" id="btn-confirm-charter" ${!canConfirmCharter ? 'disabled title="Solo el Departamento Solicitante puede confirmar (SoD)"' : ''}>
              ✓ Confirmación Digital del Departamento
            </button>
          </div>
          ${charter?.confirmation_hash ? `<div class="muted mono mt-12">Hash confirmación: ${charter.confirmation_hash.slice(0, 24)}…</div>` : ''}
        </form>
      </div>

      <!-- Alta de Requisitos con 6 criterios + Linter en vivo -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">2. Catálogo Tipificado y Validador de 6 Criterios</h3>
            <p class="card-sub">Detector automático de términos ambiguos («rápido», «intuitivo») sin métrica numérica</p>
          </div>
        </div>
        <form id="req-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Categoría *</label>
              <select name="category" id="req-category">
                <option value="BUSINESS">Comercial (Negocio)</option>
                <option value="USER" selected>Usuario (Historia Como/Quiero/Para)</option>
                <option value="SYSTEM_FUNCTIONAL">Sistema — Funcional</option>
                <option value="SYSTEM_NON_FUNCTIONAL">Sistema — No Funcional (Métrica)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Prioridad MoSCoW</label>
              <select name="moscow_priority">
                <option value="MUST">Must have (MVP obligatorio)</option>
                <option value="SHOULD">Should have</option>
                <option value="COULD">Could have</option>
                <option value="WONT">Won't have (Fuera v1)</option>
              </select>
            </div>
            <div class="form-group full"><label>Título del requisito *</label><input type="text" name="title" id="req-title" required /></div>
            <div class="form-group full"><label>Descripción detallada *</label><textarea name="description" id="req-desc" required></textarea></div>

            <div class="form-group full" id="user-story-fields">
              <div class="form-grid">
                <div class="form-group"><label>Como [rol del departamento]</label><input type="text" name="as_a_role" placeholder="Analista financiero" /></div>
                <div class="form-group"><label>Quiero [función]</label><input type="text" name="i_want_feature" placeholder="importar el CSV bancario" /></div>
                <div class="form-group full"><label>Para lograr [resultado]</label><input type="text" name="so_that_outcome" placeholder="conciliar facturas en menos de 10 minutos" /></div>
              </div>
            </div>

            <div class="form-group full" id="nfr-fields" style="display:none;">
              <div class="form-grid">
                <div class="form-group">
                  <label>Tipo No Funcional</label>
                  <select name="nfr_type">
                    <option value="PERFORMANCE">Rendimiento</option>
                    <option value="RELIABILITY">Fiabilidad</option>
                    <option value="SECURITY">Seguridad</option>
                    <option value="COMPLIANCE">Cumplimiento normativo</option>
                  </select>
                </div>
                <div class="form-group"><label>Métrica objetiva *</label><input type="text" name="objective_metric" id="req-metric" placeholder="Ej. p95 <= 300ms" /></div>
              </div>
            </div>

            <div class="form-group"><label>Impacto (1–5)</label><input type="number" name="impact_score" min="1" max="5" value="4" /></div>
            <div class="form-group"><label>Esfuerzo (1–5)</label><input type="number" name="effort_score" min="1" max="5" value="2" /></div>

            <div class="form-group full">
              <label>Criterio objetivo de verificación / prueba *</label>
              <input type="text" name="verification_criterion" id="req-verif" placeholder="Ej. Retornar HTTP 200 en <= 400ms con 100 registros" required />
            </div>
            <div class="form-group full">
              <label>Verificación de los 6 Criterios de Calidad (Asana)</label>
              <div class="check-grid">
                <label class="check-row"><input type="checkbox" name="q_necessary" checked /> Necesario</label>
                <label class="check-row"><input type="checkbox" name="q_specific" checked /> Específico</label>
                <label class="check-row"><input type="checkbox" name="q_understandable" checked /> Fácil de entender</label>
                <label class="check-row"><input type="checkbox" name="q_accurate" checked /> Preciso</label>
                <label class="check-row"><input type="checkbox" name="q_feasible" checked /> Viable</label>
                <label class="check-row"><input type="checkbox" name="q_testable" checked /> Comprobable</label>
              </div>
            </div>
          </div>
          <div id="ambiguity-live-warning" class="banner banner-warning" style="display:none;margin-top:6px;"></div>
          <button type="submit" class="btn btn-primary btn-sm mt-12">Registrar Requisito</button>
        </form>
      </div>
    </div>

    <!-- Matriz de Priorización Impacto vs Esfuerzo -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">3. Matriz de Priorización (MoSCoW e Impacto vs. Esfuerzo)</h3>
          <p class="card-sub">Herramienta de negociación del Alcance Mínimo Viable (MVP) con el departamento</p>
        </div>
      </div>
      <div class="matrix-2x2">
        <div class="quadrant" style="background:var(--success-soft);">
          <h4>🚀 Quick Wins (Alto Impacto / Bajo Esfuerzo)</h4>
          ${quickWins.map((r) => `<div><span class="badge badge-green">${r.req_code}</span> ${escapeHtml(r.title)} (${r.moscow_priority})</div>`).join('') || '<div class="muted">—</div>'}
        </div>
        <div class="quadrant" style="background:var(--primary-soft);">
          <h4>🏗️ Proyectos Clave (Alto Impacto / Alto Esfuerzo)</h4>
          ${majorProjects.map((r) => `<div><span class="badge badge-blue">${r.req_code}</span> ${escapeHtml(r.title)} (${r.moscow_priority})</div>`).join('') || '<div class="muted">—</div>'}
        </div>
        <div class="quadrant">
          <h4>🧩 Complementos (Bajo Impacto / Bajo Esfuerzo)</h4>
          ${fillIns.map((r) => `<div><span class="badge badge-gray">${r.req_code}</span> ${escapeHtml(r.title)} (${r.moscow_priority})</div>`).join('') || '<div class="muted">—</div>'}
        </div>
        <div class="quadrant" style="background:var(--danger-soft);">
          <h4>⏸️ Evaluar Descarte / Won't Have (Bajo Impacto / Alto Esfuerzo)</h4>
          ${lowValue.map((r) => `<div><span class="badge badge-red">${r.req_code}</span> ${escapeHtml(r.title)} (${r.moscow_priority})</div>`).join('') || '<div class="muted">—</div>'}
        </div>
      </div>
    </div>

    <!-- Artefactos SDD + Matriz de Trazabilidad (RTM) -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">4. Especificación SRS/SDD y Matriz de Trazabilidad de Requisitos (RTM)</h3>
          <p class="card-sub">Vínculo de extremo a extremo: Necesidad de Negocio → Requisito → SDD → Tareas WBS → Pruebas UAT → Cambios</p>
        </div>
        ${
          ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role)
            ? '<button class="btn btn-ghost btn-sm" id="btn-add-sdd">+ Registrar Artefacto SDD</button>'
            : ''
        }
      </div>

      ${
        designs.length
          ? `<div class="flex mb-12">${designs.map((d) => `<span class="badge badge-purple">📄 ${escapeHtml(d.doc_type)} v${escapeHtml(d.version)}: ${escapeHtml(d.title)}</span>`).join('')}</div>`
          : ''
      }

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Código y Requisito</th>
              <th>MoSCoW / I×E</th>
              <th>6 Criterios y Ambigüedad</th>
              <th>Diseños (SDD)</th>
              <th>Tareas Desarrollo</th>
              <th>Guiones UAT</th>
              <th>Cambios (CR)</th>
            </tr>
          </thead>
          <tbody>
            ${
              rtm.rows.length
                ? rtm.rows
                    .map(({ requirement: r, design_artifacts, wbs_tasks, uat_scripts, change_requests }) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(r.req_code)}</strong> <span class="badge badge-gray">${escapeHtml(r.category)}</span>
                      <div style="font-weight:600;">${escapeHtml(r.title)}</div>
                      <div class="muted">${escapeHtml(r.description)}</div>
                      ${r.verification_criterion ? `<div class="muted"><strong>Prueba:</strong> ${escapeHtml(r.verification_criterion)}</div>` : ''}
                    </td>
                    <td>
                      <span class="badge ${r.moscow_priority === 'MUST' ? 'badge-red' : r.moscow_priority === 'WONT' ? 'badge-gray' : 'badge-blue'}">${r.moscow_priority}</span>
                      <div class="muted">I:${r.impact_score} / E:${r.effort_score}</div>
                      <div class="muted">${escapeHtml(r.status)}</div>
                    </td>
                    <td>
                      ${r.quality_all_six_passed ? '<span class="badge badge-green">✓ 6/6 OK</span>' : '<span class="badge badge-amber">Incompleto</span>'}
                      ${
                        r.ambiguity_warnings.length
                          ? `<div style="color:var(--danger);font-size:11.5px;margin-top:4px;">⚠️ Ambiguo: ${escapeHtml(r.ambiguity_warnings.join(', '))}</div>`
                          : ''
                      }
                    </td>
                    <td>${design_artifacts.map((d) => `<div class="badge badge-purple">${escapeHtml(d.doc_type)}: ${escapeHtml(d.title)}</div>`).join('') || '<span class="muted">—</span>'}</td>
                    <td>${wbs_tasks.map((t) => `<div>• ${escapeHtml(t.title)} <span class="badge badge-gray">${t.status}</span></div>`).join('') || '<span class="muted">—</span>'}</td>
                    <td>${uat_scripts.map((s) => `<div><span class="badge ${s.status.includes('PASSED') ? 'badge-green' : 'badge-amber'}">${s.script_code}: ${s.status}</span></div>`).join('') || '<span class="muted">—</span>'}</td>
                    <td>${change_requests.map((c) => `<div><span class="badge badge-blue">${c.cr_code} (${c.status})</span></div>`).join('') || '<span class="muted">—</span>'}</td>
                  </tr>`)
                    .join('')
                : '<tr><td colspan="7" class="muted">Sin requisitos registrados aún.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Toggle campos dinámicos según categoría de requisito
  const catSel = container.querySelector('#req-category');
  const toggleCat = () => {
    container.querySelector('#user-story-fields').style.display = catSel.value === 'USER' ? 'block' : 'none';
    container.querySelector('#nfr-fields').style.display = catSel.value === 'SYSTEM_NON_FUNCTIONAL' ? 'block' : 'none';
  };
  catSel.addEventListener('change', toggleCat);

  // Linter en tiempo real de ambigüedad
  const runAmbiguityCheck = async () => {
    const text = `${container.querySelector('#req-title').value} ${container.querySelector('#req-desc').value}`;
    const metric = container.querySelector('#req-metric')?.value || '';
    const verif = container.querySelector('#req-verif')?.value || '';
    if (text.trim().length < 5) return;
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/requirements/check-ambiguity`, {
        method: 'POST',
        body: { text, objective_metric: metric, verification_criterion: verif },
      });
      const warnBox = container.querySelector('#ambiguity-live-warning');
      if (res.has_warnings) {
        warnBox.style.display = 'block';
        warnBox.innerHTML = `⚠️ <strong>Términos subjetivos/ambiguos detectados:</strong> ${escapeHtml(res.ambiguous_terms.join(', '))}. Añada una métrica numérica objetiva (ej. <code><= 300ms</code>, <code>>= 99.5%</code>, <code>< 2 min</code>) para poder superar el Gate M2.`;
      } else {
        warnBox.style.display = 'none';
      }
    } catch {
      /* noop */
    }
  };
  ['#req-title', '#req-desc', '#req-metric', '#req-verif'].forEach((sel) => {
    container.querySelector(sel)?.addEventListener('blur', runAmbiguityCheck);
  });

  // Guardar Charter
  container.querySelector('#charter-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const stakeholders = String(fd.get('stakeholders') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch(`/api/projects/${overview.id}/charter`, {
        method: 'PUT',
        body: {
          objectives: fd.get('objectives'),
          preliminary_scope: fd.get('preliminary_scope'),
          explicit_exclusions: fd.get('explicit_exclusions'),
          purpose: fd.get('purpose'),
          stakeholders,
        },
      });
      showToast('Acta de Proyecto actualizada', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#btn-confirm-charter')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${overview.id}/charter/confirm`, { method: 'POST' });
      showToast('Acta de Proyecto confirmada digitalmente por el departamento', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Crear requisito
  container.querySelector('#req-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/requirements`, {
        method: 'POST',
        body: {
          category: fd.get('category'),
          title: fd.get('title'),
          description: fd.get('description'),
          as_a_role: fd.get('as_a_role') || '',
          i_want_feature: fd.get('i_want_feature') || '',
          so_that_outcome: fd.get('so_that_outcome') || '',
          nfr_type: fd.get('nfr_type') || '',
          objective_metric: fd.get('objective_metric') || '',
          q_necessary: fd.get('q_necessary') === 'on',
          q_specific: fd.get('q_specific') === 'on',
          q_understandable: fd.get('q_understandable') === 'on',
          q_accurate: fd.get('q_accurate') === 'on',
          q_feasible: fd.get('q_feasible') === 'on',
          q_testable: fd.get('q_testable') === 'on',
          verification_criterion: fd.get('verification_criterion'),
          moscow_priority: fd.get('moscow_priority'),
          impact_score: Number(fd.get('impact_score')),
          effort_score: Number(fd.get('effort_score')),
        },
      });
      const dupMsg = res.possible_duplicates?.length ? ' (⚠️ Posible duplicado detectado en alertas)' : '';
      showToast(`Requisito ${res.req_code} registrado${dupMsg}`, 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Registrar artefacto SDD rápido
  container.querySelector('#btn-add-sdd')?.addEventListener('click', async () => {
    const title = prompt('Título del documento de diseño técnico (SDD / ERD / API Spec):', 'SDD v1.0 — Arquitectura Técnica');
    if (!title) return;
    try {
      await apiFetch(`/api/projects/${overview.id}/design-artifacts`, {
        method: 'POST',
        body: {
          doc_type: 'SDD',
          title,
          version: '1.0',
          url_or_content: 'Especificación de arquitectura y modelo de datos.',
          requirement_ids: reqs.map((r) => r.id),
        },
      });
      showToast('Artefacto SDD registrado y enlazado en la RTM', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
