// Mejora 5 · Base de Conocimiento / Wiki Interna por Espacio (mini-Confluence vinculada a tareas)

import { apiFetch } from '../api.js';
import { closeModal, escapeHtml, openModal, showToast, state } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

const WIKI_CATS = [
  ['ALL', 'Todas'],
  ['PROCEDIMIENTO', 'Procedimiento'],
  ['MANUAL_EQUIPO', 'Manual Equipo'],
  ['ARQUITECTURA', 'Arquitectura / CAD'],
  ['PRL_SEGURIDAD', 'PRL / Seguridad'],
  ['ACTA_REUNION', 'Acta Reunión'],
  ['FAQ', 'FAQ'],
];

let wikiQuery = '';
let wikiCat = 'ALL';
let selectedArticleId = null;

function formatWikiBody(text) {
  return escapeHtml(text || '')
    .replace(/^## (.+)$/gm, '<h4 style="margin:12px 0 4px;color:#E30613;font-size:13.5px;">$1</h4>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code class="mono">$1</code>')
    .replace(/^- (.+)$/gm, '<div style="padding-left:10px;">• $1</div>')
    .replace(/\n/g, '<br/>');
}

export async function renderWikiView(root, overview, actionsEl) {
  const params = new URLSearchParams();
  if (overview?.id) params.set('project_id', String(overview.id));
  if (wikiCat !== 'ALL') params.set('category', wikiCat);
  if (wikiQuery.trim()) params.set('q', wikiQuery.trim());

  const [articles, exec] = await Promise.all([
    apiFetch(`/api/wiki?${params.toString()}`),
    overview?.id ? apiFetch(`/api/projects/${overview.id}/execution`).catch(() => ({ tasks: [] })) : Promise.resolve({ tasks: [] }),
  ]);

  if (!selectedArticleId && articles.length) selectedArticleId = articles[0].id;
  if (selectedArticleId && !articles.some((a) => a.id === selectedArticleId)) selectedArticleId = articles[0]?.id || null;
  const activeArt = articles.find((a) => a.id === selectedArticleId) || null;

  const openEditorModal = (existing = null) => {
    const linkedSet = new Set(existing?.linked_task_ids || []);
    openModal(
      existing ? `Editar Documento · ${existing.title}` : 'Nuevo Documento / Procedimiento Wiki',
      `
      <form id="wiki-edit-form">
        <div class="form-grid">
          <div class="form-group full">
            <label>Título del documento *</label>
            <input type="text" name="title" required value="${escapeHtml(existing?.title || '')}" placeholder="Ej. Protocolo de puesta en marcha enfriadora STULZ" />
          </div>
          <div class="form-group">
            <label>Categoría *</label>
            <select name="category">
              ${WIKI_CATS.filter(([k]) => k !== 'ALL')
                .map(([k, lbl]) => `<option value="${k}" ${(existing?.category || 'PROCEDIMIENTO') === k ? 'selected' : ''}>${lbl}</option>`)
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label>Etiquetas (separadas por coma)</label>
            <input type="text" name="tags" value="${escapeHtml((existing?.tags || []).join(', '))}" placeholder="Ej. GMAO, LOTO, ISO" />
          </div>
          <div class="form-group full">
            <label>Contenido (admite ## Títulos, **negrita**, - listas) *</label>
            <textarea name="content_md" rows="8" required>${escapeHtml(existing?.content_md || '## Objetivo\n\n## Pasos operativos\n- Paso 1\n- Paso 2')}</textarea>
          </div>
          ${
            exec.tasks?.length
              ? `<div class="form-group full">
                   <label>Vincular a tareas del proyecto activo (${escapeHtml(overview?.project_code || '')})</label>
                   <div style="display:flex;flex-wrap:wrap;gap:6px;max-height:90px;overflow-y:auto;padding:6px;border:1px solid var(--border);">
                     ${exec.tasks
                       .map(
                         (t) => `<label style="font-size:11.5px;display:inline-flex;align-items:center;gap:4px;border:1px solid var(--border);padding:3px 6px;">
                           <input type="checkbox" name="linked_tids" value="${t.id}" ${linkedSet.has(t.id) ? 'checked' : ''} />
                           ${escapeHtml(overview.project_code)}-T${t.id} · ${escapeHtml(t.title.slice(0, 26))}
                         </label>`
                       )
                       .join('')}
                   </div>
                 </div>`
              : ''
          }
        </div>
        <button type="submit" class="btn btn-primary mt-12">${existing ? 'Guardar Cambios' : 'Publicar Documento'}</button>
      </form>`
    );

    document.getElementById('wiki-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const linked = [...e.target.querySelectorAll('input[name="linked_tids"]:checked')].map((x) => Number(x.value));
      const payload = {
        project_id: existing ? existing.project_id : overview?.id || null,
        title: String(fd.get('title') || '').trim(),
        category: String(fd.get('category') || 'PROCEDIMIENTO'),
        tags: String(fd.get('tags') || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        content_md: String(fd.get('content_md') || ''),
        linked_task_ids: linked,
      };
      try {
        const res = await apiFetch(existing ? `/api/wiki/${existing.id}` : '/api/wiki', {
          method: existing ? 'PUT' : 'POST',
          body: payload,
        });
        selectedArticleId = res.id;
        closeModal();
        showToast(existing ? 'Documento actualizado' : 'Documento publicado en la Wiki', 'success');
        renderWikiView(root, overview, actionsEl);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  };

  if (actionsEl) {
    actionsEl.innerHTML = `<button class="btn btn-primary btn-sm" id="btn-wiki-new">+ Nuevo Documento / Procedimiento</button>`;
    actionsEl.querySelector('#btn-wiki-new').addEventListener('click', () => openEditorModal(null));
  }

  root.innerHTML = `
    <div class="jira-toolbar">
      <div class="toolbar-left" style="flex-wrap:wrap;">
        <input type="text" id="wiki-search" class="filter-search" placeholder="Buscar procedimientos, manuales o etiquetas..." value="${escapeHtml(wikiQuery)}" />
        ${WIKI_CATS.map(([k, lbl]) => `<button class="filter-pill ${wikiCat === k ? 'active' : ''}" data-wc="${k}">${lbl}</button>`).join('')}
      </div>
      <div class="toolbar-right"><span class="muted"><strong>${articles.length}</strong> documento(s) accesible(s)</span></div>
    </div>

    <div class="grid" style="grid-template-columns:320px 1fr;gap:14px;align-items:start;">
      <div class="card" style="padding:10px;">
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${
            articles.length
              ? articles
                  .map(
                    (a) => `
                  <button type="button" class="wiki-list-item ${a.id === activeArt?.id ? 'active' : ''}" data-aid="${a.id}">
                    <div class="flex-between" style="gap:6px;">
                      <span class="badge ${a.project_code === 'GLOBAL' ? 'badge-blue' : 'badge-gray'}" style="font-size:10px;">${escapeHtml(a.project_code)}</span>
                      <span class="muted" style="font-size:10.5px;">${escapeHtml(a.category)}</span>
                    </div>
                    <strong style="display:block;margin-top:4px;font-size:12.5px;text-align:left;">${escapeHtml(a.title)}</strong>
                    <div class="muted" style="font-size:11px;text-align:left;margin-top:2px;">${escapeHtml(a.department_name)}</div>
                  </button>`
                  )
                  .join('')
              : '<div class="muted" style="padding:12px;">Sin documentos con los filtros actuales.</div>'
          }
        </div>
      </div>

      <div class="card">
        ${
          activeArt
            ? `<div class="card-header">
                 <div>
                   <div class="flex" style="gap:6px;margin-bottom:4px;">
                     <span class="badge badge-blue">${escapeHtml(activeArt.category)}</span>
                     <span class="badge badge-gray">${escapeHtml(activeArt.department_name)}</span>
                     ${activeArt.tags.map((tg) => `<span class="badge badge-purple">#${escapeHtml(tg)}</span>`).join('')}
                   </div>
                   <h2 class="card-title" style="font-size:18px;">${escapeHtml(activeArt.title)}</h2>
                   <p class="card-sub">Autor: ${escapeHtml(activeArt.author_name)} · Actualizado: ${new Date(activeArt.updated_at).toLocaleString()}</p>
                 </div>
                 <div class="flex" style="gap:6px;">
                   <button class="btn btn-outline btn-sm" id="btn-wiki-edit">✎ Editar</button>
                   <button class="btn btn-outline btn-sm" id="btn-wiki-del">🗑️ Eliminar</button>
                 </div>
               </div>
               <div class="wiki-content-body">${formatWikiBody(activeArt.content_md)}</div>
               ${
                 activeArt.linked_task_ids?.length && activeArt.project_id
                   ? `<div class="mt-16" style="border-top:1px solid var(--border);padding-top:10px;">
                        <strong style="font-size:12px;">Tareas vinculadas en el tablero:</strong>
                        <div class="flex mt-4" style="flex-wrap:wrap;gap:6px;">
                          ${activeArt.linked_task_ids
                            .map((tid) => `<button type="button" class="btn btn-outline btn-sm btn-wiki-open-task" data-pid="${activeArt.project_id}" data-tid="${tid}">🔗 ${escapeHtml(activeArt.project_code)}-T${tid} ↗</button>`)
                            .join('')}
                        </div>
                      </div>`
                   : ''
               }`
            : `<div class="empty-state"><div class="empty-state-icon">📚</div><h3 class="empty-state-title">Selecciona o crea un documento</h3><p class="empty-state-desc">Centraliza procedimientos de planta, manuales de equipos y decisiones técnicas vinculados a tus tareas.</p></div>`
        }
      </div>
    </div>
  `;

  root.querySelector('#wiki-search').addEventListener('input', (e) => {
    wikiQuery = e.target.value;
    renderWikiView(root, overview, actionsEl);
  });
  root.querySelectorAll('[data-wc]').forEach((b) => {
    b.addEventListener('click', () => {
      wikiCat = b.dataset.wc;
      renderWikiView(root, overview, actionsEl);
    });
  });
  root.querySelectorAll('.wiki-list-item').forEach((b) => {
    b.addEventListener('click', () => {
      selectedArticleId = Number(b.dataset.aid);
      renderWikiView(root, overview, actionsEl);
    });
  });
  root.querySelector('#btn-wiki-edit')?.addEventListener('click', () => openEditorModal(activeArt));
  root.querySelector('#btn-wiki-del')?.addEventListener('click', async () => {
    if (!activeArt || !confirm(`¿Eliminar "${activeArt.title}"?`)) return;
    try {
      await apiFetch(`/api/wiki/${activeArt.id}`, { method: 'DELETE' });
      selectedArticleId = null;
      showToast('Documento eliminado', 'success');
      renderWikiView(root, overview, actionsEl);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
  root.querySelectorAll('.btn-wiki-open-task').forEach((b) => {
    b.addEventListener('click', () =>
      openTaskDrawer(Number(b.dataset.pid), Number(b.dataset.tid), () => renderWikiView(root, overview, actionsEl))
    );
  });
}
