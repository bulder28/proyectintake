// Bloque 2 · Paleta de Comandos Ejecutable estilo Linear (Ctrl+K) · 100% Teclado + Búsqueda en Vivo + Acciones Directas

import { apiFetch, clearAccessToken, setActiveUserId } from './api.js';
import {
  ROLE_LABELS,
  escapeHtml,
  navigate,
  openGlobalCreateModal,
  openTemplatesModal,
  renderCurrentView,
  showToast,
  state,
} from './app.js';
import { openTaskDrawer } from './drawer.js';
import { isGuideModeEnabled, openHelpCenterModal, renderContextualHelpBanner, setGuideModeEnabled, syncGuideToggleButton } from './help_guide.js';
import { isFocusZoomEnabled, setFocusZoomEnabled } from './focus_zoom.js';

let isOpen = false;
let activeIndex = 0;
let flatItems = [];
let searchTimer = null;
let liveResults = { projects: [], tasks: [], requirements: [], intakes: [], change_requests: [] };

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function getStaticCommands() {
  const cmds = [
    // Creación rápida
    {
      group: 'ACCIONES RÁPIDAS',
      icon: '✅',
      title: 'Crear nueva tarea EDT',
      hint: 'Proyecto activo',
      shortcut: 'C T',
      keywords: 'crear nueva tarea edt incidencia ticket',
      run: () => openGlobalCreateModal('task'),
    },
    {
      group: 'ACCIONES RÁPIDAS',
      icon: '📥',
      title: 'Nueva solicitud de proyecto (Módulo 1)',
      hint: 'Project Intake',
      shortcut: 'C I',
      keywords: 'crear solicitud intake peticion nueva app proyecto',
      run: () => openGlobalCreateModal('intake'),
    },
    {
      group: 'ACCIONES RÁPIDAS',
      icon: '🛡️',
      title: 'Registrar Solicitud de Cambio (Escudo CR)',
      hint: 'Control de alcance',
      shortcut: 'C R',
      keywords: 'cambio cr escudo alcance modificar solicitud',
      run: () => openGlobalCreateModal('cr'),
    },
    {
      group: 'ACCIONES RÁPIDAS',
      icon: '🧪',
      title: 'Abrir Simulador What-If en el Gantt',
      hint: '¿Qué pasa si...?',
      keywords: 'simulador what if retraso gantt ruta critica cpm',
      run: async () => {
        await navigate('timeline');
        setTimeout(() => document.getElementById('tl-btn-whatif')?.click(), 180);
      },
    },
    {
      group: 'ACCIONES RÁPIDAS',
      icon: '📦',
      title: 'Crear Proyecto en 1 Clic desde Plantilla Industrial',
      hint: 'Mantenimiento / Ingeniería / TI',
      keywords: 'plantilla template rapido mantenimiento ingenieria proyecto 1 clic',
      run: () => openTemplatesModal(),
    },
    // Navegación instantánea
    { group: 'NAVEGACIÓN', icon: '🏠', title: 'Ir a Inicio (Panel Ejecutivo STULZ)', keywords: 'inicio home dashboard panel', run: () => navigate('dashboard') },
    { group: 'NAVEGACIÓN', icon: '📅', title: 'Ir a Cronograma (Gantt + Ruta Crítica CPM)', keywords: 'gantt cronograma timeline fechas cpm', run: () => navigate('timeline') },
    { group: 'NAVEGACIÓN', icon: '🗓️', title: 'Ir a Calendario Mensual', keywords: 'calendario mes fechas entregas', run: () => navigate('calendar') },
    { group: 'NAVEGACIÓN', icon: '📈', title: 'Ir a Analítica (EVM, Velocidad, CFD y Control Chart)', keywords: 'analitica evm burndown cfd control chart cycle time velocidad cpi spi', run: () => navigate('analytics') },
    { group: 'NAVEGACIÓN', icon: '📚', title: 'Ir a Wiki y Procedimientos del Espacio', keywords: 'wiki documentacion procedimientos manuales confluence', run: () => navigate('wiki') },
    { group: 'NAVEGACIÓN', icon: '⏱️', title: 'Ir a Colas SLA con Cuenta Atrás', keywords: 'sla cola tiempo respuesta vencido riesgo servicio jsm', run: () => navigate('sla') },
    { group: 'NAVEGACIÓN', icon: '📋', title: 'Ir a Formularios a Medida y Portal de Autoservicio', keywords: 'formularios portal forms parte averia autoservicio', run: () => navigate('forms') },
    { group: 'NAVEGACIÓN', icon: '🎯', title: 'Ir a Objetivos Estratégicos (OKRs) y Roadmap de Cartera', keywords: 'okr objetivos estrategia cartera roadmap direccion align', run: () => navigate('okrs') },
    { group: 'NAVEGACIÓN', icon: '⚡', title: 'Ir a Motor de Automatizaciones No-Code', keywords: 'automatizaciones reglas no-code cuando si entonces', run: () => navigate('automations') },
    { group: 'NAVEGACIÓN', icon: '📌', title: 'Ir a Tablero Kanban (WIP)', keywords: 'kanban tablero board columnas wip', run: () => navigate('board') },
    { group: 'NAVEGACIÓN', icon: '📋', title: 'Ir a Backlog y Sprints Scrum', keywords: 'backlog sprint scrum ceremonias', run: () => navigate('backlog') },
    { group: 'NAVEGACIÓN', icon: '📑', title: 'Ir a Lista de Tareas y Acciones en Lote', keywords: 'lista tabla lote filtros', run: () => navigate('list') },
    { group: 'NAVEGACIÓN', icon: '📐', title: 'Ir a Módulo 2 · Alcance, Requisitos y RTM', keywords: 'requisitos charter moscow rtm alcance m2', run: () => navigate('m2') },
    { group: 'NAVEGACIÓN', icon: '💰', title: 'Ir a Módulo 3 · Costes, Riesgos 5×5 y Planes', keywords: 'costes presupuesto riesgos comunicacion calidad m3', run: () => navigate('costs') },
    { group: 'NAVEGACIÓN', icon: '🛡️', title: 'Ir a Módulo 4 · Control de Cambios', keywords: 'cambios cr swap escudo m4', run: () => navigate('changes') },
    { group: 'NAVEGACIÓN', icon: '🧪', title: 'Ir a Módulo 5 · Pruebas UAT (6 Pasos)', keywords: 'uat pruebas signoff excel word m5', run: () => navigate('uat') },
    { group: 'NAVEGACIÓN', icon: '🚀', title: 'Ir a Módulo 5 · Lanzamiento, SHA-256, Handoff y Adopción', keywords: 'despliegue rollback sha256 handoff acta dora adopcion m5', run: () => navigate('releases') },
    { group: 'NAVEGACIÓN', icon: '📥', title: 'Ir a Módulo 1 · Admisión de Proyectos', keywords: 'admision intake m1 peticiones', run: () => navigate('intake') },
    { group: 'NAVEGACIÓN', icon: '🗓️', title: 'Ir a Capacidad del Equipo', keywords: 'capacidad horas semana sobrecarga', run: () => navigate('capacity') },
    { group: 'NAVEGACIÓN', icon: '⚙️', title: 'Ir a Configuración, Usuarios y Seguridad', keywords: 'configuracion usuarios seguridad conectores', run: () => navigate('settings') },
    // Interfaz y Ayuda
    {
      group: 'ENTORNO Y AYUDA',
      icon: '💡',
      title: isGuideModeEnabled() ? 'Ocultar Modo Guía Contextual' : 'Activar Modo Guía Contextual',
      keywords: 'guia ayuda explicacion modo',
      run: () => {
        setGuideModeEnabled(!isGuideModeEnabled());
        syncGuideToggleButton();
        renderContextualHelpBanner(state.activeView);
      },
    },
    {
      group: 'ENTORNO Y AYUDA',
      icon: '🌗',
      title: 'Alternar Tema Claro / Oscuro STULZ',
      keywords: 'tema oscuro claro dark light modo noche',
      run: () => document.getElementById('btn-toggle-theme')?.click(),
    },
    {
      group: 'ENTORNO Y AYUDA',
      icon: '🔍',
      title: isFocusZoomEnabled() ? 'Desactivar Auto-Zoom Inteligente' : 'Activar Auto-Zoom Inteligente',
      hint: 'Alt+Z amplía panel',
      keywords: 'zoom autozoom lupa foco ampliar panel',
      run: () => setFocusZoomEnabled(!isFocusZoomEnabled()),
    },
    {
      group: 'ENTORNO Y AYUDA',
      icon: '⛶',
      title: document.fullscreenElement ? 'Salir de Pantalla Completa' : 'Activar Pantalla Completa',
      keywords: 'pantalla completa fullscreen salir',
      run: () => document.getElementById('btn-toggle-fullscreen')?.click(),
    },
    {
      group: 'ENTORNO Y AYUDA',
      icon: '🎓',
      title: 'Abrir Tour Rápido (5 Pasos) y Glosario',
      keywords: 'tour glosario ayuda diccionario',
      run: () => openHelpCenterModal('tour'),
    },
  ];

  // Cambio instantáneo de espacio/usuario en modo demo
  if (state.securityMode?.demo_impersonation_allowed && state.users?.length > 1) {
    state.users.forEach((u) => {
      if (u.id === state.currentUser?.id) return;
      cmds.push({
        group: 'CAMBIAR ESPACIO / USUARIO',
        icon: '👤',
        title: `Cambiar a ${u.full_name}`,
        hint: u.department_name || ROLE_LABELS[u.role] || u.role,
        keywords: `usuario espacio cambiar perfil ${u.full_name} ${u.department_name || ''} ${u.role}`,
        run: () => {
          const switcher = document.getElementById('role-switcher');
          if (switcher) {
            switcher.value = String(u.id);
            switcher.dispatchEvent(new Event('change'));
          } else {
            clearAccessToken();
            state.currentUser = u;
            state.activeProjectId = null;
            setActiveUserId(u.id);
            renderCurrentView();
          }
        },
      });
    });
  }

  // Cambio rápido de proyecto accesible
  (state.projects || []).forEach((p) => {
    cmds.push({
      group: 'PROYECTOS DE TU ESPACIO',
      icon: '📁',
      title: `${p.project_code} · ${p.title}`,
      hint: p.department_name,
      keywords: `proyecto abrir ${p.project_code} ${p.title} ${p.department_name}`,
      run: () => navigate('summary', { projectId: p.id }),
    });
  });

  return cmds;
}

