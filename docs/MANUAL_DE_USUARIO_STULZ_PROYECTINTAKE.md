# Manual de Usuario · STULZ ProyectIntake

> **¿A quién va dirigido este manual?**
> A cualquier persona de **STULZ** que utilice la plataforma en su día a día: jefes de departamento (Mantenimiento, Ingeniería, Producción, Operaciones, Finanzas, RR. HH., Calidad), técnicos, usuarios que prueban aplicaciones y Dirección / PMO. Está redactado en lenguaje claro, paso a paso y sin tecnicismos informáticos.

---

## 1. ¿Para qué sirve STULZ · ProyectIntake?

**STULZ · ProyectIntake** es el espacio único de trabajo donde se gestionan todas las solicitudes, proyectos, cronogramas, tareas y entregas internas de la empresa. Su objetivo es:

* **Sustituir correos, llamadas y hojas Excel sueltas** por un único lugar ordenado donde todo el mundo ve el estado real en tiempo real.
* **Respetar los plazos y la carga real del equipo**, evitando prometer fechas imposibles o introducir cambios imprevistos sin acordarlo antes.
* **Separar el espacio de cada departamento**, para que cada responsable vea únicamente sus proyectos y tareas sin ruido de otras áreas.
* **Garantizar que cada entrega funcione de verdad**, validada por los usuarios finales antes de ponerse en marcha y acompañada de manuales y formación.

**Recorrido completo de un proyecto:**
`1. Admisión (Pedir y aprobar)` → `2. Alcance (Acordar qué entra)` → `3. Planificación (Fechas, costes y riesgos)` → `4. Ejecución (Kanban, Lista Excel y Cambios)` → `5. Validación y Cierre (Pruebas UAT, Entrega y Uso Real)`

---

## 2. Acceso, Perfiles y Contraseña

### 2.1 Cómo entrar y salir
1. Al abrir la aplicación aparecerá la **pantalla de acceso corporativo STULZ**.
2. Introduce tu **correo corporativo** (por ejemplo, `nombre@stulz`) y tu **contraseña**.
3. Pulsa **`INICIAR SESIÓN →`**.
4. Cuando termines tu jornada, pulsa el botón **`SALIR`** en la esquina superior derecha para cerrar tu sesión de forma segura.

**Cambiar tu contraseña personal:** Entra en **`Configuración`** (en el menú lateral izquierdo), busca la tarjeta **Rotación de Contraseña Personal**, escribe tu contraseña actual y tu nueva contraseña (mínimo 8 caracteres) y pulsa **`ROTAR CONTRASEÑA`**.

### 2.2 Qué puede hacer cada perfil
| Perfil | Quién lo usa | Qué ve y qué puede hacer |
| :--- | :--- | :--- |
| **Departamento Solicitante** | Jefes de área (Mantenimiento, Ingeniería, Operaciones, etc.) y usuarios de pruebas | Solo ve los proyectos, cronogramas, formularios y tareas de **su propio departamento**. Puede pedir nuevas aplicaciones, confirmar el Acta de Proyecto, priorizar requisitos, pedir cambios, comentar tareas, ejecutar pruebas UAT y firmar la aceptación final. |
| **Equipo Técnico / Ejecución** | Personal encargado de planificar y construir la solución | Evalúa viabilidad y horas, construye el cronograma Gantt, gestiona el Tablero Kanban, la Lista Excel, los Sprints, el análisis de cambios y el traspaso final. No puede firmar la aprobación en nombre del departamento que pidió la app. |
| **PMO / Dirección (Administrador)** | Dirección, Oficina de Proyectos y Administradores | Tiene visión global de **todos los departamentos**, puede filtrar el inicio por área, gestionar usuarios y departamentos, configurar reglas, objetivos estratégicos (OKRs) y desbloquear cualquier fase del proyecto. |

---

## 3. Conoce tu Pantalla Principal y las Ayudas Visuales

