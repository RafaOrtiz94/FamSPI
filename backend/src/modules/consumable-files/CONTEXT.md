# CONTEXT.md - consumable-files

## 1. Descripcion
Modulo de expedientes de consumibles integrado al workspace de compras. Gestiona expedientes, subexpedientes por area, lineas base, pedidos mensuales, excedentes y despacho parcial.

## 2. Endpoints

Prefijo: `/api/v1/consumable-files`

- `GET /api/v1/consumable-files/by-purchase` - obtener expediente ligado a una compra
- `GET /api/v1/consumable-files/overview` - overview de expedientes y pedidos para workspace operativo
- `POST /api/v1/consumable-files/standalone` - crear expediente standalone sin compra ni business case
- `POST /api/v1/consumable-files/from-purchase` - crear expediente ligado a una compra
- `GET /api/v1/consumable-files/:id` - detalle completo del expediente
- `PATCH /api/v1/consumable-files/:id` - actualizar encabezado en borrador
- `POST /api/v1/consumable-files/:id/sections` - crear subexpediente
- `POST /api/v1/consumable-files/sections/:sectionId/import-business-case` - importar consumos base desde business case
- `POST /api/v1/consumable-files/sections/:sectionId/lines` - agregar linea base
- `PATCH /api/v1/consumable-files/lines/:lineId` - editar linea base
- `DELETE /api/v1/consumable-files/lines/:lineId` - eliminar linea base
- `POST /api/v1/consumable-files/sections/:sectionId/import-equipment` - importar consumibles desde equipo
- `POST /api/v1/consumable-files/:id/register` - congelar expediente
- `POST /api/v1/consumable-files/:id/cancel` - cancelacion administrativa del expediente
- `POST /api/v1/consumable-files/:id/orders` - crear pedido mensual
- `POST /api/v1/consumable-files/orders/:orderId/review-extra` - aprobar o rechazar excedentes
- `POST /api/v1/consumable-files/orders/:orderId/dispatch` - backoffice_comercial registra el egreso parcial o total; requiere `egreso_pdf_base64`, `egreso_pdf_name` y `egreso_pdf_mime_type: "application/pdf"`. El PDF queda trazado en el envio pendiente de logistica.
- `POST /api/v1/consumable-files/orders/:orderId/cancel` - cancelacion administrativa del pedido
- `POST /api/v1/consumable-files/orders/:orderId/cancel-request` - el creador solicita cancelar su pedido: `{ reason }`
- `POST /api/v1/consumable-files/orders/:orderId/review-cancellation` - jefe_operaciones aprueba o rechaza: `{ decision, notes }`
- `GET /api/v1/consumable-files/catalog/search` - buscar consumibles
- `GET /api/v1/consumable-files/:id/swaps` - canjes del expediente
- `GET /api/v1/consumable-files/:id/swaps/suggest?target_line_id=&target_units=` - sugiere que ceder (items con mas saldo sin usar, unidades enteras)
- `POST /api/v1/consumable-files/:id/swaps` - solicitar canje (comercial): `{ target_line_id, target_units, sources: [{ line_id, units }], reason }`
- `POST /api/v1/consumable-files/swaps/:swapId/review` - aprobar/rechazar (jefe_operaciones): `{ decision, notes }`

### Canjes (migracion 348, `consumableSwaps.service.js`)
Reforzar un item cediendo saldo libre de otros del mismo expediente registrado. Valor = `unit_price` de la linea (sin precio no se canjea). Lo cedido debe cubrir >= 100 % del valor. El saldo libre descuenta lo reservado por canjes pendientes; al aprobar se revalida con el saldo del momento y se ajusta `max_units`/`box_qty` de las lineas (unica excepcion controlada a la inmutabilidad). El comercial ve % de cobertura; montos solo operaciones/gerencia.

## 3. Flujo principal

1. Comercial crea o abre expediente de consumibles desde compras.
2. Tambien puede crear expedientes standalone cuando el proceso no nace de compras ni BC.
3. Configura tabs por area y lineas base.
4. Puede importar base desde equipos o desde consumos del business case cuando aplica.
5. Registra el expediente y queda inmutable.
6. Crea pedidos mensuales con saldo visible en tiempo real.
7. Jefe de operaciones aprueba o rechaza excedentes, incluso por linea.
8. Backoffice comercial registra uno o varios egresos con PDF obligatorio hasta completar el pedido, incluso si egresos anteriores esperan despacho; cada egreso queda como un envio separado para jefe de logistica.
9. Los pendientes no enviados se arrastran al siguiente pedido.
10. El creador del pedido solicita su cancelacion con motivo; `jefe_operaciones` la aprueba o rechaza. El pedido conserva su estado hasta la aprobacion y solo entonces queda `cancelled`.

