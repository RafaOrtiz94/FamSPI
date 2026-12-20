# VAL-LC-05 · Cualificación de diseño (DQ)

| Campo | Valor |
|---|---|
| Estado | En ejecución · Fase 0 revisada por TI el 21/11/2026 · Pendiente de aprobación |
| Alcance | Arquitectura, modelo de datos, integración, PWA/push y UI. Cada módulo agrega su sección de DQ antes de programarse |
| Criterio de aceptación | Cada requisito tiene un elemento de diseño que lo cubre, revisado contra el código real del SPI cuando hay integración, sin hallazgos abiertos de severidad crítica |

## DQ-01 · Modelo de datos multicliente, inmutabilidad y auditoría

- **Diseño revisado:** [ADR-001](../fase0/ADR-001_datos_multicliente_rls.md) y borrador [LC-001](../fase0/sql/LC-001_lc_meta_core_rls.sql).
- **Cubre:** SEC-001, SEC-002, PRIV-001, DI-001, DI-002, DI-004, INV-004, INV-006, CONS-001.
- **Verificación de diseño:**
  - borrador LC-001 aplicado dos veces sin error (idempotencia);
  - prueba de fuga preliminar 9/9 PASS ([evidencia](evidencias/fase0/OQ-LC-SEC-001_20261121T110135.log));
  - la tabla de correspondencia con el SPI se construyó leyendo las migraciones reales (236, 350, 353, 126, 163, 305, 345, 007, 122).
- **Hallazgos:** ninguno abierto. El primer intento de la prueba registró 7/9 por un defecto del script de prueba, no del diseño ([DEV-LC-001](registros/desviaciones.md)).
- **Resultado:** cubre los requisitos · revisado por TI.

## DQ-02 · Modelo de configuración y roles

- **Diseño revisado:** [modelo_configuracion_cliente.md](../fase0/modelo_configuracion_cliente.md).
- **Cubre:** SEC-003, CFG-001, CFG-003, ALR-001.
- **Verificación:** los 6 casos del modelo se contrastan con la estructura del SPI. Por ejemplo, el caso 2 (dos equipos del mismo modelo) se derivó del hallazgo de que `consumable_file_lines.equipment_id` es el modelo.
- **Pendiente:** validación con los usuarios clave de los pilotos (bloqueado hasta la decisión D2).
- **Resultado:** cubre los requisitos · revisado por TI · **pendiente de validación con usuarios**.

## DQ-03 · Integración SPI ↔ LabControl

- **Diseño revisado:** [ADR-002](../fase0/ADR-002_integracion_spi.md) y [OpenAPI v0](../fase0/openapi_labcontrol_bridge_v0.yaml).
- **Cubre:** SEC-004, DI-003, CFG-002, INV-001, INV-002, ORD-002, INT-001.
- **Verificación:**
  - contrato válido OpenAPI 3.1, con prefijo aprobado, Idempotency-Key en los 4 POST y seguridad OIDC + HMAC ([evidencia](evidencias/fase0/DQ-LC-INT-001_20261121T110158.log));
  - puntos de enganche confirmados en el código del SPI: `dispatchOrder` usa una transacción explícita, y el outbox tiene un patrón de prefijo de eventos que se reutiliza.
- **Hallazgos de diseño incorporados:**
  - catálogo sin GTIN → `catalog.gtin_map`;
  - pedido mensual → pedido del período o extra;
  - saldo calculado por el servicio → se lee por `/balance`.
- **Resultado:** cubre los requisitos · rutas aceptadas por el EITOH (21/11/2026).

## DQ-04 · Medición de precisión

- **Diseño revisado:** [linea_base_precision.md](../fase0/linea_base_precision.md) (método M1).
- **Cubre:** PRED-002 (y PRED-001 parcialmente; el detalle va en la DQ de la Fase 5).
- **Resultado:** cubre los requisitos · revisado por TI.

## DQ-05 · PWA, push en iOS y UI

- **Diseño revisado:** [ADR-003](../fase0/ADR-003_pwa_push_ios.md) y [bocetos](../fase0/bocetos/index.html).
- **Cubre:** PUSH-001, PWA-001, UI-001, UI-002, PERF-001, INV-003, INV-005, ORD-001.
- **Verificación:** recorrido de los bocetos en 390 × 844 y 1280 × 800, y en modo oscuro.

  | # | Evidencia | Muestra |
  |---|---|---|
  | 1 | [Inicio (móvil)](evidencias/fase0/DQ-LC-UI-001_01_movil_inicio.png) | Tarjetas de acción, cobertura, aviso de push |
  | 2 | [Escaneo y recepción](evidencias/fase0/DQ-LC-UI-001_02_movil_escaneo_recepcion.png) | Lectura con lote, vencimiento y validación contra el despacho |
  | 3 | [Guía iOS](evidencias/fase0/DQ-LC-UI-001_03_movil_guia_ios.png) | Instalación en 3 pasos para habilitar push |
  | 4 | [Pedido sugerido](evidencias/fase0/DQ-LC-UI-001_04_movil_pedido_sugerido.png) | Explicación del cálculo y saldo |
  | 5 | [Mi laboratorio (escritorio)](evidencias/fase0/DQ-LC-UI-001_05_escritorio_mi_laboratorio.png) | Mapa de áreas, tanque de cobertura |
  | 6 | [Asistente](evidencias/fase0/DQ-LC-UI-001_06_escritorio_asistente_paso1.png) | Origen de cada dato (SPI / sugerido / cliente) |
  | 7 | [Inventario, versión observada](evidencias/fase0/DQ-LC-UI-001_07_escritorio_inventario_oscuro.png) | **Observación DQ-OBS-001:** lotes simultáneos se superponen en la línea de tiempo y ocultan el lote FEFO |
  | 8 | [Inventario corregido](evidencias/fase0/DQ-LC-UI-001_08_escritorio_inventario_oscuro_corregido.png) | Un carril por lote; FEFO visible |

