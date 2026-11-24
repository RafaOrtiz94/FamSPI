# Registro de fase 1 · Contabilidad general (núcleo)

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Versión | `fam-erp` **sin commit**: migraciones ERP-001 y ERP-002, API, web y pruebas |
| Estado | **Núcleo construido y probado en el ambiente local (E1.1 a E1.4).** E1.5 a E1.7 pendientes. Ninguna ejecución formal |

## 1. Qué se construyó

| Épica | Entregable | Estado |
|---|---|---|
| E1.1 | Plan de cuentas y centros de costo: jerarquía, naturaleza, cuentas de control, protección de cuentas usadas, desactivar en lugar de borrar | ✅ (con plan borrador) |
| E1.2 | Ejercicios y períodos: apertura de 12 + 1, cierre sin borradores, reapertura con motivo auditado | ✅ |
| E1.3 | Asientos: borrador, edición propia, contabilización con número, reversa enlazada, apertura; controles C1 a C5, C8, C10 a C12 y C16 en la base | ✅ (faltan los recurrentes) |
| E1.4 | Libro diario, libro mayor y balance de comprobación con exportación CSV e impresión | ✅ (falta el comparativo) |
| E1.5 | Saldos iniciales migrados desde Oracle | ❌ Pendiente (requiere la Fase 0) |
| E1.6 | Interfaz contable con Oracle y conciliación automática | ❌ Pendiente (requiere la Fase 0) |
| E1.7 | Asientos automáticos de viáticos del SPI por API | ❌ Pendiente |
| – | Bitácora de auditoría, usuarios y roles, doble factor | ✅ |
| – | Pantalla de inicio con los 16 módulos del ERP (iconos grandes, estado por rol y fase, fichas de los módulos por construir), CC-ERP-003 | ✅ (`OQ-ERP-UI-002_*`) |

## 2. Validación realizada

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | Suite de la API: 3 archivos, **30 pruebas** (controles C1 a C16, acceso, reportes con un caso controlado) | 30/30 PASS, estable en 3 corridas | `evidencias/fase1/OQ-ERP-API_vitest_20261122T131707.json` |
| OQ | Recorrido en navegador (compilación de producción, 1440 px y tablet) con los 5 roles de prueba: 33 capturas | PASS tras corregir DEV-ERP-001 a 003 | `evidencias/fase1/OQ-ERP-*.png` |
| OQ | Verificación en la base local: disparadores, privilegios, numeración sin huecos, cuadre global, 0 violaciones de segregación, auditoría | PASS | `evidencias/fase1/OQ-ERP-DB-001_verificacion_base_20261122T131757.log` |
| OQ | TypeScript estricto en API y web, compilación de producción | PASS | `evidencias/fase1/OQ-ERP-QA-001_tipos_y_compilacion_20261122T131707.log` |

**Recorrido en navegador (resumen):**

1. Ingreso (`OQ-ERP-SEC-001_01_ingreso.png`).
2. El jefe contable configura el doble factor (`OQ-ERP-SEC-002_01_jefe_configura_doble_factor.png`). La captura muestra el secreto de una cuenta de demostración local que no existe en ningún otro ambiente.
3. Inicio del jefe contable (`OQ-ERP-UI-001_01_inicio_jefe_contable.png`) y del contador (`OQ-ERP-UI-001_02_inicio_contador.png`).
4. La contadora registra un asiento: primero descuadrado, luego cuadrado y guardado (`OQ-ERP-GL-001_02` a `_04`).
5. El jefe contabiliza un borrador de otra persona (`OQ-ERP-GL-002_01` y `_02`).
6. Reversa enlazada con motivo (`OQ-ERP-GL-003_01` y `_02`).
7. Rechazo de contabilizar en un período cerrado y reapertura con motivo (`OQ-ERP-PER-001_02` y `_03`).
8. El jefe no puede contabilizar lo propio (`OQ-ERP-SEC-003_01`), y TI no ve la contabilidad (`OQ-ERP-SEC-003_02`).
9. Libros, balance, auditoría, plan de cuentas y usuarios.

## 3. Desviaciones, observaciones y cambios

- **DEV-ERP-001** (menor, presentación de tablas), **DEV-ERP-002** (mayor, la pantalla seguía mostrando datos tras cerrar sesión) y **DEV-ERP-003** (menor, redacción). Las tres están cerradas.
- **Defectos encontrados por las pruebas automáticas antes del recorrido** (no llegaron a ninguna ejecución registrada): el balance devolvía "0" en lugar de "0.00" en un saldo inicial nulo. Se corrigió forzando `numeric(18,2)` en todos los importes de los reportes.
- **Instrumento de prueba:**
  - una aserción esperaba el mensaje de PostgreSQL en inglés y el servidor responde en español; se compara contra los dos;
  - la prueba de reportes compartía cuentas con la de controles y su saldo inicial se mezclaba; ahora usa un plan aislado (prefijo 8).
- **Entorno:**
  - `dev-local.sh` quedaba esperando porque `pg_ctl` heredaba la salida; se redirigió;
  - detener esa tarea detuvo también PostgreSQL, que se reinició sin pérdida de datos.

## 4. Riesgos revisados

| Riesgo | Cambio |
|---|---|
| R-01, R-02, R-04 a R-08, R-12 | Controles implementados y probados (preliminar) |
| R-03 | Nuevo: el dueño de la base puede desactivar disparadores. Control en IQ |
| R-09, R-10, R-13, R-15 | Sin cambio: abiertos |

## 5. Pendientes

1. Commit, etiqueta y OQ formal en staging (requiere IQ).
2. E1.5 a E1.7, y asientos recurrentes y balance comparativo.
3. URS-ERP-RPT-004: comparar el CSV con la pantalla.
4. PQ: cierre de prueba en paralelo con Oracle.

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