### 3.1 La Barra Superior (siempre accesible)
De izquierda a derecha encontrarás:
* **`☰` (Menú):** Contrae o expande la barra lateral izquierda si necesitas más anchura para ver un cronograma o una tabla.
* **`+ CREAR`:** Botón rápido para crear en cualquier momento una **Tarea**, una **Solicitud de Proyecto** o una **Solicitud de Cambio**.
* **`Buscar o comandos... (Ctrl+K)`:** Abre la **Paleta Rápida** para buscar cualquier proyecto, tarea o requisito, o saltar a cualquier pantalla escribiendo dos letras (por ejemplo, escribe `gantt`, `excel`, `wiki` o `sla` y pulsa `Enter`).
* **`GUÍA: ON / OFF`:** Muestra u oculta la franja de ayuda superior en cada pantalla que te explica en 2 líneas *«¿Qué hago aquí?»* según tu perfil.
* **`AUTO-ZOOM: ON / OFF`:** Activa el modo de enfoque inteligente:
  * Al hacer clic o escribir dentro de cualquier tarjeta, formulario o tabla, **ese bloque se resalta y amplía suavemente** mientras atenúa el resto.
  * Además, cada tarjeta tiene un botón **`⤢`** en su esquina superior derecha (o pulsa **`Alt + Z`**) para **ampliar ese panel al 95 % de la pantalla**. Pulsa **`✕ SALIR DE ZOOM`** o **`Esc`** para volver.
* **`⛶ PANTALLA COMPLETA`:** Aprovecha el 100 % del monitor. Cuando está activa, el botón cambia a **`✕ SALIR PANTALLA COMPLETA`** (también puedes pulsar `Esc`).
* **Iconos de utilidad (`?`, `☀/☾`, `🔔`):**
  * **`?`** abre el **Tour Rápido en 5 pasos** y el **Glosario** de términos explicados sin tecnicismos.
  * **`☀ / ☾`** cambia entre **Modo Claro** (blanco STULZ) y **Modo Oscuro** (grafito industrial).
  * **`🔔`** muestra tus alertas y avisos activos.
* **Tu perfil y botón `SALIR`:** Muestra tus iniciales, nombre y el cierre de sesión.

### 3.2 El Menú Lateral Izquierdo
* En la parte superior aparece el **Proyecto Activo** (un desplegable para cambiar rápidamente de proyecto) y una estrella **`☆`** para fijar tus proyectos favoritos en la sección **Destacados**.
* Las pantallas están organizadas en 4 bloques lógicos:
  1. **Planificación:** Resumen, Cronograma Gantt, Calendario Mensual, Analítica, Backlog y Sprints, Requisitos y RTM, Costes y Riesgos, Wiki y Procedimientos.
  2. **Ejecución y Control:** Tablero Kanban, Lista Pro (Excel), Colas SLA y Control de Cambios.
  3. **Entrega y Cierre (M5):** Pruebas UAT (6 pasos) y Lanzamiento y Acta.
  4. **Cartera y Gobernanza:** Módulo 1 · Admisión, Formularios y Portal, OKRs y Cartera, Plantillas 1-Clic, Automatizaciones, Capacidad del Equipo y Configuración.

### 3.3 Pantalla de Inicio (`Inicio · Mi Perfil`)
Es tu centro de control al entrar:
* Arriba a la derecha puedes filtrar por departamento (si eres Administrador) y acceder en 1 clic a **Desde Plantilla**, **Capacidad** o **`+ NUEVA SOLICITUD`**.
* **Atención inmediata:** Si tienes solicitudes pendientes de revisar, aprobaciones o alertas urgentes, aparecen arriba del todo antes de nada.
* **4 Indicadores clave:** Proyectos Activos, Ejecución de Horas, Capacidad Semanal y Admisión Pendiente.
* Si acabas de empezar con la cartera limpia (`0` proyectos), verás una tarjeta de **Arranque Rápido en 3 pasos** para lanzar tu primer proyecto en segundos.

---

## 4. Paso 1 · Pedir una Nueva Aplicación o Proyecto (Módulo 1 · Admisión)

Toda idea o mejora nueva entra por **`Módulo 1 · Admisión`**. Así nada se pierde en correos ni conversaciones informales.

