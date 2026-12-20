# CONTEXT.md - product-inventory

## 1. Descripcion
Existencias de producto (consumibles/reactivos/insumos) cargadas desde el reporte CSV del ERP.
El ERP es la fuente de verdad: cada carga es una foto completa y reemplaza a la anterior (`is_current`).
SPI no descuenta stock. Distinto del modulo `inventario` (equipos con serial).

## 2. Endpoints
Prefijo `/api/v1/product-inventory`. Roles: `jefe_logistica`, `logistica`, `jefe_operaciones`, `operaciones` (admin bypasea).

- `GET /` - existencias vigentes por producto con sus lotes (`?search=`, `?group=`)
- `GET /imports` - historial de cargas (ultimas 50)
- `GET /status` - vigencia de la carga actual: `stale` si no se cargo hoy (hora America/Guayaquil)
- `POST /imports/preview` - `{ file_base64 }` - parsea y compara contra la carga vigente, no guarda
- `POST /imports` - `{ file_base64, file_name, acknowledge_warnings? }` - confirma la carga; rechaza si hay lineas no reconocidas. Si hay advertencias (archivo identico al vigente, >=20 % de productos desaparecen, falta una bodega) responde 409 `IMPORT_WARNINGS` salvo `acknowledge_warnings: true`. La vista previa devuelve `warnings`
- `GET /alerts?days=90` - lotes por vencer (incluye vencidos con stock), sin existencia/bajo minimo, pedidos de consumable-files con pendiente > existencia, cambios contra la carga anterior
- `GET /by-catalog?ids=1,2` - existencia vigente por `catalog_consumable_id` (suma codigos ERP enlazados al mismo item). Lo usa el modal de despacho, solo informativo
  - 2026-12-10: tambien lo leen comercial (todo el grupo), jefe_financiero y gerencia: "Consumo y saldos" del Control de Consumibles muestra Bodega (existencia) y lo que queda tras lo pedido sin enviar. Sin costos.
- `PATCH /settings/:code` - `{ min_stock?, ignore_alerts? }` - solo cambia los campos enviados; `min_stock: null` lo borra
- `PATCH /links/:code` - `{ catalog_consumable_id }` - enlace manual al catalogo (prioridad sobre el automatico); `null` vuelve al automatico. Reaplica enlaces en la carga vigente
- `PATCH /presentations/:code` - equivalencia revisada ERP -> presentacion del catalogo: `{ catalog_consumable_id, base_units_per_erp_unit, presentation_kind, notes? }`. El factor debe coincidir con `units_per_kit` de la presentacion; nunca se infiere por el sufijo del codigo.
- `GET /groups` / `PATCH /groups/:group` `{ excluded }` - grupos del ERP excluidos de alertas (alquileres/servicios por defecto)

## 3. Formato del CSV (ERP)
- latin1 (se acepta utf8), una fila por lote, cabecera repetida en cada fila, nombres con comas sin comillas.
- Parser (`productInventory.parser.js`) ancla en la ultima cabecera `F.Vencimiento`, la bodega `BG\d+` y los dos numeros `x,xxx.00`.
- `Existencia` = total del producto (repetido en cada lote); `Existencia Lote` = existencia del lote.
- Algunas filas arrastran totales del reporte (`N. Articulos: ...`): se descartan.

## 4. Base de datos (migraciones 345, 346 y 347)
- `product_inventory_settings` (346, 347) - `min_stock` (opcional) e `ignore_alerts` por `product_code`; sobrevive entre cargas.
- `product_inventory_links` (347) - enlace manual codigo ERP -> catalogo. Orden al aplicar: limpiar, automatico por `supplier_code`, manual.
- `product_inventory_presentations` (369) - equivalencia revisada por codigo ERP: presentacion, unidades base, tipo y trazabilidad de quien la aprobo.
- `product_inventory_excluded_groups` (347) - sembrada con ALEQRE, ALQELECT, ALQEMAT, ALQGSS, ALQINM, ALQQUI, VARS, SERVICIOS LOGISTICA, SERVICIOS VARIOS.
- Pendiente de despacho (cruce): misma formula que `dispatchOrder` de consumable-files, pedidos `approved`/`partially_dispatched`.
- **Unidades**: el expediente cuenta unidades internas (`units_per_box`, p. ej. 750 tests por kit) y el ERP cuenta empaques (UND). El cruce compara en empaques (`pending_units / units_per_box`); el modal de despacho muestra la bodega en empaques y su equivalente en unidades.
- `product_inventory_imports` - una fila por carga; indice unico parcial garantiza una sola vigente.
- `product_inventory_lots` - lotes de cada carga; `catalog_consumable_id` se enlaza por `catalog_consumables.supplier_code = product_code`.

