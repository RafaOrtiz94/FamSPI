# VAL-ERP-05 · Cualificación de diseño (DQ)

| Campo | Valor |
|---|---|
| Versión | 0.1 · 22/11/2026 |
| Revisión | TI (EITOH). Pendiente: revisión contable del FBOH para DQ-01 |

## DQ-01 · Núcleo contable con controles en la base de datos

- **Diseño:** migración `ERP-002_libro_mayor_nucleo.sql`; ADR-001 del repositorio `fam-erp`.
- **Tablas:** `accounts`, `cost_centers`, `periods`, `journals`, `number_counters`, `journal_entries` y `journal_lines`, en el esquema `erp_ledger`.
- **Controles implementados como disparadores**, no solo como código de la API:

| Control | Implementación |
|---|---|
| C1 partida doble | `entries_guard` suma las líneas al pasar de borrador a contabilizado; exige al menos 2 líneas; `CHECK` de una sola columna con valor |
| C2 inmutabilidad | `entries_guard` y `lines_guard` rechazan UPDATE y DELETE sobre contabilizados; `block_truncate` rechaza el vaciado |
| C3 reversa | `reverses_entry_id UNIQUE`; al contabilizar se compara la reversa con el original (`EXCEPT` en ambos sentidos) |
| C4 períodos | `entries_guard` rechaza contabilizar en un período cerrado; `periods_guard` exige que no haya borradores para cerrar y un motivo (`app.reason`) para reabrir |
| C5 numeración | Contador por diario y año con `UPDATE … RETURNING` (bloqueo de fila); el número de un borrador se fuerza a nulo |
| C8 y C12 | `lines_guard` exige una cuenta de movimiento activa y un centro de costo cuando la cuenta lo pide |
| C10 y C11 | Fecha contable dentro del período; `created_at` la pone el servidor; `source_type` y `source_ref` |
| C16 | `posted_by` se toma de `app.user_id` y debe ser distinto de `created_by` |

- **Importes:** `NUMERIC(18,2)`. El driver devuelve texto (sin `parseFloat`); los reportes fuerzan dos decimales; la web suma con BigInt.
- **Reportes:** se calculan en SQL solo con contabilizados. Las agrupaciones suman sus subcuentas por prefijo de código, y el saldo se presenta según la naturaleza.

## DQ-02 · Acceso, roles y segregación

- **Ingreso:** contraseña con hash scrypt y bloqueo tras 5 intentos durante 15 minutos.
- **Doble factor:** TOTP obligatorio para `jefe_contable` y `admin_ti`; el secreto se cifra con AES-256-GCM.
- **Tokens:** JWT HS256 de 10 h con `token_version`, que permite revocar las sesiones.

Matriz de permisos (`CAN` en `middleware/auth.ts`):

| Acción | Contador | Jefe contable | Auditor | Administrador de TI |
|---|---|---|---|---|
| Registrar y editar borradores propios | Sí | Sí | – | – |
| Contabilizar (nunca lo propio) | – | Sí | – | – |
| Cerrar y reabrir períodos, plan de cuentas | – | Sí | – | – |
| Libros y reportes | Sí | Sí | Sí | – |
| Auditoría | – | Sí | Sí | – |
| Usuarios | – | – | – | Sí |

## DQ-03 · Arquitectura y despliegue aparte del SPI

- **Repositorio propio** `fam-erp`, con el mismo stack que LabControl:
  - Express 5 + TypeScript (Node 24);
  - PostgreSQL;
  - React 19 + Vite + Tailwind 4.
- **Despliegue previsto:** Cloud Run (API), Neon (base propia, separada de la del SPI) y Firebase Hosting (web). Detalle en el ADR-002.
- **Integración con el SPI**, por ejemplo para los viáticos: solo por API con autenticación de servicio. Ningún sistema lee la base del otro.
- **Migraciones:** `ERP-NNN` con checksum SHA-256 en `erp_meta.migrations`; una migración aplicada no se edita.
- **Datos de demostración:** `scripts/seed-demo.ts`, solo para el ambiente local. El plan de cuentas que carga es un borrador.

## DQ-04 · Interfaz

**Pantalla de módulos (CC-ERP-003):** al ingresar se muestran los 16 módulos del ERP como iconos grandes en 4 áreas (finanzas, inventario y operaciones, compras y ventas, control y administración), definidos en `apps/web/src/modules.ts`. Cada módulo muestra su estado: disponible, sin acceso para el rol, o la fase en que llega. Los módulos no construidos abren una ficha con lo que harán, su fase, sus dependencias y cómo se validan, sin datos de ejemplo. Los módulos GxP (inventario por lote y despacho) llevan su marca.