### 4.1 Cómo rellenar la solicitud en 3 clics (sin escribir)
En el formulario de la izquierda:
1. **Elige el Departamento solicitante:** El sistema selecciona automáticamente la categoría de necesidades habituales de tu área (Mantenimiento, Ingeniería, Producción, Finanzas, RR. HH., Calidad o Sustitución de Excel/Informes).
2. **Elige la Categoría y la Causa cotidiana:** En los desplegables aparecen más de 30 motivos habituales (por ejemplo: *Control de mantenimiento preventivo y calendario de paradas*, *Control de versiones de planos CAD*, *Digitalización de albaranes*, *Sustituir hojas Excel compartidas*, etc.).
3. **Revisa los campos autorrellenados:** Al elegir la causa, el formulario rellena por sí solo:
   * El **Título** y la **Descripción del problema** (puedes ajustarlos si quieres añadir el nombre de una nave o máquina concreta).
   * Los desplegables de **Ahorro de tiempo**, **Valor añadido** y **Mitigación de riesgos** (todos elegibles desde lista).
   * Los **Usuarios finales para pruebas UAT**, con botones rápidos que puedes activar o desactivar en 1 clic.
4. Si el proyecto es **urgente**, marca la casilla **`¿Solicitud urgente?`** e indica obligatoriamente la **Fecha límite requerida**.
5. Pulsa **`GUARDAR BORRADOR DE SOLICITUD`**.

### 4.2 Cómo pasa tu solicitud de Borrador a Proyecto Oficial
En la bandeja de la derecha verás tu solicitud recién creada y los botones disponibles en cada etapa:

1. **Investigación Preliminar (en Borrador):** Pulsa **`+ COMENTARIO INV. PRELIMINAR`**, elige una plantilla rápida (o escribe el comentario de tu equipo confirmando la necesidad) y guarda. Este paso garantiza que la petición está contrastada con el área antes de enviarla.
2. **Enviar a 1ª Revisión:** Pulsa el botón rojo **`ENVIAR A 1ª REVISIÓN`**.
3. **1ª Revisión (Filtro estratégico):** Dirección/PMO revisa si la idea aporta valor y la pasa a 2ª Revisión (o la devuelve con notas si falta información).
4. **2ª Revisión (Viabilidad y Capacidad):** Se estiman las horas necesarias y se confirma disponibilidad real. Aquí el sistema clasifica automáticamente el proyecto:
   * **Carril Ligero (rápido):** Si es de bajo esfuerzo (por defecto ≤ 40 horas y 1 solo departamento), **se aprueba al instante y crea el proyecto oficial** (`PRJ-2026-...`).
   * **Flujo Completo:** Si supera ese umbral o afecta a varios departamentos, pasa al paso final de **`APROBACIÓN EJECUTIVA`**.
5. **Abrir tu proyecto:** En cuanto queda aprobado aparece el botón verde **`ABRIR PRJ-2026-... →`**.

**Atajo con Plantillas 1-Clic:** Si quieres crear directamente un proyecto estándar (Mantenimiento Preventivo GMAO, Control de Planos CAD, Digitalización de Procesos o Infraestructura) con sus hitos y tareas base ya montados, pulsa **`Plantillas 1-Clic`** en el menú lateral, ponle nombre y créalo en un solo clic.

---

## 5. Paso 2 · Acordar el Alcance y los Requisitos (Módulo 2)

Antes de programar o ejecutar nada, entra en **`Requisitos y RTM`** para dejar por escrito qué entra en la primera versión y qué queda fuera:

1. **Acta de Proyecto (Charter):** Resume los objetivos, qué se incluye, las **exclusiones explícitas** (lo que NO entra en esta fase) y las personas implicadas. Pulsa **`Guardar Acta`** y después **`Confirmar Acta`** para sellar el acuerdo.
2. **Catálogo de Requisitos:** Añade cada necesidad clasificándola como *Negocio*, *Historia de Usuario* («Como [puesto], quiero [función], para lograr [resultado]»), *Funcional* o *No Funcional* (por ejemplo, tiempos máximos o seguridad).
   * **Aviso de palabras ambiguas:** Si escribes términos imprecisos como *"rápido"*, *"fácil"* o *"intuitivo"* sin una cifra o criterio comprobable, la pantalla te avisará al momento para evitar malentendidos posteriores.
   * **Lista de 6 comprobaciones:** Marca que cada requisito es necesario, específico, claro, preciso, viable y comprobable.
