# gmail-context

## Descripcion

Registro idempotente de comunicaciones abiertas desde Gmail Workspace. No crea
clientes ni procesos; mantiene una comunicacion pendiente hasta que su creador
o un rol administrativo existente la vincula manualmente a un proceso.

## Endpoints

Prefijo: `/api/v1/gmail-context`, todos con `verifyToken`.

- `POST /communications`: registra metadatos del correo sin adjuntos binarios.
- `GET /communications`: lista propias comunicaciones; administradores existentes
  pueden consultar todas.
- `GET /search/clients`: reutiliza el scoping real de `clients`.
- `GET /search/processes`: consulta procesos admitidos por `process-notes`.
- `POST /communications/:id/link`: escribe una nota de correo entrante
  append-only en el proceso y evita duplicados por `source_communication_id`.

## Base de datos

- `gmail_context_communications`: migracion `295_gmail_context_communications.sql`.
- `process_notes.source_communication_id`: referencia idempotente al origen.

No se aceptan adjuntos en esta primera capa: el almacenamiento seguro se
implementa por separado y no reutiliza enlaces publicos de Drive.

## Canal Add-on

El mismo contrato se expone bajo `/api/v1/gmail-context/addon`, pero no usa el
JWT de navegador. Valida un ID token Google contra el audience exacto definido
en `GMAIL_CONTEXT_ADDON_AUDIENCE`, resuelve un usuario SPI activo por correo y
solo entonces ejecuta el servicio. Si el audience no esta configurado, responde
`503 GMAIL_CONTEXT_ADDON_NOT_CONFIGURED` y no acepta datos.

## Arreglos y rediseño (2026-11-28)

- Procesos candidatos de un cliente (`findClientProcesses`): compra pública por `client_id` o `client_request_id`; compra privada por `client_request_id`, `client_snapshot.id`, `client_snapshot.registered_client_id` o RUC (`client_identifier`/`ruc`), porque casi ninguna privada guarda `client_request_id`; y Business Case (`v_business_cases.client_id`). Antes las privadas y los BC nunca aparecían.
- Búsqueda de procesos y autovínculo filtran por acceso real del usuario (`assertParticipantAccess`); antes la búsqueda mostraba procesos que luego daban 403 al vincular.
- Id que no es UUID → 404 (antes 500 por error de Postgres).
- `GET /communications` devuelve `counts` por estado.
- Pantalla `/gmail-context` (`GmailContextCommunications.jsx`) rehecha con la skill de diseño: página completa (antes ventana flotante), indicadores-filtro Por clasificar / Vinculados / Descartados, vista previa del correo, estados de proceso legibles, pasos cliente → proceso → vincular, descarte con confirmación y "Abrir proceso" en los vinculados.
- Pruebas: `__tests__/gmailContext.service.test.js`.
