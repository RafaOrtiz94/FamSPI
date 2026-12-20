# ADR-002 · Integración SPI ↔ LabControl

- **Estado:** aceptado en rutas (EITOH, 21/11/2026) · campos propuestos en el [contrato OpenAPI v0](openapi_labcontrol_bridge_v0.yaml)
- **Relacionado:** [ADR-001](ADR-001_datos_multicliente_rls.md)

## Contexto

LabControl vive fuera del SPI, pero necesita del SPI los datos del cliente, sus equipos, procesos, catálogo, techos, saldos, predicciones, pedidos y despachos. El SPI, a su vez, necesita los pedidos aprobados, las recepciones y el consumo real. El SPI ya tiene una cola de eventos transaccional (`integrations/integrationOutbox.service.js` + `integrationOutboxWorker.service.js`) que hoy se usa para el CRM.

## Decisión

### 1. Módulo nuevo en el SPI: `backend/src/modules/labcontrol-bridge/`

```
labcontrol-bridge/
  labcontrolBridge.routes.js       # monta /internal/labcontrol/v1
  labcontrolBridge.controller.js
  labcontrolBridge.service.js      # SOLO lecturas + llamadas a servicios existentes
  labcontrolAuth.middleware.js     # OIDC + HMAC + cliente habilitado
  labcontrolOutbox.sender.js       # envío de eventos labcontrol.* al webhook
  CONTEXT.md
```

- Se monta en `mountPublicRoutes` (no pasa por `verifyToken` de usuarios) **con su propio middleware**, antes del catch-all.
- **No reimplementa lógica:** para crear un pedido llama a `consumableFiles.service.createOrder`, y para confirmar una recepción llama a `consumableReceipts.service`. Las reglas del SPI (saldo, extras, roles) siguen valiendo.
- El usuario técnico que crea los pedidos es `labcontrol@<dominio>` (rol `comercial` en el SPI, sin login interactivo), para que la auditoría del SPI muestre "creado desde LabControl".

### 2. Autenticación entre servicios

| Capa | Qué valida |
|---|---|
| Token OIDC de Google | `Authorization: Bearer <id_token>` emitido para la cuenta de servicio `labcontrol-api@<proyecto>.iam.gserviceaccount.com`, con audiencia = URL del SPI. Se verifica con `google-auth-library` (ya es dependencia del SPI por Drive) |
| Firma HMAC | `X-LC-Signature: t=<unix>,v1=<hex(hmac_sha256(secret, t + "." + body))>`; se rechaza si la marca de tiempo tiene más de 5 minutos |
| Cliente habilitado | El `client_id` de la ruta debe tener `clients.labcontrol_enabled = true` |
| Idempotencia | `Idempotency-Key` obligatorio en POST; se guarda en `labcontrol_bridge_requests` con la respuesta original y se devuelve igual ante un reintento |

En sentido contrario (SPI → webhook de LabControl), la misma firma HMAC con otro secreto y el token OIDC de la cuenta de servicio del SPI.

### 3. Eventos SPI → LabControl

Se agrega el prefijo `labcontrol.` al trabajador del outbox (mismo patrón que `crm.`). El evento se encola **en la misma transacción** que el cambio del SPI, así que no hay despacho sin evento.

| Evento | Dónde se encola en el SPI | Carga útil mínima |
|---|---|---|
| `labcontrol.dispatch.created` | `consumableFiles.service.dispatchOrder` | `client_id`, `consumable_file_id`, `order_id`, `dispatch_batch_id`, `dispatch_date`, `egreso_number`, líneas (`catalog_consumable_id`, `packages`, `units_per_box`, `sent_units`, `lot`, `lot_expires_at`) |
| `labcontrol.order.status_changed` | cambios de `consumable_orders.status` | `order_id`, `period`, `status`, `approved_at` |
| `labcontrol.receipt.responded` | `consumableReceipts.service` (respuesta por QR) | `dispatch_batch_id`, `status` (`received`/`discrepancy`), `notes` |
| `labcontrol.file.line_changed` | alta o cambio de línea o techo del expediente | `consumable_file_id`, `line_id`, `max_units`, `units_per_box` |
| `labcontrol.file.status_changed` | registro o anulación del expediente | `consumable_file_id`, `status` |
| `labcontrol.catalog.version_created` | `consumableVersions.service` | `catalog_id`, `root_id`, `units_per_kit`, `valid_from` |
| `labcontrol.equipment.status_changed` | `equipmentManagement.service` y mantenimientos (`fuera_de_servicio`) | `equipment_asset_id`, `status`, `from` |