3. **Priorización (MoSCoW e Impacto vs. Esfuerzo):** Clasifica los requisitos en:
   * **MUST:** Imprescindible para poder arrancar.
   * **SHOULD:** Muy importante.
   * **COULD:** Deseable si sobra tiempo.
   * **WON'T:** Queda fuera de esta versión para una fase futura.
4. **Tabla de Trazabilidad (RTM):** Al final de la página ves en una sola tabla cómo cada requisito aprobado conecta con su diseño, sus tareas y sus pruebas finales para que nada se quede olvidado.

**La Franja de Puerta de Revisión (Gate):** En la parte superior de cualquier pantalla del proyecto verás una barra que te indica exactamente qué falta para pasar a la siguiente fase. Cuando todos los puntos estén en verde, pulsa **`AVANZAR FASE →`**.

---

## 6. Paso 3 · Planificar Fechas, Calendario, Costes y Riesgos (Módulo 3)

### 6.1 Cronograma Gantt y Simulador *What-If* (`Cronograma Gantt`)
* Muestra todas las tareas del proyecto sobre una línea temporal con la marca de **HOY**, los **Hitos de Revisión (`◆`)** y la fecha de **Congelación de Funciones** (tramo final dedicado solo a corregir errores y cerrar bien).
* **Ruta Crítica en rojo:** Las tareas resaltadas en rojo son las que tienen **0 días de margen**; si una de ellas se retrasa 1 día, retrasa la fecha final del proyecto.
* **Dependencias (`Dependencias`):** Permite indicar qué tarea debe terminar antes de que empiece otra (bloqueando automáticamente bucles imposibles).
* **Simulador "¿Qué pasa si…?" (`Simulador What-If`):** Antes de mover una fecha, simula qué pasaría si una tarea se retrasa X días. Verás el impacto exacto en las demás tareas y podrás decidir si **`Aplicar desplazamiento`** o descartarlo sin romper nada.
* **Protección de Capacidad:** Si intentas asignar una tarea en una semana donde el responsable ya superó su tope semanal (por defecto 35 h sumando todos los proyectos activos), el sistema te avisará y te impedirá sobrecargar la agenda.

### 6.2 Calendario Mensual (`Calendario Mensual`)
Muestra todas las tareas, hitos y entregas sobre un calendario de mes clásico. Haz clic en cualquier bloque para abrir su detalle y actualizarlo.

### 6.3 Capacidad del Equipo (`Capacidad Equipo`)
Vista global por semanas de las horas comprometidas de cada persona (en verde, ámbar o rojo) para saber cuándo hay huecos reales antes de fijar entregas.

### 6.4 Costes Internos, Riesgos y Planes (`Costes y Riesgos`)
* **Presupuesto interno:** Calcula las horas estimadas por perfil y su coste interno + gastos de infraestructura, generando la línea base para vigilar desviaciones.
* **Mapa de Riesgos (5×5):** Permite registrar riesgos puntuando **Probabilidad (1–5) × Impacto (1–5)** (Bajo, Moderado, Alto o Crítico). Incluye un botón para **precargar riesgos habituales** en 1 clic.
* **Plan de Comunicación y Calidad:** Define el canal único de seguimiento, guarda enlaces a vídeos cortos de avance (evitando reuniones innecesarias) y fija los criterios objetivos de calidad.

---

## 7. Paso 4 · Gestionar el Día a Día (Módulo 4 · Ejecución y Control)

Tienes **dos formas complementarias** de trabajar con las mismas tareas (cualquier cambio en una se refleja al instante en la otra):

