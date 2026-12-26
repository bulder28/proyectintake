// Sistema de Ayuda Contextual ("¿Qué hago aquí?"), Modo Guía, Glosario en lenguaje llano y Tour Rápido

import { escapeHtml, navigate, openModal, closeModal, state } from './app.js';

const GUIDE_STORAGE_KEY = 'pi_guide_mode_enabled';

export function isGuideModeEnabled() {
  const saved = localStorage.getItem(GUIDE_STORAGE_KEY);
  return saved === null ? true : saved === 'true'; // Activado por defecto para facilitar el primer uso
}

export function setGuideModeEnabled(val) {
  localStorage.setItem(GUIDE_STORAGE_KEY, val ? 'true' : 'false');
}

export const GLOSSARY = [
  { term: 'Puerta de Revisión (Gate)', simple: 'Un "semáforo obligatorio" al final de cada fase. Impide pasar a la siguiente etapa hasta completar los requisitos clave para evitar problemas después.' },
  { term: 'Separación de Funciones (SoD)', simple: 'Regla de control interno: quien programa la aplicación no puede aprobarla ni firmarla en nombre del departamento que la pidió.' },
  { term: 'Carril Ligero vs. Flujo Completo', simple: 'Las mejoras pequeñas (≤40h y 1 solo departamento) se aprueban rápido; los proyectos grandes pasan además por aprobación de Dirección/PMO.' },
  { term: 'Acta de Proyecto (Charter)', simple: 'Documento breve donde negocio y tecnología acuerdan qué entra en la primera versión y qué queda fuera antes de empezar a programar.' },
  { term: 'Matriz RTM (Trazabilidad)', simple: 'Tabla que conecta cada necesidad del negocio con su diseño, sus tareas y sus pruebas para que nada se pierda por el camino.' },
  { term: 'MoSCoW', simple: 'Método sencillo para priorizar: Must (imprescindible), Should (importante), Could (deseable) y Won\'t (queda para más adelante).' },
  { term: 'Feature Freeze', simple: 'Fecha límite a partir de la cual no se añaden funciones nuevas; el tiempo restante se dedica solo a corregir errores y cerrar bien.' },
  { term: 'Límite WIP (Kanban)', simple: 'Número máximo de tareas abiertas a la vez en una columna para evitar dispersión y terminar antes lo empezado.' },
  { term: 'Escudo de Control de Cambios', simple: 'Si surge una idea nueva en mitad del desarrollo, se evalúa cuánto tiempo añade y se decide si ampliar la fecha o cambiarla por otra menos prioritaria.' },
  { term: 'Pruebas UAT y Sign-Off', simple: 'Pruebas hechas por los propios empleados del departamento en casos reales de su trabajo diario, seguidas de su firma de conformidad antes de lanzar.' },
  { term: 'Hash SHA-256', simple: 'Huella digital única de un archivo. Si alguien cambia aunque sea una sola letra del paquete entregado, la huella cambia por completo.' },
  { term: 'Handoff Técnico', simple: 'Traspaso ordenado de código, manuales, contraseñas rotadas y copias de seguridad para que la app no dependa de una sola persona.' },
  { term: 'Métricas DORA', simple: '4 indicadores estándar para medir si las entregas son frecuentes, rápidas y estables tras salir a producción.' },
];