Solo se encolan eventos de clientes con `labcontrol_enabled = true`. Reintentos: los del outbox actual; tras agotarlos, el evento queda en `failed` y LabControl lo recupera con la conciliación nocturna (`GET .../changes?since=`).

### 4. Pedido sugerido → pedido del SPI

- El pedido del SPI es **mensual** (`period` = AAAA-MM) y una línea referencia `consumable_file_line_id`.
- LabControl envía `POST /internal/labcontrol/v1/processes/{processId}/orders` (`processId` = `consumable_files.id`) con `period` y `lines[{ consumable_file_line_id, requested_new_units }]`.
- Si ya existe un pedido en borrador del mismo período, el SPI **le agrega o actualiza las líneas**; si el pedido ya se envió, crea uno nuevo como extra y sigue la aprobación de extras actual.
- El SPI responde con el `order_id` y el saldo restante. LabControl nunca envía más que `available_units`; si el SPI lo rechaza, se muestra el motivo al cliente.

### 5. Cambios en el SPI (lista cerrada)

1. Migración del SPI: `clients.labcontrol_enabled boolean DEFAULT false` + tabla `labcontrol_bridge_requests` (idempotencia). Va con la numeración del SPI y se aplica en Neon **antes** del despliegue.
2. Módulo `labcontrol-bridge` (lecturas + adaptadores a servicios existentes).
3. Encolado de eventos `labcontrol.*` en los 6 puntos de la tabla de la sección 3.
4. Sender `labcontrol.` en el trabajador del outbox.
5. Usuario técnico `labcontrol@` y variables `LABCONTROL_WEBHOOK_URL`, `LABCONTROL_HMAC_IN`, `LABCONTROL_HMAC_OUT`, `LABCONTROL_SA_EMAIL` en Secret Manager.

Ningún otro módulo del SPI cambia. `permisos.service.js` y `vacaciones.service.js` no se tocan.

## Consecuencias

- El SPI sigue siendo la fuente de verdad y aplica sus reglas.
- Una caída de LabControl no afecta al SPI: los eventos esperan en el outbox.
- Una caída del SPI no impide usar el inventario en LabControl: solo se demoran pedidos y recepciones nuevas, y la UI lo muestra.
- Los cambios incompatibles en el contrato van a `/v2`.

## Verificado en el código (21/11/2026)

- **`consumable_file_lines.equipment_id` guarda el `equipment_model_id`** (el modelo, no el equipo físico); se llena así en `consumableFiles.service.js` al importar equipos. Consecuencia: el expediente dice "este producto es para un cobas c 311", no "para la serie X". LabControl liga producto → **modelo** con el expediente, y modelo → **equipo físico** con `equipment_assets` del cliente (`equipment_model_id` + `client_id`). Si el cliente tiene 2 equipos del mismo modelo, el asistente de configuración le pide repartir (por defecto, 50 % y 50 %, ajustable).
- **El catálogo del SPI no tiene GTIN** (código de barras GS1); solo aparecen menciones a "barcode card" dentro de las especificaciones. Sin GTIN, escanear un kit no identifica el producto. **Decisión:** LabControl mantiene la tabla global `catalog.gtin_map (gtin, root_id, units_per_kit, verified_by)`, que se llena de dos formas:
  - **Precarga:** el lado del SPI alimenta los GTIN conocidos de los despachos, y Logística los escanea al despachar en una fase posterior.
  - **Aprendizaje en el primer escaneo:** si el GTIN es desconocido, el usuario elige el producto entre los de su despacho pendiente (lista corta, no todo el catálogo) y el mapeo queda **pendiente de verificación** por `fam_soporte`.
  - Del DataMatrix GS1 se leen lote (IA 10) y vencimiento (IA 17), que se validan contra el despacho.
