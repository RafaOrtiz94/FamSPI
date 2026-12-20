# Recorrido E2E de compras (privada y pública) — hallazgos

Fecha: 2026-11-24
Ambiente: staging local (`scripts/staging_local.ps1`: backend 8090, frontend 3101, PostgreSQL 5544)

## Alcance

Llevar al final una compra privada y una compra pública en staging local. El objetivo era que el Workspace de Compras (`/dashboard/purchases/workspace`) mostrara todos los pasos y flujos completos.

## Método

- Los pasos se ejecutaron por la API HTTP real, con las cuentas `prueba.<rol>` (login `POST /api/v1/auth/local-login`). Cada paso lo hizo el rol al que le corresponde.
- Los documentos son PDF de ejemplo generados con pdfkit. Se guardan en disco con el modo Drive local de `backend/src/utils/drive.js` (`isLocalStagingDrive`), así que sus enlaces son `file:///` y el navegador no los abre.
- Solo se sembraron en la base los datos cuyo flujo depende de Google o de un rol sin cuenta de prueba (ver «Datos sembrados»).
- La verificación final se hizo en el navegador con Playwright, como `jefe_comercial`: ambos expedientes se abren y se ven como entregados, sin errores de página.

## Expedientes resultantes

| Tipo | ID | Cliente | Estado final |
|---|---|---|---|
| Privada (venta directa) | `bda889b6-e84d-41c7-b3a1-bad560d8e6e9` | Laboratorio Demo Flujo Completo | `delivered_signed` |
| Pública | `89bc611d-07ea-41aa-81b9-a2685f3815cc` | Hospital Público Demo Flujo Completo | `completed` |

### Secuencia real de la compra privada (venta directa)

| # | Rol | Endpoint (`/private-purchases/:id/...`) | Estado resultante |
|---|---|---|---|
| 1 | comercial | `POST /private-purchases` | `pending_backoffice` → `acp_availability_requested` (pasa solo a disponibilidad) |
| 2 | acp_comercial | `start-availability` | sin cambio (registra el correo al proveedor) |
| 3 | acp_comercial | `provider-response` | sin cambio (solo guarda la respuesta) |
| 4 | comercial | `transition` → `acp_availability_confirmed` | `acp_availability_confirmed` |
| 5 | acp_comercial | `request-proforma`, `upload-proforma`, `upload-signed-proforma` | sin cambio |
| 6 | acp_comercial | `transition` → `offer_sent` (ver hallazgo 1) | `offer_sent` |
| 7 | comercial | `offer/signed` | `client_registration_requested` |
| 8 | comercial | `register-client` | `client_registered` |
| 9 | comercial | `inspection-request` | `inspection_requested` |
| 10 | jefe_servicio / ing_servicio | `coordinate-inspection-date`, `site-inspection` (F.ST-07) | sin cambio |
| 11 | comercial | `submit-contract`, `client-id-document`, `contract/client-signed` | `pending_contract_approval` |
| 12 | gerencia_general / acp_comercial | `contract/gerencia-decision`, `contract/acp-signed` | `contract_available` |
| 13 | acp_comercial / jefe_operaciones | `provider-contract/received`, `provider-delivery-date`, `operations-details`, `request-delivery-dates` | `delivery_dates_requested` |
| 14 | jefe_comercial | `submit-delivery-dates` | `delivery_dates_submitted` |
| 15 | jefe_operaciones | `mark-equipment-arrived` | `waiting_dispatch` |
| 16 | jefe_logistica | `dispatch-details`, `delivery-guides` | `delivery_act_draft_ready` |
| 17 | jefe_servicio | `delivery-act/assign` | `delivery_act_tech_assigned` |
| 18 | jefe_logistica | `delivery-act` | `delivery_act_logistics_signed` |
| 19 | varios | `installation-workflow`: `dispatch_request`, `logistics_validation`, `visual_inspection_fst14`, `verification_decision` | sin cambio (requisitos del cierre) |
| 20 | ing_servicio | `delivery-act/finalize` | `delivery_act_generated` |
| 21 | jefe_logistica | `complete-delivery` | `delivered_signed` |

### Secuencia real de la compra pública