## 5. Frontend
- `spi_front/src/modules/shared/product-inventory/ProductInventoryPage.jsx` - ruta `/dashboard/inventario-producto` (ProtectedRoute strictRoles, mismos 4 roles). Tabs Existencias (filtros + lotes por producto) y Cargas (preview de diferencias + confirmar + historial).
- API: `spi_front/src/core/api/productInventoryApi.js`. Entrada de menu en NavigationBar para scopes de Logistica y Operaciones.

- Tab Alertas (selector 30/60/90/180 dias, default 90) y edicion del minimo en el detalle del producto.
- `ConsumableDispatchModal.jsx` muestra "Bodega: N · vence ..." por item (no bloquea).

## 6. Vigencia
- La foto vale para el dia de carga. `InventoryFreshnessBanner` pide subir el CSV del dia en la pagina de inventario (abre la pestana Cargas por defecto) y en Control de Consumibles para los 4 roles; el modal de despacho avisa que la existencia no es de hoy. No bloquea despachos.

## 7. Planificacion (fase 2 v2, sin migracion)
- `GET /planning` (`productInventoryPlanning.service.js`), en empaques del ERP, solo productos enlazados al catalogo y fuera de grupos excluidos:
  - `coverage`: (existencia − pendientes de expedientes) / demanda diaria. Demanda = mayor entre despachado ultimos 90 dias y plan de expedientes registrados (max/12 por mes). Lista quiebre / < 30 / < 60 dias.
  - `expiry_risk`: FEFO (pendientes primero, luego demanda diaria); parte de lote que no alcanza a consumirse antes de vencer (12 meses). Solo items con demanda en SPI (el resto ya sale en Alertas > lotes por vencer).
  - `reconciliation`: entre las 2 ultimas cargas, egresos SPI (`dispatched_at` en la ventana) vs baja de existencia del ERP. `erp_no_desconto` / `erp_bajo_mas` / `cuadra` (tolerancia 0,5). Informativo: un ingreso de compra tambien explica diferencias.
- UI: pestana "Planificacion" (`PlanningTab.jsx`) en ProductInventoryPage.

## Reportes Excel (2026-11-09)
- `GET /product-inventory/export?report=stock|planning|alerts` (`productInventoryExport.service.js`), mismos roles que el modulo. Boton "Exportar Excel" en la cabecera exporta la pestana abierta (no en Cargas).
- stock: hojas Existencias (por producto) y Por lote. planning: Cobertura, Lotes en riesgo, Conciliacion y "Como se calcula" (`PLANNING_METHOD`, mantener sincronizado con `productInventoryPlanning.service.js`). alerts: Por vencer (dias de la UI), Agotado o bajo minimo, No alcanza para despachos, Cambios vs carga anterior.
- Demanda planificada: maximo / meses del contrato (`contract_start`/`contract_end` del expediente; 12 si no hay plazo).

## Gerencia en solo lectura (2026-11-28)

Decisión del usuario: Gerencia General consulta existencias, alertas, planificación, historial de cargas, grupos y el reporte (`readOnlyRoles = ["gerencia"]`, grupo que incluye gerencia_general). La carga de CSV y los PATCH (ajustes, vínculo al catálogo, grupos excluidos) siguen solo para Logística y Operaciones. La pantalla oculta esas acciones (`readOnly`), abre en Existencias y el aviso de inventario viejo no le pide subirlo.