function buildFilteredItems(query) {
  const q = norm(query).trim();
  const staticCmds = getStaticCommands();

  const matchedStatic = q
    ? staticCmds.filter((c) => norm(`${c.title} ${c.hint || ''} ${c.keywords || ''}`).includes(q))
    : staticCmds.slice(0, 14);

  const dynamicItems = [];
  if (q.length >= 2) {
    (liveResults.tasks || []).forEach((t) => {
      dynamicItems.push({
        group: 'TAREAS EN VIVO (ENTER PARA ABRIR)',
        icon: '✅',
        title: `${t.key} · ${t.title}`,
        hint: t.status,
        run: () => {
          state.activeProjectId = Number(t.project_id);
          openTaskDrawer(Number(t.project_id), Number(t.id), () => renderCurrentView());
        },
      });
      if (t.status !== 'DONE' && ['INTERNAL_DEVELOPER', 'PMO_EXECUTIVE'].includes(state.currentUser?.role)) {
        dynamicItems.push({
          group: 'TAREAS EN VIVO (ENTER PARA ABRIR)',
          icon: '⚡',
          title: `Marcar como HECHO (DONE): ${t.key} · ${t.title}`,
          hint: 'Acción directa',
          run: async () => {
            try {
              await apiFetch(`/api/projects/${t.project_id}/execution/tasks/${t.id}/status`, {
                method: 'PATCH',
                body: { kanban_status: 'DONE' },
              });
              showToast(`${t.key} marcada como DONE`, 'success');
              renderCurrentView();
            } catch (err) {
              showToast(err.message, 'error');
            }
          },
        });
      }
    });

    (liveResults.requirements || []).forEach((r) => {
      dynamicItems.push({
        group: 'REQUISITOS RTM',
        icon: '📐',
        title: `${r.code} · ${r.title}`,
        hint: r.priority,
        run: () => navigate('m2', { projectId: Number(r.project_id) }),
      });
    });

    (liveResults.change_requests || []).forEach((c) => {
      dynamicItems.push({
        group: 'SOLICITUDES DE CAMBIO (CR)',
        icon: '🛡️',
        title: `${c.code} · ${c.title}`,
        hint: c.status,
        run: () => navigate('changes', { projectId: Number(c.project_id) }),
      });
    });

    (liveResults.intakes || []).forEach((i) => {
      dynamicItems.push({
        group: 'ADMISIÓN (MÓDULO 1)',
        icon: '📥',
        title: i.title,
        hint: i.status,
        run: () => navigate('intake'),
      });
    });
  }

  return [...dynamicItems, ...matchedStatic];
}