Interfaz pensada para escritorio y adaptable, en español:

- menú por rol;
- aviso permanente de prototipo;
- tablas con cifras alineadas y formato `1.234,56`;
- el formulario de asiento muestra el cuadre en tiempo real y acepta coma o punto decimal;
- el detalle muestra quién registró, quién contabilizó y el historial de auditoría;
- los libros se exportan a CSV y se imprimen.

## DQ-05 · Fase 2: auxiliares, tesorería, activos y cierre

- **Diseño:** migraciones `ERP-003_auxiliares_tesoreria_activos.sql` y `ERP-004_partidas_descripcion_linea.sql`; rutas `subledger`, `treasury`, `assets` y `closing`.

| Elemento | Implementación |
|---|---|
| Terceros | `erp_sub.partners`; `erp_sub.valid_ec_id()` valida la cédula (módulo 10) y el RUC (natural, sociedad privada con módulo 11 sobre 9 dígitos, entidad pública con módulo 11 sobre 8) dentro de un `CHECK` |
| C6 | `lines_guard` (reemplazado en ERP-003): una cuenta de control exige un tercero activo del tipo correcto. Las líneas llevan `partner_id` y `due_date` |
| Partidas abiertas | Vista `erp_sub.open_items`: líneas contabilizadas de cuentas de control, con lo aplicado en cruces vigentes y el saldo pendiente |
| C7 | `matchings` y `matching_lines`. Disparador de inserción: mismo tercero y cuenta, lado correcto, sin sobre-aplicar. Disparador de restricción diferido: debe = haber al confirmar. Inmutables; deshacer solo marca `undone_at` con motivo (`app.reason`) |
| Tesorería | `statements` (SHA-256 único por cuenta, inmutable) y `statement_lines`. La conciliación exige la misma cuenta, el mismo importe y una línea contabilizada; deshacerla exige motivo. La API controla saldo inicial + movimientos = saldo final |
| Activos | `assets` (con `opening_accumulated` y `opening_as_of` para los migrados) y `depreciation`, con clave primaria (activo, año, mes) y cascada al borrar el borrador. Cuota del mes = acumulado esperado(n) − acumulado esperado(n−1), en SQL `NUMERIC` |
| Cierre (C13) | La lista se calcula en la API (período anterior, borradores, depreciación, bancos, C6, cuadre). El cierre real sigue protegido por `periods_guard` |
| Estados financieros (C14) | La sección (`fs_section`) se define en cada cuenta raíz. La ecuación activo = pasivo + patrimonio + resultado del ejercicio + resultados anteriores sin cerrar se verifica en centavos exactos |

**Políticas en borrador** (las confirma el FBOH):

- depreciación en línea recta desde el mes siguiente a la compra, con el último mes absorbiendo el redondeo;
- antigüedad por fecha de vencimiento (por omisión, la fecha contable);
- secciones 1 a 6 del plan borrador.

## DQ-06 · Fase 3 (prototipo parcial): facturación electrónica

- **Diseño:** migración `ERP-005_fiscal_sri.sql`, `src/fiscal/sri.ts` y `modules/fiscal.routes.ts`.

| Elemento | Implementación |
|---|---|
| Emisor | `erp_fiscal.issuer`: una sola fila, RUC validado y `environment = '1'` forzado por `CHECK` (producción bloqueada) |
| Puntos de emisión y secuencial | `establishments`, `emission_points` y `sequence_counters` (punto, tipo). Incremento con `UPDATE … RETURNING` dentro de la transacción de emisión |
| Comprobante | `documents` y `document_lines`. Borrador editable solo por quien lo creó. Emitido: inmutable por disparador (`ERP_SRI_IMMUTABLE`), con XML y su SHA-256 |
| Nota de crédito | Referencia una factura emitida del mismo cliente; el disparador impide que la suma de notas supere la factura |
| Cálculo | BigInt en micro-unidades: subtotal redondeado a centavos (mitad hacia arriba) menos el descuento; IVA por línea redondeado; totales por código de porcentaje |
| Clave de acceso | 48 dígitos más el verificador módulo 11 (pesos 2 a 7 desde la derecha; 11 → 0, 10 → 1). Código numérico aleatorio de 8 dígitos |
| XML | Factura y nota de crédito versión 1.1.0 (infoTributaria, infoFactura o infoNotaCredito, detalles, infoAdicional), con escape de caracteres. Validación **interna**: clave, verificador, campos de serie, fecha, dos decimales y etiquetas balanceadas |
| Contabilidad | Al emitir se crea el asiento VENTAS en borrador (`invoice` o `credit_note`): cliente con vencimiento según el plazo, ingresos e IVA. Las cuentas se toman de la configuración del emisor |

