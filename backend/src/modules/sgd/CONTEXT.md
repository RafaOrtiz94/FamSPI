# CONTEXT.md - sgd (Sistema de Gestión Documental)

Reemplaza el esqueleto CA-01-05 (`modules/calidad/ca0105*`, mig 133 nunca aplicada en prod; borrado 2026-12-14).
Requerimiento: elaboración → revisión → corrección → aprobación → firmas, con correo en cada fase y
trazabilidad de intención de firma al final del SOP.

## Flujo de una versión

```
borrador (Google Doc) → revision (48 h) ─┬─ sin observaciones → aprobacion (48 h) ─┬─ sin obs → firmas (FamSign) → vigente
                                          └─ con observaciones → correccion (24 h) ─┘           └─ con obs → correccion
firmas ── firma rechazada → correccion (se cancela el proceso de FamSign)
```

- Plazos en horas laborables L-V 09-18 sin feriados (`support-tickets/supportTicketBusinessHours.js`).
  Son los del requerimiento; el POE CA-01-05 V11 dice 2/3 días laborables → debe pasar a V12.
- Tras corregir, el documento va siempre a aprobación (no vuelve al revisor).
- Para reenviar desde corrección, todas las observaciones deben estar marcadas como atendidas.
- Una sola versión en curso por documento (índice parcial). Al quedar vigente, la anterior pasa a `obsoleto`.
- Revisor y aprobador se eligen por documento; por defecto revisor = jefe en el organigrama
  (`org_positions.parent_id`) y aprobador = cargo "Directora/Responsable Técnico".

## Endpoints (`/api/v1/sgd`, autenticados)

| Método | Ruta | Quién |
|---|---|---|
| GET | `/documents` | participantes; calidad/jefe_calidad/gerencia/admin ven todo |
| GET | `/documents/:id` | ídem (403 si no participa) |
| GET | `/candidates`, `/next-code?area=CA` | cualquiera |
| POST | `/documents` | cualquiera (queda como autor) |
| POST | `/documents/:id/versions` | participantes o calidad/gerencia; requiere versión vigente |
| POST | `/versions/:id/submit` | autor (borrador→revision, correccion→aprobacion) |
| POST | `/versions/:id/review` `{observations[]}` | revisor |
| POST | `/versions/:id/approve` `{observations[]}` | aprobador; sin obs exporta PDF y crea FamSign |
| POST | `/versions/:id/cancel` `{reason}` | autor o calidad/gerencia |
| POST | `/observations/:id/resolve` `{note, resolved}` | autor en corrección |
| GET | `/master-list?type=procedimiento\|registro`, `/master-list.xlsx` | cualquiera (solo vigentes) |
| GET | `/versions/:id/pdf` | vigente: cualquiera; obsoleta: participantes o calidad/gerencia |
| POST | `/documents/import` (multipart: campos + `versions` JSON, `pdf_0..n`, `word` opcional) | cualquiera; queda como quien cargó |
| POST | `/versions/:id/acknowledge` | quien tiene la lectura pendiente (solo vigente) |
| POST | `/versions/:id/remind` | autor o calidad/gerencia; solo pendientes no recordados en 12 h |

`/documents/:id` también lo abre quien no participa si el documento tiene versión vigente: ve solo vigente/obsoleta, sin observaciones.

## Firmas y trazabilidad

- Al aprobar: Google Doc → PDF + página "Registro de elaboración, revisión y aprobación" (eventos con actor,
  cargo y hora del servidor + intención de firma) → `signatureWorkflows.createWorkflow` con
  `source_module='sgd'`, `source_entity='document_version'`, `meta.signing_meanings` por `sequence_order`
  (la hoja de validación de FamSign imprime "Intención de firma").
- Quien cumple dos papeles (elabora y aprueba) firma una vez con ambas intenciones.
- `signatureWorkflows.service.syncSourceRecord` llama a `onSignatureWorkflowSynced`: completado → vigente;
  cualquier rechazo → corrección. FamSign firma en paralelo; un rechazo no cierra su workflow, por eso el SGD lo cancela.

## Avisos y plazos

- Cada transición avisa (correo + push, `ignoreEmailSchedule`) a autor, revisor y aprobador; "Te toca" al responsable.
- Job `jobs/sgdDeadlinesScheduler.js` (cada 15 min L-V 09-18, `POST /internal/jobs/sgd/deadlines`):
  75 % → aviso al responsable (`stage_reminded_at`); 100 % → aviso a calidad/jefe_calidad + jefe del responsable
  (`stage_escalated_at`). Nunca avanza solo.

## Difusión y lectura (fase 2, mig 398)

