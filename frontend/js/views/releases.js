// Módulo 5 (Parte B) · Despliegue Seguro, Sala de Datos Certificada SHA-256 (FIPS 180-4 / eIDAS), Handoff 6 Ejes, Acta Certificable y Adopción PMI

import { apiFetch, getAuthHeaders } from '../api.js';
import { closeModal, escapeHtml, openModal, showToast, state } from '../app.js';

const AXIS_LABELS = {
  OWNERSHIP_ACCESS: '1. Propiedad y Accesos',
  ARCHITECTURE_DATA: '2. Arquitectura y Datos',
  BUILD_RECOVERY: '3. Compilación y Recuperación',
  SUPPORT_KNOWLEDGE: '4. Conocimiento de Soporte',
  INTEGRATIONS_TRANSFER: '5. Transferencia Integraciones',
  SECRETS_REVOCATION: '6. Rotación Secretos y Revocación',
};

const ARTIFACT_TYPE_LABELS = {
  RELEASE_PACKAGE: '📦 Paquete Versión (.zip/.tar)',
  RELEASE_NOTES: '📝 Notas de Cambios',
  USER_MANUAL: '📘 Manual de Usuario',
  TEST_REPORT: '🧪 Informe de Pruebas',
  ARCHITECTURE_DOC: '🏗️ Doc. Arquitectura',
  ACCEPTANCE_ACT: '📜 Acta de Entrega',
};