**Fuera del prototipo:** firma XAdES-BES, servicios SOAP del SRI, XSD oficial, código de barras del RIDE, retenciones, guías, liquidaciones, notas de débito y ATS.

## DQ-07 · Automatizaciones

- **Diseño:** migración `ERP-006_automatizaciones.sql`, `src/jobs/registry.ts` y `modules/ops.routes.ts`.
- **Ejecución:** cada proceso corre en una transacción como el usuario técnico **Automatización** (`00000000-…-a170`, inactivo, sin contraseña), así la auditoría muestra quién hizo qué.
- **Una vez por franja:** `job_runs` tiene un índice único (proceso, franja). Una ejecución terminada no cambia (`job_runs_guard`).
- **Disparo:**
  - programador interno cada minuto con `ENABLE_JOBS=true`, en una sola instancia;
  - en Cloud Run, Cloud Scheduler llama a `POST /v1/scheduler/:job` con `x-jobs-secret`, comparado en tiempo constante;
  - ejecución manual por el jefe contable o TI.
- **Avisos:** `erp_ops.notifications` con una clave única **mientras el aviso está abierto**. Si la condición reaparece después de resuelta, se crea un aviso nuevo, sin las lecturas del anterior.

| Proceso | Horario (Ecuador) | Qué hace |
|---|---|---|
| Verificación de integridad | 06:00 diario | Cuadre, líneas de control con tercero, disparadores de control activos (R-03) |
| Cartera vencida | 07:00 diario | Aviso por cliente con facturas vencidas a más de 30 días |
| Pagos por vencer | 07:05 diario | Resumen de facturas de proveedores que vencen en 7 días |
| Borradores sin contabilizar | 08:00 diario | Asientos en borrador con más de 3 días |
| Cruce automático | 02:00 diario | FIFO por tercero y cuenta de control |
| Conciliación bancaria | 02:30 diario | Reintenta la conciliación de los extractos pendientes |
| Depreciación mensual | Día 1, 03:00 | Borrador del mes anterior |
| Recordatorio de cierre | 08:15 diario, desde el día 5 | Mes anterior abierto |
| Siguiente ejercicio | 1 de diciembre, 04:00 | Crea los 13 períodos del año siguiente |
| Comprobantes sin emitir | 08:30 diario | Facturas o notas de crédito en borrador con más de 1 día |

**Inmediatas:**

- conciliación al importar un extracto;
- cruce FIFO al contabilizar un cobro o un pago.

## DQ-08 · Fase 4: inventario por lote (GxP)

- **Diseño:** migración `ERP-007_inventario_por_lote.sql` y `modules/stock.routes.ts`.

| Elemento | Implementación |
|---|---|
| Roles | `bodega` (movimientos y conteos), `calidad` (estado de los lotes); el jefe contable aprueba la toma física |
| Productos | `products` con sus cuentas de inventario y costo de ventas; `product_aliases` (fuente, código) único: equivalencias con el SPI |
| Lotes | `lots_guard`: nace en cuarentena; transiciones permitidas; motivo obligatorio (`app.reason`); usuario y hora registrados; vencido es terminal |
| Movimientos | `stock_moves` con un `CHECK` de origen y destino por tipo. `moves_guard`: inmutable; despacho solo de lotes liberados y vigentes; sin negativos (bloqueo consultivo por producto); costo promedio ponderado y saldo del kardex en cada movimiento |
| Existencias | Vista `erp_stock.stock`: entradas menos salidas por lote y ubicación |
| Documentos | `documents` (sin borrado) con su asiento en borrador: recepción (inventario contra recepciones por facturar), despacho (costo de ventas contra inventario), ajustes (mermas contra inventario). Transferencia y saldo inicial sin asiento |
| Toma física | `counts` y `count_lines` (foto inmutable de la existencia del sistema); aprobación con quien aprueba distinto de quien cuenta (`CHECK`); el ajuste queda a nombre de quien contó para que el jefe pueda contabilizarlo |
| Controles diarios | `lot_expiry` (vencidos y por vencer); `integrity_check` agrega kardex = mayor + borradores |

## DQ-09 · Fase 5: compras con el SRI, órdenes de compra y ventas

- **Diseño:** migración `ERP-008_compras_ventas_sri_recibidos.sql`, `src/sri/client.ts`, `modules/purchases.routes.ts` y `modules/sales.routes.ts`.