## Kit / unidad suelta (2026-12-01, mig 376)
- Cada codigo ERP se revisa en `product_inventory_presentations` (kit/unidad). La unidad suelta es una version de la familia con DET/KIT = unidades base por unidad.
- `POST /presentations/:code/pair-unit` `{ kit_code, units_per_kit }` (inventoryRoles): crea o reutiliza esa version y registra la equivalencia. `GET /` sugiere `pair_suggestion` para `CODIGO-FAM` sin revisar cuyo `CODIGO` es un kit revisado (unidades por kit leidas de "N X" en el nombre); logistica confirma.
- `GET /by-catalog` devuelve `family[]`: codigos revisados de la familia con existencia del CSV vigente.
- `GET /kit-openings`: conversiones de los ultimos 60 dias con `erp_status`: `pending` (sin CSV posterior), `reflected` (el kit bajo lo convertido), `check` (hay CSV posterior y el kit no bajo). Tarjeta "Kits convertidos a unidades" en Existencias.
- Alertas: el codigo de unidad suelta en 0 no genera "sin existencia" (es normal hasta convertir un kit). El detalle de producto muestra "N kits + M sueltas (= X unidades base)".

## Inventario en vivo desde Silver (2026-12-08, mig 383)
Diseno y pendientes: `docs/integraciones/silver/ADR-004_inventario_en_vivo_silver_spi.md`. Agente: `ops/silver-inventory-agent/`.
- `POST /internal/erp/v1/product-inventory/snapshot` (router `erp-bridge`, HMAC del cuerpo, apagado salvo `ERP_BRIDGE_ENABLED=true`) -> `productInventorySync.service.js`.
- Resultados: `dry_run` (compara por producto y por lote, no guarda), `unchanged` (misma huella => solo renueva `uploaded_at`), `rejected` (>=20 % desaparece o falta bodega: se mantiene la anterior, aviso a logistica una vez por racha), `applied` (`source = 'oracle_sync'`).
- `uploaded_at` de una foto de Silver = ultima confirmacion: egresos, recordatorio diario y kits siguen igual.
- Depuracion: de Silver queda la ultima foto de cada dia + la vigente + las referenciadas por egresos o kits.
- `GET /status`: con Silver, `stale` si pasan 30 min sin sincronizar; devuelve `source`, `age_minutes` y `sync`. El CSV queda como plan B.
- `confirmImport` y la sincronizacion comparten `insertSnapshot` y se serializan con `pg_advisory_xact_lock(SNAPSHOT_LOCK)`.

## Toma física de inventario (2026-12-14, mig 395)
Pedido de Finance & Business Operations. `productInventoryCount.service.js`, rutas `/count/*` en este router.
- Acceso por rol (decisión 2026-12-14): cuentan `COUNTER_ROLES` (jefe_financiero, jefe_operaciones, jefe_logistica, operaciones); revisan, abren/cierran y descargan `REVIEWER_ROLES` (los tres jefes). Admin bypasea. Sin nombres en la UI.
- Tablas: `product_inventory_counts` (una sola toma `open`) y `product_inventory_count_lines` (cantidad entera, lote, coordenada, ubicación `ambiente`/`cuarto_frio`; varias líneas por producto).
- Stock de sistema = foto vigente (`is_current`), sin grupos excluidos, sumando `lot_stock`; lote comparado en mayúsculas sin espacios.
- Producto contado = "cuadrado" si coincide el total y cada lote; sale de Diferencias y del reporte. El conteo es a ciegas (la pantalla de conteo no ve el stock).
- Endpoints: `GET /count/workspace`, `POST|PATCH|DELETE /count/lines`, `GET|POST /count/sessions`, `POST /count/sessions/:id/close`, `GET /count/sessions/:id/differences`, `GET /count/sessions/:id/export` (Excel: cantidad, lote, sin contar).
- Front: `InventoryCountPage.jsx`, ruta `/dashboard/inventario-producto/conteo` (ProtectedRoute sin roles; 403 → aviso). Menú con `INVENTORY_COUNT_ROLES` en NavigationBar (mismos roles). Diferencias se refresca cada 5 s.
- Sin toma abierta, `GET /count/workspace` devuelve `last_closed` a quien revisa: la pantalla ofrece descargar sus descuadres. Excel con ancho de columna ajustado. En celular las diferencias se ven como tarjetas.
