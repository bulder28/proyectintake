// Catálogo guiado de Causas Cotidianas por Categoría para Módulo 1 (Admisión / Intake)
// Permite solicitar una nueva app en 3 clics sin tener que redactar desde cero.

export const TIME_SAVED_OPTIONS = [
  '2–5 horas/semana (tareas administrativas repetitivas)',
  '5–10 horas/semana (eliminación de papel y hojas Excel)',
  '10–20 horas/semana (automatización de procesos del departamento)',
  'Más de 20 horas/semana (impacto en varios turnos o planta)',
  'Reducción del 30–50% en tiempos de respuesta o parada',
];

export const VALUE_ADDED_OPTIONS = [
  'Datos y KPIs en tiempo real sin esperar cierres manuales',
  'Trazabilidad completa de principio a fin (quién, qué y cuándo)',
  'Única fuente de verdad compartida entre turnos y departamentos',
  'Acceso móvil desde planta / taller sin depender de papel',
  'Informes y actas automáticas listas para Dirección y auditorías',
  'Priorización clara y menos interrupciones por correo o chat',
];

export const RISK_MITIGATION_OPTIONS = [
  'Elimina errores manuales de transcripción y hojas Excel duplicadas',
  'Evita paradas no planificadas de maquinaria o equipos críticos',
  'Garantiza cumplimiento normativo (ISO, PRL, OCA y auditorías)',
  'Evita trabajar con versiones obsoletas de planos o documentos',
  'Reduce la dependencia de una sola persona (conocimiento retenido)',
  'Previene descuadres de stock, costes o entregas fuera de plazo',
];

export const UAT_PROFILE_CHIPS = [
  'Jefe de Mantenimiento',
  'Técnicos Turno Mañana/Tarde',
  'Jefe de Ingeniería',
  'Proyectistas CAD',
  'Responsable de Operaciones',
  'Operarios de Almacén / Planta',
  'Administración / Compras',
  'Finanzas / Control de Gestión',
  'Calidad / PRL',
  'RR.HH.',
  'Dirección / PMO',
];

export const PRELIM_COMMENT_PRESETS = [
  'Validado con el equipo operativo: confirman el problema a diario y la necesidad de digitalizar el proceso.',
  'Revisado con los responsables de turno: existe alto volumen de trabajo manual en papel/Excel que retrasa la operativa.',
  'Confirmada disponibilidad de usuarios del departamento para participar en pruebas UAT antes de la salida a producción.',
  'Alineado con los objetivos del área para reducir errores, esperas y dependencia de correos informales.',
];