### 7.1 Lista Pro tipo Excel (`Lista Pro (Excel)`)
Ideal para actualizar muchas tareas rápidamente:
* **Edición directa en celda:** Haz clic sobre el **Título**, **Estado**, **Prioridad**, **Componente**, **Responsable**, **Fecha Inicio**, **Fecha Fin** o **Horas Estimadas** y cámbialo al instante (sin abrir ventanas). Pulsa `Enter` o sal de la celda para guardar (verás un destello verde de confirmación); pulsa `Esc` para cancelar.
* **Fila de creación rápida:** En la última fila de la tabla (`+ NUEVA`), escribe el título de una tarea y pulsa **`Enter`** para crearla al momento.
* **Organización avanzada:** Haz clic en cualquier cabecera para **ordenar**, usa **Agrupar por** (*Estado, Fase o Responsable*), elige qué columnas ver con **`COLUMNAS`**, guarda tus filtros favoritos con **`GUARDAR VISTA`**, aplica **acciones en lote** marcando varias casillas o descarga la tabla con **`EXPORTAR EXCEL (.CSV)`**.
* Para ver subtareas o comentarios de una fila, haz clic en su código a la izquierda (por ejemplo, `PRJ-2026-0001-T1 ↗`).

### 7.2 Tablero Kanban Pro (`Tablero (Kanban WIP)`)
* **Arrastra y suelta** tarjetas entre columnas (`Backlog → Listo → En Curso → Code Review → QA Interno → Hecho`).
* **Carriles horizontales (*Swimlanes*):** Usa el desplegable superior para organizar el tablero por filas:
  * **Por Prioridad:** Coloca siempre las tareas **`CRÍTICAS`** arriba del todo en banda roja STULZ.
  * **Por Componente:** Agrupa por subsistema técnico (ej. *Climatización*, *Planos CAD*, *Almacén*).
  * **Por Responsable** o **Por Fase**.
* **Límites WIP y Cuellos de Botella:** Cada columna tiene un límite máximo de trabajo simultáneo para evitar dispersión. Si una columna llega al tope se marca en alerta; haz clic en su contador o en **`LÍMITES WIP`** para ajustarlo.

### 7.3 Panel Lateral de Detalle de una Tarea
Al hacer clic en cualquier tarjeta (en Kanban, Gantt, Calendario o clave en Lista Excel) se abre su panel completo a la derecha:
* **Editar datos o Eliminar:** Modifica descripción, fechas, estado, sprint o pulsa **`ELIMINAR`** si quieres borrarla.
* **Registro de horas (*Timesheets*):** Anota las horas reales dedicadas cada día para ver el avance frente a lo estimado.
* **Subtareas / Checklist:** Divide la tarea en pasos pequeños con barra de porcentaje automático.
* **Adjuntos y Planos:** Vincula planos CAD, manuales o evidencias.
* **Comentarios con `@menciones`:** Pulsa sobre el nombre de un compañero para mencionarlo y dejar conversación trazada dentro de la propia tarea.

### 7.4 Backlog y Sprints (`Backlog y Sprints`)
Si tu proyecto trabaja en ciclos cortos de 2 a 4 semanas, crea aquí cada **Sprint**, asigna tareas y registra en 2 líneas los acuerdos de las reuniones (Planificación, Diario, Revisión con el departamento y Retrospectiva).

### 7.5 Escudo de Control de Cambios (`Control de Cambios`)
Cuando el proyecto ya está en ejecución con alcance cerrado, ninguna petición extra puede colarse por la puerta de atrás:
1. El departamento registra una **Solicitud de Cambio** explicando qué necesita y por qué.
2. El equipo técnico analiza cuántas horas, coste y días de retraso añade (la pantalla muestra automáticamente qué requisitos y pruebas se ven afectados).
3. Negocio / Dirección elige una decisión formal: **Aprobar ampliando plazo**, **Aprobar intercambiando por otro requisito menos prioritario** (la app sugiere candidatos que liberan las horas necesarias) o **Rechazar**.

### 7.6 Colas SLA (`Colas SLA`)
Muestra en una única cola priorizada todas las tareas activas y solicitudes pendientes con su **cuenta atrás de tiempo de respuesta**:
* **EN PLAZO** · **EN RIESGO** (queda menos del 25 % del tiempo) · **VENCIDO**.
* Los administradores pueden ajustar las horas objetivo por prioridad en **`CONFIGURAR OBJETIVOS SLA`**.

---

## 8. Paso 5 · Pruebas con Usuarios, Entrega y Cierre (Módulo 5)

