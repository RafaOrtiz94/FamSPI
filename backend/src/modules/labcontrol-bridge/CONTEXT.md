# labcontrol-bridge

API interna del SPI para **FAM LabControl** (SaaS de clientes, repositorio aparte `fam-labcontrol`).

- **Contrato:** `fam-labcontrol/packages/contracts/spi-bridge.v1.yaml`.
- **Diseño:** ADR-002 en `docs/informes_y_documentacion_procesos/saas_consumibles/fase0/`.

## Estado

**Fase 2:** lecturas + despachos + recepción.

- **Despachos:** LabControl los consulta cada 5 minutos (enmienda 1 del ADR-002). **No se tocó `dispatchOrder`** ni el outbox.
- **Recepción:** `POST /receipts` reutiliza `consumableReceipts.service` (`ensureReceipt` + `respondPublicReceipt`). El resultado es igual que la respuesta del cliente por QR, incluido el aviso a Logística, con el nombre marcado "(LabControl)".
- **Llegan en fases siguientes:** pedidos, consumo y alertas.

## Endpoints (`/internal/labcontrol/v1`)

| Método | Ruta | Devuelve |
|---|---|---|
| GET | `/clients/:clientId` | Cliente y sedes (`client_locations`) |
| GET | `/clients/:clientId/equipment` | `equipment_assets` no retirados + nombre del modelo |
| GET | `/clients/:clientId/processes?status=registered` | Expedientes (`consumable_files`) con sus secciones como áreas; `purchase_type` traducido a `publica`/`privada` |
| GET | `/processes/:processId/limits` | Líneas del expediente con `max_units` (techo) |
| GET | `/catalog?updated_since=&cursor=` | `catalog_consumables` + factor de familia + especificación vigente; páginas de 500 |
| GET | `/clients/:clientId/dispatches?since=` | Despachos (por `dispatch_batch_id`) con lote, vencimiento, envases y estado del acta; hasta 200 ordenados por `created_at` |
| POST | `/receipts` | Recepción desde LabControl (Idempotency-Key obligatorio; guarda la respuesta en `labcontrol_bridge_requests`) |

## Seguridad (ADR-002 §2)

1. **`LABCONTROL_BRIDGE_ENABLED=true`:** si no está, todo responde **404** (apagado por defecto).
2. **Token OIDC de Google:**
   - debe ser de la cuenta `LABCONTROL_SA_EMAIL`, con audiencia `LABCONTROL_OIDC_AUDIENCE`;
   - en `NODE_ENV=production`, si falta la variable, **rechaza**.
3. **Firma `X-LC-Signature: t=<unix>,v1=hex(hmac_sha256(LABCONTROL_HMAC_IN, t + "." + cuerpo))`:**
   - tolerancia de ±300 s;
   - en GET el cuerpo es vacío;
   - en POST se firma `JSON.stringify(cuerpo)`. El bridge vuelve a serializar el cuerpo parseado (`express.json` es global), así que el cliente debe enviar exactamente `JSON.stringify(objeto)`.
4. **Cliente habilitado:** cada lectura por cliente o expediente exige `client_requests.labcontrol_enabled = true` y `status = 'approved'`; si no, responde 403 o 404.

**El cliente es `client_requests`.** `public.clients` es legacy y está vacía (ver skill `modulo-clientes`). `consumable_files.client_id` referencia a `client_requests` desde la migración 361.

Se monta en `mountPublicRoutes` (antes de `moduleAccessGuard` y del JWT de usuarios), igual que la recepción por QR o el webhook del CRM.

## Despliegue

- **Migraciones en Neon antes del backend:**
  - `360_labcontrol_bridge.sql` (`client_requests.labcontrol_enabled` y tabla de idempotencia);
  - `361_consumable_files_client_requests_fk.sql` (llave foránea del cliente del expediente);
  - corrección de datos `scripts/data-fixes/2026-11-22_consumable_files_client_backfill.sql`, **solo con el mapeo confirmado**;
  - **`353_product_versions.sql`**, porque el catálogo usa la vista `catalog_consumable_family`. **Ya está aplicada en Neon** (verificado el 22/11/2026).
- **Secretos en Secret Manager (famspi-sbox):** `LABCONTROL_HMAC_IN`, `LABCONTROL_SA_EMAIL`, `LABCONTROL_OIDC_AUDIENCE`, `LABCONTROL_BRIDGE_ENABLED`.
- Habilitar clientes uno por uno: `UPDATE client_requests SET labcontrol_enabled = true WHERE id = …`.

## Riesgos y notas

- **Pruebas** (`__tests__/labcontrolBridge.test.js`):
  - usan una base simulada;
  - el SQL se verifica contra el esquema real en la IQ de staging (IQ-LC-SPI-003).
- **`catalog_consumables.updated_at`:** no se crea en ninguna migración, pero `consumableVersions.service` la escribe. Si faltara en algún entorno, la sincronización incremental fallaría (se verifica en la IQ).
- **Saldo (`available_units`):** no se expone en la Fase 1. Llegará en `/processes/:id/balance` (Fase 3), reutilizando `getBaseConsumptionMap` de `consumable-files`.
