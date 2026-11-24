# VAL-LC-07 · Protocolo de cualificación de operación (OQ)

| Campo | Valor |
|---|---|
| Estado | **Primera OQ formal ejecutada el 22/11/2026** sobre `fam-labcontrol` etiqueta `v0.2.0-oq` (commit `ceda3d0`), Fases 1 y 2: 87/87 + fuga 9/9. Se repite al cierre de cada fase |
| Entorno | Staging (rama `staging` de Neon + Cloud Run staging) con la versión candidata etiquetada en git |
| Regla | El resultado real se registra tal cual. Si no coincide con el esperado, se abre una desviación (VAL-LC-01 §7); nunca se ajusta el esperado |

## Procedimiento general de cada prueba

1. Registrar la versión (commit o etiqueta), el entorno, quién ejecuta y la fecha.
2. Preparar los datos de prueba (tenants de demostración `demo-a`, `demo-b`, `demo-c`).
3. Ejecutar los pasos. Capturar la UI cuando la función tiene pantalla; la terminal solo si no la tiene.
4. Comparar con el criterio de aceptación de la URS.
5. Guardar la evidencia en `evidencias/faseN/<ID>_<fecha>.*` y regenerar el manifiesto.

## Pruebas y estado (generado desde requisitos.yaml)

<!-- TABLA:OQ -->
| Prueba | Requisito | Criterio de aceptación | Estado | Evidencia |
|---|---|---|---|---|
| OQ-LC-SEC-001 | URS-LC-SEC-001 | Prueba de fuga con 9 casos PASS y 0 tablas con tenant_id sin RLS forzada, en cada despliegue. | PASS | evidencias/oq-formal-v0.2.0/OQ-LC-SEC-001_20261122T004910.log |
| OQ-LC-SEC-001-API (fuga por cada endpoint) | URS-LC-SEC-001 | Prueba de fuga con 9 casos PASS y 0 tablas con tenant_id sin RLS forzada, en cada despliegue. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-SEC-002 | URS-LC-SEC-002 | Un administrador sin segundo factor no puede iniciar sesión; evento registrado. | Preliminar PASS | evidencias/fase1/OQ-LC-SEC-002_03_movil_pide_codigo_en_cada_ingreso.png |
| OQ-LC-SEC-002-API (bloqueo y revocación) | URS-LC-SEC-002 | Un administrador sin segundo factor no puede iniciar sesión; evento registrado. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-SEC-003 | URS-LC-SEC-003 | Matriz rol × acción probada; toda acción no permitida responde 403 y se registra. | Preliminar PASS | evidencias/fase1/OQ-LC-SEC-003_movil_mi_equipo_corregido.png |
| OQ-LC-SEC-003-API (matriz rol × acción) | URS-LC-SEC-003 | Matriz rol × acción probada; toda acción no permitida responde 403 y se registra. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INT-002 | URS-LC-SEC-004 | Peticiones sin token, con firma inválida o vencida reciben 401; cliente no habilitado recibe 403. | Preliminar PASS | evidencias/fase1/OQ-LC-INT-002_jest_spi_bridge_20261121T115809.json |
| OQ-LC-LIS-002 | URS-LC-PRIV-001 | Archivo con columnas de identificación es rechazado y registrado; esquema de base sin columnas de paciente (inspección). | Pendiente | – |
| OQ-LC-INV-001 | URS-LC-DI-001 | UPDATE y DELETE sobre inv.movements son rechazados por la base; la reversa conserva el original. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-SEC-001 (C8) | URS-LC-DI-002 | Cada escritura genera registro en audit.logs; DELETE sobre audit.logs por la aplicación es denegado. | PASS | evidencias/oq-formal-v0.2.0/OQ-LC-SEC-001_20261122T004910.log |
| OQ-LC-AUD-001 | URS-LC-DI-002 | Cada escritura genera registro en audit.logs; DELETE sobre audit.logs por la aplicación es denegado. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INT-003 | URS-LC-DI-003 | Reenviar la misma operación N veces produce un solo registro; el SPI responde con el resultado original. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-DI-004 (tipos timestamptz/date) | URS-LC-DI-004 | Inspección del esquema (timestamptz / date) y prueba de visualización en dos zonas. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-CFG-001 (asistente de 6 pasos guarda en base) | URS-LC-CFG-001 | Un cliente piloto queda configurado con el asistente de 6 pasos en menos de 30 minutos. | Preliminar PASS | evidencias/fase1/OQ-LC-CFG-001_04_verificacion_base_20261121T115203.log |
| OQ-LC-INT-001 | URS-LC-CFG-002 | Los datos precargados coinciden con el SPI (comparación campo a campo) y muestran su origen. | Preliminar PASS | evidencias/fase1/OQ-LC-INT-001_01_movil_asistente_paso1_precarga_spi.png |
| OQ-LC-INV-004 | URS-LC-CFG-003 | Escenario de dos procesos sobre un equipo: saldos independientes y existencias únicas correctas. | Pendiente | – |
| OQ-LC-REC-001 | URS-LC-INV-001 | Cada despacho del SPI genera una recepción pendiente con sus líneas; si el despacho no trae lote, LabControl exige lote y vencimiento al recibir y nunca registra envases sin lote (CC-LC-009). | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-REC-003 (lote obligatorio si el despacho no lo trae) | URS-LC-INV-001 | Cada despacho del SPI genera una recepción pendiente con sus líneas; si el despacho no trae lote, LabControl exige lote y vencimiento al recibir y nunca registra envases sin lote (CC-LC-009). | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-REC-002 | URS-LC-INV-002 | La recepción confirmada actualiza consumable_dispatch_receipts.status en el SPI. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INV-002 | URS-LC-INV-003 | Escaneo de un kit recibido descuenta 1 envase del lote correcto; lote o vencimiento no coincidentes generan advertencia. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INV-003 | URS-LC-INV-004 | Consulta de conciliación sin diferencias sobre los datos del piloto durante un mes. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INV-005 | URS-LC-INV-005 | Con dos lotes, la apertura sugiere el de vencimiento más próximo. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INV-006 | URS-LC-INV-006 | Un ajuste sin motivo es rechazado; el ajuste queda como movimiento con motivo y autor. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-CONS-001 | URS-LC-CONS-001 | Cálculo coincide con el recálculo manual en un caso de prueba controlado. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-PRED-001 | URS-LC-PRED-001 | Inspección de forecast.values y forecast.metrics tras una corrida. | Pendiente | – |
| OQ-LC-ALR-001 (motor — umbrales | URS-LC-ALR-001 | Cada tipo dispara con su umbral en un escenario controlado y respeta destinatario, horario y escalamiento. | Preliminar PASS | evidencias/fase3/OQ-LC-F3_vitest_api_20261122T012152.json |
| OQ-LC-ALR-001 (centro de avisos en pantalla) | URS-LC-ALR-001 | Cada tipo dispara con su umbral en un escenario controlado y respeta destinatario, horario y escalamiento. | Preliminar PASS | evidencias/fase3/OQ-LC-ALR-001_01_centro_avisos_movil.png |
| OQ-LC-ALR-002 (reglas por cliente y permisos) | URS-LC-ALR-001 | Cada tipo dispara con su umbral en un escenario controlado y respeta destinatario, horario y escalamiento. | Preliminar PASS | evidencias/fase3/OQ-LC-ALR-002_01_reglas_movil.png |
| OQ-LC-PUSH-001a (emisor — sin topic a Apple | URS-LC-PUSH-001 | Push recibido y abierto en 2 iPhone reales y 1 Android; tasa de entrega ≥ 95 %. | Preliminar PASS | evidencias/fase3/OQ-LC-F3_vitest_api_20261122T012152.json |
| OQ-LC-PUSH-001b (recepción en 2 iPhone y 1 Android reales) | URS-LC-PUSH-001 | Push recibido y abierto en 2 iPhone reales y 1 Android; tasa de entrega ≥ 95 %. | Pendiente | – |
| OQ-LC-ORD-001 (caso de cálculo controlado | URS-LC-ORD-001 | Casos de cálculo controlados coinciden; una cantidad mayor al saldo es rechazada por LabControl y por el SPI. | Preliminar PASS | evidencias/fase3/OQ-LC-F3_vitest_api_20261122T012152.json |
| OQ-LC-ORD-001 (explicación | URS-LC-ORD-001 | Casos de cálculo controlados coinciden; una cantidad mayor al saldo es rechazada por LabControl y por el SPI. | Preliminar PASS | evidencias/fase3/OQ-LC-ORD-001_02_sugerido_con_explicacion.png |
| OQ-LC-ORD-002 (aprobación → un solo pedido en el SPI aunque falle el primer intento; seguimiento de estado) | URS-LC-ORD-002 | Ciclo pedido → despacho → recepción completo desde LabControl en un piloto. | Preliminar PASS | evidencias/fase3/OQ-LC-F3_vitest_api_20261122T012152.json |
| OQ-LC-ORD-002 (bridge del SPI — saldo | URS-LC-ORD-002 | Ciclo pedido → despacho → recepción completo desde LabControl en un piloto. | Preliminar PASS | evidencias/fase3/OQ-LC-ORD-002_jest_spi_bridge_20261122T012152.json |
| OQ-LC-ORD-002 (recorrido en pantalla y auditoría) | URS-LC-ORD-002 | Ciclo pedido → despacho → recepción completo desde LabControl en un piloto. | Preliminar PASS | evidencias/fase3/OQ-LC-ORD-002_03_verificacion_spi_y_auditoria_20261122T012038.log |
| OQ-LC-UI-002 | URS-LC-UI-002 | axe sin violaciones AA; capturas en 3 anchos; estados con icono y texto. | Pendiente | – |
| OQ-LC-PWA-001 | URS-LC-PWA-001 | Instalada en iPhone y Android; escaneo sin red se sincroniza una sola vez. | Pendiente | – |
| OQ-LC-PWA-001a (manifest | URS-LC-PWA-001 | Instalada en iPhone y Android; escaneo sin red se sincroniza una sola vez. | Preliminar PASS | evidencias/fase1/OQ-LC-PWA-001_build_produccion_20261121T115622.log |
| OQ-LC-PERF-001 | URS-LC-PERF-001 | Lighthouse CI dentro de umbrales en cada versión. | Pendiente | – |
| OQ-LC-INF-001 (roles sin superusuario ni BYPASSRLS) | URS-LC-INF-001 | SELECT current_user devuelve lc_app_login; rolbypassrls = false; sin secretos en el repositorio (escaneo). | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-INT-004 | URS-LC-INT-001 | Un despacho nuevo aparece tras la siguiente sincronización (cada 5 min); reejecutar no duplica; tras una caída se recupera desde el último cursor. | PASS | evidencias/oq-formal-v0.2.0/OQ-FORMAL_vitest_20261122T004829.json |
| OQ-LC-CRE-001 (API LabControl contra ERP simulado) | URS-LC-ORD-003 | ERP bloqueado → 409 CREDIT_BLOCKED, pedido en borrador; excepción vigente → se envía; ERP caído → se envía con credit_status erp_unreachable; SPI con bandera → 409 CREDIT_BLOCKED y ROLLBACK. | Preliminar PASS | evidencias/credito/OQ-LC-CRE_vitest_api_20261122T184500.json |
| OQ-LC-CRE-002 (SPI createOrder y puente) | URS-LC-ORD-003 | ERP bloqueado → 409 CREDIT_BLOCKED, pedido en borrador; excepción vigente → se envía; ERP caído → se envía con credit_status erp_unreachable; SPI con bandera → 409 CREDIT_BLOCKED y ROLLBACK. | Preliminar PASS | evidencias/credito/OQ-LC-CRE_jest_spi_20261122T184500.json |
| OQ-LC-CRE-001-UI (bloqueado) | URS-LC-ORD-003 | ERP bloqueado → 409 CREDIT_BLOCKED, pedido en borrador; excepción vigente → se envía; ERP caído → se envía con credit_status erp_unreachable; SPI con bandera → 409 CREDIT_BLOCKED y ROLLBACK. | Preliminar PASS | evidencias/credito/OQ-LC-CRE-001_01_labcontrol_pedido_bloqueado_por_credito.png |
| OQ-LC-CRE-001-UI (con excepción) | URS-LC-ORD-003 | ERP bloqueado → 409 CREDIT_BLOCKED, pedido en borrador; excepción vigente → se envía; ERP caído → se envía con credit_status erp_unreachable; SPI con bandera → 409 CREDIT_BLOCKED y ROLLBACK. | Preliminar PASS | evidencias/credito/OQ-LC-CRE-001_02_labcontrol_pedido_enviado_con_excepcion.png |
<!-- /TABLA:OQ -->

## Detalle de pruebas ya especificadas

### OQ-LC-SEC-001 · Aislamiento entre tenants

- **Script:** [scripts/prueba_fuga_tenants.sql](scripts/prueba_fuga_tenants.sql), ejecutado con [scripts/ejecutar_prueba_fuga_local.sh](scripts/ejecutar_prueba_fuga_local.sh).
- **Casos:**

  | Caso | Comprobación |
  |---|---|
  | C1 | Con el cliente A activo, `SELECT` sobre sedes solo devuelve la sede de A |
  | C2 | Con el cliente A activo, `SELECT` sobre clientes devuelve 1 fila (la propia) |
  | C3 | `UPDATE` de una fila de B no afecta ninguna fila |
  | C4 | `DELETE` de una fila de B no afecta ninguna fila |
  | C5 | `INSERT` con el identificador de B queda rechazado |
  | C6 | Sin cliente activo no se ve ninguna sede |
  | C7 | Sin cliente activo no se ve ningún cliente |
  | C8 | La aplicación no puede borrar la auditoría |
  | C9 | No hay ninguna tabla con identificador de cliente sin RLS forzada |

- **Aceptación:** 9 PASS / 0 FAIL.
- **Ejecución preliminar (Fase 0, sobre el borrador LC-001):** 9/9 PASS. No cuenta para la liberación. La ejecución formal se hace en la Fase 1 sobre la migración de la línea base, y se repite en cada despliegue (CI).