## 4. Base de datos

- `consumable_files`
- `consumable_file_sections`
- `consumable_file_lines`
- `consumable_orders`
- `consumable_order_lines`
- `consumable_dispatch_lines`
- `consumable_dispatch_shipments` (incluye el respaldo PDF del egreso desde migracion 368)

## 5. Relaciones

- `equipment_purchase_requests`
- `private_purchase_requests`
- `catalog_consumables`
- `catalog_equipment_consumables`
- `bc_consumption_items`
- `bc_dispatch_items`

## 6. Frontend asociado

- `spi_front/src/modules/shared/purchases-workspace/expediente/tabs`

## Trazabilidad v2 (fase 1, migración 349 — solo staging)
- `consumable_dispatch_lines.lot` / `lot_expires_at`: lote por línea de despacho (opcional; la UI precarga el lote FEFO del inventario ERP vía `GET /product-inventory/stock-by-catalog` → `lots_detail` y avisa si se elige otro o falta lote).
- `GET /consumable-files/dispatches/by-lot?lot=` (ops, logística, jefe_comercial, gerencia): búsqueda inversa lote → cliente/expediente/egreso. UI: pestaña "Trazabilidad de lotes" en Control de Consumibles.
- `consumable_files.contract_start` / `contract_end` + `PUT /:id/contract-term` (editores + jefe_operaciones, cualquier estado salvo cancelado).
- `control[].forecast` (`consumableTrace.projectConsumption`): ritmo mensual = despachado / meses desde inicio (o registro); fecha de agotamiento; `quiebre`/`sobrante` vs fin del contrato con holgura del 10 % del máximo. Null con < 15 días o sin despachos.
- `GET /:id/timeline`: historial (creación, registro, pedidos, aprobaciones, despachos por egreso, canjes). UI `ConsumableTimeline` (carga al abrir).
- Acta de entrega: `ConsumableDispatchHistory` → botón "Acta de entrega" abre vista imprimible (PDF desde el navegador), sin precios, con lote/vencimiento y firmas.
- Fase 2: `control[].suggestion` (`suggestOrder`): promedio de los ultimos 3 pedidos (>= 2 pedidos) o max / meses del contrato (12 sin plazo = BC/12), menos pendiente de envio, limitado al saldo libre. Modal de pedido: columna "Sugerido" + "Usar sugeridos"; aviso en vivo si se pide > 2x el promedio. `orders[].lines[].anomaly` (`flagOrderAnomalies`): > 2x el promedio de pedidos anteriores del item → insignia "Inusual xN" (informativo, no bloquea). El modal de pedido ya no lista sugeridos en 0.

## Fase 3 v2 (migracion 350 — solo staging)
- Recepcion por el cliente: `consumable_dispatch_receipts` (1 por `dispatch_batch_id`, token publico). `POST /consumable-files/dispatches/:batchId/receipt` (logistica/ops) crea el token al imprimir el acta; el acta lleva QR a `/recepcion-consumibles/:token` (pagina publica, movil). Publico: `GET|POST /api/v1/consumable-receipts/public/:token` (`consumableReceipts.public.routes.js`, sin JWT; sin precios). Respuesta unica (`received` | `discrepancy` con notas obligatorias), 409 si ya respondio; notifica a jefe_logistica y a quien pidio. El historial de despachos y el Excel muestran el estado.
- `GET /consumable-files/kpis` (`consumableKpis.service.js`): bloques logistics / operations / commercial segun rol; UI `ConsumableKpiStrip` en Control de Consumibles.
- Escaneo: `gs1.js` (AI 01/10/17/21, con parentesis o crudo con GS/prefijo ]d2 o GTIN inicial; un lote manual no se reinterpreta) + `ScanButton` (BarcodeDetector, se oculta si el navegador no lo soporta). Los lectores de mano escriben en el input de lote y se separa lote/vencimiento.
- Recordatorios: `jobs/consumableRemindersScheduler.js` (lun-vie 09:00 America/Guayaquil, `CONSUMABLE_REMINDERS_CRON`): inventario sin subir hoy, pedidos aprobados > 3 dias, recepciones pendientes > 3 dias (re-aviso cada 3), expedientes sin pedido del mes desde el dia 5. Manual: `POST /internal/jobs/consumables/reminders`.
- Comercial y asesor_comercial ven en el overview solo sus expedientes (created_by o advisor_user_id); jefe_comercial ve todo. El Excel oculta precio/valor a quien no es operaciones/gerencia.

