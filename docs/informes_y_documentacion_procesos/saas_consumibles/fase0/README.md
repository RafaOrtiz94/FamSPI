# FAM LabControl · Fase 0: Descubrimiento y diseño

- **Inicio:** 21/11/2026 · **Plan:** [PLAN_EJECUCION_FAM-LabControl.md](../PLAN_EJECUCION_FAM-LabControl.md) §6, Fase 0 (peso 8 %).
- **Ubicación temporal:** esta carpeta vive en el repositorio del SPI hasta que se cree `fam-labcontrol`. Al activarse el proyecto, se mueve a `fam-labcontrol/docs/fase0/`, y `agents/` pasa a `.claude/agents/`.

## Estado de los entregables

| # | Entregable | Archivo | Hecho por TI | Falta | Estado |
|---|---|---|---|---|---|
| 1 | 2 clientes piloto (D2) | [acta_seleccion_pilotos.md](acta_seleccion_pilotos.md) · [scripts/candidatos_piloto.js](scripts/candidatos_piloto.js) | Criterios C1–C9, acta y consulta de solo lectura | Ejecutar la consulta (requiere `gcloud auth login`); el SM elige; firman el SM y el GM | ⏳ Bloqueado: personas |
| 2 | Acuerdo de tratamiento de datos | [acuerdo_tratamiento_datos_borrador.md](acuerdo_tratamiento_datos_borrador.md) | Borrador técnico con exclusión de datos de pacientes, medidas y subencargados | Revisión de Legal; firma con los pilotos | ⏳ Bloqueado: Legal |
| 3 | Modelo de configuración | [modelo_configuracion_cliente.md](modelo_configuracion_cliente.md) | Asistente de 6 pasos con origen de cada campo, alertas por defecto, roles y 6 casos | Validar con el usuario clave de cada piloto | ⏳ Bloqueado: pilotos |
| 4 | ADR-001, ADR-002, ADR-003 | [ADR-001](ADR-001_datos_multicliente_rls.md) · [ADR-002](ADR-002_integracion_spi.md) · [ADR-003](ADR-003_pwa_push_ios.md) | Escritos y contrastados con el código del SPI; RLS probada en PostgreSQL 17 | Aprobación del EITOH de ADR-001 y ADR-003 (las rutas de ADR-002 ya están aceptadas) | 🟡 Por aprobar |
| 5 | Contrato OpenAPI v0 | [openapi_labcontrol_bridge_v0.yaml](openapi_labcontrol_bridge_v0.yaml) | 13 rutas y 17 esquemas con campos reales del SPI; valida contra OpenAPI 3.1 | – | ✅ Listo |
| 6 | Bocetos de las 5 pantallas y del asistente | [bocetos/index.html](bocetos/index.html) · [guia_prueba_usabilidad.md](guia_prueba_usabilidad.md) | Bocetos interactivos responsive (móvil y escritorio, modo oscuro), escaneo, avisos, guía de iOS; guía de prueba de 5 tareas | 4 sesiones con usuarios de los pilotos (≥ 4/5 tareas sin ayuda) | ⏳ Bloqueado: pilotos |
| 7 | Línea base de precisión | [linea_base_precision.md](linea_base_precision.md) | Línea base general (38–44 %, WAPE 74–88 %) y método fijo M1 | Medición por piloto (requiere los pilotos y gcloud) | ⏳ Bloqueado: 1 y gcloud |
| 8 | Infraestructura (GCP, Neon, dominio, Secret Manager) | [checklist_infraestructura.md](checklist_infraestructura.md) | Decisiones y comandos listos, sin credenciales | Ejecutar después de la propuesta firmada (genera costo) | ⏳ Bloqueado: activación |

**Adicionales (adelantan la Fase 1):**

- [sql/LC-001_lc_meta_core_rls.sql](sql/LC-001_lc_meta_core_rls.sql): borrador de la primera migración, aplicado dos veces sin errores (idempotente) y con la prueba de fuga entre tenants en verde.
- [agents/](agents/): las 9 definiciones `lc-*.md` con sus criterios.

## Validación WHO

- **Registro de la fase:** [validacion/fases/FASE_0.md](../validacion/fases/FASE_0.md).
- **Paquete vigente:** `validacion/entregables/VAL-LC_Paquete_Validacion_v0.1.docx`.

## Avance de la Fase 0 según la regla del plan (§7)

Un entregable a medias cuenta 0.

- **Hoy:** 1 de 8 entregables completos (OpenAPI) → **1 % del proyecto** (de los 8 % de la Fase 0).
- **Con la aprobación de los ADR:** 2 de 8 → **2 %**.
- Los otros 6 entregables tienen hecha la parte técnica; lo que falta son firmas, Legal, sesiones con usuarios y la ejecución en la nube.

## Hallazgos del código del SPI que cambian el diseño

1. **`consumable_file_lines.equipment_id` es el modelo de equipo**, no el equipo físico. LabControl liga producto → modelo → equipo físico, y pide repartir el consumo si hay dos equipos del mismo modelo (ADR-002).
2. **El catálogo no tiene GTIN.** El escaneo GS1 se resuelve con `catalog.gtin_map` en LabControl: precarga más aprendizaje en el primer escaneo, verificado por soporte (ADR-002).
3. **El saldo de la línea se calcula en el servicio del SPI**, no está en una columna. LabControl lo lee por `/balance` y nunca lo recalcula (ADR-001).
4. **El pedido del SPI es mensual** (`period` AAAA-MM). El pedido sugerido se envía como pedido del período o como extra si ya se envió (ADR-002).
5. **Hay dos fuentes de techo** (`consumable_file_lines.max_units` y `delivery_ceiling_line`). Se usa la del expediente, que es la que valida los pedidos (ADR-001).
6. **`dispatchOrder` ya corre en una transacción.** El evento `labcontrol.dispatch.created` se encola dentro de ella, sin riesgo de despacho sin evento (ADR-002).
7. **El staging local está vacío** (0 clientes, sin la migración 350). No sirve para los pilotos ni para la línea base; hay que repoblarlo antes de la Fase 1.

## Hallazgos de usabilidad

*(Se llenan después de las sesiones de la [guía](guia_prueba_usabilidad.md).)*

| Hallazgo | Usuarios | Decisión | Corregido en el boceto |
|---|---|---|---|
| | | | |

## Siguientes pasos (en orden)

1. **EITOH:** `gcloud auth login`, luego ejecutar [scripts/candidatos_piloto.js](scripts/candidatos_piloto.js) y aprobar ADR-001 y ADR-003.
2. **Sales Manager:** elegir los pilotos con los criterios del acta; GM firma.
3. **Legal:** revisar el acuerdo de tratamiento de datos.
4. **EITOH + SM:** 4 sesiones de usabilidad con los pilotos.
5. **EITOH:** línea base por piloto con el método M1.
6. Con la propuesta firmada: ejecutar el checklist de infraestructura, crear `fam-labcontrol` y empezar la Fase 1.