export const VIEW_GUIDES = {
  dashboard: {
    title: 'Tu pantalla de inicio personalizada',
    plain: 'Aquí ves de un vistazo qué requiere tu atención hoy, las alertas importantes y en qué fase está cada proyecto.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Revisa si tienes algún documento esperando tu confirmación (Charter, Cambios o Pruebas UAT) o pulsa "+ Crear" para pedir una nueva app.',
      INTERNAL_DEVELOPER: 'Comprueba primero las alertas de desviación de horas o bloqueos y revisa qué proyecto está listo para avanzar de fase.',
      PMO_EXECUTIVE: 'Supervisa las solicitudes pendientes de 1ª revisión o aprobación ejecutiva y controla la carga global de desarrollo.',
    },
    tip: 'Usa la búsqueda superior (Ctrl+K) para saltar directamente a cualquier tarea, requisito o proyecto.',
    terms: ['Puerta de Revisión (Gate)', 'Separación de Funciones (SoD)'],
  },
  intake: {
    title: 'Módulo 1 · Pedir una nueva aplicación o mejora',
    plain: 'Sustituye correos y chats informales. Toda petición pasa por un filtro claro antes de consumir horas de programación.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Crea tu solicitud explicando el problema y qué tiempo/valor ahorra. Añade al menos un comentario de tu equipo y pulsa "Enviar a 1ª Revisión".',
      INTERNAL_DEVELOPER: 'Cuando PMO pase una petición a 2ª Revisión, estima las horas y viabilidad técnica; el sistema elegirá automáticamente Carril Ligero o Flujo Completo.',
      PMO_EXECUTIVE: 'Revisa las solicitudes en "1ª Revisión" para filtrar viabilidad estratégica y aprueba las de Flujo Completo en "Aprobación Ejecutiva".',
    },
    tip: 'Si marcas una solicitud como Urgente, deberás indicar obligatoriamente la fecha límite real.',
    terms: ['Carril Ligero vs. Flujo Completo', 'Separación de Funciones (SoD)'],
  },
  capacity: {
    title: 'Calendario real de carga del desarrollador',
    plain: 'Muestra cuántas horas semanales tiene comprometidas cada desarrollador sumando todos los proyectos activos.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Consulta esta pantalla para entender por qué ciertas fechas de entrega están ocupadas y cuándo hay huecos reales.',
      INTERNAL_DEVELOPER: 'Comprueba tus semanas en verde/amarillo/rojo antes de comprometer nuevas fechas en el Gantt.',
      PMO_EXECUTIVE: 'Detecta cuellos de botella entre departamentos y reprioriza proyectos si alguna semana se acerca al 100%.',
    },
    tip: 'El sistema bloquea automáticamente nuevas tareas si superan el límite semanal configurado (35h por defecto).',
    terms: ['Puerta de Revisión (Gate)'],
  },
  settings: {
    title: 'Configuración, Usuarios, Correo SMTP y Seguridad',
    plain: 'Centro de control para gestionar espacios departamentales, ajustar reglas de negocio, configurar correo interno SMTP y auditar la seguridad on-premise.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Puedes rotar tu contraseña personal y consultar el historial transparente de auditoría.',
      INTERNAL_DEVELOPER: 'Gestiona espacios y usuarios, configura las notificaciones internas SMTP y revisa la Postura de Seguridad on-premise.',
      PMO_EXECUTIVE: 'Ajusta el umbral del Carril Rápido (horas/departamentos), límites WIP y verifica que la instancia esté endurecida para producción.',
    },
    tip: 'Revisa periódicamente la tarjeta de Postura de Seguridad para validar el endurecimiento del entorno.',
    terms: ['Carril Ligero vs. Flujo Completo', 'Límite WIP (Kanban)'],
  },
  summary: {
    title: 'Resumen ejecutivo del proyecto seleccionado',
    plain: 'Foto rápida del proyecto: en qué fase está, cuánto presupuesto de horas lleva consumido y qué falta para pasar al siguiente paso.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Mira la barra superior (Puerta de Revisión) para saber si el proyecto avanza o si falta tu aprobación en alguna etapa.',
      INTERNAL_DEVELOPER: 'Usa el botón "Avanzar fase" de la barra superior cuando los requisitos del Gate estén en verde.',
      PMO_EXECUTIVE: 'Comprueba desviaciones de horas, metodología activa y salud general del proyecto en un vistazo.',
    },
    tip: 'Puedes fijar tus proyectos frecuentes pulsando la estrella ☆ junto al nombre en la barra lateral.',
    terms: ['Puerta de Revisión (Gate)', 'Separación de Funciones (SoD)'],
  },
  m2: {
    title: 'Módulo 2 · Acordar qué entra y qué queda fuera',
    plain: 'Antes de programar, aquí se firma el Acta de Proyecto (Charter) y se escriben los requisitos claros y sin ambigüedades.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Revisa y confirma el Acta de Proyecto, prioriza los requisitos (MoSCoW) y asegúrate de que reflejan lo que necesita tu equipo.',
      INTERNAL_DEVELOPER: 'Redacta los requisitos con criterios medibles (evita palabras vagas como "rápido"), añade documentos SDD y verifica que todo quede enlazado en la RTM.',
      PMO_EXECUTIVE: 'Verifica que las exclusiones estén claras para evitar cambios encubiertos durante el desarrollo.',
    },
    tip: 'El detector automático te avisa en vivo si escribes un término ambiguo sin número asociado (ej. "rápido" → "< 500 ms").',
    terms: ['Acta de Proyecto (Charter)', 'MoSCoW', 'Matriz RTM (Trazabilidad)'],
  },
  timeline: {
    title: 'Módulo 3 · Cronograma visual (Gantt) e Hitos',
    plain: 'Calendario visual con todas las tareas, dependencias, hitos de revisión (◆) y la fecha de Congelación de Funciones.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Visualiza cuándo se entrega cada hito y haz clic en cualquier barra para ver su detalle sin alterar el plan.',
      INTERNAL_DEVELOPER: 'Crea tareas y hitos SDLC, cambia el zoom (Días/Semanas) y haz clic en una barra para ajustar fechas o imputar horas.',
      PMO_EXECUTIVE: 'Evalúa los hitos Gate y comprueba que la fecha de salida a producción sea realista frente a la línea de Hoy.',
    },
    tip: 'Si una tarea nueva desborda tu capacidad semanal, el sistema te avisará para que elijas otra semana disponible.',
    terms: ['Feature Freeze', 'Puerta de Revisión (Gate)'],
  },
  costs: {
    title: 'Módulo 3 · Costes internos, Riesgos y Planes',
    plain: 'Calcula cuánto cuesta el proyecto en horas internas y deja por escrito cómo prevenir riesgos y cómo comunicar avances sin interrupciones.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Consulta los vídeos/avances asincrónicos en el Plan de Comunicación y revisa los riesgos que afectan a tu área.',
      INTERNAL_DEVELOPER: 'Añade las líneas de presupuesto, carga los riesgos recurrentes en 1 clic y completa los planes de Comunicación y Calidad antes de pasar a código.',
      PMO_EXECUTIVE: 'Supervisa la línea base presupuestaria y los riesgos en zona Alta o Crítica (mapa de calor 5×5).',
    },
    tip: 'Usa el botón de precargar riesgos recurrentes para no empezar tu matriz de riesgos desde cero.',
    terms: ['Puerta de Revisión (Gate)'],
  },
  board: {
    title: 'Módulo 4 · Tablero Kanban del día a día',
    plain: 'Arrastra las tarjetas de izquierda a derecha conforme avanzan las tareas. Cada columna limita el trabajo simultáneo (WIP) para no saturarse.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Sigue el progreso en tiempo real en modo lectura sin tener que pedir informes por correo.',
      INTERNAL_DEVELOPER: 'Arrastra tarjetas entre columnas, haz clic en cualquiera para imputar horas en el panel lateral y confirma las pruebas internas al terminar.',
      PMO_EXECUTIVE: 'Detecta rápidamente tareas atascadas o columnas al límite de su capacidad WIP.',
    },
    tip: 'Si una columna alcanzó su límite WIP, termina primero una tarea antes de mover otra.',
    terms: ['Límite WIP (Kanban)', 'Matriz RTM (Trazabilidad)'],
  },
  backlog: {
    title: 'Módulo 4 · Planificación de Sprints (Scrum)',
    plain: 'Organiza el trabajo en ciclos cortos de 2 a 4 semanas y guarda brevemente las 5 reuniones clave de Scrum (Planning, Daily, Incremento, Review y Retro).',
    byRole: {
      DEPARTMENT_REQUESTER: 'Participa en la Revisión (Review) al cierre de cada Sprint para dar feedback temprano.',
      INTERNAL_DEVELOPER: 'Crea Sprints, asigna tareas del backlog y registra en 2 líneas los acuerdos de cada ceremonia.',
      PMO_EXECUTIVE: 'Revisa el ritmo de avance por Sprint y las mejoras de retrospectiva.',
    },
    tip: 'Haz clic en cualquier tarea del backlog para abrir su panel lateral y asignarla a un Sprint.',
    terms: ['Feature Freeze', 'Límite WIP (Kanban)'],
  },
  list: {
    title: 'Lista de tareas con filtros y acciones en lote',
    plain: 'Vista tipo hoja de cálculo para buscar, filtrar, guardar tus vistas favoritas y actualizar varias tareas a la vez.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Filtra por fase o estado y guarda tus filtros frecuentes para consultarlos en 1 clic.',
      INTERNAL_DEVELOPER: 'Marca varias casillas para cambiar estado o mover tareas a un Sprint en bloque sin abrirlas una por una.',
      PMO_EXECUTIVE: 'Filtra tareas bloqueadas o retrasadas para preparar seguimientos ejecutivos.',
    },
    tip: 'Guarda combinaciones de filtros con "Guardar vista" para reutilizarlas siempre que vuelvas.',
    terms: ['Límite WIP (Kanban)'],
  },
  changes: {
    title: 'Módulo 4 · Escudo formal de Control de Cambios',
    plain: 'Protege las fechas pactadas: si surge una petición nueva a mitad del proyecto, aquí se mide su impacto y se acuerda cómo asumirla.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Registra aquí cualquier mejora nueva y, cuando TI calcule su impacto, decide si ampliar plazo o intercambiarla por otro requisito menos prioritario.',
      INTERNAL_DEVELOPER: 'Analiza cuántas horas y días añade la petición; el sistema te muestra automáticamente qué requisitos de la RTM se ven afectados.',
      PMO_EXECUTIVE: 'Interviene únicamente si se propone intercambiar un requisito imprescindible (MUST) o ante cambios de gran impacto.',
    },
    tip: 'El asistente de intercambio te propone automáticamente requisitos que liberan suficientes horas.',
    terms: ['Escudo de Control de Cambios', 'MoSCoW', 'Matriz RTM (Trazabilidad)'],
  },
  uat: {
    title: 'Módulo 5 · Pruebas reales con usuarios (UAT en 6 pasos)',
    plain: 'Antes de lanzar la app, los empleados del departamento prueban casos reales de su trabajo diario y firman el visto bueno (Sign-Off).',
    byRole: {
      DEPARTMENT_REQUESTER: 'Ejecuta los guiones paso a paso, reporta cualquier fallo encontrado y, cuando todo esté OK, firma el UAT Sign-Off.',
      INTERNAL_DEVELOPER: 'Prepara el entorno realista, crea los guiones de 5 campos, corrige fallos con tu bolsa de horas bugfix y exporta el plan a Excel o Word.',
      PMO_EXECUTIVE: 'Verifica que el grupo de pruebas sea independiente de TI y que el punto de control previo a producción esté al 100%.',
    },
    tip: 'Puedes descargar la Plantilla Excel (.csv) y el Acta Word (.doc) desde los botones superiores.',
    terms: ['Pruebas UAT y Sign-Off', 'Separación de Funciones (SoD)'],
  },
  releases: {
    title: 'Módulo 5 · Lanzamiento, Certificación SHA-256, Handoff y Adopción',
    plain: 'Cierra el proyecto con todas las garantías: despliegue con marcha atrás probada, huella digital SHA-256, traspaso técnico, acta firmada y adopción real.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Verifica el hash SHA-256 del paquete recibido, firma el Acta de Aceptación y confirma que tu departamento adopta y usa la nueva aplicación.',
      INTERNAL_DEVELOPER: 'Completa el checklist de despliegue/rollback, certifica el archivo en la Sala de Datos, cierra los 6 ejes de Handoff y genera el Acta y Dossier Word.',
      PMO_EXECUTIVE: 'Audita las firmas, las métricas DORA post-implantación y da por cerrado oficialmente el proyecto.',
    },
    tip: 'El calculador SHA-256 funciona en tu navegador sin subir tu código fuente al servidor.',
    terms: ['Hash SHA-256', 'Handoff Técnico', 'Métricas DORA'],
  },
  automations: {
    title: 'Motor de Automatizaciones No-Code (CUANDO → SI → ENTONCES)',
    plain: 'Crea reglas automáticas ilimitadas sin escribir código para que la app avise, cree alertas o apruebe hitos por sí sola.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Consulta qué automatizaciones protegen tus proyectos y revisa el historial de reglas ejecutadas.',
      INTERNAL_DEVELOPER: 'Define reglas como avisar al instante si una tarea se bloquea o auto-aprobar un Hito Gate cuando todas sus tareas estén en DONE.',
      PMO_EXECUTIVE: 'Estandariza reglas globales para toda la compañía sin límites de ejecución.',
    },
    tip: 'Cada vez que mueves una tarea en el Tablero Kanban, las reglas activas se evalúan al instante.',
    terms: ['Puerta de Revisión (Gate)'],
  },
  analytics: {
    title: 'Analítica Predictiva · Valor Ganado (EVM) y Burndown',
    plain: 'Predice con números claros si el proyecto terminará en plazo y dentro del coste previsto antes de que aparezcan desviaciones.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Mira el semáforo superior y el porcentaje de avance ponderado para saber si tu entrega va al ritmo acordado.',
      INTERNAL_DEVELOPER: 'Compara tu línea roja real del Burndown con la línea ideal punteada y vigila el CPI/SPI.',
      PMO_EXECUTIVE: 'Utiliza CPI (eficiencia de coste), SPI (eficiencia de plazo) y EAC (coste previsto final) para anticipar decisiones.',
    },
    tip: 'Un CPI o SPI ≥ 1.00 indica que el proyecto va igual o mejor que el plan aprobado.',
    terms: ['Puerta de Revisión (Gate)'],
  },
  calendar: {
    title: 'Vista Calendario Mensual de Entregas e Hitos',
    plain: 'Visualiza en un calendario mensual clásico todas las tareas, las barras críticas en rojo STULZ, los hitos Gate y las fechas de entrega.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Consulta qué entregas o pruebas caen cada semana del mes y haz clic en cualquier tarea para ver sus subtareas y comentarios.',
      INTERNAL_DEVELOPER: 'Haz clic sobre cualquier bloque del calendario para abrir su panel lateral, actualizar fechas o marcar subtareas.',
      PMO_EXECUTIVE: 'Comprueba hitos Gate, congelación de funciones y fecha Go-Live en vista mensual.',
    },
    tip: 'Las tareas marcadas con 🔥 forman parte de la Ruta Crítica (0 días de holgura).',
    terms: ['Feature Freeze', 'Puerta de Revisión (Gate)'],
  },
  sla: {
    title: 'Colas SLA Visuales con Cuenta Atrás',
    plain: 'Controla los tiempos de respuesta comprometidos tanto en solicitudes de Admisión (M1) como en tareas críticas del tablero.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Supervisa el plazo comprometido de tus solicitudes y tareas activas con semáforo en tiempo real.',
      INTERNAL_DEVELOPER: 'Atiende primero los elementos en rojo (Vencido) o naranja (En riesgo) ordenados por urgencia.',
      PMO_EXECUTIVE: 'Configura las horas objetivo SLA por prioridad y revisa el % de cumplimiento global.',
    },
    tip: 'Las tareas marcadas como CRÍTICAS tienen por defecto un SLA de 8 horas.',
    terms: ['Puerta de Revisión (Gate)'],
  },
  forms: {
    title: 'Portal de Autoservicio y Constructor de Formularios',
    plain: 'Cada departamento diseña sus formularios a medida; al enviar un parte, se crea automáticamente una tarjeta con SLA en su tablero Kanban.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Elige un formulario de tu departamento para enviar partes o crea nuevos formularios propios a la derecha.',
      INTERNAL_DEVELOPER: 'Vincula cada formulario a un proyecto, componente y SLA para recibir peticiones estructuradas sin correos.',
      PMO_EXECUTIVE: 'Estandariza formularios de entrada para Mantenimiento, Ingeniería, Calidad o RR.HH.',
    },
    tip: 'Marcar un envío como URGENTE crea la tarjeta directamente en el carril CRÍTICO con SLA de 8h.',
    terms: ['Carril Ligero vs. Flujo Completo'],
  },
  wiki: {
    title: 'Base de Conocimiento · Wiki y Procedimientos',
    plain: 'Documenta protocolos de planta, manuales de equipos STULZ, normas CAD y actas técnicas vinculados directamente a tus tareas.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Consulta y redacta procedimientos operativos de tu departamento enlazados con las tareas del proyecto.',
      INTERNAL_DEVELOPER: 'Centraliza guías de arquitectura, runbooks y decisiones técnicas para evitar pérdida de conocimiento.',
      PMO_EXECUTIVE: 'Publica estándares corporativos visibles para todos los espacios.',
    },
    tip: 'Puedes abrir cualquier tarea vinculada al pie de un artículo haciendo clic en su código.',
    terms: ['Handoff Técnico'],
  },
  okrs: {
    title: 'Objetivos Estratégicos (OKRs) y Roadmap de Cartera',
    plain: 'Conecta los proyectos de todos los departamentos con los objetivos trimestrales de Dirección y sigue el avance real consolidado.',
    byRole: {
      DEPARTMENT_REQUESTER: 'Visualiza cómo los proyectos de tu departamento contribuyen a los objetivos estratégicos de STULZ.',
      INTERNAL_DEVELOPER: 'Consulta fechas Go-Live y Feature Freeze de toda la cartera desde una sola tabla.',
      PMO_EXECUTIVE: 'Define OKRs trimestrales, actualiza los Key Results y vincula proyectos de cualquier área.',
    },
    tip: 'El % global de cada OKR combina el avance del indicador clave (KR) con el avance real de sus proyectos.',
    terms: ['Puerta de Revisión (Gate)'],
  },
};