## Precio desde el BC (v2)
`applyBusinessCasePrices` completa SOLO lineas sin precio con el precio por kit de la oferta del BC (aceptada > enviada > borrador, version mas alta; cruce por item_key, codigo de proveedor o nombre; precio de linea = kit / unidades por caja). Corre al importar lineas del BC y con `POST /:id/prices/from-business-case` (boton "Tomar precios del BC", solo jefe_operaciones). Guarda el origen en `snapshot.price_source`. En comodato muchos reactivos se cobran por determinacion (sin precio de kit): quedan sin precio para operaciones.

## E2E
`spi_front/e2e/consumibles.spec.js` (Playwright, sin IDs fijos, no modifica datos): KPIs y lotes (logistica), montos y planificacion (operaciones), solo lo propio + Excel sin precios (comercial), enlace publico invalido.

## UI del expediente registrado (v2)
Pestanas por tarea en `ConsumableFilesTab.jsx`: "Pedidos y despachos" (default comercial/logistica, badge = pedidos accionables), "Consumo y saldos" (control + canjes; default jefe_operaciones, badge = quiebres proyectados), "Historial", "Tablero operativo" (ops/logistica). Pedidos cerrados anteriores al ultimo se pliegan; documentos previos completos se pliegan. "Lineas al maximo" solo cuenta lineas con max > 0. Existencias de inventario: paginacion de 50.

## Migracion de expedientes en curso desde el Sheets (2026-11-09)
`backend/scripts/import_consumables_sheets.js "<carpeta>" [--apply] [--fallback-advisor=<usuario>]` (sin `--apply` = prueba en seco). Conexion por DB_* del entorno (no lee .env). Carpeta = una subcarpeta por asesor con los .xlsx descargados del Sheets.
- Solo libros con "HOJA DE CONTROL DE DETERMINACIONES"; ignora SIN USO, COPIAS, "Copia de", PRUEBAS, "(1)" y formato libre.
- Libro = expediente `registered` standalone con `metadata.legacy_import` {key, closed_unsent_units, documents_pending}; hoja = seccion; columna con fecha entre F y ESTADO = pedido (columnas "Stock ..." ignoradas; sin encabezado con datos = pedido); nota "ENVIO REGISTRADO" = despacho (fecha, egreso, usuario).
- Pedidos anteriores al ultimo despacho con faltante se cierran (`dispatched`, anotado); los posteriores quedan `approved` (por despachar).
- Asesor: correo de la hoja o carpeta (nombre/apellido en el email). Idempotente por `legacy_import.key`.
- Validacion: saldo SPI = RESTANTE del Sheets, salvo lineas donde la formula del Sheets restaba columnas "Stock" (SPI queda mayor).
- Documentos previos: en migrados registrados se pueden subir despues (`uploadStandaloneDocument`); UI muestra "Migrado del Sheets" y "Faltan N".

## Responsable, areas y bodega en la UI (2026-11-09)
- `GET /overview` devuelve `advisor_name` (metadata.standalone o creador) y `section_labels` (secciones con lineas): la tarjeta del listado muestra "Responsable · QUIMICA · INMUNOLOGIA"; la cabecera del expediente tambien.
- Lineas de pedido, modal de pedido y modal de despacho muestran "tipo · seccion".
- `control[]` incluye `catalog_consumable_id` y `units_per_box`; el panel de control muestra la columna "Bodega" (empaques del ultimo inventario ERP, `GET /product-inventory/by-catalog`) a operaciones y logistica; en rojo si no alcanza para lo pendiente de envio.