| # | Rol | Endpoint (`/equipment-purchases/:id/...`) | Estado resultante |
|---|---|---|---|
| 1 | comercial | `POST /equipment-purchases` (`assigned_to` = ACP) | `pending_provider_assignment` |
| 2 | acp_comercial | `start-availability`, `provider-response` | `waiting_proforma` |
| 3 | acp_comercial | `request-proforma`, `upload-proforma` (multipart) | `proforma_received` |
| 4 | acp_comercial | `reserve`, `submit-signed-proforma-with-inspection` (multipart) | `pending_contract` (además crea el BC automático) |
| 5 | acp_comercial | `request-inspection` (ver hallazgo 3) | sin cambio |
| 6 | jefe_servicio / ing_servicio | `coordinate-inspection-date`, `site-inspection` (F.ST-07) | sin cambio |
| 7 | acp_comercial | `public-portal-outcome` (`won`), `client-registration` | sin cambio |
| 8 | acp_comercial | `upload-contract` (multipart; exige BC factible y checklist) | `contract_available` |
| 9 | jefe_operaciones | `request-delivery-dates`, `submit-delivery-dates` | `delivery_dates_submitted` |
| 10 | jefe_operaciones | `mark-equipment-arrived`, `mark-dispatch-ready` | `dispatch_ready` |
| 11 | varios | `installation-workflow` (mismos 4 requisitos que la privada; ver hallazgo 2) | sin cambio |
| 12 | jefe_operaciones | `complete-delivery` | `completed` |
| 13 | jefe_comercial / jefe_operaciones | `set-purchase-type` (`public`), `register-serial` | sin cambio |

## Datos sembrados directamente en la base (solo la compra pública)

| Dato | Motivo | Cómo se sembró |
|---|---|---|
| Factibilidad del BC automático `163128ed-fe60-4150-b0dd-e3b9720add64` | `feasibility-decision` exige antes «exportar los reactivos», un paso que depende de Google Sheets y no existe en local | Mismas escrituras que `saveFeasibilityDecision` (`businessCase.service.js:337`): `bc_stage='factible'` y `modern_bc_metadata.feasibility` con `status`, `decision` y los campos de cierre. La nota indica «DEMO sembrado» |
| Cliente aprobado `client_requests.id = 3825` | El checklist del contrato exige el cliente registrado. El alta de clientes requiere backoffice, y staging no tiene esa cuenta | Fila `status='approved'` con `commercial_name` igual al de la compra; `autoResolvePublicClientRegistration` la vinculó sola |

## Hallazgos

Resumen por severidad:

| # | Severidad | Hallazgo |
|---|---|---|
| 1 | Alta | Oferta privada guardada aunque la transición falle |
| 2 | Alta | Logística no puede validar la instalación de una compra pública |
| 3 | Media | Mensaje engañoso al subir la proforma pública firmada |
| 4 | Media | La pestaña Entrenamiento del expediente nunca se completa |
| 5 | Media | La pestaña Comercial de la compra pública queda en «pendiente» con BC factible |

### 1. La oferta privada se guarda aunque la transición falle — Alta

- **Dónde:** `backend/src/modules/private-purchases/privatePurchases.service.js:1983` (`sendOffer`).
- **Qué pasa:** el método primero sube el archivo y guarda `offer_document_id` (líneas 2027–2031). Recién después llama a `transitionState(..., OFFER_SENT)` (línea 2043), sin transacción que lo envuelva.
- **Reproducción:** con la compra en `acp_availability_requested`, `POST /:id/offer` como `acp_comercial` responde `400 Invalid transition from acp_availability_requested to offer_sent`, pero la oferta queda guardada. Al reintentar en el estado correcto responde `409 DOC_ALREADY_EXISTS` («Oferta ya fue subida anteriormente»). La compra queda trabada: solo sale con un `transition` manual.
- **Corrección sugerida:** validar la transición (`validate-transition` o la tabla `PRIVATE_PURCHASE_TRANSITIONS`) antes de subir el archivo, o hacer la escritura y la transición en una misma transacción. Revisar si `sendOffer` no es el único método que repite este patrón.

### 2. Logística no puede validar la instalación de una compra pública — Alta

- **Dónde:** `backend/src/modules/equipment-purchases/equipmentPurchases.service.js:2542` (`getById`).
- **Qué pasa:** `getById` solo deja pasar al creador, al asignado, a `MANAGER_ROLES` y a los roles de `canViewInspectionQueue` (línea 399). `jefe_logistica` y `logistica` no están en ninguno de esos grupos, aunque `canManageDelivery` (línea 439) sí los incluye.
- **Reproducción:** `PATCH /equipment-purchases/:id/installation-workflow` con `action: "logistics_validation"` como `jefe_logistica` responde `404 REQUEST_NOT_FOUND`. Después, `complete-delivery` responde `409 INSTALLATION_CLOSURE_BLOCKED` con `LOGISTICS_VALIDATION_PENDING`.
- **Impacto:** en producción, logística no puede cerrar su parte de una compra pública; la tiene que hacer un rol gerencial. En la compra privada el mismo paso funciona con `jefe_logistica`.
- **Corrección sugerida:** incluir en `getById` a los roles de `canManageDelivery`, o al menos a `jefe_logistica` y `logistica` cuando la compra está en etapa de entrega.