export function renderContextualHelpBanner(viewKey) {
  const host = document.getElementById('contextual-help-banner');
  if (!host) return;

  if (!isGuideModeEnabled()) {
    host.classList.add('hidden');
    host.innerHTML = '';
    return;
  }

  const guide = VIEW_GUIDES[viewKey];
  if (!guide) {
    host.classList.add('hidden');
    return;
  }

  const role = state.currentUser?.role || 'INTERNAL_DEVELOPER';
  const roleStep = guide.byRole[role] || guide.byRole.INTERNAL_DEVELOPER;
  const termPills = (guide.terms || [])
    .map((t) => `<button type="button" class="help-term-pill" data-term="${escapeHtml(t)}" title="Ver explicación sencilla">? ${escapeHtml(t)}</button>`)
    .join('');

  host.classList.remove('hidden');
  host.innerHTML = `
    <div class="help-guide-card" role="note" aria-label="Guía rápida de esta pantalla">
      <div class="help-guide-main">
        <div class="help-guide-head">
          <span class="help-guide-badge">💡 ¿Qué hago aquí?</span>
          <strong>${escapeHtml(guide.title)}</strong>
        </div>
        <p class="help-guide-plain">${escapeHtml(guide.plain)}</p>
        <div class="help-guide-role">
          <strong>👉 Para tu perfil actual:</strong> ${escapeHtml(roleStep)}
        </div>
        <div class="help-guide-footer">
          <span class="help-guide-tip">💬 <em>Consejo:</em> ${escapeHtml(guide.tip)}</span>
          <div class="help-term-list">${termPills}</div>
        </div>
      </div>
      <div class="help-guide-actions">
        <button type="button" class="btn btn-primary btn-sm" id="btn-help-tour">📖 Tour y Glosario</button>
        <button type="button" class="btn btn-outline btn-sm" id="btn-help-hide" title="Puedes volver a activar el Modo Guía desde la barra superior">Ocultar guía</button>
      </div>
    </div>
  `;

  host.querySelectorAll('.help-term-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = GLOSSARY.find((g) => g.term === btn.dataset.term);
      if (item) {
        openModal(
          `📖 ¿Qué significa "${item.term}"?`,
          `<div class="banner banner-info" style="font-size:13.5px;line-height:1.6;">${escapeHtml(item.simple)}</div>
           <div class="flex-between mt-12">
             <button class="btn btn-outline btn-sm" id="btn-open-full-glossary">Ver glosario completo →</button>
             <button class="btn btn-primary btn-sm" id="btn-close-term">Entendido</button>
           </div>`
        );
        document.getElementById('btn-close-term')?.addEventListener('click', closeModal);
        document.getElementById('btn-open-full-glossary')?.addEventListener('click', () => openHelpCenterModal('glossary'));
      }
    });
  });

  host.querySelector('#btn-help-tour')?.addEventListener('click', () => {
    openHelpCenterModal('tour');
  });

  host.querySelector('#btn-help-hide')?.addEventListener('click', () => {
    setGuideModeEnabled(false);
    syncGuideToggleButton();
    renderContextualHelpBanner(viewKey);
  });
}