## Revision E2E por rol (2026-11-09)
- Acceso por dueno: `router.param` (id, sectionId, lineId, orderId) llama `assertOwnFileAccess`; comercial/asesor_comercial reciben 403 `FORBIDDEN_CONSUMABLE_FILE_OWNER` en expedientes de otro asesor (antes el detalle se abria por URL). jefe_comercial y admin no se restringen.
- UI: el listado/KPIs se refrescan tras cualquier cambio del detalle (`onChanged`); un borrador registrado pasa a la bandeja Expedientes; "Nuevo expediente" solo para comercial; jefe_operaciones abre en Pedidos si hay excedentes por aprobar; el modal de pedido avisa el excedente por item; toast PWA bajo los modales.
- Recepcion publica: cada item tiene "Llego" (cantidad recibida). Si difiere de lo enviado, "Recibi todo conforme" se bloquea y la diferencia se guarda como texto "Recibido: ITEM 2 de 3" antepuesto a `notes` (sin columna nueva); la observacion libre deja de ser obligatoria en ese caso.
- La pestana "Por despachar" cuenta pedidos (igual que el KPI), no expedientes.
- Migracion del Sheets: E (unidades) = C (DET/KIT) x D (cajas). El importador ahora guarda `units_per_box = DET/KIT` y `box_qty = cajas` cuando C x D cuadra con E; `--apply --fix-units` repara libros ya importados (lineas `legacy:<fila>` con units_per_box = 1). Sin esto inventario/planificacion contaban determinaciones como empaques.

## Versionamiento de producto (2026-11-10)
Plan: docs/plans/versionamiento_producto.md · migracion 353_product_versions.sql.
- Version = fila nueva de catalog_consumables con product_root_id = raiz de la familia, su supplier_code y units_per_kit. La anterior queda con replaced_by_id; se retira con valid_to (el BC ya filtra valid_to).
- Endpoints (consumableVersions.service.js): GET /catalog/families?ids=, GET /catalog/:catalogId/versions, POST /catalog/:catalogId/versions y PATCH /catalog/:catalogId/versions/:versionId/retire (solo jefe_operaciones, guard en la ruta).
- Despacho: una linea del pedido puede llegar en varias filas { order_line_id, catalog_consumable_id, packages, lot }. Con version, sent_units = packages x DET/KIT de la version (determinaciones). Se valida la familia (DISPATCH_VERSION_MISMATCH). pending_units va solo en la ultima fila de la linea.
- consumable_dispatch_lines guarda catalog_consumable_id, units_per_box y packages; el detalle expone version_code/version_label, y el Excel y el acta publica muestran "codigo (cajas x DET/KIT)".
- Inventario y planificacion agrupan por familia con la vista catalog_consumable_family (factor = DET/KIT del item / DET/KIT de la version vigente; sin versiones, factor 1).
- UI: boton "Versiones" en el control de consumo (jefe_operaciones) que abre ProductVersionsModal; el modal de despacho muestra un selector de version, las cajas y la conversion, y "+ Otra version o lote".

## Kit / unidad suelta: pedido, egreso y conversion (2026-12-01, mig 376)
- Detalle: cada linea trae `order_units` (Kit + Unidad si la familia tiene codigo ERP `unit` revisado; si no Kit + Determinaciones) y `base_unit_label` ("unidades" si la unidad suelta = 1 unidad base, si no "det").
- Pedido: `request_mode`/`request_qty` por linea; el saldo sigue en unidades base. En productos Kit/Unidad la presentacion NO se preselecciona (o toma la del ultimo pedido) y el envio se bloquea si falta elegirla; la confirmacion lista lo pedido en su presentacion.
- Egreso (`validateErpDispatch`, servidor): del codigo kit solo salen kits completos si existe codigo de unidad (409 DISPATCH_UNITS_FROM_KIT); ningun codigo revisado sale por encima del CSV vigente (409 DISPATCH_OVER_ERP_STOCK); si las sueltas no alcanzan, backoffice declara la conversion hecha en el ERP (`kit_conversion_kits` + `kit_conversion_code`) y se suma a la existencia del codigo de unidad.
- `registerKitConversion` guarda en `consumable_kit_openings` kits convertidos, unidades que salieron, sueltas que quedan y la foto del CSV (kit/unidad antes) para verificarla con la carga siguiente.
- Despacho: la lista de picking muestra codigo ERP y cantidad en su presentacion, y la instruccion "usa las sueltas, abre N kit(s), envia X, guarda Y". Acta y recepcion del cliente en kits/unidades (no fracciones de caja).