### 8.1 Pruebas de Aceptación de Usuario (`Pruebas UAT (6 Pasos)`)
Antes de dar por buena una aplicación, los usuarios reales del departamento la prueban en situaciones cotidianas:
1. **Paso 1 · Plan y Entorno:** Fija los criterios de aprobación y confirma que el entorno de pruebas es realista.
2. **Paso 2 · Guiones de Prueba:** Crea pasos concretos del trabajo diario (estado inicial, pasos a seguir y resultado esperado). Puedes descargar la **Plantilla Excel (.csv)** o el **Documento Word (.doc)**.
3. **Paso 3 · Participantes:** Registra los empleados del departamento que probarán la herramienta (con distintos niveles de soltura).
4. **Paso 4 · Ejecutar y Reportar Fallos:** Marca cada guión como *Superado* o *Fallido* y abre incidencias en formato único; el técnico las corrige y el usuario las revalida.
5. **Paso 5 · Punto de Control:** Comprueba que los 4 indicadores están en verde (0 defectos críticos abiertos).
6. **Paso 6 · Firma de Aprobación (*Sign-Off*):** El representante del departamento firma la conformidad (con o sin reservas menores con plazo). Sin esta firma, el paso a producción permanece bloqueado.

### 8.2 Lanzamiento, Traspaso, Acta y Adopción (`Lanzamiento y Acta`)
Reúne los 4 cierres finales para que la aplicación funcione sin depender de una sola persona:
1. **Control de Despliegue Seguro:** Confirma las verificaciones previas, la existencia de un **plan de marcha atrás (rollback)** probado y el monitoreo posterior.
2. **Certificación de la Entrega (Huella Digital SHA-256):** Arrastra o selecciona el archivo entregado para generar su huella digital única (sin subir tu archivo fuera del equipo) y comprobar en cualquier momento que nadie ha alterado el paquete entregado.
3. **Paquete de Traspaso (Handoff en 6 bloques):** Revisa propiedad de cuentas, documentación, copias de seguridad probadas, manuales, integraciones y limpieza de accesos temporales, además del periodo de soporte inicial (habitualmente 2 a 4 semanas).
4. **Acta de Aceptación y Gestión del Cambio (Adopción):** Descarga el **Acta de Aceptación en Word** lista para archivo y registra las sesiones de formación, tasa de uso real y mejoras observadas en el departamento antes de marcar el proyecto como **Cerrado**.

---

## 9. Herramientas Complementarias del Día a Día

### 9.1 Formularios y Portal de Autoservicio (`Formularios y Portal`)
* **Izquierda (Portal):** Cualquier usuario del departamento selecciona un formulario (por ejemplo, *Parte de Avería* o *Revisión de Plano CAD*), rellena los campos y pulsa enviar. **Automáticamente aparece una tarjeta con prioridad y SLA en el Tablero Kanban del departamento.**
* **Derecha (Constructor):** Crea tus propios formularios a medida añadiendo campos de texto, desplegables con opciones, números, fechas o casillas, eligiendo en qué proyecto y con qué SLA entrarán.

### 9.2 Base de Conocimiento / Wiki (`Wiki y Procedimientos`)
Tu biblioteca interna de procedimientos de planta, manuales de equipos STULZ, normas CAD, protocolos de seguridad PRL y actas de reunión:
* Filtra por categoría o busca cualquier palabra.
* Crea o edita documentos con **`+ NUEVO DOCUMENTO`** y **vincúlalos directamente a tareas del proyecto** para abrirlas desde el propio procedimiento.

### 9.3 Analítica Predictiva (`Analítica EVM / CFD`)
Pensada para ver la salud real de un proyecto en 10 segundos:
* **Semáforo superior y KPIs:** Te indica si el proyecto va en plazo (`SPI ≥ 1.00`) y dentro de coste (`CPI ≥ 1.00`), el coste previsto al cierre y los días medios por tarea.
* **Gráfico Burndown:** Compara las horas que deberían quedar frente a las que realmente quedan.
* **Velocidad:** Compara horas comprometidas frente a completadas en cada Sprint o fase.
* **Diagrama de Flujo Acumulado (CFD):** Si una banda de color se ensancha mucho, sabes al instante en qué columna se está creando un cuello de botella.
* **Gráfica de Control (*Cycle Time*):** Muestra cuántos días tarda cada tarea y la media móvil para comprobar si el equipo entrega cada vez más rápido.

