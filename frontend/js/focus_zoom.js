// Modo Auto-Zoom Inteligente y Zoom Ampliado de Paneles (STULZ Industrial Focus Engine)
// Nivel 1: Al interactuar (clic o foco de teclado) con cualquier tarjeta/panel/tabla, se resalta y amplía suavemente atenuando el resto.
// Nivel 2: Botón ⤢ (o Alt+Z) en cualquier tarjeta para ampliarla al 95% de la pantalla con botón visible "Salir de Zoom (Esc)".

const STORAGE_KEY = 'pi_focus_zoom_enabled';

let activeEl = null;
let expandedEl = null;
let backdropEl = null;
let closePillEl = null;

export function isFocusZoomEnabled() {
  const saved = localStorage.getItem(STORAGE_KEY);
  return saved === null ? true : saved === 'true';
}

export function setFocusZoomEnabled(val) {
  localStorage.setItem(STORAGE_KEY, val ? 'true' : 'false');
  document.documentElement.classList.toggle('fz-enabled', Boolean(val));
  if (!val) clearActiveFocus();
  syncFocusZoomButton();
}

export function syncFocusZoomButton() {
  const btn = document.getElementById('btn-toggle-focus-zoom');
  if (!btn) return;
  const on = isFocusZoomEnabled();
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = on ? 'AUTO-ZOOM: ON' : 'AUTO-ZOOM: OFF';
}

function clearActiveFocus() {
  const host = document.getElementById('workspace-content');
  if (activeEl) activeEl.classList.remove('fz-active');
  activeEl = null;
  if (host) host.classList.remove('fz-has-focus');
}

function setActiveFocus(el) {
  if (!isFocusZoomEnabled() || expandedEl) return;
  const host = document.getElementById('workspace-content');
  if (!host || !el || !host.contains(el)) return;
  if (activeEl === el) return;
  if (activeEl) activeEl.classList.remove('fz-active');
  activeEl = el;
  activeEl.classList.add('fz-active');
  host.classList.add('fz-has-focus');
}

function ensureOverlayElements() {
  if (!backdropEl) {
    backdropEl = document.createElement('div');
    backdropEl.id = 'fz-backdrop';
    backdropEl.className = 'fz-backdrop hidden';
    backdropEl.addEventListener('click', exitExpandedZoom);
    document.body.appendChild(backdropEl);
  }
  if (!closePillEl) {
    closePillEl = document.createElement('button');
    closePillEl.id = 'fz-exit-btn';
    closePillEl.type = 'button';
    closePillEl.className = 'btn btn-primary fz-exit-btn hidden';
    closePillEl.textContent = '✕ SALIR DE ZOOM (ESC)';
    closePillEl.addEventListener('click', exitExpandedZoom);
    document.body.appendChild(closePillEl);
  }
}

export function exitExpandedZoom() {
  if (expandedEl) {
    expandedEl.classList.remove('fz-expanded');
    expandedEl = null;
  }
  backdropEl?.classList.add('hidden');
  closePillEl?.classList.add('hidden');
  document.body.classList.remove('fz-locked');
}

export function expandElementZoom(el) {
  if (!el) return;
  ensureOverlayElements();
  if (expandedEl === el) {
    exitExpandedZoom();
    return;
  }
  exitExpandedZoom();
  clearActiveFocus();
  expandedEl = el;
  expandedEl.classList.add('fz-expanded');
  backdropEl.classList.remove('hidden');
  closePillEl.classList.remove('hidden');
  document.body.classList.add('fz-locked');
}

function injectCardExpandButtons() {
  const host = document.getElementById('workspace-content');
  if (!host) return;
  host.querySelectorAll('.card > .card-header').forEach((hdr) => {
    if (hdr.querySelector('.fz-card-expand-btn')) return;
    const card = hdr.closest('.card');
    if (!card) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fz-card-expand-btn';
    btn.title = 'Ampliar este panel en Modo Zoom (Alt+Z)';
    btn.setAttribute('aria-label', 'Ampliar este panel');
    btn.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      expandElementZoom(card);
    });
    hdr.appendChild(btn);
  });
}

export function setupFocusZoom() {
  document.documentElement.classList.toggle('fz-enabled', isFocusZoomEnabled());
  syncFocusZoomButton();

  document.getElementById('btn-toggle-focus-zoom')?.addEventListener('click', () => {
    setFocusZoomEnabled(!isFocusZoomEnabled());
  });

  const host = document.getElementById('workspace-content');
  if (!host) return;

  const TARGET_SELECTOR = '.card, .stulz-kpi-card, .kanban-swimlane, .stulz-onb-step, .stulz-hero-card';

  const handleInteraction = (ev) => {
    if (!isFocusZoomEnabled() || expandedEl) return;
    const target = ev.target?.closest?.(TARGET_SELECTOR);
    if (target && host.contains(target)) {
      setActiveFocus(target);
    }
  };

  host.addEventListener('pointerdown', handleInteraction, true);
  host.addEventListener('focusin', handleInteraction, true);

  // Clic en zona vacía fuera de tarjetas limpia el foco suave
  document.addEventListener('pointerdown', (ev) => {
    if (!activeEl || expandedEl) return;
    if (!ev.target?.closest?.(TARGET_SELECTOR)) {
      clearActiveFocus();
    }
  });

  // Atajos de teclado: Esc sale de Zoom / foco, Alt+Z amplía el bloque activo
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (expandedEl) {
        ev.preventDefault();
        exitExpandedZoom();
      } else if (activeEl) {
        clearActiveFocus();
      }
    } else if (ev.altKey && (ev.key === 'z' || ev.key === 'Z')) {
      ev.preventDefault();
      if (expandedEl) {
        exitExpandedZoom();
      } else if (activeEl) {
        expandElementZoom(activeEl);
      }
    }
  });

  // Inyectar botón ⤢ automáticamente cada vez que cambie la vista
  const obs = new MutationObserver(() => {
    if (expandedEl && !document.body.contains(expandedEl)) exitExpandedZoom();
    injectCardExpandButtons();
  });
  obs.observe(host, { childList: true, subtree: true });
  injectCardExpandButtons();
}