### 3. Mensaje engañoso al subir la proforma pública firmada — Media

- **Dónde:** `backend/src/modules/equipment-purchases/equipmentPurchases.controller.js:684` y `equipmentPurchases.service.js:3422`.
- **Qué pasa:** `POST /:id/submit-signed-proforma-with-inspection` responde «Proforma firmada subida e inspección de ambiente creada». Sin embargo, el servicio devuelve `inspection_request: null` (línea 3456) y no guarda las fechas recibidas: `inspection_min_date` e `inspection_max_date` quedan en `null`.
- **Impacto:** el usuario cree que pidió la inspección, pero no existe. Mientras no se llame a `request-inspection`, el jefe de servicio no ve la compra: le da 404, porque `getById` exige `inspection_request_id` o las fechas.
- **Corrección sugerida:** que el endpoint vuelva a crear la inspección con las fechas recibidas (llamando a `requestInspectionEnvironment`), o cambiar el mensaje y dejar de pedir fechas que no se usan.

### 4. La pestaña Entrenamiento del expediente nunca se completa — Media

- **Dónde:** `spi_front/src/modules/shared/purchases-workspace/expediente/tabs/TrainingTab.jsx:18`.
- **Qué pasa:** la pestaña busca `training_plan` y `training_attendance` en la compra (`purchase.training_workflow`, `purchase.training` o campos directos). Ningún punto del backend escribe esos campos en `private_purchase_requests` ni en `equipment_purchase_requests`. El flujo real de capacitación ST-01-01 guarda en sus propias tablas (`backend/src/modules/servicio/trainingWorkflow.service.js`).
- **Impacto:** la pestaña muestra «pendiente» en todos los expedientes, aunque la capacitación esté hecha.
- **Corrección sugerida:** que la pestaña consulte el flujo ST-01-01 (`getTrainingWorkflow` con `source_type` `private_purchase` o `public_purchase` y el id de la compra), o que `getById` de cada compra adjunte ese resumen.

### 5. La pestaña Comercial de la compra pública queda en «pendiente» con BC factible — Media

- **Dónde:** `spi_front/src/modules/shared/purchases-workspace/expediente/tabs/CommercialTab.jsx:228-229`.
- **Qué pasa:** `bcStageLabel = bcData?.bc_status || bcData?.status || bcData?.current_stage`. El BC automático tiene `status = 'draft'`, y `saveFeasibilityDecision` (`businessCase.service.js:337`) solo cambia `bc_stage` y `modern_bc_metadata`, nunca `status`. Por eso el estado leído siempre es `draft` y `bcIsComplete` sale falso.
- **Impacto:** toda compra pública con BC muestra «Comercial: pendiente» aunque el BC sea factible y la compra esté completada. Por el mismo camino, «Modalidad» sale «Sin definir» en las públicas (`effectiveModality` lee `private_modality`, línea 161).
- **Corrección sugerida:** priorizar la etapa (`bc_stage` o `current_stage`) sobre `status` en `bcStageLabel`, o usar el `business_case_gate` que el backend ya calcula. Para la modalidad pública, definir qué se debe mostrar (tipo de proceso o modalidad del contrato).

## Notas del flujo útiles para próximas pruebas

- La venta directa privada no va primero a backoffice: al crearse pasa sola a `acp_availability_requested`. La respuesta del proveedor no mueve el estado; lo mueve la confirmación del asesor (`transition` → `acp_availability_confirmed`).
- `request-delivery-dates` de la compra privada exige que la inspección de ambiente esté solicitada, y solo lo hace `jefe_operaciones` (operaciones).
- `submit-delivery-dates` de la compra privada no acepta al rol `comercial`; sí a `jefe_comercial` y a operaciones.
- Roles que exige cada paso de la compra privada: `mark-equipment-arrived` solo `jefe_operaciones`; `complete-delivery` solo logística.
- Requisitos del cierre de instalación (privada y pública):
  - `dispatch_request`: ítems, fecha requerida, cliente y dirección.
  - `logistics_validation`: `status: "validated"`, con referencia de guía y de proforma.
  - `visual_inspection_fst14`: checklist de 6 ítems con valores `OK`, `ISSUE` o `NA`.
  - `verification_decision`: `applies`; si es `false`, con justificación.
- Checklist F.ST-07: 16 ítems con valores `SI`, `NO` o `N/A`; resultado `compliant` o `non_compliant`.
- En la compra pública, `upload-proforma`, `upload-signed-proforma`, `submit-signed-proforma-with-inspection` y `upload-contract` reciben el archivo como `multipart` (campo `file`), no como base64.