### 9.4 Automatizaciones No-Code (`Automatizaciones No-Code`)
Crea reglas automáticas sin programar siguiendo el esquema **`CUANDO ocurra X → SI se cumple Y → ENTONCES haz Z`** (por ejemplo: *Cuando una tarea pase a BLOQUEADO → crear alerta crítica inmediata*, o *Cuando todas las tareas de un hito estén en HECHO → aprobar el Hito Gate automáticamente*). Puedes activar, pausar o revisar el historial de ejecuciones en 1 clic.

### 9.5 Objetivos Estratégicos y Roadmap de Cartera (`OKRs y Cartera`)
Permite a Dirección/PMO definir objetivos trimestrales (por ejemplo, *«Reducir paradas no planificadas un 25 %»*), vincular los proyectos de distintos departamentos que contribuyen a cada objetivo y ver en una sola tabla las fechas clave y el avance real de toda la cartera.

### 9.6 Configuración (`Configuración` — Administradores)
* **Departamentos y Usuarios:** Crea nuevos departamentos/espacios aislados y da de alta cuentas `@stulz` asignando a cada persona su rol y departamento.
* **Parámetros de Gobernanza:** Ajusta el límite de horas/departamentos del Carril Rápido, el tope semanal de horas, el porcentaje de alerta de desviación y las palabras ambiguas a detectar.
* **Correo Interno:** Activa o desactiva el envío real de avisos por el correo interno de STULZ.
* **Seguridad y Auditoría:** Comprueba de un vistazo el estado de protección de la plataforma y consulta el historial inmutable de todas las acciones realizadas.

---

## 10. Atajos de Teclado y Preguntas Frecuentes

### Atajos rápidos
| Atajo | Acción |
| :--- | :--- |
| **`Ctrl + K`** | Abrir o cerrar la paleta rápida de búsqueda y comandos |
| **`Alt + Z`** | Ampliar al 95 % el panel/tarjeta con el que estás interactuando |
| **`Esc`** | Salir de Zoom ampliado, cerrar ventana modal, cerrar panel lateral o salir de pantalla completa |
| **`Enter`** | Guardar la celda editada en *Lista Pro (Excel)* o crear nueva tarea en la fila inferior |
| **`Ctrl + Shift + R`** | Recargar la página limpiando caché si se ha actualizado la plataforma |

### Preguntas Frecuentes (FAQ)
* **¿Por qué no puedo enviar mi borrador a 1ª Revisión?**
  Porque falta añadir al menos un comentario en **`+ COMENTARIO INV. PRELIMINAR`** (o falta la fecha límite si marcaste la solicitud como urgente). La propia tarjeta te indica en color amarillo exactamente qué falta.
* **¿Por qué no veo los proyectos de otro departamento?**
  Por privacidad y orden operativo, cada usuario de departamento solo ve su propio espacio. Solo el perfil **PMO / Dirección (Administrador)** tiene visión de todos los departamentos.
* **¿Por qué no me deja avanzar a la siguiente fase del proyecto?**
  Mira la franja superior de **Puerta de Revisión (Gate)**: te lista punto por punto qué requisito falta completar (por ejemplo, confirmar el Acta de Proyecto o firmar las pruebas UAT).
* **¿Por qué no me deja arrastrar una tarjeta a *En Curso* en el Kanban?**
  Porque esa columna ha alcanzado su **límite WIP** máximo. Termina antes una de las tareas en curso o ajusta el límite en **`LÍMITES WIP`**.
* **¿Por qué no me deja poner una tarea nueva en una semana concreta?**
  Porque esa persona superaría su límite semanal de horas sumando todos sus proyectos activos. Consulta **`Capacidad Equipo`** para elegir la siguiente semana disponible.
* **¿Qué hago si surge una idea nueva cuando el proyecto ya está en marcha?**
  Regístrala en **`Control de Cambios`** en lugar de mezclarla directamente en el tablero; así queda claro cuánto tiempo añade y si se amplía la fecha o se intercambia por otra tarea menos prioritaria.