- **`dispatchOrder` ya corre en una transacción explícita** (`client.query("BEGIN")`): el evento `labcontrol.dispatch.created` se encola con `enqueueIntegrationEvent({ ..., dbClient: client })` dentro de ella.


## Enmienda 1 (21/11/2026, Fase 2) · Despachos por consulta periódica en lugar de eventos

**Decisión.** En la Fase 2, LabControl obtiene los despachos con `GET /internal/labcontrol/v1/clients/{id}/dispatches?since=` cada 5 minutos (job `dispatch-sync`, Cloud Scheduler). **No** se encola `labcontrol.dispatch.created` dentro de `consumableFiles.service.dispatchOrder`.

**Por qué:**

- `dispatchOrder` es un flujo crítico que Logística usa en producción. Agregarle un paso dentro de su transacción significa que una falla de ese paso podría revertir un despacho real. Con la consulta periódica, el despacho del SPI no cambia en nada.
- La consulta es idempotente: inserción por `dispatch_batch_id` y cursor por `created_at`. Cumple a la vez el papel de la "conciliación nocturna" prevista, así que hay un solo mecanismo en lugar de dos.
- Una latencia de hasta 5 minutos es aceptable para recibir un despacho que tarda horas o días en llegar físicamente.

**Recepción.** `POST /receipts` reutiliza `consumableReceipts.service` (`ensureReceipt` + `respondPublicReceipt`), con idempotencia en `labcontrol_bridge_requests`. Si el cliente ya respondió por QR, el 409 se da por sincronizado.

**Cuándo volver a eventos.** Si un requisito exige latencia de segundos (por ejemplo, avisos push al despachar en la Fase 3), se encolará el evento con un `SAVEPOINT`, de modo que una falla no revierta el despacho.

**Registro.** CC-LC-006.


## Corrección 1 (22/11/2026)

Donde este ADR dice `clients.labcontrol_enabled` o `public.clients`, debe leerse `client_requests` (ver la corrección 1 del ADR-001). La migración 360 ya está corregida, y nunca se aplicó con el nombre anterior.

## Corrección 2 (22/11/2026, Fase 3) · `createOrder` siempre crea un pedido nuevo

La sección "Pedidos" (línea "Si ya existe un pedido en borrador del mismo período, el SPI le agrega o actualiza las líneas") **no corresponde al código**. Verificado en `consumableFiles.service.js#createOrder`:

- Cada llamada **inserta un pedido nuevo**. No busca ni completa un borrador del período.
- Por línea calcula `available = max_units − lo ya pedido` (`getBaseConsumptionMap`).
- Lo que exceda el saldo queda como **excedente pendiente** (`extra_pending`) para que lo revise Operaciones. Si nada excede, el pedido queda `approved`.

**Decisión:**

1. LabControl acota cada línea al saldo antes de aprobar: la regla se cumple en los dos sistemas.
2. Cada aprobación en LabControl es un pedido nuevo en el SPI, con `Idempotency-Key = suggestion:<id>`. Un reintento nunca duplica el pedido.
3. La referencia de la sugerencia queda en las notas del pedido.
4. El pedido se crea con un **usuario técnico** (`LABCONTROL_SPI_USER_EMAIL`), cuyo rol debe estar en `FILE_EDIT_ROLES`. Si no existe, el bridge responde 503 y no crea nada.
5. El saldo que muestra LabControl lo calcula siempre el SPI (`GET /processes/{id}/balance`, con la misma función que usa `createOrder`). El máximo de cada línea también se toma de esa respuesta.

Contrato actualizado a **v0.3.0** (`packages/contracts/spi-bridge.v1.yaml`): `OrderCreate`/`OrderCreated` según la implementación, y ruta nueva `GET /processes/{id}/orders/{orderId}`. Registro: CC-LC-010.