| Elemento | Implementación |
|---|---|
| Roles | `compras` (recibidos y órdenes), `ventas` (pedidos y factura); el contador registra la factura del proveedor; el jefe contable aprueba órdenes |
| Criterio del SRI | Identificar por clave (TXT o RIDE) → consultar `AutorizacionComprobantesOffline` → guardar el XML; reintentos 1 h/6 h/1 día/3 días (no encontrado) y 1/15/120/1.440 min (sin conexión) |
| Recibidos | `sri_import_batches` (huella del archivo única); `sri_received` (clave única, tipo = posiciones 9-10 de la clave por `CHECK`); `sri_received_guard`: origen y XML inalterables, rechazo con motivo, registro solo si está autorizado |
| Importes | Texto exacto a `NUMERIC` (`exact2`), sin coma flotante |
| Registro | Asiento en borrador `supplier_invoice`: gasto con centro de costo o recepciones por facturar; IVA en compras y proveedor con vencimiento (cuentas en el emisor) |
| Órdenes de compra | `orders` con `CHECK` creador ≠ aprobador; recepción ≤ 105 %; la recepción crea el documento de inventario en cuarentena |
| Tres vías | Subtotal de la factura ≤ recibido no facturado + 1 % (`PO_MISMATCH`) |
| Ventas | `erp_sales.orders` con guardia de transiciones borrador → confirmado → despachado → facturado; despacho por `createStockDocument` (FEFO) y factura por `saveDraft` + `issueDocument` de la Fase 3 |
| Nuestros comprobantes | `documents_guard` redefinido: en emitidos solo cambian `sri_status`, `sri_checked_at` y `sri_message` |
| Automatizaciones | `sri_received` (cada 15 minutos) y `sri_emitted_status` (diaria) |

## DQ-10 · Crédito y cobranza (ERP, LabControl y SPI)

- **Diseño:** migraciones `ERP-009_credito_y_cobranza.sql` y `ERP-010_credito_a_la_fecha_actual.sql`, `modules/credit.routes.ts`, proceso `customer_dunning`; LabControl `LC-005` y `src/erp/credit.ts`; SPI `services/erpCredit.service.js`.

| Elemento | Implementación |
|---|---|
| Fuente única | `erp_sub.credit_status(cliente, fecha)`: saldo, vencido, días de mora, gracia, cupo, excepción vigente → estado y motivo |
| Política por cliente | `partners.credit_grace_days` (0–365, 30 por omisión), `credit_limit`, `dunning_email`; auditoría de la tabla de terceros |
| Bloqueo | `orders_credit_check` (pedido → confirmado) y `documents_credit_check` (factura → emitida) llaman a `assert_credit` a la fecha actual |
| Excepciones | `credit_exceptions`: `CHECK` de máximo 30 días y motivo; `credit_exceptions_guard`: sin borrado, solo revocación, no con cartera castigada |
| Castigo | Columnas `written_off_*` con `CHECK` de completitud (fecha, usuario, motivo ≥ 10) |
| Correo | `email_outbox` inalterable (solo cambia el estado del envío); estado `simulated` sin transporte configurado |
| Servicio | `GET /v1/service/credit-status`, `ERP_SERVICE_KEYS` (una clave ≥ 24 caracteres por sistema, `timingSafeEqual`); `credit_checks` registra cada consulta |
| Consumidores | LabControl: antes de aprobar el pedido sugerido, fuera de la transacción, guarda la respuesta en el pedido; SPI: en `createOrder`, apagado por omisión. Ambos permiten si el ERP no responde |
| Integridad diaria | Los cuatro disparadores nuevos se suman a la verificación de controles activos |

## DQ-11 · Venta por equivalencias y controles ARCSA de producto y lote

- **Diseño:** migraciones `ERP-011_equivalencias_y_arcsa.sql`, `ERP-012_lineas_pedido_equivalencias.sql`, `ERP-013_devolucion_origen_destino.sql` y `ERP-014_devolucion_documento_decision.sql`; `modules/stock.routes.ts` y `modules/sales.routes.ts`.