export function syncGuideToggleButton() {
  const btn = document.getElementById('btn-toggle-guide');
  if (!btn) return;
  const on = isGuideModeEnabled();
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = on ? '💡 Guía: ON' : '💡 Guía: OFF';
}

export function openHelpCenterModal(initialTab = 'tour') {
  const renderTab = (tab) => {
    const tourHtml = `
      <div class="banner banner-info mb-12" style="font-size:13px;">
        <strong>Cómo funciona ProyectIntake en 5 pasos simples:</strong> cada proyecto recorre 5 fases ordenadas para que nada se quede en un correo y todo salga a producción probado y documentado.
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${[
          { step: '1. Pedir (Admisión)', view: 'intake', desc: 'Un departamento describe su problema y el beneficio. PMO y TI filtran si es Carril Ligero o Flujo Completo.' },
          { step: '2. Acordar (Alcance y Requisitos)', view: 'm2', desc: 'Se firma el Acta de Proyecto (qué entra y qué no) y se escriben requisitos claros sin palabras ambiguas.' },
          { step: '3. Planificar (Gantt, Capacidad y Riesgos)', view: 'timeline', desc: 'Se ponen fechas realistas respetando las 35h/sem del desarrollador, costes internos y plan de riesgos.' },
          { step: '4. Construir (Kanban, Scrum y Control de Cambios)', view: 'board', desc: 'Se ejecutan tareas día a día. Si surge una idea nueva en mitad del proyecto, entra por el Escudo de Cambios.' },
          { step: '5. Validar y Cerrar (UAT, SHA-256, Handoff y Adopción)', view: 'uat', desc: 'Los usuarios prueban la app, firman el visto bueno, se certifica la versión con SHA-256 y se mide su uso real.' },
        ]
          .map(
            (s) => `
          <div class="card" style="padding:10px 12px;margin:0;display:flex;justify-content:space-between;align-items:center;gap:12px;">
            <div>
              <strong style="color:var(--blue-text);">${s.step}</strong>
              <div class="muted" style="font-size:12.5px;margin-top:2px;">${s.desc}</div>
            </div>
            <button type="button" class="btn btn-outline btn-sm btn-tour-go" data-view="${s.view}">Ir →</button>
          </div>`
          )
          .join('')}
      </div>
    `;

    const glossaryHtml = `
      <div style="display:grid;grid-template-columns:1fr;gap:8px;max-height:420px;overflow-y:auto;padding-right:4px;">
        ${GLOSSARY.map(
          (g) => `
          <div style="padding:9px 11px;border:1px solid var(--border);border-radius:6px;background:var(--bg-subtle);">
            <strong style="color:var(--text-primary);font-size:13px;">${escapeHtml(g.term)}</strong>
            <div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px;">${escapeHtml(g.simple)}</div>
          </div>`
        ).join('')}
      </div>
    `;

    openModal(
      '🎓 Centro de Ayuda Rápida y Glosario',
      `
      <div class="flex mb-12" style="gap:8px;">
        <button type="button" class="btn btn-sm ${tab === 'tour' ? 'btn-primary' : 'btn-outline'}" id="help-tab-tour">🗺️ Tour en 5 Pasos</button>
        <button type="button" class="btn btn-sm ${tab === 'glossary' ? 'btn-primary' : 'btn-outline'}" id="help-tab-glossary">📖 Glosario sin tecnicismos (${GLOSSARY.length})</button>
      </div>
      ${tab === 'tour' ? tourHtml : glossaryHtml}
      `
    );

    document.getElementById('help-tab-tour')?.addEventListener('click', () => renderTab('tour'));
    document.getElementById('help-tab-glossary')?.addEventListener('click', () => renderTab('glossary'));
    document.querySelectorAll('.btn-tour-go').forEach((b) => {
      b.addEventListener('click', () => {
        closeModal();
        navigate(b.dataset.view);
      });
    });
  };

  renderTab(initialTab);
}
