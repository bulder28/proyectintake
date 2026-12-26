import { apiFetch } from '../api.js';
import { INTAKE_STATUS_LABELS, closeModal, escapeHtml, navigate, openModal, showToast, state } from '../app.js';
import {
  INTAKE_CATEGORIES,
  PRELIM_COMMENT_PRESETS,
  RISK_MITIGATION_OPTIONS,
  TIME_SAVED_OPTIONS,
  UAT_PROFILE_CHIPS,
  VALUE_ADDED_OPTIONS,
  guessCategoryForDepartment,
} from '../intake_catalog.js';

export async function renderIntakeView(root) {
  const intakes = await apiFetch('/api/intakes');
  const canCreate = ['DEPARTMENT_REQUESTER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role);
  const availDepts =
    state.currentUser?.role === 'DEPARTMENT_REQUESTER' && state.currentUser?.department_id
      ? state.departments.filter((d) => d.id === state.currentUser.department_id)
      : state.departments;
  const defaultDept = availDepts.find((d) => d.id === state.currentUser?.department_id) || availDepts[0];
  const initialCatId = guessCategoryForDepartment(defaultDept?.name || '');

  root.innerHTML = `
    <div class="banner banner-info">
      <strong>Puerta de Entrada Única (Módulo 1):</strong> Sustituye correos y chats informales.
      Elige una <strong>categoría y causa cotidiana</strong> en los desplegables para rellenar automáticamente el caso de uso sin redactar desde cero.
    </div>

    <div class="grid grid-2 mb-12">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Nuevo Formulario de Admisión (Intake)</h2>
            <p class="card-sub">Selector guiado por categorías y causas cotidianas — cero redacción obligatoria</p>
          </div>
          ${!canCreate ? '<span class="badge badge-amber">Cambie al rol Departamento o PMO para crear</span>' : '<span class="badge badge-green">⚡ Relleno rápido en 3 clics</span>'}
        </div>

        <form id="intake-form">
          <div class="form-grid">
            <div class="form-group">
              <label>1. Departamento solicitante *</label>
              <select name="department_id" id="in-dept-sel" required>
                ${availDepts
                  .map(
                    (d) =>
                      `<option value="${d.id}" data-name="${escapeHtml(d.name)}" ${d.id === defaultDept?.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Departamentos afectados</label>
              <input type="number" name="affected_departments_count" id="in-dept-count" min="1" value="1" />
            </div>

            <!-- Bloque guiado Categoría -> Causa Cotidiana -->
            <div class="form-group full intake-guided-box">
              <div class="intake-guided-head">
                <strong>🎯 Selección rápida del caso de uso (sin escribir)</strong>
                <span id="in-autofill-badge" class="badge badge-green hidden">✓ Campos autorrellenados</span>
              </div>
              <div class="form-grid" style="margin-top:8px;">
                <div class="form-group">
                  <label>2. Categoría de necesidad *</label>
                  <select id="in-cat-sel">
                    ${INTAKE_CATEGORIES.map(
                      (c) => `<option value="${c.id}" ${c.id === initialCatId ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                    ).join('')}
                    <option value="custom">✏️ Otro caso personalizado (escribir manualmente)</option>
                  </select>
                </div>
                <div class="form-group">
                  <label>3. Causa cotidiana para pedir la app *</label>
                  <select id="in-cause-sel"></select>
                </div>
              </div>
            </div>

            <div class="form-group full">
              <label>Título de la iniciativa * <span class="muted">(autorrellenado, editable si quieres añadir nave/equipo)</span></label>
              <input type="text" name="title" id="in-title" placeholder="Selecciona una causa arriba o escribe un título..." required />
            </div>

            <div class="form-group full">
              <label>Descripción del problema operativo * <span class="muted">(precargada según la causa elegida)</span></label>
              <textarea name="problem_description" id="in-problem" rows="3" placeholder="Se rellena automáticamente al elegir la causa cotidiana..." required></textarea>
            </div>

            <div class="form-group">
              <label>Caso de negocio · Ahorro de tiempo *</label>
              <select id="in-time-sel" class="mb-4">
                ${TIME_SAVED_OPTIONS.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}
                <option value="__custom__">✏️ Escribir otro ahorro...</option>
              </select>
              <input type="text" name="business_case_time_saved" id="in-time-custom" class="hidden" placeholder="Ej. 15 horas/semana" required />
            </div>

            <div class="form-group">
              <label>Caso de negocio · Valor añadido</label>
              <select id="in-value-sel" class="mb-4">
                ${VALUE_ADDED_OPTIONS.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}
                <option value="__custom__">✏️ Escribir otro valor añadido...</option>
              </select>
              <input type="text" name="business_case_value_added" id="in-value-custom" class="hidden" placeholder="Ej. Datos en tiempo real" />
            </div>

            <div class="form-group full">
              <label>Caso de negocio · Mitigación de riesgos</label>
              <select id="in-risk-sel" class="mb-4">
                ${RISK_MITIGATION_OPTIONS.map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}
                <option value="__custom__">✏️ Escribir otro riesgo mitigado...</option>
              </select>
              <input type="text" name="business_case_risk_mitigation" id="in-risk-custom" class="hidden" placeholder="Ej. Evita errores o paradas" />
            </div>

            <div class="form-group full">
              <label>Usuarios finales previstos para operación y pruebas UAT * <span class="muted">(pulsa los perfiles implicados)</span></label>
              <div id="in-uat-chips" class="intake-chip-group">
                ${UAT_PROFILE_CHIPS.map(
                  (u) => `<button type="button" class="intake-uat-chip" data-user="${escapeHtml(u)}">+ ${escapeHtml(u)}</button>`
                ).join('')}
              </div>
              <input type="text" name="expected_end_users" id="in-uat-input" class="mt-8" placeholder="Perfiles seleccionados (puedes añadir nombres separados por coma si lo deseas)" required />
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

  // --- Lógica del Selector Guiado (Categoría -> Causa -> Autorrelleno sin escribir) ---
  const deptSel = root.querySelector('#in-dept-sel');
  const catSel = root.querySelector('#in-cat-sel');
  const causeSel = root.querySelector('#in-cause-sel');
  const titleInp = root.querySelector('#in-title');
  const probInp = root.querySelector('#in-problem');
  const deptCntInp = root.querySelector('#in-dept-count');
  const autofillBadge = root.querySelector('#in-autofill-badge');

  const timeSel = root.querySelector('#in-time-sel');
  const timeCustom = root.querySelector('#in-time-custom');
  const valSel = root.querySelector('#in-value-sel');
  const valCustom = root.querySelector('#in-value-custom');
  const riskSel = root.querySelector('#in-risk-sel');
  const riskCustom = root.querySelector('#in-risk-custom');

  const uatInput = root.querySelector('#in-uat-input');
  const selectedUatSet = new Set();

  function syncSelectWithInput(sel, inp) {
    if (sel.value === '__custom__') {
      inp.classList.remove('hidden');
      inp.value = '';
      inp.focus();
    } else {
      inp.classList.add('hidden');
      inp.value = sel.value;
    }
  }

  function setSelectValue(sel, inp, value) {
    const hasOpt = [...sel.options].some((o) => o.value === value);
    if (hasOpt) {
      sel.value = value;
      inp.classList.add('hidden');
      inp.value = value;
    } else {
      sel.value = '__custom__';
      inp.classList.remove('hidden');
      inp.value = value || '';
    }
  }

  function syncUatChips() {
    root.querySelectorAll('.intake-uat-chip').forEach((btn) => {
      const active = selectedUatSet.has(btn.dataset.user);
      btn.classList.toggle('active', active);
      btn.textContent = (active ? '✓ ' : '+ ') + btn.dataset.user;
    });
    uatInput.value = [...selectedUatSet].join(', ');
  }

  function applyCause(catId, causeId) {
    if (catId === 'custom' || causeId === 'custom') {
      autofillBadge?.classList.add('hidden');
      titleInp.value = '';
      probInp.value = '';
      titleInp.focus();
      return;
    }
    const cat = INTAKE_CATEGORIES.find((c) => c.id === catId);
    const cause = cat?.causes.find((x) => x.id === causeId) || cat?.causes[0];
    if (!cat || !cause) return;

    titleInp.value = cause.title;
    probInp.value = cause.problem;
    deptCntInp.value = String(cause.affectedDepts || 1);
    setSelectValue(timeSel, timeCustom, cause.timeSaved);
    setSelectValue(valSel, valCustom, cause.valueAdded);
    setSelectValue(riskSel, riskCustom, cause.riskMitigation);

    selectedUatSet.clear();
    (cat.defaultUsers || []).forEach((u) => selectedUatSet.add(u));
    syncUatChips();
    autofillBadge?.classList.remove('hidden');
  }

  function populateCauses(catId) {
    if (catId === 'custom') {
      causeSel.innerHTML = `<option value="custom">✏️ Redactar problema y título manualmente</option>`;
      applyCause('custom', 'custom');
      return;
    }
    const cat = INTAKE_CATEGORIES.find((c) => c.id === catId) || INTAKE_CATEGORIES[0];
    causeSel.innerHTML =
      cat.causes.map((c) => `<option value="${c.id}">${escapeHtml(c.label)}</option>`).join('') +
      `<option value="custom">✏️ Otra causa dentro de esta categoría (manual)</option>`;
    applyCause(cat.id, cat.causes[0].id);
  }

  timeSel.addEventListener('change', () => syncSelectWithInput(timeSel, timeCustom));
  valSel.addEventListener('change', () => syncSelectWithInput(valSel, valCustom));
  riskSel.addEventListener('change', () => syncSelectWithInput(riskSel, riskCustom));

  catSel.addEventListener('change', () => populateCauses(catSel.value));
  causeSel.addEventListener('change', () => applyCause(catSel.value, causeSel.value));
  deptSel.addEventListener('change', () => {
    const opt = deptSel.options[deptSel.selectedIndex];
    const suggestedCat = guessCategoryForDepartment(opt?.dataset?.name || opt?.textContent || '');
    catSel.value = suggestedCat;
    populateCauses(suggestedCat);
  });

  root.querySelectorAll('.intake-uat-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const u = btn.dataset.user;
      if (selectedUatSet.has(u)) selectedUatSet.delete(u);
      else selectedUatSet.add(u);
      syncUatChips();
    });
  });

  // Inicializar con la categoría del departamento actual precargada
  populateCauses(initialCatId);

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
    const timeSavedVal = timeSel.value === '__custom__' ? timeCustom.value.trim() : timeSel.value;
    const valueAddedVal = valSel.value === '__custom__' ? valCustom.value.trim() : valSel.value;
    const riskMitVal = riskSel.value === '__custom__' ? riskCustom.value.trim() : riskSel.value;

    try {
      await apiFetch('/api/intakes', {
        method: 'POST',
        body: {
          department_id: Number(fd.get('department_id')),
          title: fd.get('title'),
          problem_description: fd.get('problem_description'),
          business_case_time_saved: timeSavedVal,
          business_case_value_added: valueAddedVal,
          business_case_risk_mitigation: riskMitVal,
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
    <div style="border:1px solid var(--border);padding:14px;background:var(--surface-alt);">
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
          i.status === 'SECOND_REVIEW' && ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(role)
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
      const curName = state.currentUser?.full_name || '';
      openModal(
        'Registrar Investigación Preliminar (Comentarios del Equipo)',
        `
        <form id="modal-prelim-form">
          <div class="form-group"><label>Nombre del miembro implicado *</label><input type="text" name="author_name" value="${escapeHtml(curName)}" required /></div>
          <div class="form-group"><label>Cargo / Rol *</label><input type="text" name="author_role" value="Responsable / Referente de Área" required /></div>
          <div class="form-group">
            <label>Plantilla rápida de comentario (1 clic)</label>
            <select id="prelim-preset-sel">
              ${PRELIM_COMMENT_PRESETS.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p.slice(0, 82))}${p.length > 82 ? '…' : ''}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Comentario / Hallazgo de investigación preliminar *</label><textarea name="comment_text" id="prelim-comment-txt" required>${escapeHtml(PRELIM_COMMENT_PRESETS[0])}</textarea></div>
          <button class="btn btn-primary" type="submit">Guardar Comentario</button>
        </form>`
      );
      const presetSel = document.getElementById('prelim-preset-sel');
      const commentTxt = document.getElementById('prelim-comment-txt');
      presetSel?.addEventListener('change', () => {
        if (commentTxt) commentTxt.value = presetSel.value;
      });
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
        'Aprobación Ejecutiva Final (Flujo Completo)',
        `
        <form id="modal-exec-form">
          <div class="form-group">
            <label>Resolución Ejecutiva *</label>
            <select name="decision">
              <option value="APPROVE">Aprobar en Cartera y generar Código Único de Proyecto</option>
              <option value="REJECT">Rechazar iniciativa</option>
            </select>
          </div>
          <div class="form-group"><label>Prioridad relativa en cartera (1 = Máxima)</label><input type="number" name="priority_rank" min="1" value="1" /></div>
          <div class="form-group"><label>Notas del Comité / Dirección *</label><textarea name="notes" required>Aprobado en comité directivo para inicio formal.</textarea></div>
          <button class="btn btn-success" type="submit">Confirmar Decisión Ejecutiva</button>
        </form>`
      );
      document.getElementById('modal-exec-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          const res = await apiFetch(`/api/intakes/${id}/executive-approval`, {
            method: 'POST',
            body: {
              decision: fd.get('decision'),
              priority_rank: Number(fd.get('priority_rank') || 1),
              notes: fd.get('notes'),
            },
          });
          closeModal();
          showToast(
            res.project_code ? `Proyecto oficial ${res.project_code} creado y habilitado para Módulo 2` : 'Solicitud actualizada',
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
    btn.addEventListener('click', () => navigate('summary', { projectId: Number(btn.dataset.pid) }));
  });
}
