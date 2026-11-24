# Registro de fase 2 · Inventario inteligente

| Campo | Valor |
|---|---|
| Fechas | Inicio y construcción técnica: 21/11/2026; criterio de salida pendiente (piloto de un mes) |
| Versión | `fam-labcontrol` (migración LC-003) + bridge del SPI (2 rutas nuevas). Sin commits |
| Peso en el avance | 18 % · **Avance logrado: 15 %** (6 de 6 entregables; se retiene 1/6 del peso hasta cumplir el criterio de salida, que exige un piloto real) |
| Avance total del proyecto | **≈ 30 %** (Fase 0: 1 % + Fase 1: 14 % + Fase 2: 15 %) |

## 1. Qué se construyó

| # | Entregable | Dónde | Estado |
|---|---|---|---|
| 1 | Movimientos inmutables, existencias como vista con RLS, FEFO | `migrations/LC-003_inventario.sql`, `src/inventory/movements.ts` | ✅ |
| 2 | Recepción automática desde despachos del SPI y respuesta al SPI | `src/inventory/sync.ts`, job `dispatch-sync`, bridge `GET /dispatches` y `POST /receipts` | ✅ La confirmación se hace en la app con usuario autenticado; el QR del acta sigue siendo el canal de quien no usa LabControl |
| 3 | Apertura de kit por escaneo GS1, control de estabilidad, aprendizaje de GTIN | `src/inventory/gs1.ts`, `/open`, `/scan`, `/gtin`, web `Scanner.tsx` + `ScanSheet.tsx` | ✅ |
| 4 | Conteo rápido por ubicación (también como conteo inicial), ajustes con motivo, traslados, reversas | `/counts`, `/adjustments`, `/transfers`, `/movements/:id/reverse`, web `Count.tsx`, `Inventory.tsx` | ✅ |
| 5 | Pantallas Inicio (tareas reales), Mi laboratorio (tanque de cobertura), Inventario (un carril por lote), Recepciones | `apps/web/src/pages/` | ✅ |
| 6 | Consumo por conciliación | `GET /v1/inventory/consumption` | ✅ (API; la pantalla de informes llega en la Fase 6) |

**Criterio de salida de la Fase 2** (plan §6):

| Condición | Estado |
|---|---|
| Pilotos operando un mes con conciliación sin diferencias | ❌ Sin pilotos (decisión D2 pendiente) |
| Recepción en ≤ 3 toques | ✅ 3 toques: Inicio → despacho → Confirmar, con la ubicación recordada. La primera vez son 4, porque se elige la ubicación |

## 2. Validación realizada en la fase

**Todas las ejecuciones son preliminares:** el código no tiene una línea base etiquetada en git.

| Etapa | ID | Requisitos | Resultado | Evidencia |
|---|---|---|---|---|
| OQ | Suite de la API (7 archivos, 86 pruebas) | INV-001…006, CONS-001, DI-001, DI-003, SEC-001 | 86/86 PASS | `evidencias/fase2/OQ-LC-API_vitest_20261121T123954.json` |
| OQ | Suite del bridge del SPI (17 pruebas) | INV-002, SEC-004, DI-003 | 17/17 PASS | `evidencias/fase2/OQ-LC-INT-002_jest_spi_bridge_20261121T123954.json` |
| OQ | Job `dispatch-sync` ×2 y sin secreto | INV-001, INT-001 | 2 recepciones, 0 duplicados, 401 sin secreto | `OQ-LC-REC-001_job_dispatch_sync_*.log` |
| OQ | Recorrido en navegador: recibir, escanear, FEFO, abrir, contar, cobertura | INV-001…006, CONS-001 | PASS tras corregir DEV-LC-003/004/005 y 4 observaciones de UI | `evidencias/fase2/*.png` |
| OQ | Verificación en base: movimientos con autor, vista = suma, inmutabilidad (también para el dueño), recepción recibida por el SPI | DI-001, INV-002, INV-004 | PASS | `OQ-LC-INV-004_verificacion_base_20261121T123718.log` |

**Calidad:**

- TypeScript estricto sin errores en la API y la web.
- ESLint del SPI limpio.
- Paquete inicial de la web: 101 KB comprimido. El lector de iPhone (ZXing) se carga aparte, solo al escanear.

## 3. Desviaciones, observaciones y cambios

**Desviaciones (cerradas):**

- **DEV-LC-003 (menor):** "Usar el lote FEFO" cerraba la hoja sin abrir.
- **DEV-LC-004 (mayor):** un lote de 8 dígitos se tomó como GTIN y creó un mapeo falso. Incluye la corrección del dato local.
- **DEV-LC-005 (mayor):** la fórmula de consumo trataba cargas por conteo como consumo negativo.

**Observaciones de UI corregidas (CC-LC-007):**

