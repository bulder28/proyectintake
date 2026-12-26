// Mejora 3 · Constructor de Formularios Dinámicos y Portal de Autoservicio por Departamento (Jira Work Management Forms + JSM)

import { apiFetch } from '../api.js';
import { escapeHtml, navigate, showToast, state } from '../app.js';

let builderFields = [
  { key: 'ubicacion', label: 'Nave / Ubicación', type: 'select', required: true, options: ['Nave 1', 'Nave 2', 'Almacén', 'Oficinas'] },
  { key: 'equipo', label: 'Equipo o Referencia', type: 'text', required: true, options: [] },
  { key: 'detalle', label: 'Descripción de la incidencia o petición', type: 'textarea', required: true, options: [] },
];
let selectedFormId = null;

export async function renderFormsBuilderView(root, actionsEl) {
  const forms = await apiFetch('/api/forms');
  if (!selectedFormId && forms.length) selectedFormId = forms[0].id;
  if (selectedFormId && !forms.some((f) => f.id === selectedFormId)) selectedFormId = forms[0]?.id || null;
  const activeForm = forms.find((f) => f.id === selectedFormId) || null;
  const submissions = activeForm ? await apiFetch(`/api/forms/${activeForm.id}/submissions`).catch(() => []) : [];

  const availDepts =
    state.currentUser?.role === 'DEPARTMENT_REQUESTER' && state.currentUser?.department_id
      ? state.departments.filter((d) => d.id === state.currentUser.department_id)
      : state.departments;

  if (actionsEl) {
    actionsEl.innerHTML = `<span class="badge badge-blue">${forms.length} formulario(s) activo(s)</span>`;
  }

  root.innerHTML = `
    <div class="banner banner-info mb-12">
      <strong>Portal de Autoservicio y Constructor de Formularios:</strong> Cada departamento crea sus propios formularios con campos a medida (máquina, nave, plano CAD, urgencia). Al enviarlos, la petición entra <strong>automáticamente como tarjeta con SLA en el Tablero Kanban</strong> del departamento.
    </div>

    <div class="grid grid-2 mb-16">
      <!-- IZQUIERDA: PORTAL DE AUTOSERVICIO (ENVIAR PETICIÓN) -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">📋 Portal de Autoservicio (Enviar Petición)</h2>
            <p class="card-sub">Selecciona un formulario de tu departamento y envía el parte en segundos</p>
          </div>
        </div>

        <div class="flex mb-12" style="flex-wrap:wrap;gap:6px;">
          ${
            forms.length
              ? forms
                  .map(
                    (f) => `<button type="button" class="filter-pill btn-pick-form ${f.id === activeForm?.id ? 'active' : ''}" data-fid="${f.id}">
                      ${escapeHtml(f.name)} <span class="muted">(${f.submissions_count})</span>
                    </button>`
                  )
                  .join('')
              : '<div class="muted">Aún no hay formularios creados para este departamento. Crea el primero a la derecha →</div>'
          }
        </div>

        ${
          activeForm
            ? `<div style="border:1px solid var(--border);padding:14px;background:var(--bg-subtle);">
                 <div class="flex-between mb-8">
                   <div>
                     <strong style="font-size:14px;">${escapeHtml(activeForm.name)}</strong>
                     <div class="muted" style="font-size:12px;">${escapeHtml(activeForm.description || '')}</div>
                   </div>
                   <div class="flex" style="gap:4px;">
                     <span class="badge badge-blue">${escapeHtml(activeForm.project_code || activeForm.department_name)}</span>
                     <span class="badge badge-amber">⏱ SLA ${activeForm.sla_hours}h</span>
                     <button type="button" class="btn btn-outline btn-sm" id="btn-del-form" data-fid="${activeForm.id}" title="Eliminar formulario">🗑️</button>
                   </div>
                 </div>

                 <form id="portal-submit-form">
                   <div class="form-grid">
                     <div class="form-group full">
                       <label>Asunto / Título breve del parte *</label>
                       <input type="text" name="__title__" required placeholder="Ej. Alarma alta presión en enfriadora STULZ #4" />
                     </div>
                     ${activeForm.fields
                       .map((f) => {
                         const req = f.required && f.type !== 'checkbox' ? 'required' : '';
                         const fullCls = f.type === 'textarea' || f.type === 'checkbox' ? 'full' : '';
                         if (f.type === 'select') {
                           return `<div class="form-group ${fullCls}"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label>
                             <select name="${escapeHtml(f.key)}" ${req}>
                               ${(f.options || []).map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}
                             </select></div>`;
                         }
                         if (f.type === 'textarea') {
                           return `<div class="form-group full"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label><textarea name="${escapeHtml(f.key)}" rows="2" ${req}></textarea></div>`;
                         }
                         if (f.type === 'checkbox') {
                           return `<div class="form-group full"><label class="check-row"><input type="checkbox" name="${escapeHtml(f.key)}" /> ${escapeHtml(f.label)}</label></div>`;
                         }
                         return `<div class="form-group ${fullCls}"><label>${escapeHtml(f.label)}${f.required ? ' *' : ''}</label><input type="${escapeHtml(f.type || 'text')}" name="${escapeHtml(f.key)}" ${req} /></div>`;
                       })
                       .join('')}
                     <div class="form-group full">
                       <label class="check-row"><input type="checkbox" name="__urgent__" /> 🔥 Marcar como URGENTE (prioridad CRÍTICA · SLA 8h)</label>
                     </div>
                   </div>
                   <button type="submit" class="btn btn-primary mt-8">Enviar al Tablero del Departamento →</button>
                 </form>
               </div>

               <div class="mt-16">
                 <strong style="font-size:12.5px;">Últimos envíos registrados (${submissions.length})</strong>
                 <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;">
                   ${
                     submissions.length
                       ? submissions
                           .slice(0, 5)
                           .map(
                             (s) => `<div style="border:1px solid var(--border);padding:8px 10px;font-size:12px;">
                               <div class="flex-between"><strong>${escapeHtml(s.submitted_by_name)}</strong><span class="muted">${new Date(s.created_at).toLocaleString()}</span></div>
                               <div class="muted">${Object.entries(s.answers || {})
                                 .map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${escapeHtml(String(v))}`)
                                 .join(' · ')}</div>
                             </div>`
                           )
                           .join('')
                       : '<div class="muted" style="font-size:12px;">Todavía no se han enviado respuestas en este formulario.</div>'
                   }
                 </div>
               </div>`
            : ''
        }
      </div>

      <!-- DERECHA: CONSTRUCTOR VISUAL DE FORMULARIOS A MEDIDA -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">🛠️ Constructor de Nuevo Formulario</h2>
            <p class="card-sub">Define campos personalizados, proyecto destino, componente y SLA</p>
          </div>
        </div>
        <form id="form-builder-create">
          <div class="form-grid">
            <div class="form-group">
              <label>Departamento *</label>
              <select name="department_id" required>
                ${availDepts.map((d) => `<option value="${d.id}">${escapeHtml(d.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label>Proyecto destino (Tablero Kanban)</label>
              <select name="project_id">
                <option value="">Auto (1er proyecto del depto.)</option>
                ${state.projects.map((p) => `<option value="${p.id}">${escapeHtml(p.project_code)} · ${escapeHtml(p.title.slice(0, 28))}</option>`).join('')}
              </select>
            </div>
            <div class="form-group full">
              <label>Nombre del Formulario *</label>
              <input type="text" name="name" required placeholder="Ej. Parte de Avería en Enfriadora / Solicitud PRL" />
            </div>
            <div class="form-group full">
              <label>Instrucciones breves para el solicitante</label>
              <input type="text" name="description" placeholder="Ej. Rellena este parte para abrir orden inmediata al equipo de turno" />
            </div>
            <div class="form-group">
              <label>Componente Kanban asignado</label>
              <input type="text" name="default_component" placeholder="Ej. Climatización / PLC" />
            </div>
            <div class="form-group">
              <label>Prioridad por defecto / SLA (h)</label>
              <div class="flex" style="gap:6px;">
                <select name="default_priority">
                  <option value="CRITICAL">CRÍTICA</option>
                  <option value="HIGH" selected>ALTA</option>
                  <option value="MEDIUM">MEDIA</option>
                  <option value="LOW">BAJA</option>
                </select>
                <input type="number" name="sla_hours" min="1" value="24" style="width:76px;" title="Horas SLA" />
              </div>
            </div>
          </div>

          <div class="mt-12" style="border-top:1px solid var(--border);padding-top:10px;">
            <div class="flex-between mb-8">
              <strong style="font-size:12.5px;">Campos personalizados del formulario (${builderFields.length})</strong>
              <button type="button" class="btn btn-outline btn-sm" id="btn-add-builder-field">+ Añadir campo</button>
            </div>
            <div id="builder-fields-list" style="display:flex;flex-direction:column;gap:8px;">
              ${builderFields
                .map(
                  (f, idx) => `
                <div style="border:1px solid var(--border);padding:8px;background:var(--bg-subtle);display:grid;grid-template-columns:1.3fr 1fr auto;gap:6px;align-items:center;">
                  <input type="text" class="bf-label" data-idx="${idx}" value="${escapeHtml(f.label)}" placeholder="Etiqueta del campo" />
                  <select class="bf-type" data-idx="${idx}">
                    ${['text', 'textarea', 'select', 'number', 'checkbox', 'date']
                      .map((tp) => `<option value="${tp}" ${f.type === tp ? 'selected' : ''}>${tp}</option>`)
                      .join('')}
                  </select>
                  <button type="button" class="btn btn-outline btn-sm bf-del" data-idx="${idx}">✕</button>
                  ${
                    f.type === 'select'
                      ? `<input type="text" class="bf-opts" data-idx="${idx}" style="grid-column:1 / -1;" value="${escapeHtml((f.options || []).join(', '))}" placeholder="Opciones separadas por coma (ej. Nave 1, Nave 2, Nave 3)" />`
                      : ''
                  }
                </div>`
                )
                .join('')}
            </div>
          </div>
          <button type="submit" class="btn btn-primary mt-12">Publicar Formulario en el Portal</button>
        </form>
      </div>
    </div>
  `;

  root.querySelectorAll('.btn-pick-form').forEach((b) => {
    b.addEventListener('click', () => {
      selectedFormId = Number(b.dataset.fid);
      renderFormsBuilderView(root, actionsEl);
    });
  });

  root.querySelector('#btn-del-form')?.addEventListener('click', async (e) => {
    const fid = Number(e.target.dataset.fid);
    if (!confirm('¿Eliminar este formulario del portal?')) return;
    try {
      await apiFetch(`/api/forms/${fid}`, { method: 'DELETE' });
      selectedFormId = null;
      showToast('Formulario eliminado', 'success');
      renderFormsBuilderView(root, actionsEl);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#portal-submit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeForm) return;
    const fd = new FormData(e.target);
    const answers = {};
    activeForm.fields.forEach((f) => {
      if (f.type === 'checkbox') answers[f.key] = fd.get(f.key) === 'on';
      else answers[f.key] = String(fd.get(f.key) || '');
    });
    try {
      const res = await apiFetch(`/api/forms/${activeForm.id}/submit`, {
        method: 'POST',
        body: {
          title: String(fd.get('__title__') || '').trim(),
          answers,
          is_urgent: fd.get('__urgent__') === 'on',
        },
      });
      showToast(`✓ Petición registrada automáticamente como ${res.created_ref}`, 'success');
      if (res.project_id) {
        navigate('board', { projectId: res.project_id });
      } else {
        renderFormsBuilderView(root, actionsEl);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Eventos del constructor de campos
  root.querySelectorAll('.bf-label').forEach((inp) => {
    inp.addEventListener('input', () => {
      const i = Number(inp.dataset.idx);
      builderFields[i].label = inp.value;
      builderFields[i].key = inp.value
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || `campo_${i + 1}`;
    });
  });
  root.querySelectorAll('.bf-type').forEach((sel) => {
    sel.addEventListener('change', () => {
      const i = Number(sel.dataset.idx);
      builderFields[i].type = sel.value;
      if (sel.value === 'select' && !builderFields[i].options?.length) {
        builderFields[i].options = ['Opción 1', 'Opción 2'];
      }
      renderFormsBuilderView(root, actionsEl);
    });
  });
  root.querySelectorAll('.bf-opts').forEach((inp) => {
    inp.addEventListener('input', () => {
      const i = Number(inp.dataset.idx);
      builderFields[i].options = inp.value
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
    });
  });
  root.querySelectorAll('.bf-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (builderFields.length <= 1) return showToast('El formulario necesita al menos 1 campo', 'error');
      builderFields.splice(Number(btn.dataset.idx), 1);
      renderFormsBuilderView(root, actionsEl);
    });
  });
  root.querySelector('#btn-add-builder-field')?.addEventListener('click', () => {
    builderFields.push({ key: `campo_${builderFields.length + 1}`, label: `Campo ${builderFields.length + 1}`, type: 'text', required: true, options: [] });
    renderFormsBuilderView(root, actionsEl);
  });

  root.querySelector('#form-builder-create')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const res = await apiFetch('/api/forms', {
        method: 'POST',
        body: {
          department_id: Number(fd.get('department_id')),
          project_id: fd.get('project_id') ? Number(fd.get('project_id')) : null,
          name: String(fd.get('name') || '').trim(),
          description: String(fd.get('description') || '').trim(),
          default_component: String(fd.get('default_component') || '').trim(),
          default_priority: String(fd.get('default_priority') || 'HIGH'),
          sla_hours: Number(fd.get('sla_hours') || 24),
          fields: builderFields,
        },
      });
      selectedFormId = res.id;
      showToast(`Formulario "${res.name}" publicado en el Portal`, 'success');
      renderFormsBuilderView(root, actionsEl);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