function renderPaletteList() {
  const listEl = document.getElementById('cmd-palette-list');
  const input = document.getElementById('cmd-palette-input');
  if (!listEl || !input) return;

  flatItems = buildFilteredItems(input.value);
  if (activeIndex >= flatItems.length) activeIndex = Math.max(0, flatItems.length - 1);

  if (!flatItems.length) {
    listEl.innerHTML = `<div class="muted" style="padding:20px;text-align:center;">Sin comandos ni resultados para "<strong>${escapeHtml(input.value)}</strong>"</div>`;
    return;
  }

  let html = '';
  let lastGroup = '';
  flatItems.forEach((item, idx) => {
    if (item.group !== lastGroup) {
      html += `<div class="cmd-group-hdr">${escapeHtml(item.group)}</div>`;
      lastGroup = item.group;
    }
    html += `
      <div class="cmd-item ${idx === activeIndex ? 'active' : ''}" role="option" aria-selected="${idx === activeIndex}" data-idx="${idx}">
        <div class="cmd-item-left">
          <span class="cmd-ico">${item.icon}</span>
          <span class="cmd-title">${escapeHtml(item.title)}</span>
        </div>
        <div class="cmd-item-right">
          ${item.hint ? `<span class="cmd-hint">${escapeHtml(item.hint)}</span>` : ''}
          ${item.shortcut ? `<kbd class="cmd-kbd">${escapeHtml(item.shortcut)}</kbd>` : ''}
        </div>
      </div>`;
  });

  listEl.innerHTML = html;

  listEl.querySelectorAll('.cmd-item').forEach((el) => {
    el.addEventListener('mouseenter', () => {
      activeIndex = Number(el.dataset.idx);
      listEl.querySelectorAll('.cmd-item').forEach((node, i) => node.classList.toggle('active', i === activeIndex));
    });
    el.addEventListener('click', () => executeItem(Number(el.dataset.idx)));
  });

  listEl.querySelector('.cmd-item.active')?.scrollIntoView({ block: 'nearest' });
}

