# ADR-001 · Modelo de datos multicliente y seguridad a nivel de fila

- **Estado:** propuesto (Fase 0) · **Fecha:** 21/11/2026 · **Decide:** EITOH
- **Relacionado:** [ADR-002](ADR-002_integracion_spi.md), borrador [LC-001](sql/LC-001_lc_meta_core_rls.sql)

## Contexto

LabControl lo usarán varios clientes de Famproject sobre la misma base. Si un cliente ve los datos de otro, el proyecto se cae. Hay una sola persona en TI, así que la solución tiene que ser barata de operar.

## Opciones evaluadas

| Opción | Aislamiento | Costo de operar | Decisión |
|---|---|---|---|
| Una base por cliente | Máximo | Alto: N migraciones, N conexiones, N respaldos | No por ahora |
| Un esquema por cliente | Alto | Medio: migraciones por esquema | No |
| **Base compartida + `tenant_id` + RLS forzada** | Alto si se fuerza y se prueba | Bajo | **Sí** |

## Decisión

1. Toda tabla de negocio tiene `tenant_id uuid NOT NULL REFERENCES core.tenants(id)`.
2. RLS **activada y forzada** (`ENABLE` + `FORCE ROW LEVEL SECURITY`) con la política `tenant_id = lc_current_tenant()`.
3. `lc_current_tenant()` lee `current_setting('app.tenant_id', true)`; si no está fijado devuelve `NULL` y **ninguna fila es visible**.
4. Tres roles de base de datos:
   - `lc_owner`: dueño de las tablas; solo lo usan las migraciones.
   - `lc_app`: rol de la API; sin `BYPASSRLS`, sin `CREATE`; solo DML.
   - `lc_jobs`: rol de los jobs; tampoco tiene `BYPASSRLS`. Itera tenant por tenant fijando `app.tenant_id`.
5. La API fija el tenant **por transacción**: `BEGIN; SELECT set_config('app.tenant_id', $1, true); ...; COMMIT`. El valor viene del JWT, nunca del cuerpo de la petición.
6. Los usuarios de Famproject (soporte, asesor) tienen una membresía por cada cliente asignado. No existe un "superusuario que ve todo" en la API.
7. Los movimientos de inventario son **inmutables**: un trigger rechaza `UPDATE` y `DELETE` en `inv.movements`.
8. Las claves foráneas compuestas `(tenant_id, id)` impiden enlazar una fila de un cliente con la de otro.

## Mapa de entidades (núcleo)

```
core.tenants ─┬─ core.sites ── core.areas ── core.storage_locations
              ├─ core.equipment (area, spi_equipment_asset_id)
              ├─ core.processes (spi_consumable_file_id, spi_business_case_id)
              │     └─ core.process_conditions
              ├─ core.memberships ── core.users (global)
              ├─ catalog.process_limits (proceso × producto: max_units, saldo)
              ├─ inv.movements (inmutable) → inv.stock (vista)
              ├─ use.daily_consumption · use.lis_daily_tests
              ├─ alerts.rules → alerts.events → alerts.deliveries
              ├─ push.subscriptions
              ├─ orders.suggestions → orders.suggestion_lines (spi_order_id)
              └─ forecast.runs → forecast.values → forecast.metrics
catalog.products / catalog.product_versions  (globales, copia del SPI, solo lectura para lc_app)
```

`catalog.products` es global porque el catálogo es de Famproject, no del cliente. No tiene RLS; `lc_app` solo tiene `SELECT`.

## Correspondencia con el SPI (verificada en el código el 21/11/2026)

| LabControl | SPI | Campos usados |
|---|---|---|
| `core.tenants.spi_client_id` | `public.clients.id` | `razon_social`, `nombre_comercial`, `ruc`, `ciudad`, `client_sector` |
| `core.sites.spi_location_id` | `public.client_locations` | `name`, `address`, `city`, `is_main` |
| `core.equipment.spi_equipment_asset_id` | `public.equipment_assets` | `serial_number`, `equipment_model_id`, `client_location_id`, `current_status`, `installed_at` |
| `core.processes.spi_consumable_file_id` | `public.consumable_files` | `purchase_type`, `process_name`, `process_code`, `status`, `contract_start`, `contract_end`, `business_case_id` |
| `core.areas.spi_area_code` | `public.consumable_file_sections` | `area_code`, `label` |
| `catalog.process_limits.spi_file_line_id` | `public.consumable_file_lines` | `catalog_consumable_id`, `equipment_id` (= `equipment_model_id`, ver ADR-002), `presentation_unit`, `units_per_box`, `max_units`, `unit_price` |
| `catalog.products.spi_catalog_id` | `public.catalog_consumables` + `catalog_consumable_family` | `name`, `type`, `supplier_code`, `units_per_kit`, `valid_from`, `valid_to`, `product_root_id` |
| `catalog.products` (estabilidad) | `public.catalog_consumable_specs` | `tests_per_pack`, `stability_open_days`, `stability_onboard_days`, `single_use`, `consumption_basis` |
| `inv.movements` (recepción) | `public.consumable_dispatch_lines` | `dispatch_batch_id`, `catalog_consumable_id`, `sent_units`, `packages`, `units_per_box`, `lot`, `lot_expires_at`, `dispatch_date`, `egreso_number` |
| Confirmación de recepción | `public.consumable_dispatch_receipts` | `dispatch_batch_id`, `status` (`pending`/`received`/`discrepancy`), `receiver_name`, `notes` |
| `orders.suggestions.spi_order_id` | `public.consumable_orders` + `consumable_order_lines` | `period` (AAAA-MM), `status`, `requested_new_units`, `available_before_request` |

