# Plantilla Oficial — Acta de Aceptación y Entrega-Recepción

> Esta plantilla corresponde exactamente al modelo de 5 bloques exportado automáticamente en **Markdown (`.md`)** y **Word (`.doc`)** por **ProyectIntake**.

---

## 1. Identificación del Proyecto y de las Partes

| Campo | Valor |
| :--- | :--- |
| **Código y Nombre del Proyecto** | `PRJ-YYYY-NNNN` — [Nombre del proyecto] |
| **Fecha de Entrega / Certificación** | YYYY-MM-DD HH:MM UTC |
| **Propietario de Negocio / Sistema** | [Nombre completo] — [Departamento solicitante] |
| **Responsable Técnico Receptor** | [Nombre completo] — [Equipo / Operaciones TI] |
| **Contacto Técnico Saliente** | [Nombre completo] — [Desarrollo Interno] |

---

## 2. Identificación Exacta de la Versión y Entregables

- **Versión exacta entregada:** `vX.Y.Z`
- **Archivo / Paquete principal:** `[nombre-paquete-vX.Y.Z.zip]`
- **Módulos incluidos:** [Lista de módulos funcionales y técnicos]
- **Documentación adjunta:** [Manual de usuario, SDD/OpenAPI, runbooks, informe UAT, dossier de handoff]
- **Hash SHA-256 certificado (NIST FIPS 180-4):** `[64 caracteres hexadecimales]`
- **Fecha y sello de certificación (eIDAS / TSA):** [Proveedor / ID de sello / Fecha UTC]

**Verificación independiente por el receptor:**
- Windows (PowerShell): `Get-FileHash -Algorithm SHA256 ".\[nombre-paquete.zip]"`
- macOS: `shasum -a 256 "[nombre-paquete.zip]"`
- Linux: `sha256sum "[nombre-paquete.zip]"`

---

## 3. Criterios de Aceptación y Resultado de las Pruebas (UAT)

### Criterios previos pactados
- [ ] Inclusión de todas las funciones del alcance acordado.
- [ ] Superación de la lista de pruebas en el entorno definido.
- [ ] Cumplimiento del límite de tiempos de respuesta (`<= [XXX] ms`).
- [ ] Ausencia de defectos bloqueantes o críticos abiertos.

### Resultados por prueba de aceptación
| ID Prueba / RTM | Nombre de la Prueba | Resultado Esperado | Resultado Obtenido | Evidencia / Observaciones |
| :--- | :--- | :--- | :--- | :--- |
| `UAT-001` (`REQ-001`) | [Nombre del guión] | [Comportamiento esperado] | `PASSED` / `RETEST_PASSED` | [Evidencia registrada] |

---

## 4. Reservas, Defectos Pendientes y Riesgos Abiertos (Matriz 5×5)

### Reservas o defectos menores pendientes con plazo
| Reserva / Defecto Menor | Plazo de Corrección | Responsable |
| :--- | :--- | :--- |
| [Descripción o "Sin reservas"] | [YYYY-MM-DD] | [Responsable] |

### Riesgos abiertos y deuda técnica heredada
*(Crítico: 15–25 · Alto: 10–14 · Moderado: 5–9 · Bajo: 1–4)*

| Categoría | Riesgo / Deuda Técnica | Prob. (1–5) × Imp. (1–5) | Nivel | Responsable y Plan de Gestión |
| :--- | :--- | :---: | :---: | :--- |
| `TECHNICAL_DEBT` / `SECURITY` | [Descripción] | `P × I = Score` | `Bajo / Moderado / Alto / Crítico` | [Propietario y plan] |

---

## 5. Resolución, Reglas de Cierre y Cuadro de Firmas

| Perfil | Nombre | Organización | Resolución | Fecha | Firma |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Propietario de Negocio / Sistema** | [Nombre] | [Departamento] | **Aceptado** / **Condicional** | YYYY-MM-DD | |
| **Responsable Técnico Receptor** | [Nombre] | [Operaciones TI] | **Verificado** / **Con excepciones registradas** | YYYY-MM-DD | |
| **Contacto Técnico Saliente** | [Nombre] | [Desarrollo Interno] | **Traspaso entregado** | YYYY-MM-DD | |

### Condiciones posteriores al cierre
- **Soporte post-traspaso:** Periodo acotado de acompañamiento de **[2 a 4 semanas / 1 a 3 meses]** desde la firma para resolver dudas operativas iniciales.
- **Reglas de aceptación:** La puesta en producción sin reservas escritas, o la falta de respuesta fundamentada dentro de los **[10] días hábiles** siguientes a la entrega certificada, implicará la aceptación formal de la versión identificada por su hash SHA-256.
