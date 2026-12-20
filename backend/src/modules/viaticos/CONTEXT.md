# CONTEXT.md — viaticos

## 1. Descripción
Módulo de gestión de viáticos para colaboradores. Cubre el ciclo completo: solicitud, revisión de facturas, aprobación por finanzas, configuración de zonas y perfiles fijos, generación de reportes y exportación ATS-XML para el SRI.

## 2. Endpoints

- **GET /api/v1/viaticos/candidates** — `listCandidates` — verifyToken, requireRole(módulo completo)
- **GET /api/v1/viaticos/reports/summary** — `reportSummary` — requireRole(FINANCE_REVIEWER_ROLES)
  - Roles: `finanzas`, `jefe_financiero`, `jefe_finanzas`
- **GET /api/v1/viaticos/ats/xml** — `atsXml` — requireRole(FINANCE_REVIEWER_ROLES)
- **GET /api/v1/viaticos/** — `list` — verifyToken + requireRole general
- **POST /api/v1/viaticos/** — `upsert` — verifyToken + requireRole general
- **PATCH /api/v1/viaticos/:id/status** — `updateStatus` — requireRole(FINANCE_REVIEWER_ROLES)
- **POST /api/v1/viaticos/config/zones** — `upsertZone` — requireRole(`finanzas`, `admin`, `administrador`, `gerencia_general`)
- **POST /api/v1/viaticos/config/fixed-profiles** — `upsertFixedProfile` — mismos roles
- **GET /api/v1/viaticos/config/fixed-profiles** — `listFixedProfiles` — mismos roles
- **PATCH /api/v1/viaticos/config/policy** — `updatePolicy` — mismos roles
- **GET /api/v1/viaticos/:id/documents** — `listDocuments`
- **POST /api/v1/viaticos/:id/documents** — `addDocument`
- **POST /api/v1/viaticos/sync-sri** — `syncSri`
- **POST /api/v1/viaticos/:id/invoices/xml** — `uploadInvoiceXml`
- **GET /api/v1/viaticos/:id/invoices** — `listInvoices`
- **PATCH /api/v1/viaticos/invoices/:invoiceId** — `patchInvoice` — requireRole(FINANCE_REVIEWER_ROLES)
- **GET /api/v1/viaticos/:id/report** — `report` — requireRole(FINANCE_REVIEWER_ROLES)

Roles base del módulo (router-level):
`finanzas`, `comercial`, `backoffice_comercial`, `servicio_tecnico`, `tecnico`, `jefe_comercial`, `jefe_tecnico`, `jefe_servicio_tecnico`, `jefe_operaciones`, `admin`, `administrador`, `gerencia_general`

## 3. Flujo principal

1. Colaborador crea solicitud de viáticos via `POST /viaticos/`
2. Sube facturas en XML del SRI via `POST /:id/invoices/xml`
3. Finanzas revisa facturas y ajusta estado via `PATCH /invoices/:invoiceId`
4. Finanzas aprueba/rechaza la liquidación via `PATCH /:id/status`
5. Finanzas genera reporte consolidado y exporta ATS-XML

## 4. Validaciones
- Dos niveles de acceso: solicitante (amplio) y revisor financiero (restringido)
- Sincronización con SRI para validación de facturas

## 5. Base de datos
- No verificado en DB

## 6. Relaciones
- `files`/Drive: probable para almacenamiento de documentos de respaldo
- SRI (externo): integración para sincronización de comprobantes

## 7. Frontend asociado
- `/dashboard/finanzas/viaticos` → `ViaticosWorkspace`
- Roles con acceso: `finanzas`, `comercial`, `backoffice_comercial`, `servicio_tecnico`, `tecnico`, `jefe_comercial`, `jefe_tecnico`, `jefe_servicio_tecnico`

## 8. Riesgos detectados
- `viaticos.service.js` (90KB) — extremadamente grande
- `POST /viaticos/` usa `upsert` (crear + actualizar) — puede generar duplicados si no se valida correctamente

## 9. Notas técnicas
- Exportación ATS-XML compatible con SRI Ecuador
- Módulo activo con workspace dedicado en frontend

## 12. Declaracion automatica del mes
> Reemplazado en parte por la seccion 17 (plazo semanal): ya no hay envio automatico mensual ni meses sin vencimiento.
- Clasificacion: `autoClassifyAllowanceExpenses` (desde `recalculateAllowanceTotals`) completa la categoria (catalogo de
  proveedores / palabras clave) y el medio de pago que falten. Puede corregir una categoria previa cuyo origen sea `auto_*`
  si las reglas actualizadas dan otro resultado; nunca modifica una categoria manual. Medio de pago (`resolveExpenseMode`):
  sin tarjeta corporativa -> `without_card`; con tarjeta -> segun `formaPago` del XML (16/18/19 tarjeta); con tarjeta y sin
  forma de pago (TXT) -> `with_card` con `expense_mode_source = 'auto_supuesto'` para que el colaborador lo confirme.
  Tarjeta por colaborador: `travel_allowance_user_cards` (Finanzas, `GET/PUT /viaticos/config/corporate-cards`).
- Job `jobs/viaticosMonthlyAutoSubmitScheduler.js` (06:00 Ecuador, `VIATICOS_AUTO_SUBMIT_CRON`):
  - dias 1-7: `autoSubmitPreviousMonth` pasa el mes anterior (salidas con km o gastos) a `enviado_por_completar`
    sin fecha limite y avisa al colaborador. El colaborador puede agregar, quitar y categorizar facturas de cualquier mes pendiente.
  - no existe cierre automatico por vencimiento. `finalizeCompletionWindow` sin colaborador no modifica datos.
    El paso a revision ocurre unicamente por la accion explicita "Enviar ahora".
  - `POST /viaticos/month/finalize` = "Enviar ahora" del colaborador.
- Avisos previos (`notifyUpcomingSubmissions`, en el mismo job): `VIATICOS_PRESEND_NOTICE_DAYS` (2) dias antes de fin de mes
  ("queda listo el dia 1") y un recordatorio el dia 6, una sola vez por colaborador/mes/tipo
  (`travel_allowance_month_notices`). Incluyen `buildMonthReview` (`GET /viaticos/month/review?month=`, tarjeta
  `ViaticosMonthReview`): noche fuera (cruza medianoche y >= 18 h) sin hospedaje = posible faltante; factura sin salida o
  fuera de las fechas del viaje = posible sobrante; medio de pago supuesto = por confirmar.
- [Superado por seccion 17] `enviado_por_completar` no vence por plazo; una resincronizacion desde asistencia no regresa un viatico enviado a borrador.
- Una salida solo con valor por km (sin gastos) ya se puede enviar.
- "Buscar ahora" del buzon es del colaborador (`POST /viaticos/invoice-inbox/sync-mail`, reutiliza una lectura de <2 min).

## 11. Facturas automaticas (correo de facturas y TXT del mes)
- `viaticosInvoiceInbox.service.js`: bandeja `travel_allowance_invoice_inbox` (unica por clave de acceso). Cada factura se asigna
  sola a la salida operacional editable cuya fecha la contiene (inicio..regreso, hora Ecuador). Si varias salidas del colaborador
  cubren la misma fecha, la hora de autorizacion SRI debe caer en un solo intervalo (margen de 15 min); si no hay coincidencia
  unica, la factura queda pendiente y nunca se asigna por aproximacion a una salida corta. Si ese dia (ya pasado) no hubo
  ninguna salida no anulada (cerrada con viatico o en curso), se descarta sola (`note` = descarte automatico) y se revisa de nuevo
  60 dias por si la salida se registra tarde. Si hubo salida pero su viatico no admite facturas, queda `pendiente` ("Por revisar")
  y el colaborador la asigna o la descarta. `retryPending` corre al abrir la bandeja, en cada lectura con correos nuevos y al
  inicio del job diario de 06:00 (antes del envio automatico del mes). La carga reutiliza `uploadSriXmlInvoice` / `uploadSriTxtInvoices`.
- Correo: job `jobs/viaticosInvoiceMailScheduler.js` (3 veces al dia, 8/13/18 h Ecuador, `VIATICOS_INVOICE_SYNC_CRON`;
  si Gmail no trae mensajes nuevos no consulta la base; tras la primera lectura pide solo lo posterior) lee los buzones de
  `VIATICOS_INVOICE_MAILBOXES` con un cliente de solo lectura (`createDelegatedGmailReadClient`, scope `gmail.readonly`, debe
  autorizarse a la cuenta de servicio en Google Workspace). No modifica el buzon; registra mensajes leidos en
  `travel_allowance_mail_messages`. El colaborador se identifica por la cedula del comprador (cedula o RUC cedula+001) contra
  `collaborator_profiles.profile.personal.cedula`; si la cedula falta o esta repetida queda `sin_colaborador` y se reintenta.
- TXT del mes: `POST /viaticos/sri/txt-month` (un solo TXT de comprobantes recibidos; dueño = quien lo sube).
- `GET /viaticos/invoice-inbox`, `POST /viaticos/invoice-inbox/:id/assign|discard`, `POST /viaticos/invoice-inbox/sync-mail` (Finanzas).
- UI: `ViaticosInvoiceInbox` en el asistente del colaborador.
- [Historial superado] Una prueba inicial indico 0 resultados. La verificacion posterior obtuvo XML autorizado para 10 de 11
  claves reales consultadas; una no tuvo resultado y tambien se observaron timeouts. Ver seccion 14.

## 10. Valor por km automatico (salidas operacionales)
- NO existe "area" (dentro/fuera) ni zonas: migracion 355 (datos) y 356 (borra `outside_labor_area`, `outside_labor_area_reason`,
  `travel_allowance_zones` y `fixed_profiles.zona_cubierta_id`). Toda salida operacional real genera viatico; teletrabajo se excluye.
- `upsertAllowance` (lo llama el cierre de la salida en asistencia) aplica `applyAutomaticKm`: deja `classification_completed = TRUE`
  (= "genera viatico") haya o no valor por km vigente. Con vehiculo personal suma km del odometro x valor vigente en su fecha
  (`travel_allowance_km_rates`, historial por `valid_from`); sin vehiculo o sin valor vigente el km vale 0.
  `ensureSchema` reactiva las salidas operacionales antiguas pendientes que quedaron con `classification_completed = FALSE`;
  excluye teletrabajo, anulaciones manuales y viaticos pagados o liquidados.
- Las facturas se categorizan por tipo. Si el viatico no tiene tarifa por km vigente (`km_rate_applied` nulo), cualquier categoria de factura puede reembolsarse. Cuando el jefe financiero registra una tarifa vigente para la fecha de salida, solo alimentacion y hospedaje se reembolsan; los demas tipos quedan como evidencia excluida. Cambiar o registrar la tarifa recalcula la elegibilidad de las facturas. Notas manuales y compras sin factura admiten alimentacion, hospedaje, transporte y movilidad.
- `submitMonthAllowances` omite (no falla) las salidas en $0 (sin km ni gastos) y devuelve `skipped`; quedan en borrador.
- El km se suma al tramo `with_card` (aprobacion de Finanzas) en `computeAllowanceModeTotals`: decision previa, no de pantalla.
- Solo `jefe_financiero` / `jefe_finanzas` registra el valor (`POST /viaticos/config/km-rates`); al registrarlo se recalculan las
  salidas no pagadas desde esa fecha. `GET /viaticos/config/km-rates` = historial. UI: panel "Valor por kilometro" en la revision de Finanzas.
- Talento Humano anula la salida si el kilometraje, las fotos o las ubicaciones no corresponden
  (`POST /viaticos/operational-exits/:exceptionId/annul`, motivo obligatorio): `annulled_manually = TRUE`, $0, fuera de las colas;
  ningun recalculo la reactiva. No se anula lo pagado/liquidado. `GET /viaticos/operational-exits/status?ids=` para la pestana
  Kilometraje de Asistencia por expediente.
- La liquidacion mensual por km (`/viaticos/km-settlements`) queda en el backend pero ya no tiene UI.
- [Superado por seccion 17] No hay vencimiento automatico: los meses pendientes permanecen editables hasta que el colaborador pulse "Enviar ahora".
  `ensureSchema` limpia anulaciones antiguas cuyo unico motivo fue `Vencido sin envio dentro de plazo`, sin tocar anulaciones
  manuales, pagos ni liquidaciones.

## 13. Revision de facturas en el wizard y colas (nov-2026)
- Paso 1 del wizard = `TripInvoiceReview` + `MonthTxtUpload`: el colaborador sube una sola vez el TXT mensual y el backend
  reparte las facturas por fecha entre todas sus salidas. La revisión se recarga al terminar; el colaborador solo las quita
  ("No es de este viaje" -> `DELETE /viaticos/invoices/:id`, que tambien deja la factura `descartada` en el buzon)
  y elige el tipo de gasto si el catalogo no lo reconocio (`PATCH /viaticos/invoices/:id/category`, solo el dueño y
  con el viatico editable). Continuar se bloquea mientras falte una categoria. Ya no hay preview, clasificación manual ni
  carga repetida del TXT por salida (ni en el wizard ni en la tarjeta del buzon).
- `listReviewAllowances` devuelve `segments` (todos los subexpedientes) en cada fila; antes no, y la cola de Talento
  nunca mostraba "Aprobar". La cola de Finanzas incluye tambien lo aprobado/pagado sin tarjeta (Finanzas registra el pago
  de la devolucion con `batch-pay`; luego Talento sube el comprobante con `batch-receipt` para cerrar).
- `handleError` del controller responde 502 (no 401) a errores de Google Drive para que el frontend no intente renovar sesion.
- `gerencia_general` ve la cola de Finanzas en el frontend pero el RBAC le niega `viaticos.review.read-v2` (pendiente de decidir).
- `TripInvoiceReview` permite seleccionar varias facturas entre salidas y eliminarlas en lote (`POST /viaticos/invoices/batch-delete`);
  backend valida existencia/permisos/liquidaciones de toda la seleccion, las elimina en una transaccion, descarta sus claves del buzon
  y recalcula los viaticos afectados.

## 14. Enriquecimiento automatico SRI (nov-2026)
- `viaticosSriEnrichment.service.js` consulta el servicio SOAP oficial `AutorizacionComprobantesOffline` por clave de acceso,
  valida que clave, comprador y proveedor correspondan, y guarda XML autorizado, datos tributarios y detalle por linea.
- `travel_allowance_invoice_lines` conserva codigo, descripcion, cantidad, precio, descuento, subtotal, impuesto y sugerencia
  de categoria por palabras clave. El sistema asigna la categoria dominante por detalle/valor de lineas, sin intervencion del
  colaborador y sin sobrescribir una categoria manual existente. Si SRI no entrega detalle o no hay datos suficientes, queda
  como excepcion visible para revision.
- La clasificacion por proveedor reconoce telefonia/telecomunicaciones (incluido CONECEL) con limites de palabra para evitar
  falsos positivos por fragmentos cortos como `te` dentro de `telecomunicaciones`.
- Despues de subir el TXT, el wizard actualiza la bandeja cada 8 segundos mientras el backend consulta el SRI y clasifica.
  El job procesa pendientes al iniciar y cada minuto, para que el colaborador no tenga que abrir cada factura ni escoger su categoria.
- `jobs/viaticosSriEnrichmentScheduler.js` corre cada minuto (`VIATICOS_SRI_ENRICHMENT_CRON` configurable), con
  concurrencia limitada, ejecucion inicial al iniciar el backend y reintentos ante indisponibilidad. El wizard permite consulta manual en
  `POST /viaticos/invoices/:invoiceId/enrich-sri`, solo para su propietario y mientras el viatico sea editable.
- La validacion productiva previa encontro XML autorizado para 10 de 11 claves consultadas; tambien se observaron timeouts.
- `357_viaticos_sri_invoice_enrichment.sql` agrega estados y detalle estructurado; aplicada en Neon produccion el 2026-11-10.
  El servicio tambien crea el esquema de forma idempotente al inicializar.

## 15. Exclusion de teletrabajo de viaticos (nov-2026)
- Neon produccion verificado el 2026-11-10: hay 1 viatico historico ligado a una excepcion `teletrabajo`. Se excluye de listas,
  kilometraje, asignacion de facturas y envios; la fila no se borro ni modifico.

## 16. Asignacion de facturas en dias con varias salidas (nov-2026)
- El caso de Rafael Ortiz en Riobamba (16-sep-2026) mostro tres salidas de menos de un minuto y una salida de casi 24 horas;
  las horas de autorizacion de las tres facturas caen dentro de la salida larga, aunque antes aparecian en una salida corta.
- El asistente marca las salidas de menos de dos minutos, mismo dia/destino/referencia y cero kilometros como posibles duplicados
  para validacion de Talento Humano; no las borra ni bloquea al colaborador.
- Playwright end to end local valida la carga TXT mensual con esos tiempos: factura asignada a la salida cuyo intervalo contiene
  su hora de autorizacion y cero facturas en las tres salidas casi instantaneas.

## 17. Plazo semanal, RIDE y verificacion SRI de Talento Humano (nov-2026)
- Plazo: cada salida operacional se envia como maximo el domingo 23:59 (Ecuador) de la semana (lunes-domingo) de su
  REGRESO (`submission_deadline_at`, `WEEKLY_DEADLINE_SQL`, fijado en `upsertAllowance` -> `setSubmissionDeadline`).
  Migracion 358 (y `ensureSchema`) da a los editables previos como minimo el proximo domingo. Aplicada en Neon produccion
  el 2026-11-11: 660 viaticos con plazo 2026-11-15 23:59; 8 editables sin salida en asistencia quedaron sin plazo (no vencen).
- `submitMonthAllowances` rechaza (409) lo vencido o pasado de plazo; "observado" no vence. "Enviar ahora"
  (`finalizeCompletionWindow`) envia borrador + enviado_por_completar del mes que sigan en plazo.
- Job `viaticosMonthlyAutoSubmitScheduler.js`: corte `expireOverdueAllowances` lunes 00:05 (`VIATICOS_WEEKLY_EXPIRY_CRON`)
  y en la corrida diaria 06:00; recordatorios viernes y domingo (`notifyWeeklyDeadline`). `autoSubmitPreviousMonth` ya no se llama.
- Vencido = `workflow_status 'vencido'`, `processing_state 'anulado'`, km/amount 0, `expired_at`, fuera de colas. Solo avisa
  si tenia valor (km o gastos). Talento Humano: `GET /viaticos/expired`, `POST /viaticos/:id/reopen-expired` (motivo,
  una vez: `expired_reopen_count`), nuevo plazo = proximo domingo 23:59. UI: `ViaticosExpiredPanel` en la cola de Talento.
- PDF: el servicio SRI solo devuelve XML (WSDL `AutorizacionComprobantesOffline`: estado, numero/fecha de autorizacion,
  ambiente, comprobante). El PDF del expediente (`month-report/pdf`) anexa un RIDE por factura SRI generado con pdfkit
  (`buildInvoicesRidePdfBuffer`, datos de `readStoredInvoiceXml` + `travel_allowance_invoice_lines`). Sin XML: hoja con datos
  del TXT marcada "XML SRI pendiente". Sin codigo de barras.
- Revision: `listAllowanceInvoices` devuelve `sri_checks` (autorizada, comprador = cedula del colaborador, emision dentro del
  viaje, autorizacion dentro de la salida +-15 min, categoria declarada vs detalle). `ViaticosMonthBatchModal` lo muestra
  bajo cada factura con el detalle de lineas; la aprobacion sigue siendo por subexpediente (TH sin tarjeta, Finanzas con tarjeta).
- E2E: `spi_front/e2e/viaticos-weekly-sri.spec.js` (el corte lo ejecuta `backend/scripts/staging/run_viaticos_weekly_expiry.js`, solo base local).

## 18. Topes de gasto: combustible por consumo y alimentacion $20/dia (nov-2026, migracion 359)
- Asistencia: al CERRAR la salida con vehiculo personal (junto al kilometraje final) se pide, opcional,
  `fuel_consumption_l_100km` (2-40) y `fuel_type` (extra|ecopais|super|diesel). Frontend: `VehicleFuelFields` (widget y
  AttendanceAction), se recuerda en el dispositivo y lo envian `buildOperationalClosurePayload` / `buildOperationalTripClosePayload`.
  Backend: `saveOperationalFuelProfile` antes de cerrar (lo enviado prevalece), asi el viatico se crea ya con el consumo.
- Precio del galon: `travel_allowance_fuel_prices` (tipo, precio, vigente desde), `GET/POST /viaticos/config/fuel-prices`
  (registra jefe_financiero; panel `FuelPricePanel` en la cola de Finanzas). Al registrar se recalculan las salidas abiertas.
- `applyAutomaticKm`: con consumo, la salida NO se paga por km (`km_rate_applied` NULL, todas las categorias admitidas) y
  `fuel_budget_amount` = km x L/100km / 100 / 3.785411784 x precio vigente en la fecha. Sin consumo sigue el valor por km.
  Sin precio vigente no hay tope de combustible (fuel_budget_amount NULL).
- `applyExpenseLimits` (en `recalculateAllowanceTotals`): por factura guarda `reimbursable_amount` (NULL = total) y `limit_note`.
  Combustible: hasta `fuel_budget_amount`. Alimentacion: `VIATICOS_FOOD_DAILY_LIMIT` ($20) por colaborador y dia entre todas
  sus salidas (facturas SRI y notas de venta; las compras sin factura no tienen categoria). Salidas aprobadas/pagadas no se
  tocan y consumen primero el tope del dia; las hermanas editables se recalculan.
- Totales, tramos con/sin tarjeta y lo que aprueba/paga Finanzas usan `COALESCE(reimbursable_amount, total)`.
  `travel_allowances.limit_excess_amount` = excedente no pagado. UI: `InvoiceAmount` / `LimitNotice` (wizard y revision);
  PDF: columna "Reconocido" y seccion "Topes aplicados".
- Migracion 359 aplicada en Neon (produccion) el 2026-11-18.