- **Hallazgos:** DQ-OBS-001, corregido en el boceto el mismo día; registrado en [control de cambios CC-LC-001](registros/control_cambios.md).
- **Pendiente:** prueba de usabilidad con usuarios (DQ-LC-UI-002, criterio ≥ 4/5 tareas sin ayuda).
- **Resultado:** cubre los requisitos · revisado por TI · **pendiente de usabilidad con usuarios**.

## DQ-06 · Infraestructura y continuidad

- **Diseño revisado:** [checklist_infraestructura.md](../fase0/checklist_infraestructura.md) y PLAN §10.
- **Cubre:** CONT-001, INF-001.
- **Resultado:** cubre los requisitos · revisado por TI · la ejecución corresponde a la IQ (Fase 1).

## DQ-07 · Implementación de la Fase 1 (decisiones de diseño detallado)

**Revisado por TI el 21/11/2026.**

| Decisión | Requisito | Por qué | Verificación |
|---|---|---|---|
| Login con RLS: políticas `memberships_scope` y `tenants_scope` (cada usuario ve solo sus membresías), **sin** funciones con `BYPASSRLS` | SEC-001, SEC-003 | Ningún rol de la base puede saltarse la separación entre clientes | Prueba de roles: 0 con superusuario o `BYPASSRLS` |
| Auditoría por trigger `audit.log_change()` en todas las tablas `core`, sin hashes ni secretos | DI-002 | Imposible "olvidar" auditar un endpoint | Prueba: `INSERT`/`UPDATE` auditados con usuario y valores; 0 secretos en la auditoría |
| TOTP RFC 6238 propio (sin dependencias), con secreto cifrado AES-256-GCM | SEC-002 | Menos dependencias (S9); vectores oficiales del RFC | 5 vectores de RFC 6238 + 1 de RFC 4226 |
| Bloqueo tras 5 intentos fallidos durante 15 minutos; misma respuesta para correo inexistente y contraseña errónea | SEC-002 | Fuerza bruta y enumeración de usuarios | Pruebas de API |
| Revocación por `token_version` y validación de membresía activa en cada petición | SEC-003 | Quitar un acceso tiene efecto inmediato | Pruebas de API |
| Precarga del asistente: valida que cada recurso del SPI sea del cliente **antes** de pedir sus techos | CFG-002, SEC-001 | Corrección encontrada al revisar el propio código (ver FASE_1 §3) | Prueba: expediente de otro cliente → 400 |
| Migraciones con checksum: se rechaza una migración aplicada que cambió | IQ-LC-DB-002 | Integridad de la línea base | Prueba de API |
| Bridge del SPI apagado por defecto (404) y fail-closed en producción sin cuenta de servicio | SEC-004 | Desplegar el SPI no expone nada hasta habilitarlo | 11 pruebas Jest |

## DQ-08 · Inventario inteligente (Fase 2)

**Revisado por TI el 21/11/2026.**

| Decisión | Requisito | Por qué | Verificación |
|---|---|---|---|
| Una sola fuente de existencias: `inv.movements` inmutable (trigger, también para el dueño) y vista `inv.stock` con `security_invoker` | DI-001, INV-004, SEC-001 | Imposible editar la historia; la vista no salta la RLS | Pruebas: UPDATE/DELETE rechazados; suma de la vista = suma de movimientos |
| Toda salida con bloqueo por (cliente, producto, lote, ubicación) y control de negativos | INV-004 | Dos personas no pueden abrir el último kit a la vez | Prueba "nunca deja existencias negativas" |
| Clave de idempotencia única por movimiento; el escaneo sin red se encola con su clave | DI-003, PWA-001 | Un reenvío no duplica | Prueba de reenvío con la misma clave → 200 duplicado |
| Recepciones por consulta periódica al SPI (enmienda 1 del ADR-002) y respuesta al SPI con el servicio del QR | INV-001, INV-002, INT-001 | No tocar `dispatchOrder`; una sola lógica de recepción en el SPI | Job idempotente; 17 pruebas Jest del bridge |
| Envases como unidad de inventario; conversión a unidades del expediente solo al informar al SPI | INV-002 | El laboratorio cuenta cajas, no determinaciones | Prueba: 900/600/1600 unidades enviadas al SPI |
| FEFO con confirmación explícita para abrir otro lote; estabilidad desde la apertura según el catálogo | INV-003, INV-005 | Evitar vencidos sin bloquear la operación | Pruebas y recorrido en navegador |
| GTIN aprendido en el primer escaneo como `pendiente`; solo soporte lo verifica; los dígitos sueltos de 8/12 cifras son lotes | INV-003 | Catálogo sin GTIN (hallazgo de la Fase 0); evitar mapeos falsos (DEV-LC-004) | Pruebas GS1 y de inventario |
| Consumo conciliado = aperturas + faltantes de conteo, con `balance_ok` | CONS-001 | Las cargas, préstamos y reversas no son consumo (DEV-LC-005) | Prueba con préstamo, reversa y conteo inicial |
| Los jobs pueden listar clientes (política `tenants_jobs_list`) pero no leer sus datos sin `app.tenant_id` | SEC-001 | Recorrer clientes sin otorgar `BYPASSRLS` | Prueba: la app ve 0 clientes; los jobs ven todos pero 0 movimientos sin tenant |

