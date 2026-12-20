# CONTEXT.md — equipment-purchases

## 1. Descripción
Módulo de compras de equipos (proceso comercial de adquisición). Gestiona el flujo completo desde la creación de la orden hasta la entrega, incluyendo proformas, contratos, inspecciones técnicas, entrega e instalación. Incluye SSE para actualizaciones en tiempo real y calendar de agenda técnica.

## 2. Endpoints principales

Prefijo: `/api/v1/equipment-purchases`

- **GET /events** — SSE streaming — requireRole(viewerRoles)
- **GET /meta** — `getMeta` — requireRole(creatorRoles)
- **GET /provider-contacts** — `listProviderContacts` — requireRole(managerRoles)
- **GET /stats** — `getStats` — requireRole(managerRoles)
- **GET /technical-schedule** — `getTechnicalScheduleCalendar` — requireRole(viewerRoles)
- **GET /** — `listMine` — requireRole(viewerRoles)
- **GET /:id** — `getOne` — requireRole(viewerRoles)
- **POST /** — `create` — requireRole(creatorRoles)
- **POST /provider-contacts** — `saveProviderContact` — requireRole(managerRoles)
- **POST /:id/start-availability** — `startAvailability` — requireRole(managerRoles)
- **POST /:id/provider-response** — `saveProviderResponse` — requireRole(managerRoles)
- **POST /:id/request-proforma** — `requestProforma` — requireRole(managerRoles)
- **POST /:id/upload-proforma** — `uploadProforma` — requireRole(managerRoles) + multer
- **POST /:id/reserve** — `reserve` — requireRole(managerRoles)
- **POST /:id/upload-signed-proforma** — requireRole(`acp_comercial`)
- **POST /:id/upload-contract** — `uploadContract` — requireRole(managerRoles)
- **POST /:id/request-delivery-dates** — requireRole(deliveryRoles)
- **POST /:id/mark-equipment-arrived** — requireRole(deliveryRoles)
- **POST /:id/mark-dispatch-ready** — requireRole(deliveryRoles)
- **POST /:id/complete-delivery** — requireRole(deliveryRoles)
- **POST /:id/cancel-order** — requireRole(managerRoles)
- **POST /:id/request-inspection** — requireRole(`acp_comercial`)
- **PATCH /:id/coordinate-inspection-date** — requireRole(`jefe_tecnico`, `jefe_servicio_tecnico`)
- **PATCH /:id/review-inspection-date** — requireRole(`jefe_tecnico`, `jefe_servicio_tecnico`)
- **PATCH /:id/site-inspection** — requireRole(`tecnico`, `jefe_tecnico`, `jefe_servicio_tecnico`)
- **PATCH /:id/installation-workflow** — requireRole(deliveryRoles)
- **PATCH /:id/checklist** — requireRole(creatorRoles)

Roles:
- managerRoles: `acp_comercial`, `gerencia`, `gerencia_general`, `jefe_comercial`
- creatorRoles: `comercial` + managerRoles
- viewerRoles: creatorRoles + `jefe_tecnico`, `jefe_servicio_tecnico`, `tecnico`, `jefe_operaciones`

## 3. Flujo principal

1. Comercial crea orden de compra de equipo
2. ACP gestiona disponibilidad con proveedor
3. Se sube proforma y proveedor responde
4. ACP firma proforma y solicita inspección técnica
5. Técnico realiza inspección en sitio
6. Se coordinan fechas de entrega
7. Operaciones marca llegada del equipo
8. Se completa la entrega e instalación

## 4. Validaciones
- `purchaseEvents.js`: SSE con token en query param
- `equipmentPurchases.service.js` (169KB) — muy extenso

## 5. Base de datos

Verificado en Neon PostgreSQL el 2026-10-02. El control documental de compras públicas usa:

- `public_purchase_compliance_items`: estado por requisito y compra.
- `public_purchase_compliance_evidence`: evidencias de Drive y vínculos a documentos reutilizables.
- `public_purchase_compliance_shared_documents`: biblioteca versionada de documentos habilitantes vigentes.
- `public_purchase_compliance_events`: trazabilidad de selección de procedimiento, carga y resolución.

La compra relacionada permanece en `equipment_purchase_requests` mediante `purchase_id` UUID.

## 6. Relaciones
- `private-purchases`: flujo paralelo para clientes con contrato privado
- `inventario`: equipos recibidos se registran en inventario
- `delivery-requests`: solicitudes de fechas de entrega
- `servicio`: inspección técnica ejecutada por técnicos del módulo servicio

## 7. Frontend asociado

**Este backend está VIGENTE y activo. Sirve por igual al frontend nuevo (producción) y a las páginas viejas huérfanas (no enrutadas).** Ver `.claude/skills/modulo-compras-comercial/SKILL.md` para el mapa completo legacy→producción.

- **Producción (ruta real montada):** `/dashboard/purchases/workspace` (query `?tab=public`) → `spi_front/src/modules/shared/purchases-workspace/PurchasesWorkspace.jsx`. Este workspace llama `core/api/equipmentPurchasesApi.js`, que pega contra los mismos endpoints listados en la sección 2 de este documento — no hay backend nuevo.
- **Legacy (rutas redirigidas, código huérfano):** `/dashboard/comercial/equipment-purchases` y `/dashboard/comercial/acp-compras` en `AppRoutes.jsx` ya NO renderizan `EquipmentPurchasesPage`/`ACPEquipmentPurchasesPage` — ambas rutas renderizan `<LegacyPublicPurchaseRedirect />`, que hace `<Navigate>` inmediato a `/dashboard/purchases/workspace?tab=public...`. Los archivos `spi_front/src/modules/comercial/pages/EquipmentPurchases.jsx` y `ACPEquipmentPurchases.jsx` (y el componente que ambos usan, `EquipmentPurchaseWidget.jsx`) siguen en el repo pero **no están importados por ningún router activo** — son código muerto que igual pega a este mismo backend si alguna vez se vuelve a montar. No confundir "sigue compilando y pegando a la API real" con "está en producción": nadie navega a esa UI.

## 8. Riesgos detectados
- `equipmentPurchases.service.js` (169KB) — extremadamente grande
- SSE con token en query param — misma vulnerabilidad que private-purchases
- `__tests__` presente

## 9. Notas técnicas
- Módulo paralelo a `private-purchases` — compras públicas vs. privadas
- El backend NO tiene versión legacy/vigente separada: es un único set de endpoints vigente. Lo que migró a legacy fue solo el frontend (páginas comerciales viejas → workspace unificado). No existe un módulo backend "purchases-workspace" ni equivalente — el workspace unificado consume literalmente estas mismas rutas.

## 10. Cumplimiento documental de compras públicas

Acceso exclusivo al rol exacto `acp_comercial`; el servicio vuelve a validar el rol para impedir el bypass administrativo general del middleware.

- `GET /compliance/shared-documents`: biblioteca reutilizable vigente.
- `POST /compliance/shared-documents/:documentType`: crea una nueva versión y conserva el histórico.
- `GET /:id/compliance`: checklist, progreso, evidencias y trazabilidad.
- `PATCH /:id/compliance/procedure`: selecciona Ínfima cuantía o Subasta inversa electrónica.
- `POST /:id/compliance/items/:requirementKey/evidence`: carga evidencia en Drive.
- `PATCH /:id/compliance/items/:requirementKey/status`: completa, reabre o marca No aplica cuando la regla lo permite.

Reglas verificadas en `purchaseCompliance.rules.js`:

- Ínfima cuantía: obligatorios exactamente 3, 8, 9 y 20.
- Subasta inversa electrónica: obligatorios del 2 al 20.
- Póliza de fiel cumplimiento: obligatoria solo sobre USD 70.000.
- Necesidad de contratación: ítem independiente, no altera la secuencia obligatoria.
- Documentos habilitantes: ocho archivos separados, reutilizables y versionados.

## Registro del cliente (2026-11-04)
- El contrato público exige `client_registered_at` (`CLIENT_REGISTRATION_REQUIRED`). `getById` vincula solo el cliente si existe aprobado en `client_requests` (por `client_id` o nombre). `POST /:id/client-registration` verifica o deja `client_registration_requested_at` y notifica a backoffice_comercial.
- Oferta del BC: al enviarla `status_unified → offer_sent` y CRM "Presentación de la oferta"; al aceptarla `offer_signed` y CRM "Contratos".

## Hallazgos del recorrido E2E en staging

- **Defectos abiertos (2026-11-24):** `getById` no deja pasar a `jefe_logistica` ni a `logistica`, por lo que no pueden hacer la `logistics_validation` que exige el cierre de instalación. `submit-signed-proforma-with-inspection` responde «inspección creada», pero no la crea (hay que llamar a `request-inspection`). Detalle en `docs/development/COMPRAS_E2E_STAGING_HALLAZGOS_2026-11-24.md` (hallazgos 2 y 3).

## Disponibilidad pasa a Jefe de Operaciones (2026-11-28)

`start-availability`, `provider-response`, `set-availability`, `confirm-acp-availability`, `request-proforma`, `upload-proforma`, `reserve`, `renew-reservation`, `transfer-reservation` y la lectura de reservas: `availabilityRoles` (`jefe_operaciones` + jefaturas). Proforma firmada (`upload-signed-proforma`, `submit-signed-proforma-with-inspection`): gerencia o ACP. Checklist del portal, SOCE, inspección operativa y compromiso de importación siguen con ACP. Al crear la compra se avisa a `jefe_operaciones`. Corregidos títulos de notificaciones con codificación rota ("â€”", "âš ï¸").

## Correos al proveedor solo por el chat del proceso (2026-11-28)

Los correos de disponibilidad, proforma y reserva se envían desde el chat (`process-notes`, `purpose` availability_request / proforma_request / reservation_request): queda la nota inmutable con hash y el hilo de Gmail, y el servicio avanza el paso. Los endpoints fijos (`start-availability`, `request-proforma` y en pública `reserve`) responden 409 `EMAIL_VIA_PROCESS_CHAT`. Se quitó la opción "ya la solicité por Gmail, solo registrar" (si el proveedor escribió, se responde desde el mismo hilo del chat). Los correos automáticos (reserva al subir proforma, llegada del equipo) ya quedaban como nota vía `recordOutboundEmail`.