async function computeFileSha256Hex(file) {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function downloadFileWithAuth(url, filename) {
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

function renderInheritedHeatmap(risks) {
  let html = '<div class="heatmap-5x5">';
  for (let p = 5; p >= 1; p--) {
    html += `<div class="hm-axis">P${p}</div>`;
    for (let i = 1; i <= 5; i++) {
      const score = p * i;
      const cls = score <= 4 ? 'hm-low' : score <= 9 ? 'hm-mod' : score <= 14 ? 'hm-high' : 'hm-crit';
      const hit = risks.filter((r) => r.probability === p && r.impact === i);
      html += `<div class="hm-cell ${cls}">${hit.length ? `${hit.length} riesgo(s)` : `<span style="opacity:0.5;">${score}</span>`}</div>`;
    }
  }
  html += '<div></div>' + [1, 2, 3, 4, 5].map((i) => `<div class="hm-axis">I${i}</div>`).join('');
  html += '</div>';
  return html;
}

export async function renderReleasesView(root, overview, actionsEl, reload) {
  const closure = await apiFetch(`/api/projects/${overview.id}/closure`);
  const role = state.currentUser?.role;
  const today = new Date().toISOString().slice(0, 10);
  const origin = window.location.origin;

  const dep = closure.deployment;
  const handoff = closure.handoff;
  const cert = closure.acceptance_certificate;
  const dataRoom = closure.data_room || { artifacts: [], access_logs: [] };
  const postImpl = closure.post_implementation;

  actionsEl.innerHTML = `
    <button class="btn btn-outline btn-sm" id="rel-btn-deploy">🚀 Despliegue</button>
    <button class="btn btn-outline btn-sm" id="rel-btn-dataroom">🔐 Certificar Archivo SHA-256</button>
    <button class="btn btn-outline btn-sm" id="rel-btn-cicd-help">⚙️ API CI/CD</button>
    <button class="btn btn-outline btn-sm" id="rel-btn-cert">📜 Acta SHA-256</button>
    <button class="btn btn-primary btn-sm" id="rel-btn-cm">🎓 Adopción PMI</button>
  `;

  root.innerHTML = `
    <!-- 1. Control de Despliegue Seguro y Paquete Completo de Contingencia (Etapa 4) -->
    <div class="card mb-16">
      <div class="card-header">
        <div>
          <h3 class="card-title">1. Despliegue Seguro y Paquete de Contingencia (Rollback · Contingencia · Cutover · Outage · Monitoreo)</h3>
          <p class="card-sub">Todos los planes de contingencia y reversión deben probarse antes de pasar a producción</p>
        </div>
        ${dep?.deployed_at ? `<span class="badge badge-green">✓ Liberado v${escapeHtml(dep.release_version)}</span>` : '<span class="badge badge-amber">Pendiente liberación</span>'}
      </div>
      <div class="grid grid-4 mb-12">
        <div class="kpi-tile"><div class="kpi-icon-box" style="background:${dep?.cicd_automated_verified ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${dep?.cicd_automated_verified ? '✅' : '⏳'}</div><div><div class="kpi-lbl">CI/CD + Clean-Room</div><strong>${dep?.cicd_automated_verified && dep?.clean_room_staging_verified ? 'Verificados' : 'Pendiente'}</strong></div></div>
        <div class="kpi-tile"><div class="kpi-icon-box" style="background:${dep?.rollback_tested_at ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${dep?.rollback_tested_at ? '✅' : '⏳'}</div><div><div class="kpi-lbl">Rollback Probado</div><strong>${dep?.rollback_tested_at ? dep.rollback_tested_at.slice(0, 10) : 'Sin probar'}</strong></div></div>
        <div class="kpi-tile"><div class="kpi-icon-box" style="background:${dep?.contingency_tested_at ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${dep?.contingency_tested_at ? '✅' : '⏳'}</div><div><div class="kpi-lbl">Contingencia Probada</div><strong>${dep?.contingency_tested_at ? dep.contingency_tested_at.slice(0, 10) : 'Sin probar'}</strong></div></div>
        <div class="kpi-tile"><div class="kpi-icon-box" style="background:${dep?.cutover_plan_documented && dep?.outage_plan_documented && dep?.post_deploy_monitoring_active ? 'var(--green-soft)' : 'var(--bg-subtle)'};">${dep?.cutover_plan_documented && dep?.outage_plan_documented ? '✅' : '⏳'}</div><div><div class="kpi-lbl">Cutover · Outage · Mon.</div><strong>${dep?.cutover_plan_documented ? '✓Cut' : '⏳Cut'} · ${dep?.outage_plan_documented ? '✓Out' : '⏳Out'} · ${dep?.post_deploy_monitoring_active ? '✓Mon' : '⏳Mon'}</strong></div></div>
      </div>
    </div>

    <!-- 2. SALA DE DATOS CERTIFICADA SHA-256 (NIST FIPS 180-4 / eIDAS) + VERIFICADOR RECEPTOR -->
    <div class="card mb-16">
      <div class="card-header">
        <div>
          <h3 class="card-title">2. 🔐 Sala de Datos Certificada SHA-256 (NIST FIPS 180-4 · Sello eIDAS · Audit Trail)</h3>
          <p class="card-sub">Calcula el hash localmente en tu navegador (sin subir código fuente), certifica múltiples archivos y permite al receptor verificar integridad byte a byte</p>
        </div>
        <span class="badge badge-blue">${dataRoom.artifacts.length} archivo(s) certificado(s)</span>
      </div>

      <div class="table-wrap mb-16">
        <table>
          <thead>
            <tr>
              <th>Archivo y Versión</th>
              <th>Huella SHA-256 (FIPS 180-4)</th>
              <th>Certificación / Sello eIDAS</th>
              <th>Descargas</th>
              <th>Verificación y Acciones del Receptor</th>
            </tr>
          </thead>
          <tbody>
            ${
              dataRoom.artifacts.length
                ? dataRoom.artifacts
                    .map(
                      (a) => `
                  <tr>
                    <td>
                      <strong>${escapeHtml(a.file_name)}</strong> <span class="badge badge-blue">v${escapeHtml(a.release_version)}</span>
                      <div class="muted">${ARTIFACT_TYPE_LABELS[a.artifact_type] || a.artifact_type}${a.file_size_bytes ? ` · ${(a.file_size_bytes / 1024).toFixed(1)} KB` : ''}</div>
                      ${a.modules_included.length ? `<div class="muted">Módulos: ${escapeHtml(a.modules_included.join(', '))}</div>` : ''}
                    </td>
                    <td>
                      <div class="mono" style="word-break:break-all;max-width:260px;">${a.sha256_hash}</div>
                      <details class="mt-8">
                        <summary class="muted" style="cursor:pointer;">Comandos OS (Windows/macOS/Linux)</summary>
                        <div class="mono" style="font-size:11px;background:var(--bg-subtle);padding:6px;border-radius:4px;margin-top:4px;">
                          <div><strong>Win:</strong> ${escapeHtml(a.verify_commands.windows)}</div>
                          <div><strong>Mac:</strong> ${escapeHtml(a.verify_commands.macos)}</div>
                          <div><strong>Lin:</strong> ${escapeHtml(a.verify_commands.linux)}</div>
                        </div>
                      </details>
                    </td>
                    <td>
                      <span class="badge ${a.qualified_seal_id ? 'badge-green' : 'badge-purple'}">${escapeHtml(a.certification_method)}</span>
                      <div class="muted">${new Date(a.certified_at_utc).toLocaleString()}</div>
                      ${a.tsa_provider || a.qualified_seal_id ? `<div class="muted"><strong>eIDAS:</strong> ${escapeHtml(a.tsa_provider)} ${escapeHtml(a.qualified_seal_id)}</div>` : ''}
                    </td>
                    <td><strong>${a.download_count}</strong></td>
                    <td>
                      <div class="flex">
                        <button class="btn btn-primary btn-sm btn-dr-verify" data-aid="${a.id}" data-fname="${escapeHtml(a.file_name)}">🔍 Verificar Integridad</button>
                        <button class="btn btn-outline btn-sm btn-dr-access" data-aid="${a.id}" data-type="VIEWED" title="Registrar visualización en audit trail">👁️ Vista</button>
                        <button class="btn btn-outline btn-sm btn-dr-access" data-aid="${a.id}" data-type="DOWNLOADED" title="Registrar descarga del receptor">⬇️ Descarga</button>
                      </div>
                    </td>
                  </tr>`
                    )
                    .join('')
                : '<tr><td colspan="5" class="muted" style="text-align:center;padding:18px;">Sin archivos certificados aún. Pulse <strong>🔐 Certificar Archivo SHA-256</strong> (calcula localmente sin subir tu código) o envía desde tu pipeline CI/CD.</td></tr>'
            }
          </tbody>
        </table>
      </div>

      ${
        dataRoom.access_logs.length
          ? `<div>
              <div style="font-size:11.5px;font-weight:700;color:var(--text-sub);margin-bottom:6px;">AUDIT TRAIL DE LA SALA DE DATOS (VISTAS, DESCARGAS Y VERIFICACIONES)</div>
              <div style="max-height:160px;overflow-y:auto;border:1px solid var(--border);border-radius:4px;padding:6px 10px;background:var(--bg-subtle);">
                ${dataRoom.access_logs
                  .slice(0, 15)
                  .map(
                    (lg) => `<div class="flex-between" style="padding:4px 0;border-bottom:1px solid var(--border);font-size:12px;">
                      <div>
                        <span class="badge ${lg.access_type === 'VERIFIED_MATCH' ? 'badge-green' : lg.access_type === 'VERIFIED_MISMATCH' ? 'badge-red' : 'badge-blue'}">${lg.access_type}</span>
                        <strong>${escapeHtml(lg.actor_name)}</strong> · ${escapeHtml(lg.file_name)} — <span class="muted">${escapeHtml(lg.notes)}</span>
                      </div>
                      <span class="muted">${new Date(lg.accessed_at_utc).toLocaleString()}</span>
                    </div>`
                  )
                  .join('')}
              </div>
            </div>`
          : ''
      }
    </div>

    <!-- 3. Paquete de Traspaso Técnico (5 Bloques Continuos · 6 Ejes · Shadow Operations · Deuda Técnica 5x5) -->
    <div class="card mb-16">
      <div class="card-header">
        <div>
          <h3 class="card-title">3. Paquete de Traspaso Técnico (Handoff en 6 Ejes · Operación en Sombra · Deuda Técnica 5×5)</h3>
          <p class="card-sub">Planificación temprana, líderes saliente/receptor, respaldo secundario, sesiones grabadas, Shadow Ops y soporte post-traspaso (2–12 semanas)</p>
        </div>
        <div class="flex">
          ${
            handoff
              ? `<span class="badge ${handoff.completion_pct === 100 ? 'badge-green' : 'badge-amber'}">6 ejes: ${handoff.completion_pct}%</span>
                 <button class="btn btn-outline btn-sm" id="rel-btn-ho-session">🎥 + Sesión / Pair Prog.</button>
                 <button class="btn btn-outline btn-sm" id="rel-btn-inh-risk">+ Deuda Técnica / Riesgo</button>
                 <button class="btn btn-outline btn-sm" id="rel-btn-ho-export">📄 Dossier Handoff (.doc)</button>`
              : '<button class="btn btn-primary btn-sm" id="rel-btn-init-handoff">Inicializar Traspaso Técnico</button>'
          }
        </div>
      </div>

      ${
        handoff
          ? `
          <!-- Bloque 1: Líderes de Transición, Respaldo Secundario y Soporte Post-Traspaso -->
          <div class="grid grid-4 mb-16">
            <div class="kpi-tile"><div class="kpi-icon-box" style="background:var(--blue-soft);color:var(--blue);">📤</div><div><div class="kpi-lbl">Líder Saliente</div><strong>${escapeHtml(handoff.outgoing_transition_lead || overview.assigned_developer)}</strong></div></div>
            <div class="kpi-tile"><div class="kpi-icon-box" style="background:var(--green-soft);color:var(--green);">📥</div><div><div class="kpi-lbl">Líder Receptor</div><strong>${escapeHtml(handoff.incoming_transition_lead || 'Sin asignar')}</strong></div></div>
            <div class="kpi-tile"><div class="kpi-icon-box" style="background:var(--purple-soft);color:var(--purple);">👥</div><div><div class="kpi-lbl">Respaldo Secundario</div><strong>${escapeHtml(handoff.secondary_technical_backup || 'Definir para evitar SPOF')}</strong></div></div>
            <div class="kpi-tile"><div class="kpi-icon-box" style="background:var(--amber-soft);color:var(--amber-text);">🛡️</div><div><div class="kpi-lbl">Soporte (${handoff.post_handoff_support_weeks} sem)</div><strong>${handoff.support_start_date} → ${handoff.support_end_date}</strong></div></div>
          </div>

          <!-- Bloque 4A: Operación en Sombra (Shadow Operations) + Sesiones Incrementales -->
          <div class="grid grid-2 mb-16">
            <div style="border:1px solid var(--border);border-radius:6px;padding:12px;background:var(--bg-subtle);">
              <div class="flex-between mb-12">
                <strong style="font-size:13px;">🌗 Operación en Sombra (Shadow Operations)</strong>
                <span class="badge ${handoff.shadow_ops_ready ? 'badge-green' : 'badge-amber'}">${handoff.shadow_ops_ready ? '✓ Completada' : 'Pendiente'}</span>
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;">
                <label class="check-row"><input type="checkbox" class="shadow-chk" id="sh-deploy" ${handoff.shadow_deploy_completed ? 'checked' : ''} /> Despliegue supervisado ejecutado por el equipo receptor</label>
                <label class="check-row"><input type="checkbox" class="shadow-chk" id="sh-alerts" ${handoff.shadow_alerts_validated ? 'checked' : ''} /> Circuito de alertas y monitorización validado por el receptor</label>
                <label class="check-row"><input type="checkbox" class="shadow-chk" id="sh-backup" ${handoff.shadow_backup_restore_verified ? 'checked' : ''} /> Restauración de copias de seguridad comprobada en entorno aislado</label>
              </div>
            </div>

            <div style="border:1px solid var(--border);border-radius:6px;padding:12px;">
              <strong style="font-size:13px;">🎥 Transferencia Gradual y Sesiones Grabadas (${handoff.incremental_sessions.length})</strong>
              <div class="mt-8" style="max-height:125px;overflow-y:auto;">
                ${
                  handoff.incremental_sessions.length
                    ? handoff.incremental_sessions
                        .map(
                          (s) => `<div style="border-bottom:1px solid var(--border);padding:5px 0;font-size:12px;" class="flex-between">
                            <div><span class="badge badge-blue">${escapeHtml(s.session_type)}</span> <strong>${escapeHtml(s.title)}</strong> <span class="muted">(${s.session_date} · ${escapeHtml(s.participants)})</span></div>
                            ${s.recording_url ? `<a href="${escapeHtml(s.recording_url)}" target="_blank" class="btn btn-ghost btn-sm">Video ↗</a>` : ''}
                          </div>`
                        )
                        .join('')
                    : '<div class="muted">Registre code reviews conjuntos, pair programming y walkthroughs grabados.</div>'
                }
              </div>
            </div>
          </div>

          <div class="table-wrap mb-16">
            <table>
              <thead><tr><th>Eje</th><th>Verificación Obligatoria (6 Ejes)</th><th>Evidencia / Enlace</th><th>Estado</th></tr></thead>
              <tbody>
                ${handoff.items
                  .map(
                    (it) => `
                  <tr>
                    <td><span class="badge badge-purple">${AXIS_LABELS[it.axis] || it.axis}</span></td>
                    <td>${escapeHtml(it.item_title)}</td>
                    <td><input type="text" class="ho-ev" data-id="${it.id}" value="${escapeHtml(it.evidence_url_or_note)}" placeholder="URL repo, ADR, Swagger, rotación secretos..." /></td>
                    <td><button class="btn btn-sm ${it.is_completed ? 'btn-success' : 'btn-outline'} btn-ho-toggle" data-id="${it.id}" data-done="${it.is_completed}">${it.is_completed ? '✓ Verificado' : 'Completar'}</button></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          <div class="grid grid-2">
            <div>
              <h4 style="margin:0 0 8px;">Mapa 5×5: Deuda Técnica, Seguridad y Riesgos Heredados</h4>
              ${renderInheritedHeatmap(handoff.inherited_risks || [])}
            </div>
            <div>
              <h4 style="margin:0 0 8px;">Registro Transparente (${handoff.inherited_risks.length})</h4>
              ${handoff.inherited_risks
                .map(
                  (r) => `<div style="border-bottom:1px solid var(--border);padding:6px 0;">
                    <div class="flex-between">
                      <div><span class="badge badge-gray">${escapeHtml(r.item_category || 'TECHNICAL_DEBT')}</span> <strong>${escapeHtml(r.title)}</strong></div>
                      <span class="badge ${r.score >= 10 ? 'badge-red' : r.score >= 5 ? 'badge-amber' : 'badge-green'}">${r.classification} (${r.score})</span>
                    </div>
                    <div class="muted">${escapeHtml(r.mitigation_owner)}: ${escapeHtml(r.mitigation_plan)}</div>
                  </div>`
                )
                .join('') || '<div class="muted">Registre deuda técnica, hallazgos de seguridad o riesgos heredados.</div>'}
            </div>
          </div>`
          : '<div class="muted">Inicialice el traspaso técnico desde la planificación temprana para gestionar líderes, sesiones grabadas, los 6 ejes, operación en sombra y deuda técnica.</div>'
      }
    </div>

    <!-- 4. Acta de Aceptación Certificable (SHA-256 + eIDAS) y Gestión del Cambio (PMI Galicia) -->
    <div class="grid grid-2">
      <div class="card">
        <div class="card-header">
          <div><h3 class="card-title">4. Acta de Aceptación Certificable (SHA-256 · eIDAS)</h3><p class="card-sub">Vincula versión, paquete, hash SHA-256, sello cualificado, UAT y firmas</p></div>
          ${
            cert
              ? `<div class="flex">
                  <button class="btn btn-outline btn-sm" id="rel-btn-export-cert">📄 Word (.doc)</button>
                  <button class="btn btn-outline btn-sm" id="rel-btn-export-md">📝 Markdown (.md)</button>
                  <button class="btn btn-success btn-sm" id="rel-btn-sign-cert">✍️ Firmar Acta</button>
                </div>`
              : ''
          }
        </div>
        ${
          cert
            ? `<div style="background:var(--bg-subtle);border:1px solid var(--border);border-radius:6px;padding:12px;">
                <div class="flex-between">
                  <strong>${cert.certificate_code}</strong>
                  <div class="flex">
                    <span class="badge badge-blue">v${escapeHtml(cert.release_version)}</span>
                    <span class="badge ${cert.acceptance_disposition === 'ACCEPTED' ? 'badge-green' : 'badge-amber'}">${escapeHtml(cert.acceptance_disposition || 'ACCEPTED')}</span>
                    <span class="badge badge-purple">${escapeHtml(cert.certification_method)}</span>
                  </div>
                </div>
                ${cert.package_file_name ? `<div class="muted mt-8"><strong>Paquete:</strong> ${escapeHtml(cert.package_file_name)}</div>` : ''}
                <div class="mono mt-8" style="word-break:break-all;"><strong>SHA-256:</strong> ${cert.artifact_sha256}</div>
                ${cert.tsa_provider || cert.qualified_seal_id ? `<div class="muted mt-8"><strong>Sello Cualificado eIDAS:</strong> ${escapeHtml(cert.tsa_provider)} · ${escapeHtml(cert.qualified_seal_id)}</div>` : ''}
                <div class="muted mt-8"><strong>Resumen UAT:</strong> ${escapeHtml(cert.uat_result_summary)}</div>
                ${
                  cert.open_risks_snapshot?.length
                    ? `<div class="mt-8" style="font-size:12px;"><strong>Riesgos abiertos formalizados en el Acta (${cert.open_risks_snapshot.length}):</strong>
                        ${cert.open_risks_snapshot.map((rk) => `<div>• [${escapeHtml(rk.classification)} ${rk.score}] ${escapeHtml(rk.title)} (${escapeHtml(rk.owner)})</div>`).join('')}
                      </div>`
                    : ''
                }
                <div class="mt-12" style="font-size:12.5px;">
                  <strong>Cuadro de Firmas y Resoluciones (3 Partes):</strong><br/>
                  • Propietario Negocio (${escapeHtml(cert.business_owner_org || 'Depto')}): <span class="badge badge-blue">${escapeHtml(cert.business_owner_resolution || 'Aceptado')}</span> ${cert.dept_signed_by ? `<span class="badge badge-green">✓ ${escapeHtml(cert.dept_signed_by)}</span>` : '<span class="badge badge-amber">Pendiente</span>'}<br/>
                  • Resp. Técnico Receptor (${escapeHtml(cert.incoming_tech_lead_org || 'TI')}): <span class="badge badge-purple">${escapeHtml(cert.incoming_tech_resolution || 'Verificado')}</span> ${cert.pmo_signed_by ? `<span class="badge badge-green">✓ ${escapeHtml(cert.pmo_signed_by)}</span>` : '<span class="badge badge-gray">Pendiente</span>'}<br/>
                  • Contacto Técnico Saliente (${escapeHtml(cert.outgoing_tech_org || 'Dev')}): <span class="badge badge-blue">${escapeHtml(cert.outgoing_tech_resolution || 'Traspaso entregado')}</span> ${cert.dev_signed_by ? `<span class="badge badge-green">✓ ${escapeHtml(cert.dev_signed_by)}</span>` : '<span class="badge badge-amber">Pendiente</span>'}
                </div>
                <div class="muted mt-8">
                  <strong>Cláusulas cierre:</strong> ${escapeHtml(cert.post_handoff_support_clause || '')} · Plazo respuesta tácita: <strong>${cert.tacit_acceptance_days ?? 10} días hábiles</strong>${cert.production_use_implies_acceptance ? ' · Puesta en producción sin reservas implica aceptación.' : ''}
                </div>
              </div>`
            : '<div class="muted">Genere el Acta de Aceptación vinculando un archivo de la Sala de Datos o con el botón 📜 Acta SHA-256.</div>'
        }
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">5. Adopción Real, Post-Implantación y Métricas DORA (3 Bloques)</h3>
            <p class="card-sub">Tasa de uso · Percepción · Mejoras · Beneficios vs. Previsto · Piloto Beta · Soporte/DORA</p>
          </div>
          <div class="flex">
            <button class="btn btn-primary btn-sm" id="rel-btn-postimpl">${postImpl ? '✏️ Editar Evaluación 3 Bloques' : '📊 Registrar Evaluación (3 Bloques)'}</button>
            ${postImpl ? `<button class="btn btn-outline btn-sm" id="rel-btn-postimpl-doc">📄 Informe (.doc)</button>` : ''}
            ${postImpl && !postImpl.business_confirmed_by && ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(role) ? `<button class="btn btn-success btn-sm" id="rel-btn-postimpl-confirm">✓ Confirmar Negocio</button>` : ''}
          </div>
        </div>

        ${
          postImpl
            ? `
            <div class="grid grid-2 mb-12" style="gap:8px;">
              <div style="background:var(--bg-subtle);padding:10px;border-radius:6px;border:1px solid var(--border);">
                <div class="kpi-lbl">Bloque 1 · Tasa de Uso y Percepción</div>
                <div style="font-size:18px;font-weight:800;color:var(--green-text);">${postImpl.usage_rate_pct}% uso · ${postImpl.change_perception_score}/5 percepción</div>
                <div class="muted">${escapeHtml(postImpl.observed_improvements)}</div>
              </div>
              <div style="background:var(--bg-subtle);padding:10px;border-radius:6px;border:1px solid var(--border);">
                <div class="kpi-lbl">Bloque 3 · Operación y DORA</div>
                <div style="font-size:13px;font-weight:700;">Disp: ${postImpl.availability_pct}% · Inact: ${postImpl.downtime_minutes}m · Tickets: ${postImpl.support_tickets_count}</div>
                <div class="muted">DORA: ${escapeHtml(postImpl.dora_deployment_frequency)} · Lead ${postImpl.dora_lead_time_hours}h · CFR ${postImpl.dora_change_failure_rate_pct}% · MTTR ${postImpl.dora_mttr_hours}h</div>
              </div>
            </div>
            <div style="font-size:12.5px;margin-bottom:10px;padding:10px;border-radius:6px;border:1px solid var(--border);">
              <div><strong>Bloque 2 · Negocio (Real vs. Previsto):</strong> ${escapeHtml(postImpl.benefits_achieved)} ${postImpl.process_efficacy_efficiency ? `· ${escapeHtml(postImpl.process_efficacy_efficiency)}` : ''}</div>
              <div class="muted mt-8">Estabilidad: <strong>${postImpl.system_stability_rating}/5</strong> · Cumplimiento: <strong>${postImpl.corporate_compliance_ok ? '✓ Sí' : 'No'}</strong> · Piloto Beta: <strong>${postImpl.beta_pilot_conducted ? `✓ ${postImpl.beta_pilot_users_count} usuarios` : 'No'}</strong></div>
              ${postImpl.unexpected_impacts ? `<div class="muted"><strong>Impactos inesperados:</strong> ${escapeHtml(postImpl.unexpected_impacts)}</div>` : ''}
              ${postImpl.post_launch_action_plan ? `<div class="muted"><strong>Plan de acción arranque:</strong> ${escapeHtml(postImpl.post_launch_action_plan)}</div>` : ''}
              <div class="mt-8">
                ${postImpl.business_confirmed_by ? `<span class="badge badge-green">✓ Confirmado por negocio: ${escapeHtml(postImpl.business_confirmed_by)}</span>` : '<span class="badge badge-amber">Pendiente confirmación del departamento solicitante</span>'}
              </div>
            </div>`
            : '<div class="muted mb-12">Registre la evaluación de adopción en 3 bloques (tasa de uso, percepción, mejoras, negocio y DORA) antes de cerrar el proyecto.</div>'
        }

        <div style="font-size:11.5px;font-weight:700;color:var(--text-sub);margin-bottom:4px;">ACTIVIDADES DE CAPACITACIÓN, ESCUCHA Y BARRERAS (PMI)</div>
        ${
          closure.change_management.length
            ? closure.change_management
                .map(
                  (a) => `<div style="border-top:1px solid var(--border);padding:7px 0;" class="flex-between">
                    <div>
                      <span class="badge ${a.activity_type === 'ADOPTION_VERIFICATION' ? 'badge-green' : a.activity_type === 'ADOPTION_BARRIER' ? 'badge-amber' : 'badge-blue'}">${a.activity_type}</span>
                      <strong>${escapeHtml(a.title)}</strong> <span class="muted">(${a.activity_date})</span>
                      ${a.adoption_metric_pct != null ? `<span class="badge badge-green">${a.adoption_metric_pct}%</span>` : ''}
                    </div>
                    ${a.activity_type === 'ADOPTION_BARRIER' && a.barrier_status === 'OPEN' ? `<button class="btn btn-success btn-sm btn-res-bar" data-id="${a.id}">Resolver</button>` : ''}
                  </div>`
                )
                .join('')
            : '<div class="muted">Registre sesiones de capacitación y espacios de escucha con el botón 🎓 Adopción PMI.</div>'
        }
      </div>
    </div>
  `;

  // ==================== MODAL SALA DE DATOS: CÁLCULO SHA-256 LOCAL (CERO SUBIDA DE CÓDIGO) ====================
  actionsEl.querySelector('#rel-btn-dataroom').addEventListener('click', () => {
    openModal(
      'Certificar Archivo en Sala de Datos (SHA-256 Local — FIPS 180-4)',
      `<div class="banner banner-info" style="font-size:12px;">
        <strong>Privacidad total:</strong> Al seleccionar tu archivo (<code>.zip</code>, <code>.tar</code>, <code>.pdf</code>), el hash SHA-256 se calcula <strong>100% en tu navegador</strong> mediante WebCrypto; el código fuente nunca sale de tu equipo.
      </div>
      <form id="m-dr-form">
        <div class="form-grid">
          <div class="form-group full">
            <label>Seleccionar archivo local para calcular SHA-256 automáticamente (opcional)</label>
            <input type="file" id="dr-local-file" />
          </div>
          <div class="form-group"><label>Nombre del paquete / documento *</label><input type="text" name="file_name" id="dr-fname" required placeholder="portal-qr-v1.0.0.zip" /></div>
          <div class="form-group"><label>Versión *</label><input type="text" name="release_version" value="${escapeHtml(dep?.release_version || '1.0.0')}" required /></div>
          <div class="form-group">
            <label>Tipo de entregable</label>
            <select name="artifact_type">
              ${Object.entries(ARTIFACT_TYPE_LABELS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Método de certificación</label>
            <select name="certification_method">
              <option value="LOCAL_CLIENT_HASH">Cálculo local (FIPS 180-4)</option>
              <option value="EIDAS_QUALIFIED_SEAL">Sello Cualificado + Tiempo eIDAS (UE 910/2014)</option>
              <option value="CICD_PIPELINE_API">Pipeline CI/CD Automatizado</option>
            </select>
          </div>
          <div class="form-group full"><label>Hash SHA-256 (64 caracteres hex) *</label><input type="text" name="sha256_hash" id="dr-sha" class="mono" maxlength="64" required placeholder="Selecciona un archivo arriba o pega el hash de Get-FileHash / sha256sum" /></div>
          <input type="hidden" name="file_size_bytes" id="dr-size" value="0" />
          <div class="form-group full"><label>Módulos incluidos (separados por coma)</label><input type="text" name="modules_included" placeholder="Backend API, Frontend SPA, Manual Usuario, Informe UAT" /></div>
          <div class="form-group full"><label>Notas de cambios (Changelog)</label><textarea name="changelog_notes" placeholder="Resumen de funcionalidades entregadas y correcciones UAT..."></textarea></div>
          <div class="form-group"><label>Prestador Cualificado eIDAS / TSA (opcional)</label><input type="text" name="tsa_provider" placeholder="Ej. TrueScreen / QTSP eIDAS" /></div>
          <div class="form-group"><label>ID Sello Electrónico / Timestamp eIDAS</label><input type="text" name="qualified_seal_id" placeholder="Ej. eIDAS-TS-2026-88412" /></div>
          <div class="form-group full"><label class="check-row"><input type="checkbox" name="auto_link_certificate" checked /> Vincular automáticamente como paquete principal del Acta de Aceptación</label></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">🔐 Certificar y Registrar en Sala de Datos</button>
      </form>`
    );

    document.getElementById('dr-local-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      document.getElementById('dr-fname').value = f.name;
      document.getElementById('dr-size').value = String(f.size);
      document.getElementById('dr-sha').value = 'Calculando SHA-256 local...';
      try {
        const hex = await computeFileSha256Hex(f);
        document.getElementById('dr-sha').value = hex;
        showToast(`SHA-256 calculado localmente para ${f.name} (${(f.size / 1024).toFixed(1)} KB)`, 'success');
      } catch (err) {
        showToast('Error calculando SHA-256 local: ' + err.message, 'error');
      }
    });

    document.getElementById('m-dr-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/data-room/artifacts`, {
          method: 'POST',
          body: {
            release_version: fd.get('release_version'),
            file_name: fd.get('file_name'),
            artifact_type: fd.get('artifact_type'),
            file_size_bytes: Number(fd.get('file_size_bytes') || 0),
            sha256_hash: fd.get('sha256_hash'),
            modules_included: String(fd.get('modules_included') || '').split(',').map((x) => x.trim()).filter(Boolean),
            changelog_notes: fd.get('changelog_notes'),
            certification_method: fd.get('certification_method'),
            tsa_provider: fd.get('tsa_provider'),
            qualified_seal_id: fd.get('qualified_seal_id'),
            auto_link_certificate: fd.get('auto_link_certificate') === 'on',
          },
        });
        closeModal();
        showToast('Artefacto certificado y registrado en la Sala de Datos', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // ==================== MODAL VERIFICADOR INDEPENDIENTE PARA EL RECEPTOR (PASO 4) ====================
  root.querySelectorAll('.btn-dr-verify').forEach((btn) => {
    btn.addEventListener('click', () => {
      const aid = btn.dataset.aid;
      const fname = btn.dataset.fname;
      openModal(
        `🔍 Verificador de Integridad del Receptor — ${fname}`,
        `<p class="muted">Selecciona tu copia local del archivo recibido (el cálculo ocurre localmente en tu navegador) o pega el hash obtenido con <code>Get-FileHash</code>, <code>shasum -a 256</code> o <code>sha256sum</code>.</p>
        <form id="m-verify-form">
          <div class="form-group">
            <label>Comprobar archivo local directamente (opcional)</label>
            <input type="file" id="ver-local-file" />
          </div>
          <div class="form-group">
            <label>Hash SHA-256 calculado por el receptor (64 hex) *</label>
            <input type="text" name="client_computed_sha256" id="ver-sha-inp" class="mono" maxlength="64" required />
          </div>
          <div class="form-group"><label>Nota de verificación</label><input type="text" name="notes" placeholder="Ej. Verificado en equipo de Operaciones tras descarga" /></div>
          <button type="submit" class="btn btn-primary mt-8">Comparar con Certificado Oficial</button>
        </form>
        <div id="ver-result-box" class="mt-12"></div>`
      );
      document.getElementById('ver-local-file').addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        document.getElementById('ver-sha-inp').value = await computeFileSha256Hex(f);
      });
      document.getElementById('m-verify-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const res = await apiFetch(`/api/projects/${overview.id}/closure/data-room/artifacts/${aid}/verify`, {
            method: 'POST',
            body: { client_computed_sha256: fd.get('client_computed_sha256'), notes: fd.get('notes') },
          });
          const box = document.getElementById('ver-result-box');
          box.innerHTML = `<div class="banner ${res.matched ? 'banner-success' : 'banner-danger'}">
            <strong>${res.matched ? '✅ ' : '❌ '}${escapeHtml(res.verdict)}</strong>
            <div class="mono mt-8" style="font-size:11px;">Esperado: ${res.expected_sha256}<br/>Recibido: ${res.provided_sha256}</div>
          </div>`;
          reload();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  // Registrar Vista / Descarga en Audit Trail
  root.querySelectorAll('.btn-dr-access').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/data-room/artifacts/${btn.dataset.aid}/access`, {
          method: 'POST',
          body: { access_type: btn.dataset.type },
        });
        showToast(`Evento ${btn.dataset.type} registrado en el Audit Trail`, 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Guía CI/CD Automatizado (Paso 2)
  actionsEl.querySelector('#rel-btn-cicd-help').addEventListener('click', () => {
    const snippet = `HASH=$(sha256sum release-${overview.project_code}.zip | awk '{print $1}')
curl -X POST "${origin}/api/cicd/projects/${overview.project_code}/deliveries" \\
  -H "Content-Type: application/json" \\
  -H "X-CICD-Token: $CICD_TOKEN" \\
  -d "{
    \\"release_version\\": \\"1.0.0\\",
    \\"file_name\\": \\"release-${overview.project_code}.zip\\",
    \\"artifact_type\\": \\"RELEASE_PACKAGE\\",
    \\"sha256_hash\\": \\"$HASH\\",
    \\"modules_included\\": [\\"Backend\\", \\"Frontend\\", \\"Docs\\"],
    \\"changelog_notes\\": \\"Release v1.0.0 validada en UAT\\",
    \\"tsa_provider\\": \\"eIDAS QTSP\\",
    \\"qualified_seal_id\\": \\"SEAL-2026-001\\",
    \\"auto_link_certificate\\": true
  }"`;
    openModal(
      'Integración CI/CD Automatizada para Certificación SHA-256',
      `<p class="muted">Añade este paso a tu pipeline de GitHub Actions / GitLab CI para certificar el hash SHA-256 automáticamente el día del lanzamiento sin que el código salga de tu repositorio:</p>
       <pre class="mono" style="background:#0f172a;color:#e2e8f0;padding:12px;border-radius:6px;overflow-x:auto;font-size:11.5px;">${escapeHtml(snippet)}</pre>`
    );
  });

  // Exportar Acta Certificable (.doc y .md)
  root.querySelector('#rel-btn-export-cert')?.addEventListener('click', async () => {
    try {
      await downloadFileWithAuth(
        `/api/projects/${overview.id}/closure/acceptance-certificate/export/word`,
        `ACTA_${overview.project_code}_SHA256.doc`
      );
      showToast('Acta de Aceptación Word (.doc) descargada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  root.querySelector('#rel-btn-export-md')?.addEventListener('click', async () => {
    try {
      await downloadFileWithAuth(
        `/api/projects/${overview.id}/closure/acceptance-certificate/export/markdown`,
        `ACTA_${overview.project_code}_SHA256.md`
      );
      showToast('Acta de Aceptación Markdown (.md) descargada', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Modal Despliegue Seguro + Paquete de Contingencia (Etapa 4)
  actionsEl.querySelector('#rel-btn-deploy').addEventListener('click', () => {
    openModal(
      'Paquete Completo de Despliegue Seguro y Contingencia (Etapa 4)',
      `<form id="m-dep-form">
        <div class="form-grid">
          <div class="form-group"><label>Versión *</label><input type="text" name="release_version" value="${escapeHtml(dep?.release_version || '1.0.0')}" required /></div>
          <div class="form-group"><label>ID Clean-Room Staging</label><input type="text" name="staging_build_id" value="${escapeHtml(dep?.staging_build_id || 'CLEAN-BUILD-01')}" /></div>
          <div class="form-group"><label>URL CI/CD</label><input type="url" name="cicd_pipeline_url" value="${escapeHtml(dep?.cicd_pipeline_url || 'https://github.com/org/app/actions')}" /></div>
          <div class="form-group"><label>URL Monitoreo Post-Despliegue</label><input type="url" name="monitoring_dashboard_url" value="${escapeHtml(dep?.monitoring_dashboard_url || 'https://monitor.empresa.local')}" /></div>
          <div class="form-group"><label>Fecha prueba de Rollback *</label><input type="datetime-local" name="rollback_tested_at" value="${new Date().toISOString().slice(0, 16)}" /></div>
          <div class="form-group"><label>Fecha prueba Plan de Contingencia</label><input type="datetime-local" name="contingency_tested_at" value="${new Date().toISOString().slice(0, 16)}" /></div>
          <div class="form-group"><label>Notas Rollback</label><input type="text" name="rollback_procedure_notes" value="${escapeHtml(dep?.rollback_procedure_notes || 'Revertir imagen + snapshot DB probado')}" /></div>
          <div class="form-group"><label>Plan de Contingencia</label><input type="text" name="contingency_plan_notes" value="${escapeHtml(dep?.contingency_plan_notes || 'Conmutación a modo contingencia validada')}" /></div>
          <div class="form-group"><label>Plan de Corte (Cutover)</label><input type="text" name="cutover_plan_notes" value="${escapeHtml(dep?.cutover_plan_notes || 'Ventana sábado 02:00 UTC con migración DB')}" /></div>
          <div class="form-group"><label>Plan de Interrupción (System Outage)</label><input type="text" name="outage_plan_notes" value="${escapeHtml(dep?.outage_plan_notes || 'Aviso previo 48h y canal de incidentes')}" /></div>
          <div class="form-group full check-grid">
            <label class="check-row"><input type="checkbox" name="cicd_automated_verified" ${dep?.cicd_automated_verified ? 'checked' : ''} /> CI/CD automatizado</label>
            <label class="check-row"><input type="checkbox" name="clean_room_staging_verified" ${dep?.clean_room_staging_verified ? 'checked' : ''} /> Clean-room staging</label>
            <label class="check-row"><input type="checkbox" name="rollback_plan_documented" ${dep?.rollback_plan_documented ? 'checked' : ''} /> Rollback probado</label>
            <label class="check-row"><input type="checkbox" name="contingency_plan_documented" ${dep?.contingency_plan_documented ? 'checked' : ''} /> Contingencia probada</label>
            <label class="check-row"><input type="checkbox" name="cutover_plan_documented" ${dep?.cutover_plan_documented ? 'checked' : ''} /> Plan Cutover OK</label>
            <label class="check-row"><input type="checkbox" name="outage_plan_documented" ${dep?.outage_plan_documented ? 'checked' : ''} /> Plan System Outage OK</label>
            <label class="check-row"><input type="checkbox" name="post_deploy_monitoring_active" ${dep?.post_deploy_monitoring_active ? 'checked' : ''} /> Monitoreo activo</label>
          </div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Paquete de Despliegue</button>
      </form>`
    );
    document.getElementById('m-dep-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const rb = fd.get('rollback_tested_at');
      const ct = fd.get('contingency_tested_at');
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
            contingency_plan_documented: fd.get('contingency_plan_documented') === 'on',
            contingency_tested_at: ct ? new Date(ct).toISOString() : null,
            contingency_plan_notes: fd.get('contingency_plan_notes'),
            cutover_plan_documented: fd.get('cutover_plan_documented') === 'on',
            cutover_plan_notes: fd.get('cutover_plan_notes'),
            outage_plan_documented: fd.get('outage_plan_documented') === 'on',
            outage_plan_notes: fd.get('outage_plan_notes'),
            cicd_automated_verified: fd.get('cicd_automated_verified') === 'on',
            clean_room_staging_verified: fd.get('clean_room_staging_verified') === 'on',
            rollback_plan_documented: fd.get('rollback_plan_documented') === 'on',
            post_deploy_monitoring_active: fd.get('post_deploy_monitoring_active') === 'on',
          },
        });
        closeModal();
        showToast('Paquete de despliegue y contingencia guardado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Handoff bindings (5 bloques + 6 ejes + Shadow Ops + Sesiones + Dossier Word)
  root.querySelector('#rel-btn-init-handoff')?.addEventListener('click', () => {
    openModal(
      'Inicializar Traspaso Técnico Continuo (5 Bloques · 6 Ejes)',
      `<form id="m-ho-init">
        <div class="form-grid">
          <div class="form-group"><label>Líder de transición saliente *</label><input type="text" name="outgoing_transition_lead" value="${escapeHtml(overview.assigned_developer)}" required /></div>
          <div class="form-group"><label>Líder de transición receptor *</label><input type="text" name="incoming_transition_lead" value="${escapeHtml(overview.business_owner)}" required /></div>
          <div class="form-group full"><label>Segundo perfil técnico de respaldo (evitar punto único de fallo) *</label><input type="text" name="secondary_technical_backup" placeholder="Ej. Ing. Sistemas / Desarrollador Backup" required /></div>
          <div class="form-group"><label>Soporte post-traspaso (2–4 sem o 4–12 sem) *</label><input type="number" min="2" max="12" name="post_handoff_support_weeks" value="4" required /></div>
          <div class="form-group"><label>Fecha inicio soporte *</label><input type="date" name="support_start_date" value="${today}" required /></div>
          <div class="form-group full"><label>Responsable soporte post-traspaso *</label><input type="text" name="support_owner_name" value="${escapeHtml(overview.assigned_developer)}" required /></div>
          <div class="form-group full"><label class="check-row"><input type="checkbox" name="planned_from_discovery" checked /> Estrategia de traspaso planificada desde descubrimiento</label></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Crear Paquete de Traspaso en 6 Ejes</button>
      </form>`
    );
    document.getElementById('m-ho-init').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/handoff/init`, {
          method: 'POST',
          body: {
            outgoing_transition_lead: fd.get('outgoing_transition_lead'),
            incoming_transition_lead: fd.get('incoming_transition_lead'),
            secondary_technical_backup: fd.get('secondary_technical_backup'),
            planned_from_discovery: fd.get('planned_from_discovery') === 'on',
            post_handoff_support_weeks: Number(fd.get('post_handoff_support_weeks')),
            support_start_date: fd.get('support_start_date'),
            support_owner_name: fd.get('support_owner_name'),
          },
        });
        closeModal();
        showToast('Paquete de traspaso técnico en 6 ejes inicializado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Shadow Operations checkboxes
  root.querySelectorAll('.shadow-chk').forEach((chk) => {
    chk.addEventListener('change', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/handoff/shadow-ops`, {
          method: 'PUT',
          body: {
            shadow_deploy_completed: root.querySelector('#sh-deploy').checked,
            shadow_alerts_validated: root.querySelector('#sh-alerts').checked,
            shadow_backup_restore_verified: root.querySelector('#sh-backup').checked,
          },
        });
        showToast('Estado de Operación en Sombra (Shadow Operations) actualizado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Registrar Sesión Incremental / Pair Programming / Walkthrough Grabado
  root.querySelector('#rel-btn-ho-session')?.addEventListener('click', () => {
    openModal(
      'Registrar Sesión de Transferencia Gradual / Grabación',
      `<form id="m-ho-sess">
        <div class="form-grid">
          <div class="form-group">
            <label>Tipo de sesión *</label>
            <select name="session_type">
              <option value="JOINT_CODE_REVIEW">Revisión de código conjunta</option>
              <option value="TECH_SYNC">Sincronización técnica periódica</option>
              <option value="PAIR_PROGRAMMING">Programación en pareja (recta final)</option>
              <option value="CODE_WALKTHROUGH_RECORDED">Recorrido código/despliegue grabado</option>
              <option value="END_USER_DEMO_RECORDED">Demo usuario final grabada</option>
            </select>
          </div>
          <div class="form-group"><label>Fecha *</label><input type="date" name="session_date" value="${today}" required /></div>
          <div class="form-group full"><label>Título de la sesión *</label><input type="text" name="title" required placeholder="Ej. Walkthrough arquitectura backend y pipeline CI/CD" /></div>
          <div class="form-group full"><label>Participantes (saliente + receptor) *</label><input type="text" name="participants" required placeholder="Diego Ramírez, Técnico Receptor, Laura Mendoza" /></div>
          <div class="form-group full"><label>URL de grabación (Teams / Loom / SharePoint)</label><input type="url" name="recording_url" placeholder="https://videos.empresa.local/handoff-1" /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Sesión</button>
      </form>`
    );
    document.getElementById('m-ho-sess').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/handoff/sessions`, { method: 'POST', body: Object.fromEntries(fd.entries()) });
        closeModal();
        showToast('Sesión de transferencia registrada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Exportar Dossier Handoff Word (.doc)
  root.querySelector('#rel-btn-ho-export')?.addEventListener('click', async () => {
    try {
      await downloadFileWithAuth(
        `/api/projects/${overview.id}/closure/handoff/export/word`,
        `Dossier_Handoff_${overview.project_code}.doc`
      );
      showToast('Dossier de Traspaso Técnico (.doc) descargado', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelectorAll('.btn-ho-toggle').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ev = root.querySelector(`.ho-ev[data-id="${btn.dataset.id}"]`)?.value?.trim() || 'Verificado en repositorio corporativo';
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/handoff/items/${btn.dataset.id}`, {
          method: 'PUT',
          body: { is_completed: btn.dataset.done !== 'true', evidence_url_or_note: ev },
        });
        showToast('Ítem de handoff actualizado', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelector('#rel-btn-inh-risk')?.addEventListener('click', () => {
    openModal(
      'Registrar Deuda Técnica, Seguridad o Riesgo Heredado (5×5)',
      `<form id="m-inh-r">
        <div class="form-grid">
          <div class="form-group full">
            <label>Categoría *</label>
            <select name="item_category">
              <option value="TECHNICAL_DEBT">Deuda Técnica Heredada</option>
              <option value="SECURITY_FINDING">Hallazgo de Seguridad Pendiente</option>
              <option value="OPERATIONAL_RISK">Riesgo Operativo Heredado</option>
            </select>
          </div>
          <div class="form-group full"><label>Título *</label><input type="text" name="title" required /></div>
          <div class="form-group"><label>Probabilidad (1–5)</label><input type="number" min="1" max="5" name="probability" value="2" /></div>
          <div class="form-group"><label>Impacto (1–5)</label><input type="number" min="1" max="5" name="impact" value="3" /></div>
          <div class="form-group full"><label>Responsable del plan *</label><input type="text" name="mitigation_owner" required /></div>
          <div class="form-group full"><label>Plan de gestión / mitigación *</label><textarea name="mitigation_plan" required></textarea></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Clasificar en Matriz 5×5</button>
      </form>`
    );
    document.getElementById('m-inh-r').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const r = await apiFetch(`/api/projects/${overview.id}/closure/handoff/inherited-risks`, {
          method: 'POST',
          body: {
            item_category: fd.get('item_category'),
            title: fd.get('title'),
            probability: Number(fd.get('probability')),
            impact: Number(fd.get('impact')),
            mitigation_owner: fd.get('mitigation_owner'),
            mitigation_plan: fd.get('mitigation_plan'),
          },
        });
        closeModal();
        showToast(`${r.item_category} clasificado como ${r.classification} (P×I=${r.score})`, 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Modal Acta SHA-256 + eIDAS
  actionsEl.querySelector('#rel-btn-cert').addEventListener('click', () => {
    openModal(
      'Generar Acta de Aceptación Certificable (SHA-256 + eIDAS)',
      `<form id="m-cert-form">
        <div class="form-grid">
          <div class="form-group"><label>Versión exacta entregada *</label><input type="text" name="release_version" id="mc-ver" value="${escapeHtml(cert?.release_version || dep?.release_version || '1.0.0')}" required /></div>
          <div class="form-group"><label>Nombre del paquete</label><input type="text" name="package_file_name" id="mc-fname" value="${escapeHtml(cert?.package_file_name || '')}" placeholder="release-v1.0.0.zip" /></div>
          <div class="form-group full">
            <label>Calcular SHA-256 desde archivo local (opcional, sin subir código)</label>
            <input type="file" id="mc-local-file" />
          </div>
          <div class="form-group full">
            <label>Hash SHA-256 del paquete (64 caracteres hex) *</label>
            <div class="flex"><input type="text" name="artifact_sha256" id="mc-sha" class="mono" value="${escapeHtml(cert?.artifact_sha256 || '')}" maxlength="64" required style="flex:1;" /><button type="button" class="btn btn-outline btn-sm" id="mc-gen-sha">Hash Demo</button></div>
          </div>
          <div class="form-group"><label>Prestador Cualificado eIDAS / TSA</label><input type="text" name="tsa_provider" value="${escapeHtml(cert?.tsa_provider || '')}" placeholder="TrueScreen / QTSP eIDAS" /></div>
          <div class="form-group"><label>ID Sello Cualificado eIDAS</label><input type="text" name="qualified_seal_id" value="${escapeHtml(cert?.qualified_seal_id || '')}" placeholder="eIDAS-TS-2026-..." /></div>
          <div class="form-group">
            <label>Disposición de Firma (Etapa 5)</label>
            <select name="acceptance_disposition">
              <option value="">Automático (según riesgos abiertos)</option>
              <option value="ACCEPTED" ${cert?.acceptance_disposition === 'ACCEPTED' ? 'selected' : ''}>ACCEPTED (Aceptado sin excepciones)</option>
              <option value="CONDITIONAL" ${cert?.acceptance_disposition === 'CONDITIONAL' ? 'selected' : ''}>CONDITIONAL (Aceptación condicional)</option>
              <option value="EXCEPTIONS_LOGGED" ${cert?.acceptance_disposition === 'EXCEPTIONS_LOGGED' ? 'selected' : ''}>EXCEPTIONS_LOGGED (Con riesgos abiertos documentados)</option>
            </select>
          </div>
          <div class="form-group"><label>Módulos incluidos (coma)</label><input type="text" name="modules_included" value="${escapeHtml((cert?.modules_included || []).join(', '))}" /></div>
          <div class="form-group"><label>Documentación adjunta (coma)</label><input type="text" name="attached_docs" value="${escapeHtml((cert?.attached_docs || []).join(', '))}" placeholder="Manual usuario, OpenAPI, Runbooks" /></div>
          <div class="form-group">
            <label>Resolución Propietario de Negocio</label>
            <select name="business_owner_resolution">
              <option value="Aceptado" ${cert?.business_owner_resolution !== 'Condicional' ? 'selected' : ''}>Aceptado</option>
              <option value="Condicional" ${cert?.business_owner_resolution === 'Condicional' ? 'selected' : ''}>Condicional</option>
            </select>
          </div>
          <div class="form-group">
            <label>Resolución Responsable Técnico Receptor</label>
            <select name="incoming_tech_resolution">
              <option value="Verificado" ${cert?.incoming_tech_resolution !== 'Con excepciones registradas' ? 'selected' : ''}>Verificado</option>
              <option value="Con excepciones registradas" ${cert?.incoming_tech_resolution === 'Con excepciones registradas' ? 'selected' : ''}>Con excepciones registradas</option>
            </select>
          </div>
          <div class="form-group"><label>Nombre Responsable Técnico Receptor</label><input type="text" name="incoming_tech_lead_name" value="${escapeHtml(cert?.incoming_tech_lead_name || handoff?.incoming_transition_lead || '')}" /></div>
          <div class="form-group"><label>Plazo aceptación tácita (días hábiles)</label><input type="number" min="0" max="90" name="tacit_acceptance_days" value="${cert?.tacit_acceptance_days ?? 10}" /></div>
          <div class="form-group full"><label>Cláusula de soporte post-traspaso</label><input type="text" name="post_handoff_support_clause" value="${escapeHtml(cert?.post_handoff_support_clause || 'Acompañamiento post-traspaso de 2 a 4 semanas para dudas operativas iniciales.')}" /></div>
          <div class="form-group full"><label class="check-row"><input type="checkbox" name="production_use_implies_acceptance" ${cert?.production_use_implies_acceptance !== false ? 'checked' : ''} /> La puesta en producción sin reservas escritas implica aceptación formal de la entrega</label></div>
          <div class="form-group full"><label>Resumen resultado UAT *</label><textarea name="uat_result_summary" required>${escapeHtml(cert?.uat_result_summary || '100% de guiones UAT aprobados con Sign-Off del departamento.')}</textarea></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Acta Certificable</button>
      </form>`
    );
    document.getElementById('mc-local-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      document.getElementById('mc-fname').value = f.name;
      document.getElementById('mc-sha').value = await computeFileSha256Hex(f);
    });
    document.getElementById('mc-gen-sha').addEventListener('click', async () => {
      const raw = new TextEncoder().encode(`${overview.project_code}:${document.getElementById('mc-ver').value}:${new Date().toISOString()}`);
      const d = await crypto.subtle.digest('SHA-256', raw);
      document.getElementById('mc-sha').value = Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
    });
    document.getElementById('m-cert-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const seal = String(fd.get('qualified_seal_id') || '').trim();
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/acceptance-certificate`, {
          method: 'POST',
          body: {
            release_version: fd.get('release_version'),
            package_file_name: fd.get('package_file_name'),
            artifact_sha256: fd.get('artifact_sha256'),
            tsa_provider: fd.get('tsa_provider'),
            qualified_seal_id: seal,
            acceptance_disposition: fd.get('acceptance_disposition'),
            certification_method: seal ? 'EIDAS_QUALIFIED_SEAL' : 'LOCAL_CLIENT_HASH',
            modules_included: String(fd.get('modules_included') || '').split(',').map((x) => x.trim()).filter(Boolean),
            attached_docs: String(fd.get('attached_docs') || '').split(',').map((x) => x.trim()).filter(Boolean),
            business_owner_resolution: fd.get('business_owner_resolution'),
            incoming_tech_resolution: fd.get('incoming_tech_resolution'),
            incoming_tech_lead_name: fd.get('incoming_tech_lead_name'),
            tacit_acceptance_days: Number(fd.get('tacit_acceptance_days') || 10),
            post_handoff_support_clause: fd.get('post_handoff_support_clause'),
            production_use_implies_acceptance: fd.get('production_use_implies_acceptance') === 'on',
            uat_result_summary: fd.get('uat_result_summary'),
            pending_reservations: [],
          },
        });
        closeModal();
        showToast('Acta certificable generada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelector('#rel-btn-sign-cert')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/acceptance-certificate/sign`, { method: 'POST' });
      showToast('Firma registrada en el Acta de Aceptación', 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Modal Evaluación de Adopción Real, Post-Implantación y Métricas DORA (3 Bloques)
  root.querySelector('#rel-btn-postimpl')?.addEventListener('click', () => {
    openModal(
      'Evaluación de Adopción Real, Post-Implantación y Señales Operativas / DORA',
      `<form id="m-postimpl-form">
        <div class="form-grid">
          <div class="form-group full"><strong style="color:var(--blue-text);">Bloque 1 · Indicadores Directos de Adopción (Gestión del Cambio)</strong></div>
          <div class="form-group"><label>Tasa de uso real (%) *</label><input type="number" step="0.5" min="0" max="100" name="usage_rate_pct" value="${postImpl?.usage_rate_pct ?? 85}" required /></div>
          <div class="form-group"><label>Percepción del cambio (1.0–5.0) *</label><input type="number" step="0.1" min="1" max="5" name="change_perception_score" value="${postImpl?.change_perception_score ?? 4.5}" required /></div>
          <div class="form-group full"><label>Frecuencia y alcance de uso</label><input type="text" name="usage_frequency_notes" value="${escapeHtml(postImpl?.usage_frequency_notes || 'Uso diario por todos los turnos del departamento')}" /></div>
          <div class="form-group full"><label>Espacios de escucha y co-creación realizados</label><input type="text" name="listening_cocreation_spaces" value="${escapeHtml(postImpl?.listening_cocreation_spaces || 'Sesión de feedback semanal y taller de co-creación con usuarios clave')}" /></div>
          <div class="form-group full"><label>Mejoras concretas observadas en operativa diaria *</label><textarea name="observed_improvements" required>${escapeHtml(postImpl?.observed_improvements || 'Eliminación de transcripción manual y visibilidad instantánea de datos.')}</textarea></div>

          <div class="form-group full"><strong style="color:var(--blue-text);">Bloque 2 · Evaluación Post-Implantación frente al Negocio (Real vs. Previsto)</strong></div>
          <div class="form-group full"><label>Beneficios obtenidos reales *</label><textarea name="benefits_achieved" required>${escapeHtml(postImpl?.benefits_achieved || 'Ahorro verificado de horas semanales alineado al caso de negocio.')}</textarea></div>
          <div class="form-group"><label>Eficacia y eficiencia logradas</label><input type="text" name="process_efficacy_efficiency" value="${escapeHtml(postImpl?.process_efficacy_efficiency || 'Reducción del 70% en tiempo de ciclo')}" /></div>
          <div class="form-group"><label>Estabilidad del sistema (1–5)</label><input type="number" min="1" max="5" name="system_stability_rating" value="${postImpl?.system_stability_rating ?? 5}" /></div>
          <div class="form-group full"><label class="check-row"><input type="checkbox" name="corporate_compliance_ok" ${postImpl?.corporate_compliance_ok !== false ? 'checked' : ''} /> Cumplimiento de requisitos corporativos verificado</label></div>
          <div class="form-group full"><label>Riesgos mitigados confirmados</label><input type="text" name="mitigated_risks_summary" value="${escapeHtml(postImpl?.mitigated_risks_summary || 'Errores manuales y cuellos de botella mitigados')}" /></div>
          <div class="form-group"><label>Impactos inesperados tras lanzamiento</label><input type="text" name="unexpected_impacts" value="${escapeHtml(postImpl?.unexpected_impacts || '')}" placeholder="Ninguno / describir" /></div>
          <div class="form-group"><label>Plan de acción post-arranque</label><input type="text" name="post_launch_action_plan" value="${escapeHtml(postImpl?.post_launch_action_plan || '')}" placeholder="Acciones de ajuste fino" /></div>

          <div class="form-group full"><strong style="color:var(--blue-text);">Bloque 3 · Señales Operativas, Piloto Beta y Métricas DORA</strong></div>
          <div class="form-group"><label class="check-row"><input type="checkbox" name="beta_pilot_conducted" ${postImpl?.beta_pilot_conducted ? 'checked' : ''} /> Se ejecutó versión beta previa</label></div>
          <div class="form-group"><label>Usuarios en piloto beta</label><input type="number" min="0" name="beta_pilot_users_count" value="${postImpl?.beta_pilot_users_count ?? 4}" /></div>
          <div class="form-group full"><label>Hallazgos en entorno real (Beta)</label><input type="text" name="beta_pilot_findings" value="${escapeHtml(postImpl?.beta_pilot_findings || '')}" /></div>
          <div class="form-group"><label>Disponibilidad (%)</label><input type="number" step="0.01" min="0" max="100" name="availability_pct" value="${postImpl?.availability_pct ?? 99.9}" /></div>
          <div class="form-group"><label>Tiempo inactividad (min)</label><input type="number" step="1" min="0" name="downtime_minutes" value="${postImpl?.downtime_minutes ?? 0}" /></div>
          <div class="form-group"><label>Tickets acumulados en soporte</label><input type="number" min="0" name="support_tickets_count" value="${postImpl?.support_tickets_count ?? 1}" /></div>
          <div class="form-group"><label>DORA · Frecuencia despliegue</label><input type="text" name="dora_deployment_frequency" value="${escapeHtml(postImpl?.dora_deployment_frequency || 'Semanal')}" /></div>
          <div class="form-group"><label>DORA · Lead Time (horas)</label><input type="number" step="0.5" min="0" name="dora_lead_time_hours" value="${postImpl?.dora_lead_time_hours ?? 16}" /></div>
          <div class="form-group"><label>DORA · Change Failure Rate (%)</label><input type="number" step="0.1" min="0" max="100" name="dora_change_failure_rate_pct" value="${postImpl?.dora_change_failure_rate_pct ?? 0}" /></div>
          <div class="form-group"><label>DORA · MTTR (horas)</label><input type="number" step="0.1" min="0" name="dora_mttr_hours" value="${postImpl?.dora_mttr_hours ?? 0.5}" /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Guardar Evaluación de Adopción (3 Bloques)</button>
      </form>`
    );
    document.getElementById('m-postimpl-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/post-implementation`, {
          method: 'PUT',
          body: {
            usage_rate_pct: Number(fd.get('usage_rate_pct')),
            usage_frequency_notes: fd.get('usage_frequency_notes'),
            change_perception_score: Number(fd.get('change_perception_score')),
            listening_cocreation_spaces: fd.get('listening_cocreation_spaces'),
            observed_improvements: fd.get('observed_improvements'),
            benefits_achieved: fd.get('benefits_achieved'),
            process_efficacy_efficiency: fd.get('process_efficacy_efficiency'),
            corporate_compliance_ok: fd.get('corporate_compliance_ok') === 'on',
            system_stability_rating: Number(fd.get('system_stability_rating')),
            mitigated_risks_summary: fd.get('mitigated_risks_summary'),
            unexpected_impacts: fd.get('unexpected_impacts'),
            post_launch_action_plan: fd.get('post_launch_action_plan'),
            beta_pilot_conducted: fd.get('beta_pilot_conducted') === 'on',
            beta_pilot_users_count: Number(fd.get('beta_pilot_users_count') || 0),
            beta_pilot_findings: fd.get('beta_pilot_findings'),
            availability_pct: Number(fd.get('availability_pct') || 99.9),
            downtime_minutes: Number(fd.get('downtime_minutes') || 0),
            support_tickets_count: Number(fd.get('support_tickets_count') || 0),
            dora_deployment_frequency: fd.get('dora_deployment_frequency'),
            dora_lead_time_hours: Number(fd.get('dora_lead_time_hours') || 0),
            dora_change_failure_rate_pct: Number(fd.get('dora_change_failure_rate_pct') || 0),
            dora_mttr_hours: Number(fd.get('dora_mttr_hours') || 0),
          },
        });
        closeModal();
        showToast('Evaluación de adopción y post-implantación guardada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelector('#rel-btn-postimpl-confirm')?.addEventListener('click', async () => {
    try {
      await apiFetch(`/api/projects/${overview.id}/closure/post-implementation/confirm`, { method: 'POST' });
      showToast('Adopción real y resultados de negocio confirmados', 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#rel-btn-postimpl-doc')?.addEventListener('click', async () => {
    try {
      await downloadFileWithAuth(
        `/api/projects/${overview.id}/closure/post-implementation/export/word`,
        `Informe_Adopcion_${overview.project_code}.doc`
      );
      showToast('Informe de Adopción y Post-Implantación (.doc) descargado', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Modal Gestión del Cambio / Adopción
  actionsEl.querySelector('#rel-btn-cm').addEventListener('click', () => {
    openModal(
      'Registrar Capacitación, Espacio de Escucha, Barrera o Verificación (PMI)',
      `<form id="m-cm-form">
        <div class="form-grid">
          <div class="form-group">
            <label>Tipo *</label>
            <select name="activity_type">
              <option value="TRAINING_SESSION">Sesión de Capacitación</option>
              <option value="LISTENING_WORKSHOP">Espacio de Escucha y Co-creación</option>
              <option value="ADOPTION_BARRIER">Barrera de Adopción</option>
              <option value="ADOPTION_VERIFICATION">Verificación de Adopción Real</option>
            </select>
          </div>
          <div class="form-group"><label>Fecha *</label><input type="date" name="activity_date" value="${today}" required /></div>
          <div class="form-group full"><label>Título *</label><input type="text" name="title" required /></div>
          <div class="form-group"><label>Asistentes</label><input type="number" min="0" name="attendees_count" value="6" /></div>
          <div class="form-group"><label>% Adopción verificada</label><input type="number" min="0" max="100" name="adoption_metric_pct" value="95" /></div>
        </div>
        <button type="submit" class="btn btn-primary mt-8">Registrar</button>
      </form>`
    );
    document.getElementById('m-cm-form').addEventListener('submit', async (e) => {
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
        closeModal();
        showToast('Actividad de gestión del cambio registrada', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelectorAll('.btn-res-bar').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/projects/${overview.id}/closure/change-management/${btn.dataset.id}/barrier`, {
          method: 'PUT',
          body: { barrier_status: 'RESOLVED' },
        });
        showToast('Barrera resuelta', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}