## DQ-09 · Alertas, push y pedido sugerido (Fase 3)

**Revisado por TI el 22/11/2026.** Requisitos: URS-LC-ALR-001, PUSH-001, ORD-001, ORD-002.

| Decisión | Requisitos | Por qué | Cómo se verifica |
|---|---|---|---|
| Migración LC-004: esquemas `alerts`, `push` y `orders` con RLS activada y forzada; auditoría por trigger en reglas y pedidos sugeridos | SEC-001, DI-002 | Mismo modelo de aislamiento que las fases 1 y 2 | Prueba C9 (toda tabla con `tenant_id` tiene RLS forzada); aislamiento por API en `alerts-orders.test.ts` |
| Reglas por cliente con valores por defecto del modelo de configuración (6 tipos). Evento con `dedup_key` único: la misma alerta no se repite | ALR-001 | El laboratorio decide qué y a quién avisar; no saturar | Pruebas: cada tipo dispara con su umbral; segunda ejecución no crea avisos |
| Horario de silencio evaluado en la zona horaria del cliente: el aviso queda en la app y el push se programa para el fin del silencio. Escalamiento al administrador de una alerta crítica sin leer | ALR-001 | Respeto del descanso sin perder avisos urgentes | Pruebas de silencio que cruza la medianoche y de escalamiento a las 24 h; verificación en base del recorrido (push programado a las 07:00) |
| Push con claves VAPID propias; sin `topic` hacia Apple; TTL 24 h (crítica) o 4 h; 404/410 desactiva la suscripción; varios avisos del mismo tipo en 15 min → una notificación | PUSH-001 | Reglas de ADR-003 y de los servicios de push | Pruebas con el envío simulado; recepción en dispositivos reales: pendiente (requiere HTTPS) |
| Canal correo registrado como omitido hasta elegir proveedor | ALR-001 | No dejar entregas pendientes para siempre | Verificación en base: `skipped · sin proveedor de correo` |
| Pedido sugerido en envases: consumo diario (aperturas + faltantes de conteo, 30 días) × (entrega + 30 días) + z·σ·√entrega − existencias − recepciones pendientes − pedidos en camino; redondeo hacia arriba; tope por saldo del contrato. Un producto en varios procesos se pide al que vence primero y tiene saldo | ORD-001 | Misma base de consumo que DEV-LC-005; explicable al usuario (U3) | Caso controlado: 12,385 → 13 → tope 10; recálculo con 8 en camino → 3 |
| Aprobación → `POST /processes/{id}/orders` con `Idempotency-Key = suggestion:<id>`; si falla, queda `failed` y se puede reintentar sin duplicar; el job de despachos actualiza saldo y estado | ORD-002 | El SPI es la fuente de verdad; reintentos seguros | Prueba con fallo del SPI y reintento: un solo pedido; seguimiento `spi_status` |
| En el SPI: endpoints de saldo, pedido y estado en el bridge; `getBaseConsumptionMap` exportado (sin cambiar su lógica); usuario técnico por variable de entorno | ORD-002, INT-001 | No reimplementar reglas del SPI | 7 pruebas Jest nuevas (24/24 del bridge) |

## Resumen de la DQ de la Fase 0

| Sección | Requisitos | Revisado por TI | Validación con usuarios | Aprobación |
|---|---|---|---|---|
| DQ-01 | 9 | ✅ | NA | Pendiente |
| DQ-02 | 4 | ✅ | Pendiente | Pendiente |
| DQ-03 | 7 | ✅ | NA | Rutas aceptadas · campos pendientes |
| DQ-04 | 1–2 | ✅ | NA | Pendiente |
| DQ-05 | 8 | ✅ | Pendiente | Pendiente |
| DQ-06 | 2 | ✅ | NA | Pendiente |

**Sin diseño todavía:** URS-LC-LIS-001 y URS-LC-PRED-001. Su DQ se hace al inicio de las Fases 4 y 5, como está previsto.

## Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Propietario del proceso (Sales Manager) | | | |
| Calidad | | | |