function executeItem(idx) {
  const item = flatItems[idx];
  if (!item) return;
  closeCommandPalette();
  item.run();
}

export function openCommandPalette(initialQuery = '') {
  const backdrop = document.getElementById('cmd-palette-backdrop');
  const input = document.getElementById('cmd-palette-input');
  if (!backdrop || !input) return;

  isOpen = true;
  activeIndex = 0;
  liveResults = { projects: [], tasks: [], requirements: [], intakes: [], change_requests: [] };
  backdrop.classList.remove('hidden');
  input.value = initialQuery;
  renderPaletteList();
  input.focus();
  input.select();

  if (initialQuery.trim().length >= 2) {
    triggerLiveSearch(initialQuery.trim());
  }
}

export function closeCommandPalette() {
  isOpen = false;
  document.getElementById('cmd-palette-backdrop')?.classList.add('hidden');
}

function triggerLiveSearch(q) {
  clearTimeout(searchTimer);
  if (q.length < 2) {
    liveResults = { projects: [], tasks: [], requirements: [], intakes: [], change_requests: [] };
    renderPaletteList();
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      liveResults = await apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
      if (isOpen) renderPaletteList();
    } catch {
      /* noop */
    }
  }, 140);
}

export function setupCommandPalette() {
  const backdrop = document.getElementById('cmd-palette-backdrop');
  const input = document.getElementById('cmd-palette-input');
  const topSearch = document.getElementById('global-search-input');

  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) closeCommandPalette();
  });

  // Hacer que el buscador superior también abra la paleta ejecutable estilo Linear al hacer foco/escribir
  topSearch?.addEventListener('focus', () => {
    const val = topSearch.value;
    topSearch.blur();
    openCommandPalette(val);
  });

  input?.addEventListener('input', () => {
    activeIndex = 0;
    renderPaletteList();
    triggerLiveSearch(input.value.trim());
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatItems.length) {
        activeIndex = (activeIndex + 1) % flatItems.length;
        renderPaletteList();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatItems.length) {
        activeIndex = (activeIndex - 1 + flatItems.length) % flatItems.length;
        renderPaletteList();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(activeIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    }
  });

  // Atajo universal Ctrl+K / Cmd+K
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (isOpen) closeCommandPalette();
      else openCommandPalette('');
    }
  });
}
