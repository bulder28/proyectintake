import { apiFetch } from '../api.js';
import { escapeHtml } from '../app.js';

export async function renderCapacityView(root) {
  const data = await apiFetch('/api/capacity');

  root.innerHTML = `
    <div class="banner banner-info">
      <strong>Protección de Agenda del Desarrollador:</strong> El sistema consolida automáticamente las horas estimadas de todas las tareas activas entre todos los proyectos de la empresa y <strong>bloquea nuevas fechas de entrega</strong> si alguna semana supera la capacidad disponible.
    </div>

    ${data.developers
      .map(
        (dev) => `
      <div class="card mb-12">
        <div class="card-header">
          <div>
            <h2 class="card-title">${escapeHtml(dev.developer_name)}</h2>
            <p class="card-sub">Capacidad semanal configurada: <strong>${dev.weekly_capacity_hours} horas/semana</strong></p>
          </div>
          <span class="badge ${dev.has_overload ? 'badge-red' : 'badge-green'}">
            ${dev.has_overload ? `⚠️ ${dev.overloaded_weeks.length} semana(s) sobrecargada(s)` : '✓ Carga balanceada'}
          </span>
        </div>

        ${
          dev.weeks.length
            ? `<div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Semana ISO</th>
                      <th>Horas Comprometidas</th>
                      <th>Utilización</th>
                      <th>Desglose por Proyecto y Tarea</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${dev.weeks
                      .map(
                        (w) => `
                      <tr>
                        <td><strong>${w.week}</strong></td>
                        <td><strong style="color:${w.overloaded ? 'var(--danger)' : 'var(--text)'};">${w.allocated_hours}h</strong> / ${w.capacity_hours}h</td>
                        <td style="min-width:160px;">
                          <div class="flex-between"><span class="muted">${w.utilization_pct}%</span>${w.overloaded ? '<span class="badge badge-red">Sobrecarga</span>' : ''}</div>
                          <div class="progress-track">
                            <div class="progress-fill ${w.overloaded ? 'danger' : w.utilization_pct >= 85 ? 'warn' : 'ok'}" style="width:${Math.min(w.utilization_pct, 100)}%"></div>
                          </div>
                        </td>
                        <td>
                          ${w.items
                            .map(
                              (it) =>
                                `<div><span class="badge badge-blue">${escapeHtml(it.project_code)}</span> ${escapeHtml(it.task_title)} (<strong>${it.hours}h</strong>)</div>`
                            )
                            .join('')}
                        </td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            : '<div class="muted">No hay tareas pendientes asignadas a este desarrollador.</div>'
        }
      </div>`
      )
      .join('')}
  `;
}
