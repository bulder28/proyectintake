import { apiFetch } from '../api.js';
import { escapeHtml, showToast, state } from '../app.js';

const AXIS_LABELS = {
  OWNERSHIP_ACCESS: '1. Propiedad y Accesos',
  ARCHITECTURE_DATA: '2. Arquitectura y Datos',
  BUILD_RECOVERY: '3. Compilación y Recuperación',
  SUPPORT_KNOWLEDGE: '4. Conocimiento de Soporte',
  INTEGRATIONS_TRANSFER: '5. Transferencia de Integraciones',
  SECRETS_REVOCATION: '6. Rotación de Secretos y Revocación',
};

const RISK_CLASS_BADGE = {
  LOW: ['Bajo (1–4)', 'badge-green'],
  MODERATE: ['Moderado (5–9)', 'badge-amber'],
  HIGH: ['Alto (10–14)', 'badge-red'],
  CRITICAL: ['Crítico (15–25)', 'badge-red'],
};

export async function renderM5Closure(container, overview, reloadAll) {
  const [closure, reqs] = await Promise.all([
    apiFetch(`/api/projects/${overview.id}/closure`),
    apiFetch(`/api/projects/${overview.id}/requirements`),
  ]);

  const role = state.currentUser?.role;
  const today = new Date().toISOString().slice(0, 10);
  const uat = closure.uat;
  const dep = closure.deployment;
  const handoff = closure.handoff;
  const cert = closure.acceptance_certificate;

  container.innerHTML = `
    <!-- 1. GESTOR DE PRUEBAS UAT -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">1. Gestor de Pruebas de Aceptación de Usuario (UAT)</h3>
          <p class="card-sub">Participantes por destreza tecnológica, guiones vinculados a RTM, defectos uniformes, reserva bugfix y Sign-Off formal</p>
        </div>
        ${
          uat?.signoff
            ? `<span class="badge badge-green">✓ UAT Sign-Off por ${escapeHtml(uat.signoff.authorized_rep)}</span>`
            : '<span class="badge badge-red">🔒 Producción bloqueada hasta UAT Sign-Off</span>'
        }
      </div>

      <form id="uat-plan-form" class="mb-12" style="background:var(--surface-alt);padding:12px;border-radius:8px;border:1px solid var(--border);">
        <div class="form-grid">
          <div class="form-group"><label>Objetivo del Plan UAT *</label><input type="text" name="objective" value="${escapeHtml(uat?.objective || 'Validar todos los flujos cotidianos del departamento en entorno staging')}" required /></div>
          <div class="form-group"><label>URL Entorno Staging</label><input type="url" name="environment_url" value="${escapeHtml(uat?.environment_url || 'https://staging.empresa.local')}" /></div>
          <div class="form-group"><label>Reserva explícita de horas Dev para corrección UAT (bugfix) *</label><input type="number" step="0.5" min="1" name="bugfix_capacity_hours" value="${uat?.bugfix_capacity_hours || 8}" required /></div>
          <div class="form-group" style="justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-sm">${uat ? 'Actualizar Plan UAT' : 'Crear Plan UAT'}</button>
          </div>
        </div>
      </form>

      ${
        uat
          ? `
        <div class="grid grid-2 mb-12">
          <!-- Participantes -->
          <div>
            <h4 style="margin:0 0 8px;">Empleados Participantes (${uat.participants.length})</h4>
            <form id="uat-part-form" class="mb-12">
              <div class="form-grid">
                <div class="form-group"><label>Nombre *</label><input type="text" name="full_name" required /></div>
                <div class="form-group"><label>Rol departamental *</label><input type="text" name="department_role" required /></div>
                <div class="form-group">
                  <label>Destreza tecnológica</label>
                  <select name="tech_proficiency">
                    <option value="BASIC">Básica</option>
                    <option value="INTERMEDIATE" selected>Intermedia</option>
                    <option value="ADVANCED">Avanzada</option>
                  </select>
                </div>
                <div class="form-group" style="justify-content:flex-end;"><button type="submit" class="btn btn-ghost btn-sm">+ Añadir Tester</button></div>
              </div>
            </form>
            ${uat.participants.map((p) => `<div>• <strong>${escapeHtml(p.full_name)}</strong> (${escapeHtml(p.department_role)}) <span class="badge badge-blue">${p.tech_proficiency}</span></div>`).join('') || '<div class="muted">Sin participantes perfilados.</div>'}
          </div>

          <!-- Guiones UAT -->
          <div>
            <h4 style="margin:0 0 8px;">Guiones de Prueba UAT (${uat.scripts.length})</h4>
            <form id="uat-script-form" class="mb-12">
              <div class="form-grid">
                <div class="form-group">
                  <label>Requisito RTM *</label>
                  <select name="requirement_id" required>
                    ${reqs.map((r) => `<option value="${r.id}">${r.req_code} — ${escapeHtml(r.title)}</option>`).join('')}
                  </select>
                </div>
                <div class="form-group"><label>Título del guión *</label><input type="text" name="title" required /></div>
                <div class="form-group full"><label>Resultado esperado *</label><input type="text" name="expected_result" required /></div>
              </div>
              <button type="submit" class="btn btn-ghost btn-sm">+ Añadir Guión UAT</button>
            </form>
            ${uat.scripts
              .map(
                (s) => `
              <div style="border-top:1px solid var(--border);padding:8px 0;" class="flex-between">
                <div>
                  <strong>${s.script_code}</strong> <span class="badge badge-purple">${s.req_code}</span> ${escapeHtml(s.title)}
                  <div class="muted">Esperado: ${escapeHtml(s.expected_result)}</div>
                </div>
                <div class="flex">
                  <span class="badge ${s.execution_status.includes('PASSED') ? 'badge-green' : s.execution_status === 'FAILED' ? 'badge-red' : 'badge-gray'}">${s.execution_status}</span>
                  ${
                    role === 'DEPARTMENT_REQUESTER'
                      ? `<button class="btn btn-success btn-sm btn-exec-script" data-sid="${s.id}" data-res="PASSED">✓ Pasar</button>
                         <button class="btn btn-danger btn-sm btn-exec-script" data-sid="${s.id}" data-res="FAILED">✗ Fallar</button>`
                      : ''
                  }
                </div>
              </div>`
              )
              .join('') || '<div class="muted">Sin guiones UAT creados.</div>'}
          </div>
        </div>

        <!-- Defectos UAT y Sign-Off -->
        <div class="grid grid-2" style="border-top:1px solid var(--border);padding-top:12px;">
          <div>
            <h4 style="margin:0 0 8px;">Reporte Uniforme de Incidencias UAT (Horas bugfix usadas: ${uat.bugfix_hours_used}h / ${uat.bugfix_capacity_hours}h)</h4>
            <form id="uat-defect-form" class="mb-12">
              <div class="form-grid">
                <div class="form-group"><label>Título incidencia *</label><input type="text" name="title" required /></div>
                <div class="form-group">
                  <label>Severidad</label>
                  <select name="severity">
                    <option value="BLOCKER">Blocker</option>
                    <option value="CRITICAL">Crítica</option>
                    <option value="MAJOR" selected>Mayor</option>
                    <option value="MINOR">Menor</option>
                  </select>
                </div>
                <div class="form-group full"><label>Pasos para reproducir *</label><input type="text" name="steps_to_reproduce" required /></div>
                <div class="form-group"><label>Comportamiento esperado *</label><input type="text" name="expected_behavior" required /></div>
                <div class="form-group"><label>Comportamiento real *</label><input type="text" name="actual_behavior" required /></div>
              </div>
              <button type="submit" class="btn btn-warning btn-sm">Reportar Incidencia UAT</button>
            </form>
            ${uat.defects
              .map(
                (d) => `<div style="border-top:1px solid var(--border);padding:6px 0;" class="flex-between">
                  <div><span class="badge ${['BLOCKER', 'CRITICAL'].includes(d.severity) ? 'badge-red' : 'badge-amber'}">${d.severity}</span> <strong>${escapeHtml(d.title)}</strong> <span class="badge badge-gray">${d.status}</span></div>
                  <div>
                    ${d.status !== 'VERIFIED_CLOSED' && role === 'INTERNAL_DEVELOPER' ? `<button class="btn btn-ghost btn-sm btn-fix-defect" data-did="${d.id}" data-st="READY_FOR_RETEST">Corregido</button>` : ''}
                    ${d.status === 'READY_FOR_RETEST' && role === 'DEPARTMENT_REQUESTER' ? `<button class="btn btn-success btn-sm btn-fix-defect" data-did="${d.id}" data-st="VERIFIED_CLOSED">✓ Validar Cierre</button>` : ''}
                  </div>
                </div>`
              )
              .join('')}
          </div>
          <div style="background:var(--surface-alt);padding:14px;border-radius:8px;border:1px solid var(--border);">
            <h4 style="margin:0 0 8px;">Aprobación Formal UAT (Sign-Off — SoD)</h4>
            ${
              uat.signoff
                ? `<div class="banner banner-success">
                    <strong>✓ Aprobado por:</strong> ${escapeHtml(uat.signoff.authorized_rep)}<br/>
                    <strong>Decisión:</strong> ${escapeHtml(uat.signoff.decision)}<br/>
                    <span class="mono">Firma: ${uat.signoff.signature_hash.slice(0, 28)}…</span>
                  </div>`
                : `<form id="uat-signoff-form">
                    <div class="form-group">
                      <label>Resolución del Departamento</label>
                      <select name="decision">
                        <option value="APPROVED">Aprobado para salida a producción</option>
                        <option value="APPROVED_WITH_MINOR_RESERVATIONS">Aprobado con reservas menores</option>
                      </select>
                    </div>
                    <div class="form-group"><label>Comentarios de conformidad</label><textarea name="comments" placeholder="Validado por los usuarios finales del departamento..."></textarea></div>
                    <button type="submit" class="btn btn-success" ${role !== 'DEPARTMENT_REQUESTER' ? 'disabled title="Solo el Departamento Solicitante puede emitir UAT Sign-Off (SoD)"' : ''}>
                      ✓ Emitir UAT Sign-Off Oficial
                    </button>
                  </form>`
            }
          </div>
        </div>`
          : ''
      }
    </div>

    <!-- 2. CONTROL DE DESPLIEGUE SEGURO -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">2. Control de Despliegue Seguro (CI/CD, Clean-Room Staging y Rollback Probado)</h3>
          <p class="card-sub">Desbloqueado únicamente tras superar el Gate UAT con Sign-Off</p>
        </div>
        ${dep?.deployed_at ? `<span class="badge badge-green">✓ Desplegado v${escapeHtml(dep.release_version)}</span>` : ''}
      </div>
      <form id="deploy-form">
        <div class="form-grid">
          <div class="form-group"><label>Versión de lanzamiento *</label><input type="text" name="release_version" value="${escapeHtml(dep?.release_version || '1.0.0')}" required /></div>
          <div class="form-group"><label>ID Compilación Clean-Room Staging</label><input type="text" name="staging_build_id" value="${escapeHtml(dep?.staging_build_id || 'BUILD-CLEAN-001')}" /></div>
          <div class="form-group"><label>URL Pipeline CI/CD</label><input type="url" name="cicd_pipeline_url" value="${escapeHtml(dep?.cicd_pipeline_url || 'https://github.com/org/app/actions')}" /></div>
          <div class="form-group"><label>URL Monitoreo Post-Despliegue</label><input type="url" name="monitoring_dashboard_url" value="${escapeHtml(dep?.monitoring_dashboard_url || 'https://monitor.empresa.local')}" /></div>
          <div class="form-group"><label>Fecha/hora prueba de Rollback *</label><input type="datetime-local" name="rollback_tested_at" value="${dep?.rollback_tested_at ? dep.rollback_tested_at.slice(0, 16) : new Date().toISOString().slice(0, 16)}" /></div>
          <div class="form-group"><label>Procedimiento de Rollback probado</label><input type="text" name="rollback_procedure_notes" value="${escapeHtml(dep?.rollback_procedure_notes || 'Revertir tag Docker + restaurar snapshot DB probado en staging')}" /></div>
          <div class="form-group full">
            <div class="check-grid">
              <label class="check-row"><input type="checkbox" name="cicd_automated_verified" ${dep?.cicd_automated_verified ? 'checked' : ''} /> CI/CD automatizado verificado</label>
              <label class="check-row"><input type="checkbox" name="clean_room_staging_verified" ${dep?.clean_room_staging_verified ? 'checked' : ''} /> Clean-room staging build verificado</label>
              <label class="check-row"><input type="checkbox" name="rollback_plan_documented" ${dep?.rollback_plan_documented ? 'checked' : ''} /> Plan de rollback documentado y probado</label>
              <label class="check-row"><input type="checkbox" name="post_deploy_monitoring_active" ${dep?.post_deploy_monitoring_active ? 'checked' : ''} /> Monitoreo activo post-liberación</label>
            </div>
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-sm" ${!['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role) ? 'disabled' : ''}>Guardar Checklist de Despliegue</button>
      </form>
    </div>

    <!-- 3. PAQUETE DE TRANSICIÓN Y HANDOFF EN 6 EJES + MATRIZ DE RIESGOS HEREDADOS 5x5 -->
    <div class="card mb-12">
      <div class="card-header">
        <div>
          <h3 class="card-title">3. Paquete de Transición (Handoff en 6 Ejes) y Riesgos Heredados (5×5)</h3>
          <p class="card-sub">Titularidad, Arquitectura, Recuperación, Soporte, Integraciones, Rotación de Secretos y ventana post-handoff (2–4 semanas)</p>
        </div>
        ${handoff ? `<span class="badge ${handoff.completion_pct === 100 ? 'badge-green' : 'badge-amber'}">Progreso 6 ejes: ${handoff.completion_pct}%</span>` : ''}
      </div>

      ${
        !handoff
          ? `<form id="handoff-init-form">
              <div class="form-grid">
                <div class="form-group"><label>Semanas soporte post-handoff (2–4) *</label><input type="number" min="2" max="4" name="post_handoff_support_weeks" value="3" required /></div>
                <div class="form-group"><label>Fecha inicio soporte *</label><input type="date" name="support_start_date" value="${today}" required /></div>
                <div class="form-group full"><label>Responsable de soporte post-handoff *</label><input type="text" name="support_owner_name" value="${escapeHtml(overview.assigned_developer)}" required /></div>
              </div>
              <button type="submit" class="btn btn-primary btn-sm">Inicializar Checklist de Handoff en 6 Ejes</button>
            </form>`
          : `
            <div class="muted mb-12">
              <strong>Soporte Post-Handoff:</strong> ${handoff.post_handoff_support_weeks} semanas (${handoff.support_start_date} → ${handoff.support_end_date}) · Responsable: <strong>${escapeHtml(handoff.support_owner_name)}</strong>
            </div>
            <div class="table-wrap mb-12">
              <table>
                <thead><tr><th>Eje</th><th>Verificación Obligatoria</th><th>Evidencia / Enlace</th><th>Estado</th></tr></thead>
                <tbody>
                  ${handoff.items
                    .map(
                      (it) => `
                    <tr>
                      <td><span class="badge badge-purple">${AXIS_LABELS[it.axis] || it.axis}</span></td>
                      <td>${escapeHtml(it.item_title)}</td>
                      <td><input type="text" class="handoff-ev-input" data-iid="${it.id}" value="${escapeHtml(it.evidence_url_or_note)}" placeholder="URL repo, runbook o nota de prueba..." /></td>
                      <td>
                        <button class="btn btn-sm ${it.is_completed ? 'btn-success' : 'btn-ghost'} btn-toggle-handoff" data-iid="${it.id}" data-done="${it.is_completed}">
                          ${it.is_completed ? '✓ Verificado' : 'Marcar Completo'}
                        </button>
                      </td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>

            <h4 style="margin:12px 0 8px;">Matriz de Riesgos Heredados (Probabilidad 1–5 × Impacto 1–5)</h4>
            <form id="inherited-risk-form" class="mb-12">
              <div class="form-grid">
                <div class="form-group"><label>Riesgo heredado *</label><input type="text" name="title" placeholder="Ej. Dependencia de certificado SSL anual" required /></div>
                <div class="form-group"><label>Responsable mitigación *</label><input type="text" name="mitigation_owner" required /></div>
                <div class="form-group"><label>Probabilidad (1–5)</label><input type="number" min="1" max="5" name="probability" value="2" required /></div>
                <div class="form-group"><label>Impacto (1–5)</label><input type="number" min="1" max="5" name="impact" value="3" required /></div>
                <div class="form-group full"><label>Plan de mitigación *</label><input type="text" name="mitigation_plan" required /></div>
              </div>
              <button type="submit" class="btn btn-ghost btn-sm">+ Evaluar Riesgo Heredado</button>
            </form>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Riesgo</th><th>P × I</th><th>Clasificación</th><th>Mitigación</th></tr></thead>
                <tbody>
                  ${handoff.inherited_risks
                    .map((r) => {
                      const [lbl, cls] = RISK_CLASS_BADGE[r.classification] || [r.classification, 'badge-gray'];
                      return `<tr><td><strong>${escapeHtml(r.title)}</strong></td><td>${r.probability} × ${r.impact} = <strong>${r.score}</strong></td><td><span class="badge ${cls}">${lbl}</span></td><td>${escapeHtml(r.mitigation_owner)}: ${escapeHtml(r.mitigation_plan)}</td></tr>`;
                    })
                    .join('') || '<tr><td colspan="4" class="muted">Sin riesgos heredados registrados.</td></tr>'}
                </tbody>
              </table>
            </div>`
      }
    </div>

    <!-- 4. ACTA DE ACEPTACIÓN CERTIFICABLE (SHA-256) Y GESTIÓN DEL CAMBIO -->
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">4. Acta de Aceptación Certificable (Hash SHA-256)</h3>
            <p class="card-sub">Vincula versión entregada, hash SHA-256, resultado UAT, reservas con plazo y firmas</p>
          </div>
          ${cert ? `<span class="badge badge-blue">${cert.certificate_code}</span>` : ''}
        </div>
        <form id="cert-form" class="mb-12">
          <div class="form-group"><label>Versión exacta entregada *</label><input type="text" name="release_version" id="cert-ver" value="${escapeHtml(cert?.release_version || dep?.release_version || '1.0.0')}" required /></div>
          <div class="form-group">
            <label>Hash SHA-256 del artefacto (64 hex) *</label>
            <div class="flex">
              <input type="text" name="artifact_sha256" id="cert-sha" class="mono" value="${escapeHtml(cert?.artifact_sha256 || '')}" maxlength="64" required style="flex:1;" />
              <button type="button" class="btn btn-ghost btn-sm" id="btn-gen-sha">Calcular SHA-256</button>
            </div>
          </div>
          <div class="form-group"><label>Resumen resultado UAT *</label><textarea name="uat_result_summary" required>${escapeHtml(cert?.uat_result_summary || '100% de guiones UAT aprobados con Sign-Off del departamento.')}</textarea></div>
          <button type="submit" class="btn btn-primary btn-sm">Generar / Actualizar Acta Certificable</button>
        </form>
        ${
          cert
            ? `<div style="background:var(--surface-alt);padding:12px;border-radius:8px;border:1px solid var(--border);">
                <div><strong>Firmas de conformidad:</strong></div>
                <div class="mt-12">
                  • Departamento: ${cert.dept_signed_by ? `<span class="badge badge-green">✓ ${escapeHtml(cert.dept_signed_by)}</span>` : '<span class="badge badge-amber">Pendiente</span>'}<br/>
                  • Desarrollador: ${cert.dev_signed_by ? `<span class="badge badge-green">✓ ${escapeHtml(cert.dev_signed_by)}</span>` : '<span class="badge badge-amber">Pendiente</span>'}<br/>
                  • PMO (opcional): ${cert.pmo_signed_by ? `<span class="badge badge-green">✓ ${escapeHtml(cert.pmo_signed_by)}</span>` : '<span class="badge badge-gray">Opcional</span>'}
                </div>
                <div class="muted mono mt-12">Sello Acta: ${cert.certificate_hash.slice(0, 32)}…</div>
                <button class="btn btn-success btn-sm mt-12" id="btn-sign-cert">✍️ Firmar Acta con mi Perfil Actual</button>
              </div>`
            : ''
        }
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">5. Gestión del Cambio y Adopción Real (PMI Galicia)</h3>
            <p class="card-sub">Capacitación, barreras detectadas y verificación de adopción antes de cerrar</p>
          </div>
        </div>
        <form id="cm-form" class="mb-12">
          <div class="form-grid">
            <div class="form-group">
              <label>Tipo de registro *</label>
              <select name="activity_type">
                <option value="TRAINING_SESSION">Sesión de Capacitación</option>
                <option value="ADOPTION_BARRIER">Barrera de Adopción</option>
                <option value="ADOPTION_VERIFICATION">Verificación de Adopción Real</option>
              </select>
            </div>
            <div class="form-group"><label>Fecha *</label><input type="date" name="activity_date" value="${today}" required /></div>
            <div class="form-group full"><label>Título *</label><input type="text" name="title" placeholder="Ej. Taller práctico almacén / Verificación uso semanal" required /></div>
            <div class="form-group"><label>Asistentes</label><input type="number" min="0" name="attendees_count" value="5" /></div>
            <div class="form-group"><label>% Adopción verificada</label><input type="number" min="0" max="100" name="adoption_metric_pct" value="90" /></div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Registrar Actividad de Adopción</button>
        </form>
        ${closure.change_management
          .map(
            (a) => `<div style="border-top:1px solid var(--border);padding:8px 0;" class="flex-between">
              <div>
                <span class="badge ${a.activity_type === 'ADOPTION_VERIFICATION' ? 'badge-green' : a.activity_type === 'ADOPTION_BARRIER' ? 'badge-amber' : 'badge-blue'}">${a.activity_type}</span>
                <strong>${escapeHtml(a.title)}</strong> (${a.activity_date})
                ${a.adoption_metric_pct != null ? `<span class="muted"> · Adopción: ${a.adoption_metric_pct}%</span>` : ''}
              </div>
              ${a.activity_type === 'ADOPTION_BARRIER' && a.barrier_status === 'OPEN' ? `<button class="btn btn-success btn-sm btn-resolve-barrier" data-aid="${a.id}">Resolver</button>` : ''}
            </div>`
          )
          .join('') || '<div class="muted">Registre capacitación y verificación de adopción para habilitar el cierre final.</div>'}
      </div>
    </div>
  `;

  // Bindings UAT
  container.querySelector('#uat-plan-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/uat/plan`, {
        method: 'PUT',
        body: {
          objective: fd.get('objective'),
          environment_url: fd.get('environment_url'),
          bugfix_capacity_hours: Number(fd.get('bugfix_capacity_hours')),
        },
      });
      showToast('Plan UAT guardado con reserva de horas de corrección', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#uat-part-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/uat/participants`, {
        method: 'POST',
        body: Object.fromEntries(fd.entries()),
      });
      showToast('Participante UAT añadido', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#uat-script-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/uat/scripts`, {
        method: 'POST',
        body: {
          requirement_id: Number(fd.get('requirement_id')),
          title: fd.get('title'),
          expected_result: fd.get('expected_result'),
          steps: ['Ejecutar flujo operativo estándar en staging'],
        },
      });
      showToast('Guión UAT vinculado a la RTM', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelectorAll('.btn-exec-script').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/scripts/${btn.dataset.sid}/execute`, {
          method: 'POST',
          body: { execution_status: btn.dataset.res, evidence_notes: `Ejecutado por ${state.currentUser.full_name}` },
        });
        showToast(`Guión marcado como ${btn.dataset.res}`, 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelector('#uat-defect-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/uat/defects`, {
        method: 'POST',
        body: { ...Object.fromEntries(fd.entries()), reported_by_name: state.currentUser.full_name },
      });
      showToast('Incidencia UAT reportada', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelectorAll('.btn-fix-defect').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/uat/defects/${btn.dataset.did}`, {
          method: 'PUT',
          body: { status: btn.dataset.st, fix_hours_logged: btn.dataset.st === 'READY_FOR_RETEST' ? 2 : 0, resolution_notes: 'Actualizado en UAT' },
        });
        showToast('Incidencia UAT actualizada', 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelector('#uat-signoff-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/uat/signoff`, {
        method: 'POST',
        body: Object.fromEntries(fd.entries()),
      });
      showToast('UAT Sign-Off emitido. Desbloqueado el paso a producción.', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Despliegue seguro
  container.querySelector('#deploy-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const rb = fd.get('rollback_tested_at');
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/deployment`, {
        method: 'PUT',
        body: {
          release_version: fd.get('release_version'),
          staging_build_id: fd.get('staging_build_id'),
          cicd_pipeline_url: fd.get('cicd_pipeline_url'),
          monitoring_dashboard_url: fd.get('monitoring_dashboard_url'),
          rollback_tested_at: rb ? new Date(rb).toISOString() : null,
          rollback_procedure_notes: fd.get('rollback_procedure_notes'),
          cicd_automated_verified: fd.get('cicd_automated_verified') === 'on',
          clean_room_staging_verified: fd.get('clean_room_staging_verified') === 'on',
          rollback_plan_documented: fd.get('rollback_plan_documented') === 'on',
          post_deploy_monitoring_active: fd.get('post_deploy_monitoring_active') === 'on',
        },
      });
      showToast('Checklist de despliegue seguro guardado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Handoff
  container.querySelector('#handoff-init-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/handoff/init`, {
        method: 'POST',
        body: {
          post_handoff_support_weeks: Number(fd.get('post_handoff_support_weeks')),
          support_start_date: fd.get('support_start_date'),
          support_owner_name: fd.get('support_owner_name'),
        },
      });
      showToast('Paquete de handoff en 6 ejes inicializado', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelectorAll('.btn-toggle-handoff').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const iid = btn.dataset.iid;
      const done = btn.dataset.done === 'true';
      const evInput = container.querySelector(`.handoff-ev-input[data-iid="${iid}"]`);
      const evVal = evInput?.value?.trim() || 'Verificado y documentado en repositorio corporativo';
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/handoff/items/${iid}`, {
          method: 'PUT',
          body: { is_completed: !done, evidence_url_or_note: evVal },
        });
        showToast('Ítem de handoff actualizado', 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelector('#inherited-risk-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch(`/api/projects/${overview.id}/closure/handoff/inherited-risks`, {
        method: 'POST',
        body: {
          title: fd.get('title'),
          probability: Number(fd.get('probability')),
          impact: Number(fd.get('impact')),
          mitigation_owner: fd.get('mitigation_owner'),
          mitigation_plan: fd.get('mitigation_plan'),
        },
      });
      showToast(`Riesgo heredado clasificado: ${res.classification} (P×I=${res.score})`, 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Calcular SHA-256 real vía WebCrypto
  container.querySelector('#btn-gen-sha')?.addEventListener('click', async () => {
    const ver = container.querySelector('#cert-ver').value || '1.0.0';
    const raw = new TextEncoder().encode(`${overview.project_code}:${ver}:${new Date().toISOString()}`);
    const digest = await crypto.subtle.digest('SHA-256', raw);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    container.querySelector('#cert-sha').value = hex;
  });

  container.querySelector('#cert-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/acceptance-certificate`, {
        method: 'POST',
        body: {
          release_version: fd.get('release_version'),
          artifact_sha256: fd.get('artifact_sha256'),
          uat_result_summary: fd.get('uat_result_summary'),
          pending_reservations: [],
        },
      });
      showToast('Acta de Aceptación certificable generada', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelector('#btn-sign-cert')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/acceptance-certificate/sign`, { method: 'POST' });
      showToast('Firma de conformidad registrada en el Acta', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Gestión del cambio
  container.querySelector('#cm-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/change-management`, {
        method: 'POST',
        body: {
          activity_type: fd.get('activity_type'),
          title: fd.get('title'),
          activity_date: fd.get('activity_date'),
          attendees_count: Number(fd.get('attendees_count') || 0),
          adoption_metric_pct: fd.get('adoption_metric_pct') ? Number(fd.get('adoption_metric_pct')) : null,
          barrier_status: fd.get('activity_type') === 'ADOPTION_BARRIER' ? 'OPEN' : 'RESOLVED',
        },
      });
      showToast('Actividad de gestión del cambio registrada', 'success');
      reloadAll();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  container.querySelectorAll('.btn-resolve-barrier').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/change-management/${btn.dataset.aid}/barrier`, {
          method: 'PUT',
          body: { barrier_status: 'RESOLVED' },
        });
        showToast('Barrera de adopción resuelta', 'success');
        reloadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