| Elemento | Implementación |
|---|---|
| Equivalencia | `products.det_per_unit`; `planLine(det, det/kit, saldo)` → kits = ⌈(det − saldo usado)/det por kit⌉, sobrante = kits × det por kit − faltante |
| Saldo del cliente | `erp_sales.det_ledger` inalterable (sobrante, consumo, bonificación) con bloqueo consultivo por cliente y producto y sin saldo negativo; vista `det_balances` |
| Pedido | `order_lines.units_to_ship`, `balance_used_det`, `surplus_det` se fijan una vez al despachar (ERP-012); la confirmación verifica existencias para los kits |
| Contabilidad | Despacho: costo de ventas por los kits; asiento de equivalencias en borrador: inventario en poder de clientes (`settings.customer_held_account_id`) contra costo de ventas por el sobrante, y a la inversa por el saldo usado; tercero en la línea si la cuenta es de control |
| Registro sanitario | `products`: `is_medical_device`, `sanitary_reg_number`, `_expires`, `_status`, `sanitary_holder`, `distribution_auth_ref`, `_expires`; `moves_arcsa_guard` al recibir y despachar (no en saldo inicial) |
| Destinatario | `documents.partner_id`, obligatorio en despachos y devoluciones (`CHECK … NOT VALID`: rige desde ERP-011) |
| Devoluciones | `doc_type`/`move_type` `return`, entrada a costo promedio contra costo de ventas; `locations.is_returns`; `erp_stock.returns` con `CHECK` quien recibe ≠ quien decide y guardia de inmutabilidad; salida del área solo con la decisión (`return_id`) |
| Trazabilidad | `GET /stock/lots/:id/trace`: movimientos con documento, proveedor y cliente; clientes con despachado y devuelto; existencias por ubicación |

## DQ-12 · Reserva en tiempo real y aprobación de pedidos

- **Diseño:** migraciones `ERP-015_reservas_y_aprobacion_de_pedidos.sql`, `ERP-016_disponible_descuenta_reservas.sql` y `ERP-017_factura_de_pedido_aprobado.sql`; `modules/sales.routes.ts` (`/holds/:key`, `/orders/:id/approve|reject|cancel`).

| Elemento | Implementación |
|---|---|
| Reserva | `erp_sales.reservations` (separación del formulario con `hold_key` y 15 min, o reserva del pedido; 48 h si espera aprobación; vigente si `expires_at` es nulo o futuro) |
| Disponible | `erp_sales.available_units`: liberado y vigente fuera de devoluciones menos lo separado por otros |
| Controles | `reservations_guard` (no separar más de lo disponible, con bloqueo por producto y bodega); `moves_reservation_guard` (despacho o baja no toma lo separado) |
| Crédito | Estado `pending_approval`; `credit_approved_by` distinto de `created_by`, con motivo; `orders_credit_check` y `documents_credit_check` redefinidos (castigada nunca; la aprobación del pedido cubre su factura) |

## DQ-13 · Aprobación de comprobantes al SRI, retención y guía de remisión

- **Diseño:** migraciones `ERP-018_aprobacion_sri_retenciones_guias.sql` y `ERP-019_credito_al_emitir_tras_aprobacion.sql`; `modules/fiscal.routes.ts` (`submit`, `approve`, `reject`, `withholdings`, `waybills`) y `fiscal/sri.ts` (`buildWithholdingXml` 2.0.0, `buildWaybillXml` 1.1.0).

| Elemento | Implementación |
|---|---|
| Estados | `draft → pending_approval → issued`; rechazo vuelve a `draft` con `rejection_reason` |
| Controles | `documents_approval_guard` (no se emite desde borrador, no se edita por aprobar); `CHECK documents_approved_to_issue` (aprobador ≠ preparador; `NOT VALID` para lo emitido antes); líneas de cualquier tipo inmutables fuera de borrador |
| Emisión | `issueDocument(approver)`: solo desde por aprobar; secuencial, clave, XML y asiento registrados por el usuario técnico; `approved_by` y `issued_by` (sistema) |
| Retención | `withholding_codes` (por validar), `withholding_lines` con documento sustento y enlace a la factura recibida; cuentas de retenciones en el emisor |
| Guía | `waybills` (transportista, placa, ruta, fechas, motivo, despacho) y `waybill_lines` (lote y vencimiento) |

## Observaciones de diseño

| Código | Observación | Tratamiento |
|---|---|---|
| DQ-OBS-ERP-001 | El dueño de la base puede desactivar disparadores (limitación de PostgreSQL) | Riesgo R-03: rol de aplicación sin dueño, credencial del dueño restringida, verificación en IQ |
| DQ-OBS-ERP-003 | Las cuentas de anticipos (control `advance`) exigen tercero, pero todavía no tienen una pantalla de auxiliar propia | Se agrega en la Fase 2 definitiva o se muestran dentro de cuentas por cobrar y por pagar, según decida el FBOH |
| DQ-OBS-ERP-002 | El plan de cuentas del prototipo no tiene equivalencias con la Supercias (`scvs_code` vacío) | Se completa con el plan firmado (URS-ERP-COA-002) |
