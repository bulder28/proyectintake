// Bloque 6 · Vista Calendario Mensual Interactivo (Hitos ◆, Tareas, Feature Freeze ❄️ y Go-Live 🎯)

import { apiFetch } from '../api.js';
import { escapeHtml } from '../app.js';
import { openTaskDrawer } from '../drawer.js';

let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth(); // 0..11

const MONTHS_ES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

export async function renderCalendarView(root, overview, actionsEl, reload) {
  const plan = await apiFetch(`/api/projects/${overview.id}/planning`);
  const tasks = plan.tasks || [];
  const milestones = plan.milestones || [];
  const cpmCrit = new Set(plan.cpm?.critical_task_ids || []);
  const todayStr = new Date().toISOString().slice(0, 10);

  if (actionsEl) {
    actionsEl.innerHTML = `
      <button class="btn btn-outline btn-sm" id="cal-prev">← Mes anterior</button>
      <button class="btn btn-outline btn-sm" id="cal-today">Hoy</button>
      <button class="btn btn-outline btn-sm" id="cal-next">Mes siguiente →</button>
    `;
  }

  const firstDay = new Date(calYear, calMonth, 1);
  const lastDay = new Date(calYear, calMonth + 1, 0);
  // Lunes = 0 .. Domingo = 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const totalCells = Math.ceil((startOffset + lastDay.getDate()) / 7) * 7;

  const fmtIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(calYear, calMonth, 1 - startOffset + i);
    const iso = fmtIso(cellDate);
    const inMonth = cellDate.getMonth() === calMonth;
    const dayTasks = tasks.filter((t) => t.start_date <= iso && t.end_date >= iso);
    const dayMs = milestones.filter((m) => m.due_date === iso);
    const isFreeze = plan.methodology?.feature_freeze_date === iso;
    const isGoLive = plan.methodology?.target_go_live_date === iso;
    cells.push({ iso, num: cellDate.getDate(), inMonth, isToday: iso === todayStr, dayTasks, dayMs, isFreeze, isGoLive });
  }

  root.innerHTML = `
    <div class="card mb-12" style="padding:12px 16px;">
      <div class="flex-between" style="flex-wrap:wrap;gap:10px;">
        <h2 class="card-title" style="font-size:17px;">📅 ${MONTHS_ES[calMonth]} ${calYear} — ${escapeHtml(overview.project_code)}</h2>
        <div class="flex" style="gap:8px;font-size:11.5px;">
          <span class="badge badge-red">🔥 Ruta Crítica</span>
          <span class="badge badge-blue">◆ Hito Gate</span>
          <span class="badge badge-purple">❄️ Feature Freeze</span>
          <span class="badge badge-green">🎯 Go-Live</span>
        </div>
      </div>
    </div>

    <div class="cal-grid-wrap">
      <div class="cal-weekdays">
        ${['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'].map((d) => `<div class="cal-wd">${d}</div>`).join('')}
      </div>
      <div class="cal-cells">
        ${cells
          .map(
            (c) => `
          <div class="cal-cell ${c.inMonth ? '' : 'other-month'} ${c.isToday ? 'is-today' : ''}">
            <div class="cal-day-num">${c.num}${c.isToday ? ' · HOY' : ''}</div>
            <div class="cal-events">
              ${c.isGoLive ? '<div class="cal-ev ev-golive">🎯 GO-LIVE OBJETIVO</div>' : ''}
              ${c.isFreeze ? '<div class="cal-ev ev-freeze">❄️ FEATURE FREEZE</div>' : ''}
              ${c.dayMs.map((m) => `<div class="cal-ev ev-ms" title="${escapeHtml(m.name)}">◆ ${escapeHtml(m.name)}</div>`).join('')}
              ${c.dayTasks
                .slice(0, 3)
                .map(
                  (t) => `<button type="button" class="cal-ev ${cpmCrit.has(t.id) ? 'ev-crit' : t.kanban_status === 'DONE' ? 'ev-done' : 'ev-task'} cal-open-task" data-tid="${t.id}" title="${escapeHtml(t.title)} (${t.start_date} → ${t.end_date})">${cpmCrit.has(t.id) ? '🔥 ' : ''}T${t.id} ${escapeHtml(t.title)}</button>`
                )
                .join('')}
              ${c.dayTasks.length > 3 ? `<div class="muted" style="font-size:10px;padding-left:3px;">+${c.dayTasks.length - 3} más</div>` : ''}
            </div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  actionsEl?.querySelector('#cal-prev')?.addEventListener('click', () => {
    calMonth -= 1;
    if (calMonth < 0) {
      calMonth = 11;
      calYear -= 1;
    }
    renderCalendarView(root, overview, actionsEl, reload);
  });
  actionsEl?.querySelector('#cal-next')?.addEventListener('click', () => {
    calMonth += 1;
    if (calMonth > 11) {
      calMonth = 0;
      calYear += 1;
    }
    renderCalendarView(root, overview, actionsEl, reload);
  });
  actionsEl?.querySelector('#cal-today')?.addEventListener('click', () => {
    const now = new Date();
    calYear = now.getFullYear();
    calMonth = now.getMonth();
    renderCalendarView(root, overview, actionsEl, reload);
  });

  root.querySelectorAll('.cal-open-task').forEach((btn) => {
    btn.addEventListener('click', () => openTaskDrawer(overview.id, Number(btn.dataset.tid), reload));
  });
}
