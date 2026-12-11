# CONTEXT.md — private-purchases

## 1. Descripción
Módulo de compras privadas (equipos para clientes finales). Cubre el flujo completo desde la creación hasta la entrega: oferta, firma, inspección, instalación, entrega, acta de entrega y auditoría. Incluye SSE (Server-Sent Events) para actualizaciones en tiempo real y una state machine con múltiples estados.

## 2. Endpoints (selección principal)

- **GET /api/v1/private-purchases/events** — SSE streaming — requireRole(viewerRoles)
- **POST /api/v1/private-purchases/** — `create`
- **GET /api/v1/private-purchases/** — `list`
- **GET /api/v1/private-purchases/mine** — `listMine`
- **GET /api/v1/private-purchases/by-role/:role** — `listByRole`
- **GET /api/v1/private-purchases/:id** — `getOne`
- **POST /api/v1/private-purchases/:id/transition** — `transitionState`
- **GET /api/v1/private-purchases/:id/transitions** — `getAllowedTransitions`
- **POST /api/v1/private-purchases/:id/offer** — `sendOffer`
- **POST /api/v1/private-purchases/:id/offer/signed** — `uploadSignedOffer`
- **POST /api/v1/private-purchases/:id/send-to-acp** — `forwardToAcp`
- **POST /api/v1/private-purchases/:id/start-business-case** — requireRole(`backoffice_comercial`, `acp_comercial`, `jefe_comercial`)
- **POST /api/v1/private-purchases/:id/provider-response** — `saveProviderResponse`
- **POST /api/v1/private-purchases/:id/submit-contract** — `uploadContract`
- **POST /api/v1/private-purchases/:id/inspection-request** — `saveInspectionRequest`
- **PATCH /api/v1/private-purchases/:id/coordinate-inspection-date** — `coordinateInspectionDate`
- **PATCH /api/v1/private-purchases/:id/review-inspection-date** — requireRole(`jefe_tecnico`, `jefe_servicio_tecnico`)
- **PATCH /api/v1/private-purchases/:id/site-inspection** — requireRole(`tecnico`, `jefe_tecnico`, `jefe_servicio_tecnico`)
- **PATCH /api/v1/private-purchases/:id/installation-workflow** — múltiples roles técnicos/comerciales/logística
- **POST /api/v1/private-purchases/:id/delivery-guides** — `uploadDeliveryGuides`
- **POST /api/v1/private-purchases/:id/request-delivery-dates**
- **POST /api/v1/private-purchases/:id/complete-delivery** — `completeDelivery`
- **POST /api/v1/private-purchases/:id/delivery-act** — `uploadDeliveryAct`
- **POST /api/v1/private-purchases/:id/delivery-act/finalize** — `finalizeDeliveryAct`
- **GET /api/v1/private-purchases/:id/timeline** — auditoría
- **GET /api/v1/private-purchases/stats/:role** — `getStats`

## 3. Flujo principal

1. Comercial crea la compra privada
2. Se envía oferta al proveedor
3. Proveedor responde → se sube contrato firmado
4. ACP solicita inspección técnica
5. Técnico realiza inspección en sitio
6. Se coordina instalación y entrega del equipo
7. Se firma acta de entrega digital
8. Flujo cerrado — entrega completada

## 4. Validaciones
- `privatePurchaseStateMachine.js` (40KB): state machine completa con transiciones válidas
- `privatePurchaseStates.constants.js` (9KB): constantes de estados
- Roles diferenciados por etapa del flujo
- SSE con token en query param como workaround de autenticación

## 5. Base de datos
- No verificado en DB

## 6. Relaciones
- `business-case`: `start-business-case` conecta con el módulo de BC
- `servicio`: inspección e instalación involucran técnicos
- `delivery-requests`: gestión de fechas de entrega
- `notifications`: notificaciones en cada transición de estado
- `signature`: acta de entrega puede requerir firma digital

## 7. Frontend asociado

**Este backend está VIGENTE y activo.** No hay backend "purchases-workspace" nuevo — el workspace unificado de producción pega directamente a estos mismos endpoints vía `core/api/privatePurchasesApi.js`. Ver `.claude/skills/modulo-compras-comercial/SKILL.md` para el mapa completo legacy→producción.

- **Producción (ruta real montada):** `/dashboard/purchases/workspace` (query `?tab=private`) → `spi_front/src/modules/shared/purchases-workspace/PurchasesWorkspace.jsx`, con la lógica de expediente privado en `expediente/tabs/PrivateFlowTab.jsx` y compañía.
- **Legacy (rutas redirigidas):** en `AppRoutes.jsx`, `/dashboard/backoffice/private-purchases`, `/dashboard/operaciones/private-purchases` y `/dashboard/logistica/private-purchases` renderizan `<LegacyPrivatePurchaseRedirect />` — un `<Navigate>` inmediato a `/dashboard/purchases/workspace?tab=private...`. `/dashboard/servicio-tecnico/entregas-privadas` también quedó como `<Navigate>` directo al mismo workspace (`?tab=private`). Ninguna de estas rutas renderiza ya una página `PrivatePurchasesPage`/`OperacionesPrivatePurchases`/etc. — confirmar con grep en `AppRoutes.jsx` antes de asumir que existen esos componentes; si existieran archivos con esos nombres en el repo, están huérfanos (sin importador en el router activo).

## 8. Riesgos detectados
- `privatePurchases.service.js` (211KB) — el segundo archivo más grande del repositorio
- SSE con token en query param es un workaround — considerar seguridad
- State machine muy compleja — cambios requieren prueba exhaustiva

## 9. Notas técnicas
- `AGENTS.md` presente en el módulo
- `privatePurchaseEvents.js` gestiona SSE
- Módulo transversal: involucra comercial, técnico, operaciones, logística
- Igual que en `equipment-purchases`: el backend es único y vigente, sin versión legacy propia. La migración legacy→producción ocurrió solo en el frontend (páginas por rol viejas → workspace unificado con tabs `public`/`private`).

## 10. Comodato con Business Case (2026-11-04)
- **Disponibilidad en paralelo a la oferta**: en comodato con BC (fuera de los status `acp_availability_*`) la disponibilidad no mueve el `status`; se guarda en `extra.availability_stage` (`requested|cu_pending|import_pending|confirmed|rejected`). Helpers `_usesParallelAvailability`, `_effectiveAvailabilityStage`, `_advanceAvailability`. `getById` expone `availability_stage` y `availability_parallel`. Se puede pedir desde que el BC es factible hasta antes del contrato.
- **Contrato** (`uploadContract`): en comodato con BC exige proforma firmada (`AVAILABILITY_REQUIRED_BEFORE_CONTRACT`) e inspección (`INSPECTION_REQUIRED_BEFORE_CONTRACT`): la de ambiente del BC completada (`modern_bc_metadata.environment_inspection_request.status = 'completed'`) o una operativa solicitada.
- **Inspección operativa**: en comodato con BC se puede pedir en cualquier estado posterior a la factibilidad; solo mueve el status en el paso lineal `client_registered → inspection_requested`. `getById` expone `business_case_inspection` e `inspection_covered_by_bc`.
- **Respuesta del cliente** sincronizada con el BC (`bc_offer_versions`) en ambos sentidos: `uploadSignedOffer` / rechazo ↔ `decideOfferVersion`.

## Huecos del flujo corregidos (2026-11-04)
- **Disponibilidad rechazada (pista paralela)**: `forwardToAcp` permite volver a pedirla si `availability_stage = 'rejected'`. Limpia `forwarded_to_acp_at`, `availability_email_sent_at`, `provider_response(_at)` y guarda el intento en `extra.availability_history[]`. La UI (PrivateFlowTab paso 1) muestra el motivo y "Volver a solicitar disponibilidad".
- **Lista del ACP** (`listByRole('acp_comercial')`): además de los status de disponibilidad (incluye CU/importación), trae la pista paralela: `extra.availability_stage` en requested/cu_pending/import_pending/rejected, o confirmed sin `reservation_email_sent_at`. Las filas exponen `availability_stage` y `availability_parallel`.
- **Documento de identidad (CLIENT_ID)**: casi ningún cliente aprobado lo tiene (local: 5 de 1708) y gerencia lo exige a clientes privados.
  - `POST /:id/client-id-document` (`file_base64`, `file_name`, `mime_type`) lo guarda en `client_snapshot.id_file_id` y en `client_requests.id_file_id` si estaba vacío. Si la compra estaba trabada, la reenvía a gerencia (`resumed`).
  - `uploadClientSignedContract` valida los documentos de gerencia ANTES de guardar. Antes guardaba el archivo, la transición fallaba y el reintento chocaba con `DOC_ALREADY_EXISTS`. Si el archivo ya estaba cargado, reintentar solo hace la transición.
  - `getById` expone `gerencia_missing_docs`. ContractTab paso 2 lista los faltantes, permite subir la cédula y muestra "Enviar a aprobación de gerencia".
- Tests: `__tests__/privatePurchases.flowGaps.test.js`.
- Técnico `ing_servicio` (rol migrado desde `tecnico`): agregado en las guardas de F.ST-07, workflow de instalación, F.ST-14, F.ST-09 y notificaciones de inspección. Antes recibía 403 aunque la UI le ofrecía el paso.
- `POST /:id/delivery-act/finalize`: la ruta admite `tecnico/ing_servicio/esp_app` + jefaturas (antes solo jefaturas); el servicio sigue exigiendo el técnico asignado. Se regeneró el inventario RBAC (`scripts/rbac/generate_access_inventory.js`). En un entorno con `RBAC_CENTRAL_ENFORCE` hay que re-sembrar el catálogo.
- Verificado con E2E Playwright multirrol en staging local (2026-11-05): comodato con BC, desde la disponibilidad hasta `delivered_signed`.

## Huecos de flujo y mejoras UI tras E2E (2026-11-05)
- `setDeliveryDates` acepta `delivery_start_at`/`delivery_end_at` (lo que envía el frontend); antes leía `start`/`end` y dejaba las columnas en NULL ("undefined - undefined").
- CRM: `contract_available` pasa la oportunidad a "Entrega e instalación" (antes quedaba en "Contratos" hasta pedir fechas).
- Mensaje 409 a gerencia con nombres legibles de documentos; acentos rotos (mojibake) corregidos en este servicio y en `equipmentPurchases.service.js`.
- Front (`spi_front/src/modules/shared/purchases-workspace`):
  - `hasRole` usa coincidencia exacta o por prefijo; antes, por substring, 'comercial' contaba como jefe_comercial/acp_comercial.
  - Vincular cliente aprobado desde el modal de registro (`PUT client-registration` con `client_id`).
  - Las fechas `YYYY-MM-DD` se muestran como locales.
  - F.ST-09: la decisión es de la jefatura.
  - Ya no hay pestañas completadas falsamente con estados de BC.
  - Avisos de prerequisitos y loaders en Logística.
  - Se recuerda la pestaña activa por expediente.
- `setDeliveryDates`: valida la transicion a `delivery_dates_submitted` ANTES de escribir (antes guardaba `delivery_dates_json` y luego fallaba la transicion; los reintentos daban 409 "ya fueron establecidas"). Las fechas `YYYY-MM-DD` del `<input type="date">` se guardan como medianoche de Ecuador (`-05:00`), no medianoche UTC (se veian un dia antes).
- Disponibilidad en paralelo (comodato con BC) **desde la creacion del expediente**, sin esperar la factibilidad del BC (decision 2026-11-05: el proveedor tarda hasta 90 dias; el plazo y la reserva son contexto de negociacion y la reserva no compromete, solo vence y se puede pedir aumento de plazo). `forwardToAcp` solo la rechaza en `rejected`, `delivered_signed`, `business_case_rejected` o desde la etapa de contrato; al crear el comodato se envia sola al ACP. El comercial ve el inventario interno en tiempo real (vista de solo lectura en la pestaña Disponibilidad).
- Filas antiguas atascadas: compras comodato con BC en `pending_backoffice` (no pasaron a `business_case_in_progress`). La decision de factibilidad solo transiciona desde `business_case_in_progress`/`under_review`, asi que esas filas no avanzan solas. El alta actual si transiciona (verificado en local).
- **Stock interno primero (comodato con BC, 2026-11-05)**: al crear, `findInternalStockCandidates` busca unidades `no_asignado` del inventario cuyo modelo coincide con el equipo (mismo criterio que `AvailabilityTab#matchesAnyModel`). Si no hay, se envía solo al ACP (`forwardToAcp`); si hay, espera a que el asesor elija en la pestaña Disponibilidad: `POST /:id/reserve-internal-unit` (`reserveInternalUnit`: unidad → `reservado` en inventario con historial, `extra.internal_reservation`, etapa `confirmed`, aviso por correo/chat al creador, ACP, jefe comercial y jefe de operaciones) o "solicitar al proveedor" (`send-to-acp`). Solo el asesor dueño o ACP/jefatura/gerencia reservan. Con reserva activa el contrato no exige proforma firmada y se ocultan los pasos del proveedor. `saveFeasibilityDecision` no factible llama `releaseInternalReservation` (unidad → `no_asignado`, `released_at`, aviso) después de reescribir `extra`.
- **E2E UI de disponibilidad (2026-11-05)**, hallazgos corregidos:
  - Camino principal (Nuevo expediente → Comodato) crea primero el BC; la compra la crea `ensurePreflowWorkspaceProcess` con `businessCaseId`, y `createPurchaseRequest` en ese caso no movía el estado ni pedía disponibilidad → compras atascadas en `pending_backoffice` sin solicitud al ACP. Ahora el preflow la pasa a `business_case_in_progress` y llama `startAvailabilityTrack` (stock interno primero; si no hay, `forwardToAcp`). El handoff de BC factible también la llama. `saveFeasibilityDecision` repara las filas en `pending_backoffice` antes de transicionar.
  - Próxima acción del ACP: primero "Envía el correo de disponibilidad al proveedor" (antes pedía registrar la respuesta sin haber escrito).
  - Fecha tentativa del proveedor: `YYYY-MM-DD` se guarda como medianoche de Ecuador; la UI lee como fecha de calendario los registros antiguos guardados a medianoche UTC (se veían un día antes).
  - Errores de Google (Gaxios/googleapis) en el manejador global de `app.js` → 502 `GOOGLE_SERVICE_ERROR` con mensaje en español (antes llegaba el 401 de Google en inglés).
  - `businessCasePreflow.service.js` usaba `logger` sin importarlo (ReferenceError latente).
  - En staging no corren: envío de correo desde el chat (502 por correo apagado, correcto) ni subida de proformas a Drive.

## Hallazgos del recorrido E2E en staging

- **Defecto abierto (2026-11-24):** `sendOffer` guarda `offer_document_id` antes de validar la transición a `offer_sent`. Si la transición falla, la oferta queda guardada y los reintentos responden `DOC_ALREADY_EXISTS`. Detalle en `docs/development/COMPRAS_E2E_STAGING_HALLAZGOS_2026-11-24.md` (hallazgo 1).

## E2E multirrol del workspace (2026-11-28, venta privada hasta `delivered_signed`)
- Proforma bloqueada en venta/alquiler: si backoffice enviaba la oferta antes de que ACP gestionara la proforma, el status salia de `acp_availability_confirmed` y `request-proforma`/`upload-proforma` daban 409 para siempre (el contrato la exige). `_effectiveAvailabilityStage` devuelve `confirmed` entre la oferta y el contrato si hay respuesta del proveedor; el front (`availabilityStatus.js`) usa `availability_stage`.
- `setDeliveryDates` exige inicio y fin validos (antes un cuerpo sin `delivery_dates` pasaba a `delivery_dates_submitted` con NULL).
- Front: "Tu proxima accion" pedia al asesor solicitar fechas de entrega y a backoffice confirmarlas; el backend solo deja a operaciones (solicitar/confirmar) y a jefe_operaciones (llegada). Ahora apunta a Operaciones.
- Front: "Solicitar despacho" quedaba bloqueado si el borrador F.ST-10 se generaba sin items/notas de despacho (opcionales).
- Tests: `__tests__/privatePurchases.e2eGaps.test.js`.

### Google simulado en staging local (2026-11-28)
En staging local (NODE_ENV=staging + DB_HOST localhost) `backend/src/config/stagingGoogleSim.js` reemplaza Gmail, Drive, Docs, Calendar y Sheets:
- Correos → bandeja local (nunca Gmail, SMTP ni Chat). Los pasos de disponibilidad y proforma ya se pueden hacer desde la UI.
- Eventos de calendario → guardados en local.
- Plantillas de Docs → PDF "DOCUMENTO SIMULADO" con los campos que escribió el sistema. Las que dependen de la estructura real (F.ST-07) usan su PDF de respaldo.
- Visor: http://localhost:8090/api/v1/staging-sim/ (enlace en la franja STAGING LOCAL). Datos en %LOCALAPPDATA%/FamSPI-staging/sim. Se apaga con STAGING_SIMULATE_GOOGLE=off.

## Revisión funcional del flujo (2026-11-28)

- `POST /:id/transition` (genérica) ahora solo acepta los cambios que usa la pantalla, cada uno con el rol de su acción (`GENERIC_TRANSITION_ROLES` en las rutas): confirmar/rechazar disponibilidad (asesor, ACP, jefaturas), rechazar oferta (asesor), mejora de precio (jefe comercial), `rejected` (igual que `/cancel`) y `contract_rejected` (igual que gerencia-decision). Antes cualquier rol con acceso de lectura podía saltar a cualquier estado permitido (verificado: logística cancelaba una compra).
- `uploadContract` valida que el estado permita pasar a `pending_contract_client_signature` antes de guardar el documento. Antes guardaba y luego fallaba la transición (registro de cliente en curso) y el reintento respondía "ya fue subido".
- Timeline: `OFFER_UPLOADED`, `CONTRACT_DRAFT_UPLOADED` y `DELIVERY_DATES_SET` toman la hora y el actor de la primera transición a `offer_sent` / `pending_contract_client_signature` / `delivery_dates_submitted` (antes `updated_at`). Las transiciones leían `t.next_state` (inexistente) en vez de `to_state`.
- Validaciones de `create` responden 400 (antes 500).
- Frontend: el paso "Generar contrato" usa la misma regla que la zona de subida y acepta unidad del stock interno en lugar de proforma; Disponibilidad ya no se marca completada solo por pasar el registro del cliente; el encabezado de Logística refleja la entrega completada (no el número de serie).

## Disponibilidad pasa a Jefe de Operaciones (2026-11-28)

Decisión del usuario: verificar disponibilidad, registrar la respuesta del proveedor, pedir la proforma, subirla/reservar, renovar o transferir reservas y la fecha tentativa del proveedor los hace `jefe_operaciones` (jefaturas comercial/gerencia de respaldo). ACP los pierde y los ve en solo lectura. La proforma firmada la firma gerencia y la suben gerencia o ACP (`signedProformaRoles`). Aplica también a compras públicas (`equipment-purchases`). Avisos de "solicitud de disponibilidad" van a `jefe_operaciones`. La bandeja `by-role/jefe_operaciones` suma la disponibilidad (status comparado como texto: el enum no tiene `acp_availability_cu_pending`).

## Correos al proveedor solo por el chat del proceso (2026-11-28)

Los correos de disponibilidad, proforma y reserva se envían desde el chat (`process-notes`, `purpose` availability_request / proforma_request / reservation_request): queda la nota inmutable con hash y el hilo de Gmail, y el servicio avanza el paso. Los endpoints fijos (`start-availability`, `request-proforma` y en pública `reserve`) responden 409 `EMAIL_VIA_PROCESS_CHAT`. Se quitó la opción "ya la solicité por Gmail, solo registrar" (si el proveedor escribió, se responde desde el mismo hilo del chat). Los correos automáticos (reserva al subir proforma, llegada del equipo) ya quedaban como nota vía `recordOutboundEmail`.