- `sgd_documents.audience_all` / `audience_area_ids` (áreas `org_areas`), se elige al crear o en cada nueva versión.
- Al quedar vigente: la anterior pasa a obsoleta y se crea una fila en `sgd_acknowledgements` por persona
  de la audiencia (sin autor/revisor/aprobador), con aviso "Leí y entendí". Confirmar dos veces conserva la hora.
- Lista maestra = documentos con versión vigente; F.CA-06 = todo lo que no es registro, F.CA-07 = registros.
- Control de cambios (F.CA-17): historial de versiones en el detalle y en la página de trazabilidad del PDF.

## Documentos existentes (mig 399)

- "Subir existente": historial V1..vigente, un PDF oficial por versión (25 MB c/u, máx. 40), fecha de vigencia,
  resumen y nombres históricos de quien elaboró/revisó/aprobó (texto libre: `historic_*`, `imported = true`).
  La versión más alta queda vigente; las demás obsoletas (PDF a `Obsoletos/`). No se piden lecturas.
- Con el Word de la vigente se crea su Google Doc (conversión de Drive) y la siguiente versión lo copia; sin Word
  la siguiente parte del formato POE. Revisor y aprobador se eligen en la nueva versión.
- Tipos: procedimiento, protocolo, instructivo, manual, registro (registro / formato), otro.
- Al quedar vigente una versión, su Google Doc pasa a solo lectura (`lockGoogleDoc`).

## Control documental (mig 400, `sgdControl.service.js`)

- Subir existentes, copias controladas y ediciones de externos: solo calidad/jefe_calidad/admin (`isQuality`).
- Revisión periódica: `review_due_at` = vigencia + 3 años (POE CA-01-05). Job: aviso a 60 y 15 días y vencida
  (`review_notice_level` 1-3) a quien elaboró + Calidad. "Revisado sin cambios" (Calidad o autor, sin versión en curso)
  deja evento `periodic_review` y renueva 3 años.
- Sello en todo PDF descargado: "FAMPROJECT COPIA NO CONTROLADA · Descargada por X el …"; obsoletos además
  "OBSOLETO - NO USAR" (FamSign no firma criptográficamente, el sello no invalida nada).
- Lectura del personal nuevo: usuarios creados después de registrar la versión en SPI y en la audiencia (job, un aviso
  por persona). Recordatorio semanal los lunes (pendientes > 3 días, máximo 1 cada 6 días).
- Registros: `archive_mode`, `archive_location`, `retention_years` (6 por defecto), `disposition` → Excel F.CA-07.
- Externos (`doc_type = externo`): emisor + edición, se registran con "Subir existente" y se actualizan con
  `POST /documents/:id/editions` (sin flujo de firmas); lista propia en la lista maestra.
- Relacionados: `sgd_document_links` (par único, ambos sentidos); se muestran al crear una versión nueva.
- Copias controladas F.CA-08: `sgd_controlled_copies`; al quedar vigente una versión nueva se avisa a Calidad qué retirar.
- Solicitudes de cambio: cualquiera que ve el vigente; Calidad o quien elaboró rechaza con motivo o crea la versión
  con `change_request_id` (queda aceptada y se avisa a quien la pidió).
- `GET /compliance` (calidad/gerencia/admin): lectura por área, revisiones ≤ 90 días, plazos vencidos, lecturas
  pendientes más antiguas, solicitudes abiertas y copias por retirar.
- Todo lo periódico corre dentro de `runDeadlines` (Cloud Scheduler `sgd-deadlines`).

## Tablas (mig 397-400)

`sgd_documents`, `sgd_document_versions`, `sgd_observations`, `sgd_version_events`, `sgd_acknowledgements`,
`sgd_document_links`, `sgd_controlled_copies`, `sgd_change_requests`.

## Google

- Carpeta raíz "SGD" (`SGD_DRIVE_FOLDER_ID`, por defecto `1-5WYdv46KaRRZHJE_2OcX7BbzMlHmgVI`). Orden:
  `SGD / <área> / <tipo> / <código - título> /` con el Google Doc de cada versión y su
  `<código> V<n> - <título> (firmado).pdf`; al quedar vigente una versión, Doc y PDF anteriores pasan a
  `Obsoletos/`; una versión anulada pasa a `Anulados/`. No hay carpeta por usuario: el autor cambia por versión
  y queda en la trazabilidad.
- Docs se crean con `docs.documents.create` + texto del formato POE (Times New Roman 12) y se mueven a la carpeta
  del documento. Autor = editor; revisor y aprobador = comentaristas.
- Nueva versión = `drive.files.copy` del Doc vigente.
- Staging local usa el simulador (`config/stagingGoogleSim.js`); en prod confirmar permisos de la cuenta delegada.

## Pendiente

POE CA-01-05 a V12 (plazos en horas laborables). Cloud Scheduler `sgd-deadlines` creado 2026-12-15.