**Hallazgos del SPI que condicionan el diseño:**

- El saldo de una línea del expediente se calcula en el servicio (`max_units − consumido base`) y no se guarda en una columna. LabControl debe leerlo por API (`/balance`), no recalcularlo.
- Un pedido del SPI es **mensual** (`period` = AAAA-MM). El pedido sugerido de LabControl se envía como pedido del período; si ya existe un pedido abierto de ese período, se suman las líneas (ver ADR-002).
- Hay dos fuentes de techo: `consumable_file_lines.max_units`, que usa el expediente, y `delivery_ceiling_line.max_quantity`, del business case. **LabControl usa el expediente como fuente**, porque es la que valida los pedidos hoy.
- El catálogo tiene versiones por familia (`product_root_id` y `factor`). LabControl guarda el producto por `root_id` y convierte cantidades con el factor de la versión despachada.

## Consecuencias

- **A favor:** una sola base, migraciones únicas, costo bajo.
- **En contra:** un error en la política es un riesgo alto. Se mitiga con la prueba de fuga obligatoria en cada PR y despliegue, más la revisión del `lc-revisor-senior`.
- **Escape futuro:** un cliente grande puede pasar a una base propia; el esquema es el mismo.

## Prueba de fuga (obligatoria desde LC-001)

Crear los tenants A y B con datos. Con `app.tenant_id = A`:

- `SELECT` en cada tabla con RLS → 0 filas de B.
- `INSERT` con `tenant_id = B` → error.
- `UPDATE` o `DELETE` sobre filas de B → 0 filas afectadas.
- Sin `app.tenant_id` → 0 filas en todas las tablas.

**Resultado del 21/11/2026** (PostgreSQL 17 local temporal, borrador LC-001 aplicado dos veces, idempotente; usuario `tester` con rol `lc_app`, no superusuario):

| Caso | Resultado |
|---|---|
| Como A, `SELECT core.sites` | Solo "Sede A" ✅ |
| Como A, `SELECT core.tenants` | 1 fila (la propia) ✅ |
| Como A, `UPDATE` de la sede de B | 0 filas afectadas ✅ |
| Como A, `INSERT` con `tenant_id = B` | Rechazado por la política ✅ |
| Sin tenant | 0 filas en `sites` y `tenants` ✅ |
| Tablas con `tenant_id` sin RLS forzada | 0 ✅ |
| `DELETE FROM audit.logs` como app | Permiso denegado ✅ |

Nota: el superusuario siempre ignora RLS. Por eso en Neon la app **nunca** se conecta con el rol dueño ni con `neondb_owner`.

La lista de tablas con RLS sale de `pg_tables` (consulta en el archivo SQL), así que una tabla nueva sin política hace fallar la prueba.


## Corrección 1 (22/11/2026) · El cliente del SPI es `client_requests`, no `clients`

La IQ en Neon (solo lectura) mostró que `public.clients` es legacy: 0 filas, sin uso (ver la skill `modulo-clientes` del SPI). La fuente de verdad es `public.client_requests` con `status = 'approved'` (1.710 clientes).

**Cambios:**

- `core.tenants.spi_client_id` = `client_requests.id`.
- Correspondencia de campos: `commercial_name`, `legal_person_business_name`, `ruc_cedula`, `establishment_city`, `establishment_province`, `client_sector`.
- `client_locations.client_id` ya referenciaba a `client_requests` (llave foránea verificada).
- `equipment_assets.client_id` existe, pero hoy no tiene ningún equipo con cliente (0 filas): la precarga de equipos llegará vacía hasta que se asignen.

**Datos encontrados en producción (22/11/2026):**

- Los 12 expedientes tenían `client_id` NULL.
- El cliente era texto libre en `metadata.standalone`, y `consumable_files.client_id` apuntaba a la tabla legacy.
- Ningún despacho tiene lote ni envases registrados.

Correcciones: CC-LC-008 (cliente) y CC-LC-009 (lote). Desviación de diseño: DEV-LC-006.