export const INTAKE_CATEGORIES = [
  {
    id: 'mantenimiento',
    label: '🔧 Mantenimiento Industrial y Equipos (GMAO)',
    deptKeywords: ['mant', 'gmao', 'planta', 'sat', 'clima', 'frio'],
    defaultUsers: ['Jefe de Mantenimiento', 'Técnicos Turno Mañana/Tarde'],
    causes: [
      {
        id: 'mant_preventivo',
        label: 'Control de mantenimiento preventivo y calendario de paradas',
        title: 'Planificador de Mantenimiento Preventivo y Paradas',
        problem:
          'Las revisiones preventivas de equipos, enfriadoras y líneas críticas se llevan en hojas Excel o calendarios sueltos, provocando olvidos, falta de historial técnico y paradas imprevistas.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[2],
        riskMitigation: RISK_MITIGATION_OPTIONS[1],
        affectedDepts: 1,
      },
      {
        id: 'mant_averias',
        label: 'Partes de avería digitales y órdenes de trabajo (OT)',
        title: 'Gestión Digital de Partes de Avería y Órdenes de Trabajo',
        problem:
          'Los avisos de avería llegan por teléfono, WhatsApp o papel sin prioridad clara ni registro de tiempos de reparación, dificultando saber qué está pendiente en cada turno.',
        timeSaved: TIME_SAVED_OPTIONS[4],
        valueAdded: VALUE_ADDED_OPTIONS[3],
        riskMitigation: RISK_MITIGATION_OPTIONS[1],
        affectedDepts: 2,
      },
      {
        id: 'mant_repuestos',
        label: 'Control de stock de repuestos críticos y alertas de mínimo',
        title: 'Control de Repuestos Críticos y Alertas de Stock Mínimo',
        problem:
          'El consumo de repuestos de mantenimiento no se descuenta en tiempo real, ocasionando roturas de stock justo cuando ocurre una avería urgente y compras de emergencia más costosas.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
      {
        id: 'mant_lecturas',
        label: 'Registro digital de lecturas de climatización / equipos',
        title: 'App de Lecturas e Inspecciones Diarias de Equipos',
        problem:
          'Los técnicos anotan temperaturas, presiones y consumos en formularios en papel que luego deben pasarse manualmente a ordenador, perdiendo trazabilidad e historial de tendencias.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[3],
        riskMitigation: RISK_MITIGATION_OPTIONS[0],
        affectedDepts: 1,
      },
      {
        id: 'mant_contratas',
        label: 'Gestión de contratas externas, SAT y revisiones OCA',
        title: 'Portal de Seguimiento de Contratas, SAT y Revisiones Reglamentarias',
        problem:
          'Los certificados de revisiones reglamentarias (OCA), garantías y visitas de técnicos externos se guardan en correos dispersos sin alertas previas de vencimiento.',
        timeSaved: TIME_SAVED_OPTIONS[0],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 1,
      },
    ],
  },
  {
    id: 'ingenieria',
    label: '📐 Ingeniería, Planos CAD y Proyectos Técnicos',
    deptKeywords: ['ing', 'proy', 'cad', 'disen', 'tecnic'],
    defaultUsers: ['Jefe de Ingeniería', 'Proyectistas CAD'],
    causes: [
      {
        id: 'ing_planos',
        label: 'Control de versiones de planos CAD/BIM y aprobaciones',
        title: 'Control de Revisiones de Planos CAD y Aprobación Técnica',
        problem:
          'Los planos circulan por carpetas compartidas y correos sin control estricto de revisión vigente, generando riesgo de fabricar o montar con una versión obsoleta.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[3],
        affectedDepts: 2,
      },
      {
        id: 'ing_certificaciones',
        label: 'Seguimiento de certificaciones de obra, hitos y proveedores',
        title: 'Gestor de Certificaciones de Obra e Hitos de Ingeniería',
        problem:
          'El avance de partidas, certificaciones de subcontratas y desviaciones de plazo se consolidan manualmente cada mes en hojas de cálculo propensas a errores.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
      {
        id: 'ing_bom',
        label: 'Gestión de listas de materiales (BOM) y cambios de diseño (ECN)',
        title: 'Control de Listas de Materiales (BOM) y Cambios de Ingeniería',
        problem:
          'Las modificaciones técnicas de diseño no se comunican de forma estructurada a compras y producción, provocando compras de componentes equivocados y retrabajos.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[2],
        riskMitigation: RISK_MITIGATION_OPTIONS[3],
        affectedDepts: 3,
      },
      {
        id: 'ing_dosieres',
        label: 'Generación de dosieres técnicos y fichas de entrega a cliente',
        title: 'Portal de Dosieres Técnicos y Documentación As-Built',
        problem:
          'Recopilar manuales, esquemas eléctricos, certificados y protocolos para cada proyecto consume horas administrativas repetitivas al cierre de cada entrega.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[4],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 1,
      },
      {
        id: 'ing_fat',
        label: 'Protocolos digitales de ensayos y pruebas FAT en fábrica',
        title: 'Registro Digital de Ensayos y Pruebas FAT',
        problem:
          'Los protocolos de prueba en banco de ensayos se rellenan a mano y se escanean en PDF, impidiendo explotar datos de calidad o emitir certificados automáticos.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[4],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 1,
      },
    ],
  },
  {
    id: 'operaciones',
    label: '📦 Producción, Almacén y Logística',
    deptKeywords: ['oper', 'log', 'alm', 'prod', 'fab'],
    defaultUsers: ['Responsable de Operaciones', 'Operarios de Almacén / Planta'],
    causes: [
      {
        id: 'op_albaranes',
        label: 'Digitalización de albaranes, recepción y etiquetado QR',
        title: 'Portal de Recepción de Mercancías y Etiquetado QR',
        problem:
          'Los albaranes de entrada se registran en papel y se transcriben tarde al ERP, generando descuadres de inventario y falta de visibilidad sobre material recién llegado.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[3],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
      {
        id: 'op_inventario',
        label: 'Control de inventario en tiempo real y ubicaciones de almacén',
        title: 'Control de Inventario y Trazabilidad por Ubicación',
        problem:
          'Los movimientos internos entre almacén y líneas de montaje no quedan registrados al instante, generando búsquedas manuales y diferencias en los recuentos periódicos.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 1,
      },
      {
        id: 'op_fabricacion',
        label: 'Seguimiento de órdenes de fabricación y cuellos de botella',
        title: 'Panel de Seguimiento de Órdenes de Producción en Planta',
        problem:
          'No existe visibilidad en tiempo real del estado de cada pedido en las estaciones de trabajo, obligando a preguntar presencialmente en taller para responder al cliente.',
        timeSaved: TIME_SAVED_OPTIONS[3],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
      {
        id: 'op_expediciones',
        label: 'Planificación de expediciones, muelles de carga y envíos',
        title: 'Gestor de Expediciones, Cargas y Entregas',
        problem:
          'La coordinación de transportistas, documentación de envío y confirmación de salida se realiza por correo y hojas compartidas con frecuentes solapamientos.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[2],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
      {
        id: 'op_incidencias_prov',
        label: 'Registro de incidencias de proveedores y devoluciones',
        title: 'Gestión de Incidencias y Reclamaciones a Proveedores',
        problem:
          'Las piezas defectuosas o entregas incompletas se reclaman por correo sin histórico consolidado por proveedor ni seguimiento de abonos o reposiciones.',
        timeSaved: TIME_SAVED_OPTIONS[0],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
    ],
  },
  {
    id: 'finanzas',
    label: '📊 Administración, Finanzas y Compras',
    deptKeywords: ['fin', 'adm', 'comp', 'contab', 'fact'],
    defaultUsers: ['Finanzas / Control de Gestión', 'Administración / Compras'],
    causes: [
      {
        id: 'fin_aprobacion_compras',
        label: 'Flujo de aprobación digital de pedidos de compra y facturas',
        title: 'Flujo Digital de Solicitudes y Aprobación de Compras',
        problem:
          'Las solicitudes de compra y conformidades de facturas se aprueban por correo o firma en papel, causando retrasos en pagos y falta de control presupuestario previo.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[0],
        affectedDepts: 3,
      },
      {
        id: 'fin_conciliacion',
        label: 'Conciliación automática de extractos bancarios y gastos',
        title: 'Automatización de Conciliación Bancaria y Notas de Gasto',
        problem:
          'El punteo manual de movimientos bancarios, tarjetas y tickets de viaje consume jornadas completas cada cierre mensual y genera errores de imputación.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[0],
        affectedDepts: 1,
      },
      {
        id: 'fin_presupuestos',
        label: 'Control de presupuestos, desviaciones y centros de coste',
        title: 'Cuadro de Control Presupuestario y Desviaciones por Proyecto',
        problem:
          'El cruce entre presupuesto aprobado y gasto real se prepara manualmente al final del mes, detectando sobrecostes demasiado tarde para corregirlos.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[4],
        riskMitigation: RISK_MITIGATION_OPTIONS[5],
        affectedDepts: 2,
      },
      {
        id: 'fin_contratos',
        label: 'Control de contratos, vencimientos y renovaciones',
        title: 'Repositorio de Contratos con Alertas de Renovación',
        problem:
          'Los contratos de servicios, alquileres y licencias están dispersos sin avisos automáticos de preaviso, provocando renovaciones tácitas no deseadas.',
        timeSaved: TIME_SAVED_OPTIONS[0],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 2,
      },
    ],
  },
  {
    id: 'rrhh',
    label: '👥 RR.HH., Turnos, Fichajes y Formación',
    deptKeywords: ['rrhh', 'human', 'pers', 'turn', 'fich'],
    defaultUsers: ['RR.HH.', 'Dirección / PMO'],
    causes: [
      {
        id: 'rrhh_vacaciones',
        label: 'Gestión de vacaciones, ausencias, bajas y cuadrantes de turnos',
        title: 'Portal de Vacaciones, Ausencias y Cuadrantes de Turnos',
        problem:
          'Las peticiones de vacaciones y cambios de turno se gestionan por correo y hojas Excel separadas, dificultando controlar la cobertura mínima por equipo.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[2],
        riskMitigation: RISK_MITIGATION_OPTIONS[0],
        affectedDepts: 3,
      },
      {
        id: 'rrhh_fichajes',
        label: 'Control horario, fichajes y validación de horas extra',
        title: 'Gestión Digital de Fichajes, Jornadas y Horas Extra',
        problem:
          'La revisión mensual de marcajes, incidencias de fichaje y horas extra requiere consolidación manual entre encargados y administración de personal.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[4],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 3,
      },
      {
        id: 'rrhh_formacion',
        label: 'Plan de formación, matriz de polivalencia y carnets PRL',
        title: 'Matriz de Polivalencia y Alertas de Certificaciones PRL',
        problem:
          'No existe una vista única de qué empleados tienen vigentes sus autorizaciones (carretillas, trabajos en altura, gases fluorados, PRL) y cuándo caducan.',
        timeSaved: TIME_SAVED_OPTIONS[0],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 2,
      },
      {
        id: 'rrhh_onboarding',
        label: 'Altas de personal, entrega de EPIs y material corporativo',
        title: 'Checklist de Incorporaciones y Control de Entrega de EPIs',
        problem:
          'Las altas de nuevos trabajadores requieren coordinar accesos IT, vestuario, EPIs y formación por correos sueltos sin constancia centralizada de entrega.',
        timeSaved: TIME_SAVED_OPTIONS[0],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 3,
      },
    ],
  },
  {
    id: 'calidad',
    label: '✅ Calidad, Seguridad (PRL) y Auditorías ISO',
    deptKeywords: ['calid', 'prl', 'segur', 'iso', 'aud'],
    defaultUsers: ['Calidad / PRL', 'Responsable de Operaciones'],
    causes: [
      {
        id: 'cal_nc',
        label: 'Gestión de no conformidades (NC), acciones correctivas y 8D',
        title: 'Gestor de No Conformidades (NC) y Acciones Correctivas CAPA',
        problem:
          'Las no conformidades y planes de acción se siguen en Excel sin recordatorios de vencimiento ni evidencia fotográfica vinculada para auditorías ISO 9001.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[4],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 2,
      },
      {
        id: 'cal_auditorias',
        label: 'Checklists digitales de inspección y auditorías internas',
        title: 'App de Inspecciones de Calidad y Auditorías 5S / ISO',
        problem:
          'Las inspecciones en planta se rellenan en papel y requieren pasarlas a limpio para generar el informe de hallazgos y seguimiento de cierre.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[3],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 1,
      },
      {
        id: 'cal_prl',
        label: 'Reporte rápido de incidentes PRL y condiciones inseguras',
        title: 'Canal Rápido de Notificación de Incidentes y Riesgos PRL',
        problem:
          'Los casi-accidentes y condiciones inseguras en planta no siempre se comunican a tiempo por falta de un formulario ágil accesible desde cualquier puesto.',
        timeSaved: TIME_SAVED_OPTIONS[4],
        valueAdded: VALUE_ADDED_OPTIONS[3],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 3,
      },
      {
        id: 'cal_calibracion',
        label: 'Control de calibración de equipos de medida e instrumentación',
        title: 'Plan de Calibración y Certificados de Instrumentación',
        problem:
          'Los vencimientos de calibración de manómetros, termómetros y analizadores se controlan manualmente con riesgo de usar equipos fuera de plazo en ensayos.',
        timeSaved: TIME_SAVED_OPTIONS[0],
        valueAdded: VALUE_ADDED_OPTIONS[1],
        riskMitigation: RISK_MITIGATION_OPTIONS[2],
        affectedDepts: 2,
      },
    ],
  },
  {
    id: 'datos',
    label: '🔗 Sustituir Excel, Informes, Integraciones y Paneles',
    deptKeywords: ['ti', 'it', 'sist', 'dato', 'dir', 'pmo'],
    defaultUsers: ['Dirección / PMO', 'Responsable de Operaciones'],
    causes: [
      {
        id: 'dat_excel',
        label: 'Sustituir hojas Excel complejas y compartidas por una app web',
        title: 'Digitalización de Hoja Excel Crítica en Aplicación Web Interna',
        problem:
          'El departamento depende de un archivo Excel compartido que se bloquea, pierde fórmulas y no permite trabajar a varios usuarios simultáneamente con control de cambios.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[2],
        riskMitigation: RISK_MITIGATION_OPTIONS[0],
        affectedDepts: 1,
      },
      {
        id: 'dat_dashboard',
        label: 'Cuadro de mando con KPIs en tiempo real para seguimiento',
        title: 'Panel de Indicadores (KPIs) en Tiempo Real del Departamento',
        problem:
          'Preparar los indicadores semanales o mensuales exige cruzar manualmente ficheros de varios sistemas, consumiendo horas y llegando tarde a las reuniones de decisión.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[4],
        affectedDepts: 2,
      },
      {
        id: 'dat_sync',
        label: 'Conectar sistemas existentes para evitar doble tecleo de datos',
        title: 'Integración Automática entre Sistemas Corporativos (Cero Doble Tecleo)',
        problem:
          'Los mismos datos se introducen manualmente en dos o más herramientas distintas cada día, generando duplicidades, errores de copia y pérdida de productividad.',
        timeSaved: TIME_SAVED_OPTIONS[2],
        valueAdded: VALUE_ADDED_OPTIONS[0],
        riskMitigation: RISK_MITIGATION_OPTIONS[0],
        affectedDepts: 2,
      },
      {
        id: 'dat_portal',
        label: 'Portal interno para centralizar peticiones que hoy van por email/chat',
        title: 'Portal Interno de Solicitudes y Seguimiento del Departamento',
        problem:
          'Las peticiones internas llegan desordenadas por correo electrónico, llamadas y chat sin saber su estado, responsable ni prioridad real.',
        timeSaved: TIME_SAVED_OPTIONS[1],
        valueAdded: VALUE_ADDED_OPTIONS[5],
        riskMitigation: RISK_MITIGATION_OPTIONS[4],
        affectedDepts: 2,
      },
    ],
  },
];

export function guessCategoryForDepartment(deptName = '') {
  const norm = String(deptName)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  for (const cat of INTAKE_CATEGORIES) {
    if (cat.deptKeywords.some((kw) => norm.includes(kw))) return cat.id;
  }
  return INTAKE_CATEGORIES[0].id;
}
