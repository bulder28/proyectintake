import { apiFetch } from '../api.js';
import { INTAKE_STATUS_LABELS, closeModal, escapeHtml, navigate, openModal, showToast, state } from '../app.js';

export async function renderIntakeView(root) {
  const intakes = await apiFetch('/api/intakes');
  const canCreate = ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);

  root.innerHTML = `
    <div class="banner banner-info">
      <strong>Puerta de Entrada Única (Módulo 1):</strong> Sustituye correos y chats informales.
      Ninguna solicitud pasa a revisión sin <strong>investigación preliminar con comentarios del equipo</strong>, caso de negocio, usuarios finales UAT y fecha límite si se marca urgente.
    </div>

    <div class="grid grid-2 mb-12">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Nuevo Formulario de Admisión (Intake)</h2>
            <p class="card-sub">Etapa de descubrimiento y caso de negocio preliminar</p>
          </div>
          ${!canCreate ? '<span class="badge badge-amber">Cambie al rol Departamento o PMO para crear</span>' : ''}
        </div>
        <form id="intake-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Departamento solicitante *</label>
              <select name="department_id" required>
                ${(state.currentUser?.role === 'DEPARTMENT_REQUESTER' && state.currentUser?.department_id
                  ? state.departments.filter((d) => d.id === state.currentUser.department_id)
                  : state.departments
                )
                  .map(
                    (d) =>
                      `<option value="${d.id}" ${d.id === state.currentUser?.department_id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Departamentos afectados</label>
              <input type="number" name="affected_departments_count" min="1" value="1" />
            </div>
            <div class="form-group full">
              <label>Título de la iniciativa *</label>
              <input type="text" name="title" placeholder="Ej. Automatización de solicitudes de vacaciones" required />
            </div>
            <div class="form-group full">
              <label>Descripción concreta del problema operativo *</label>
              <textarea name="problem_description" placeholder="Describa el cuello de botella actual, volumen y frecuencia..." required></textarea>
            </div>
            <div class="form-group">
              <label>Caso de negocio · Ahorro de tiempo *</label>
              <input type="text" name="business_case_time_saved" placeholder="Ej. 15 horas/semana" required />
            </div>
            <div class="form-group">
              <label>Caso de negocio · Valor añadido</label>
              <input type="text" name="business_case_value_added" placeholder="Ej. Datos en tiempo real" />
            </div>
            <div class="form-group full">
              <label>Caso de negocio · Mitigación de riesgos</label>
              <input type="text" name="business_case_risk_mitigation" placeholder="Ej. Evita errores de transcripción o incumplimientos" />
            </div>
            <div class="form-group full">
              <label>Usuarios finales previstos para operación y pruebas UAT (separados por coma) *</label>
              <input type="text" name="expected_end_users" placeholder="Ej. Ana López, Pedro Sanz, María Gil" required />
            </div>
            <div class="form-group">
              <label class="check-row"><input type="checkbox" name="is_urgent" id="chk-urgent" /> ¿Solicitud urgente?</label>
              <label class="check-row"><input type="checkbox" name="requires_external_budget" /> Requiere gasto externo / infraestructura</label>
            </div>
            <div class="form-group" id="deadline-group">
              <label>Fecha límite requerida (obligatoria si urgente)</label>
              <input type="date" name="required_deadline" id="inp-deadline" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary mt-12" ${!canCreate ? 'disabled' : ''}>Guardar Borrador de Solicitud</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Bandeja de Solicitudes y Enrutamiento</h2>
            <p class="card-sub">Máquina de estados: Borrador → 1ª Rev (PMO) → 2ª Rev (Dev) → Ejecutiva → Cartera</p>
          </div>
        </div>
        <div id="intake-list" style="display:flex;flex-direction:column;gap:12px;">
          ${
            intakes.length
              ? intakes.map((item) => renderIntakeCard(item)).join('')
              : '<div class="muted">No existen solicitudes registradas.</div>'
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('#intake-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const endUsers = String(fd.get('expected_end_users') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const isUrgent = fd.get('is_urgent') === 'on';
    const deadline = fd.get('required_deadline') || null;
    const deptCount = Number(fd.get('affected_departments_count') || 1);
    try {
      await apiFetch('/api/intakes', {
        method: 'POST',
        body: {
          department_id: Number(fd.get('department_id')),
          title: fd.get('title'),
          problem_description: fd.get('problem_description'),
          business_case_time_saved: fd.get('business_case_time_saved'),
          business_case_value_added: fd.get('business_case_value_added'),
          business_case_risk_mitigation: fd.get('business_case_risk_mitigation'),
          expected_end_users: endUsers,
          is_urgent: isUrgent,
          required_deadline: deadline,
          affected_departments_count: deptCount,
          cross_department_impact: deptCount > 1,
          requires_external_budget: fd.get('requires_external_budget') === 'on',
        },
      });
      showToast('Borrador creado. Añada comentarios de investigación preliminar antes de enviarlo.', 'success');
      renderIntakeView(root);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  bindIntakeActions(root, intakes);
}

function renderIntakeCard(i) {
  const [label, cls] = INTAKE_STATUS_LABELS[i.status] || [i.status, 'badge-gray'];
  const role = state.currentUser?.role;
  return `
    <div style="border:1px solid var(--border);border-radius:10px;padding:14px;background:var(--surface-alt);">
      <div class="flex-between">
        <div>
          <strong>#${i.id} · ${escapeHtml(i.title)}</strong>
          <div class="muted">${escapeHtml(i.department_name)} · Iniciador: ${escapeHtml(i.initiator_name)}</div>
        </div>
        <div class="flex">
          ${i.is_urgent ? `<span class="badge badge-red">🔥 Urgente (${escapeHtml(i.required_deadline || 'Sin fecha')})</span>` : ''}
          ${i.flow_track ? `<span class="badge ${i.flow_track === 'FAST_TRACK' ? 'badge-green' : 'badge-purple'}">${i.flow_track === 'FAST_TRACK' ? '⚡ Carril Ligero' : '🏛️ Flujo Completo'}</span>` : ''}
          <span class="badge ${cls}">${label}</span>
        </div>
      </div>

      <p style="margin:8px 0;font-size:12.5px;">${escapeHtml(i.problem_description)}</p>
      <div class="muted">
        <strong>Inv. preliminar:</strong> ${i.preliminary_comments.length} comentario(s) ·
        <strong>Usuarios UAT:</strong> ${escapeHtml(i.expected_end_users.join(', ') || 'Ninguno')}
        ${i.estimated_hours ? ` · <strong>Estimación:</strong> ${i.estimated_hours}h` : ''}
      </div>

      ${i.first_review_notes ? `<div class="muted mt-12"><strong>1ª Rev (PMO):</strong> ${escapeHtml(i.first_review_notes)}</div>` : ''}
      ${i.second_review_notes ? `<div class="muted"><strong>2ª Rev (Técnica):</strong> ${escapeHtml(i.second_review_notes)}</div>` : ''}
      ${i.executive_decision_notes ? `<div class="muted"><strong>Ejecutiva:</strong> ${escapeHtml(i.executive_decision_notes)}</div>` : ''}

      ${
        !i.submission_ready && ['DRAFT_PRELIMINARY', 'RETURNED_FOR_CORRECTION'].includes(i.status)
          ? `<div style="margin-top:8px;font-size:12px;color:var(--warning);">
              🔒 Falta para enviar: ${escapeHtml(i.submission_errors.join(' | '))}
            </div>`
          : ''
      }

      <div class="flex mt-12">
        ${
          ['DRAFT_PRELIMINARY', 'RETURNED_FOR_CORRECTION'].includes(i.status)
            ? `
              <button class="btn btn-ghost btn-sm btn-add-prelim" data-id="${i.id}">+ Comentario Inv. Preliminar</button>
              <button class="btn btn-primary btn-sm btn-submit-intake" data-id="${i.id}">Enviar a 1ª Revisión</button>
            `
            : ''
        }
        ${
          i.status === 'FIRST_REVIEW' && role === 'PMO_EXECUTIVE'
            ? `<button class="btn btn-warning btn-sm btn-first-review" data-id="${i.id}">Ejecutar 1ª Revisión (PMO)</button>`
            : ''
        }
        ${
          i.status === 'SECOND_REVIEW' && role === 'INTERNAL_DEVELOPER'
            ? `<button class="btn btn-primary btn-sm btn-second-review" data-id="${i.id}">Ejecutar 2ª Revisión (Técnica y Capacidad)</button>`
            : ''
        }
        ${
          i.status === 'EXECUTIVE_APPROVAL' && role === 'PMO_EXECUTIVE'
            ? `<button class="btn btn-success btn-sm btn-exec-review" data-id="${i.id}">Emitir Aprobación Ejecutiva</button>`
            : ''
        }
        ${
          i.project_id
            ? `<button class="btn btn-success btn-sm btn-open-created-proj" data-pid="${i.project_id}">Abrir ${escapeHtml(i.project_code)} →</button>`
            : ''
        }
      </div>
    </div>
  `;
}

function bindIntakeActions(root, intakes) {
  root.querySelectorAll('.btn-add-prelim').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      openModal(
        'Registrar Investigación Preliminar (Comentarios del Equipo)',
        `
        <form id="modal-prelim-form">
          <div class="form-group"><label>Nombre del miembro implicado *</label><input type="text" name="author_name" required /></div>
          <div class="form-group"><label>Cargo / Rol *</label><input type="text" name="author_role" required /></div>
          <div class="form-group"><label>Comentario / Hallazgo de investigación preliminar *</label><textarea name="comment_text" required></textarea></div>
          <button class="btn btn-primary" type="submit">Guardar Comentario</button>
        </form>`
      );
      document.getElementById('modal-prelim-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/intakes/${id}/preliminary-comments`, {
            method: 'POST',
            body: Object.fromEntries(fd.entries()),
          });
          closeModal();
          showToast('Investigación preliminar registrada', 'success');
          renderIntakeView(root);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-submit-intake').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/api/intakes/${btn.dataset.id}/submit`, { method: 'POST' });
        showToast('Solicitud enviada a Primera Revisión (PMO)', 'success');
        renderIntakeView(root);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  root.querySelectorAll('.btn-first-review').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      openModal(
        'Primera Revisión — Viabilidad Estratégica (PMO)',
        `
        <form id="modal-first-form">
          <div class="form-group">
            <label>Decisión *</label>
            <select name="decision">
              <option value="APPROVE_TO_SECOND_REVIEW">Aprobar y pasar a 2ª Revisión Técnica</option>
              <option value="RETURN_FOR_CORRECTION">Devolver al departamento para corrección</option>
              <option value="REJECT">Rechazar iniciativa</option>
            </select>
          </div>
          <div class="form-group"><label>Justificación / Notas *</label><textarea name="notes" required></textarea></div>
          <button class="btn btn-primary" type="submit">Registrar Primera Revisión</button>
        </form>`
      );
      document.getElementById('modal-first-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          await apiFetch(`/api/intakes/${id}/first-review`, {
            method: 'POST',
            body: Object.fromEntries(fd.entries()),
          });
          closeModal();
          showToast('Primera revisión completada', 'success');
          renderIntakeView(root);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-second-review').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      const item = intakes.find((x) => x.id === id);
      openModal(
        'Segunda Revisión — Viabilidad Técnica, Capacidad y Clasificación de Carril',
        `
        <form id="modal-second-form">
          <div class="form-grid">
            <div class="form-group">
              <label>Decisión *</label>
              <select name="decision">
                <option value="APPROVE">Validar y Enrutar Automáticamente</option>
                <option value="RETURN_FOR_CORRECTION">Devolver para corrección</option>
                <option value="REJECT">Rechazar (inviable / sin capacidad)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Horas estimadas de desarrollo *</label>
              <input type="number" step="0.5" min="1" name="estimated_hours" value="${item?.estimated_hours || 30}" required />
            </div>
            <div class="form-group">
              <label>Departamentos afectados</label>
              <input type="number" min="1" name="affected_departments_count" value="${item?.affected_departments_count || 1}" />
            </div>
            <div class="form-group">
              <label class="check-row"><input type="checkbox" name="cross_department_impact" ${item?.cross_department_impact ? 'checked' : ''} /> Impacto transversal</label>
              <label class="check-row"><input type="checkbox" name="requires_external_budget" ${item?.requires_external_budget ? 'checked' : ''} /> Requiere presupuesto externo</label>
            </div>
            <div class="form-group full">
              <label class="check-row"><input type="checkbox" name="technical_feasibility_ok" checked /> Confirmo viabilidad técnica</label>
              <label class="check-row"><input type="checkbox" name="capacity_validated" checked /> Confirmo capacidad real en agenda del desarrollador</label>
            </div>
            <div class="form-group full"><label>Notas técnicas *</label><textarea name="notes" required>Evaluación técnica y de horas completada.</textarea></div>
          </div>
          <button class="btn btn-primary" type="submit">Completar 2ª Revisión</button>
        </form>`
      );
      document.getElementById('modal-second-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const res = await apiFetch(`/api/intakes/${id}/second-review`, {
            method: 'POST',
            body: {
              decision: fd.get('decision'),
              estimated_hours: Number(fd.get('estimated_hours')),
              affected_departments_count: Number(fd.get('affected_departments_count')),
              cross_department_impact: fd.get('cross_department_impact') === 'on',
              requires_external_budget: fd.get('requires_external_budget') === 'on',
              technical_feasibility_ok: fd.get('technical_feasibility_ok') === 'on',
              capacity_validated: fd.get('capacity_validated') === 'on',
              notes: fd.get('notes'),
            },
          });
          closeModal();
          showToast(
            res.project_code
              ? `Carril Ligero aprobado: creado proyecto ${res.project_code}`
              : `Solicitud clasificada (${res.flow_track || res.status}) y actualizada`,
            'success'
          );
          renderIntakeView(root);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-exec-review').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.id);
      openModal(
        'Aprobación Ejecutiva — Flujo Completo',
        `
        <form id="modal-exec-form">
          <div class="form-group">
            <label>Resolución *</label>
            <select name="decision">
              <option value="APPROVE">Aprobar en Cartera Oficial (Generar Código de Proyecto)</option>
              <option value="RETURN_FOR_CORRECTION">Devolver para corrección</option>
              <option value="REJECT">Rechazar</option>
            </select>
          </div>
          <div class="form-group"><label>Prioridad en cartera (opcional, 1 = más alta)</label><input type="number" min="1" name="portfolio_priority_rank" /></div>
          <div class="form-group"><label>Acta de decisión *</label><textarea name="notes" required>Aprobado por Comité Ejecutivo.</textarea></div>
          <button class="btn btn-success" type="submit">Emitir Decisión Ejecutiva</button>
        </form>`
      );
      document.getElementById('modal-exec-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const rank = fd.get('portfolio_priority_rank');
        try {
          const res = await apiFetch(`/api/intakes/${id}/executive-approval`, {
            method: 'POST',
            body: {
              decision: fd.get('decision'),
              portfolio_priority_rank: rank ? Number(rank) : null,
              notes: fd.get('notes'),
            },
          });
          closeModal();
          showToast(
            res.project_code ? `Aprobado en cartera con código ${res.project_code}` : `Decisión registrada (${res.status})`,
            'success'
          );
          renderIntakeView(root);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  });

  root.querySelectorAll('.btn-open-created-proj').forEach((btn) => {
    btn.addEventListener('click', () => navigate('m2', { projectId: Number(btn.dataset.pid) }));
  });
}
