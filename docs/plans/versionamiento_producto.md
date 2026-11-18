# Versionamiento de producto (consumibles)

Fecha: 2026-11-10 · Estado: implementado en staging (migración 353), pendiente deploy

## Problema
El fabricante cambia la presentación de un producto (código nuevo, más o menos determinaciones por caja) durante la vigencia de un proceso.
Hoy cada código es un ítem distinto del catálogo y la línea del expediente tiene un único `units_per_box`. Si llega una presentación con otro DET/KIT, el saldo y las cajas se distorsionan y no queda registro de qué versión salió.

## Decisiones del usuario
| Tema | Decisión |
|---|---|
| Unidad del saldo | **Determinaciones**. Al despachar cajas de una versión se convierten con su DET/KIT (2 cajas de 50 = 100). |
| Quién crea versiones | **jefe_operaciones** |
| Convivencia | Las versiones conviven; **logística elige la versión al despachar** y SPI sugiere la más antigua (FEFO de presentaciones). |
| Datos existentes | Siguen igual; las versiones aplican a despachos futuros. |

## Lo que ya existe (auditado en el código)
- `catalog_consumables` ya tiene `version`, `status`, `replaced_by_id`, `valid_from`, `valid_to`, todas vacías en staging (765 ítems, 712 códigos, 11 nombres duplicados).
- El Business Case ya filtra `valid_to IS NULL` (`consumableRules.service.js`, `businessCasePricingLab.service.js`), así que retirar una versión la saca del BC sin tocar código.
- `product_inventory_links` ya permite varios códigos ERP enlazados a un mismo ítem del catálogo.
- `consumable_file_lines.units_per_box` = DET/KIT con que se contrató; `max_units` y los pedidos ya están en unidades/determinaciones.

## Diseño
### Datos (migración 353 — la 352 ya existía)
- `catalog_consumables.product_root_id` (FK al mismo catálogo): la familia del producto. NULL = es la raíz. Versión = fila nueva con su `supplier_code`, `units_per_kit`, `version`, `valid_from`; la anterior queda `replaced_by_id = nueva` y sigue vigente hasta que se retire (`valid_to`).
- `consumable_dispatch_lines`: `catalog_consumable_id` (versión despachada), `units_per_box` (DET/KIT de esa versión) y `packages` (cajas). Se mantiene `sent_units = packages × units_per_box` (determinaciones), que es lo que descuenta el saldo.

### Backend
- Catálogo: `GET /consumable-files/catalog/:id/versions` (familia completa) y `POST /consumable-files/catalog/:id/versions` (solo jefe_operaciones): código, DET/KIT, etiqueta de versión, vigente desde. `PATCH .../versions/:versionId/retire` pone `valid_to`.
- Despacho: cada línea recibe `catalog_consumable_id` (versión) + cajas; se valida que la versión sea de la misma familia que la línea del expediente; por defecto, la versión vigente más antigua con stock.
- Inventario/planificación/`by-catalog`/pendientes: agrupar por familia (`COALESCE(product_root_id, id)`), con la existencia convertida a determinaciones (cajas × DET/KIT de cada versión) y mostrada en cajas de la versión vigente.
- Acta, recepción pública, Excel del expediente: mostrar código y versión despachada.

### Frontend
- jefe_operaciones: "Versiones" en el ítem (desde Inventario → Existencias o el control del expediente). Es un modal con la familia y un botón "Nueva versión".
- Modal de despacho: selector de versión por línea, cajas y conversión visible ("2 cajas × 50 = 100 det.").
- Control de consumo: saldo en determinaciones, además del equivalente en cajas de la versión vigente.

## Fuera de alcance
- Recalcular despachos históricos (decisión: siguen igual).
- Detección automática de códigos nuevos desde el CSV (posible fase 2).

## Validación
- Tests de servicio: conversión de despacho, validación de familia, agregación por familia en inventario.
- E2E en staging: jefe_operaciones crea versión → logística despacha mezcla de versiones → saldo y acta correctos.