- OQ-OBS-002: ubicación de la recepción propuesta al azar.
- OQ-OBS-003: desborde horizontal en móvil.
- OQ-OBS-004: color "usar primero" con un solo lote.
- OQ-OBS-005: cobertura redondeada hacia abajo (44 en lugar de 45).

**Cambio de diseño (CC-LC-006):** consulta periódica en lugar de eventos (enmienda 1 del ADR-002); URS-LC-INT-001 reformulado.

**Incidencias del entorno de prueba** (no son defectos):

- Varias compilaciones seguidas provocaron que, una vez, quedara en espera otra versión del service worker tras actualizar. Se verificó que tras actualizar no queda ninguna en espera.
- La API reiniciada salió una vez con código 0 al detener la tarea anterior. Se relanzó y se comprobó `/health` antes de capturar.
- Una captura de cobertura tomada con la API caída se descartó.

## 4. Riesgos revisados

| Riesgo | Cambio |
|---|---|
| R-03 (movimiento editado) | Trigger de inmutabilidad probado, también contra el rol dueño |
| R-04 (duplicados por reintento) | Idempotencia probada en apertura, recepción local y recepción en el SPI |
| R-05 (despacho que no llega) | Consulta periódica idempotente con cursor; la recuperación tras una caída es inherente |
| R-08 (GTIN mal asociado) | DEV-LC-004 lo materializó y se corrigió; queda verificación por soporte. NPR residual sin cambios hasta medir en el piloto |
| R-14 (conciliación con diferencias) | Fórmula corregida (DEV-LC-005) y `balance_ok` en cada producto |
| R-18 (código generado por IA) | En esta fase, el recorrido y la verificación en base encontraron 2 desviaciones mayores que las pruebas automáticas no cubrían. **Confirma que la revisión humana y la verificación en base son controles necesarios, no opcionales** |

## 5. Pendientes que pasan a la siguiente fase

1. Commit y etiqueta para ejecutar la **OQ formal** de las Fases 1 y 2.
2. Probar la **cola sin conexión** en un dispositivo real (modo avión): el código está, pero no se probó en el recorrido.
3. Prueba en **Safari iOS real**: escaneo con ZXing e instalación.
4. URS-LC-CFG-003 (dos procesos sobre el mismo equipo): sin prueba específica todavía.
5. Lo pendiente de la Fase 1 (catálogo vivo, CI remoto, staging, IQ).

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Sales Manager | | | |
| Calidad (por DEV-LC-004 y 005, mayores) | | | |

---

## Actualización del 22/11/2026 · Verificación contra Neon de producción (solo lectura)

Con gcloud autenticado se ejecutaron en producción **consultas de solo lectura** (`SET TRANSACTION READ ONLY` + `ROLLBACK`; credencial de Secret Manager).

| Hallazgo | Consecuencia | Acción |
|---|---|---|
| `public.clients` está vacía (legacy); el cliente real es `client_requests` | El bridge no habría encontrado ningún cliente | **DEV-LC-006** (mayor): bridge, migración 360 y ADR corregidos |
| Los 12 expedientes tienen `client_id` NULL; el cliente es texto libre; la llave foránea apuntaba a la tabla legacy | Imposible vincular un cliente de LabControl con sus expedientes | **CC-LC-008:** migración 361, cliente obligatorio al crear y registrar, corrección de los 9 expedientes **ensayada en staging con ROLLBACK, pendiente de confirmar el mapeo** |
| 0 de 552 despachos con lote; 0 con envases | Sin lote no hay FEFO ni trazabilidad | **CC-LC-009:** lote obligatorio al recibir en LabControl más registro del lote por Logística al despachar |
| Expedientes sin vigencia ni business case | C2 y C5 del acta de pilotos no se cumplen | Anotado en el acta; el Sales Manager confirma vigencias |
| Migración 353 ya aplicada; las 8 columnas del bridge existen; 360/361 no aplicadas | IQ-LC-SPI-004 PASS; IQ-LC-SPI-003 (a) PASS | `evidencias/fase2/IQ-LC-SPI-003_004_*.log` |
| Clientes duplicados (cartera del 30/07/2026, RUC sin cero inicial) y hospitales públicos con sector "privado" | Calidad de datos del SPI | Informado; fuera del alcance de LabControl |

**Candidatos a piloto:** identificados con datos reales (acta de selección de pilotos). Recomendación de TI: Hospital General Puyo (público) y Fundación Hogar del Ecuador (privado).

**Pruebas tras los cambios:**

- LabControl: 87/87.
- SPI (bridge + consumibles): 54/54.
- ESLint limpio en el backend y el frontend del SPI.

**Avance:** sin cambio (≈ 30 %). Estos hallazgos evitan un despliegue que no habría funcionado, pero no completan entregables nuevos.
