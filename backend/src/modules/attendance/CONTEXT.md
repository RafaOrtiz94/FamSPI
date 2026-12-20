# CONTEXT.md — attendance

## 1. Descripción
Módulo de control de asistencia. Permite a colaboradores marcar entrada/salida, pausas de almuerzo, salidas imprevistas y visitas de campo. Incluye soporte para iPhone shortcuts (aliases en español), geolocalización, horas extras, excepciones, reportes de rango y generación de PDF. Tiene una doble ruta de acceso: `/api/v1/attendance` y `/asistencia`.

## 2. Endpoints

- **POST /api/v1/attendance/shortcut/run-smart-mark** (Siri Smart Attendance)
  - Controller: `attendanceShortcut.controller.js → runSmartMark`
  - Service: `attendanceShortcut.service.js`
  - Middleware: `verifyToken`, `attendanceMarkLimiter`
  - Body: `{ intent: "smart_attendance"|"operational_exit", spoken_input?, continuation_token?, location: "lat,lng" }`
  - Resuelve la marcación correcta según `canonical_flow` de getToday y reusa los handlers existentes vía dispatch interno. Modos de respuesta: `completed` (acción ejecutada), `conversation` (Siri pregunta y reenvía `continuation_token`, JWT stateless TTL 10m ligado al usuario), `handoff` (`open_url` al paso exacto `/asistencia/marcar/:action`), `blocked` (mensaje hablable controlado). Siempre responde HTTP 200 en fallos de negocio para que Shortcuts lea `spoken_message`.

- **POST /api/v1/attendance/shortcut/location** (Atajo de ubicacion)
  - Controller: `attendance.controller.js → recordLocationPing`
  - Service: `attendanceLocationPings.service.js`
  - Middleware: `verifyToken`, `attendanceMarkLimiter`
  - Body: `{ lat, lng, accuracy? }` o `{ location: "lat,lng" }`. Responde siempre 200 con `{ tracking, stored, reason?, next_ping_minutes }`; `next_ping_minutes` es 10 (configurable con `ATTENDANCE_LOCATION_PING_INTERVAL_MINUTES`, minimo 5) con salida activa y 0 sin ella: el Atajo lo usa para re-armarse solo durante la salida.
  - Solo guarda (tabla `attendance_location_pings`, migracion 312) si el usuario tiene una salida operacional activa. Quien tiene salida activa se resuelve desde una lista en memoria renovada cada 30 s: un ping sin salida no toca la base. Maximo un punto por persona cada 4 min; retencion 30 dias. Guia: `docs/user-guides/atajo-ubicacion-ios.md`.

- **GET /api/v1/attendance/live-presence/map**
  - Controller: `attendance.controller.js → getLiveMap` · Service: `attendanceLiveLocation.service.js`
  - Middleware: `verifyToken`, `requireLiveMapAccess` (Talento Humano y Gerencia General ven a todos; desde 2026-10-30 los jefes de area ven solo su equipo segun `LIVE_MAP_TEAM_SCOPES`: jefe_servicio/jefe_tecnico -> ing_servicio, esp_app, tecnico; jefe_comercial -> comercial, asesor_comercial), `attendanceReportLimiter`
  - Frontend jefes: `/dashboard/comercial/mapa-equipo` y `/dashboard/servicio-tecnico/mapa-equipo` (`shared/pages/TeamLiveMapPage.jsx`, reutiliza `LiveOperationalMap`).
  - Ultima ubicacion conocida de quienes estan en salida operacional activa: la mas reciente entre las marcaciones (inicio, llegada, salida, regreso, visitas, almuerzo) y el ultimo ping del Atajo. Cada consulta queda auditada (`attendance_live_map_access`).

- **POST /api/v1/attendance/shortcut/token**
  - Controller: `attendanceShortcut.controller.js → issueToken`
  - Middleware: `verifyToken`
  - Emite JWT de larga duración (`SHORTCUT_TOKEN_EXPIRES_IN`, default 180d) con los mismos claims del access token (verifyToken lo acepta sin cambios). Queda registrado en `attendance_shortcut_tokens` (migración 246) para poder revocarlo individualmente.

- **POST /api/v1/attendance/shortcut/admin/token/:userId** (TI)
  - Controller: `attendanceShortcut.controller.js → adminIssueTokenForUser`
  - Middleware: `verifyToken`, `requireRole(["ti"])` (incluye `jefe_ti`)
  - TI/jefe_ti emite el token en nombre de otro usuario (no requiere que ese usuario tenga sesión activa). Mismo TTL y registro de revocación que el autoservicio.

- **GET /api/v1/attendance/shortcut/admin/tokens/:userId** (TI)
  - Controller: `attendanceShortcut.controller.js → listTokensForUser`
  - Middleware: `verifyToken`, `requireRole(["ti"])`
  - Lista los tokens emitidos para un usuario (`issued_at`, `expires_at`, `revoked_at`) sin exponer el JWT completo.

- **POST /api/v1/attendance/shortcut/admin/tokens/:tokenId/revoke** (TI)
  - Controller: `attendanceShortcut.controller.js → revokeToken`
  - Middleware: `verifyToken`, `requireRole(["ti"])`
  - Revoca un token puntual. `verifyToken` (middlewares/auth.js) consulta `attendance_shortcut_tokens` por `jti` solo cuando el token trae `token_kind: "shortcut"` — cero costo extra para el resto de la app.

- **POST /api/v1/attendance/clock-in** | alias: `/marcar/entrada`
  - Controller: `attendance.controller.js → clockIn`
  - Service: `attendance.service.js`
  - Middleware: `verifyToken`
  - Roles requeridos: Cualquier usuario autenticado

- **POST /api/v1/attendance/clock-out** | alias: `/marcar/salida`
  - Controller: `attendance.controller.js → clockOut`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/telework/access-codes**
  - Controller: `teleworkRequests.controller.js → issueCode`
  - Middleware: `verifyToken`, rol exacto `talento_humano`
  - Genera un código individual permanente de ocho caracteres para un colaborador autorizado. El código se persiste como hash y revoca el acceso permanente anterior de ese usuario. Es alternativa a una solicitud aprobada; no se envía por correo.

- **POST /api/v1/attendance/clock-out-lunch** | alias: `/marcar/almuerzo-salida`
  - Controller: `attendance.controller.js → clockOutLunch`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/clock-in-lunch** | alias: `/marcar/almuerzo-entrada`
  - Controller: `attendance.controller.js → clockInLunch`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/marcar/visita-entrada** | alias: `/marcar/cliente-entrada`
  - Controller: `attendance.controller.js → clockInField`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/marcar/visita-salida** | alias: `/marcar/cliente-salida`
  - Controller: `attendance.controller.js → clockOutField`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/marcar/salida-imprevista**
  - Controller: `attendance.controller.js → clockOutUnexpected`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/marcar/regreso-imprevisto**
  - Controller: `attendance.controller.js → clockInUnexpected`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/marcar/salida-oficina** | `/marcar/entrada-oficina` | `/marcar/salida-campo` | `/marcar/entrada-campo`
  - Controller: `attendance.controller.js → clockOutOperational` / `clockInOperational`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/late-justification**
  - Controller: `attendance.controller.js → justifyLateArrival`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/location-sync**
  - Controller: `attendance.controller.js → syncLocation`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/exception**
  - Controller: `attendance.controller.js → registerException`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/exception/status**
  - Controller: `attendance.controller.js → updateExceptionStatus`
  - Middleware: `verifyToken`

- **GET /api/v1/attendance/exception/active**
  - Controller: `attendance.controller.js → getActiveException`
  - Middleware: `verifyToken`

- **POST /api/v1/attendance/overtime**
  - Controller: `attendance.controller.js → markOvertime`
  - Middleware: `verifyToken`

- **GET /api/v1/attendance/overtime**
  - Controller: `attendance.controller.js → getOvertimeRecords`
  - Middleware: `verifyToken`

- **GET /api/v1/attendance/today**
  - Controller: `attendance.controller.js → getToday`
  - Middleware: `verifyToken`

- **GET /api/v1/attendance/user/:userId**
  - Controller: `attendance.controller.js → getUserAttendance`
  - Middleware: `verifyToken`, `requireAttendanceReportAccess("param")`
  - Roles requeridos: Controlado por `attendance.auth.js`

- **GET /api/v1/attendance/range**
  - Controller: `attendance.controller.js → getRange`
  - Middleware: `verifyToken`, `requireAttendanceReportAccess("query", { allowAll: true })`, rate limit (30 req/min)
  - Roles requeridos: Controlado por `attendance.auth.js`

- **GET /api/v1/attendance/operational-health**
  - Controller: `attendance.controller.js → getOperationalHealth`
  - Middleware: `verifyToken`, `requireAttendanceOpsAccess` (inline, verifica `hasReportingAccess`)

- **GET /api/v1/attendance/pdf/:userId**
  - Controller: `attendance.controller.js → generatePDF`
  - Middleware: `verifyToken`, `requireAttendanceReportAccess("param", { allowAll: true })`

- **POST /internal/jobs/attendance/overtime-justification-report** (job mensual, `x-jobs-key`)
  - Job: `jobs/overtimeJustificationReport.js → runOnce`
  - Service: `attendanceOvertimeJustification.service.js`
  - Body opcional: `{ year, month }` (por defecto, mes calendario anterior en hora Ecuador)
  - Genera el PDF de justificación de horas extras de un colaborador. Total neto = horas "por sistema" (hora extra de marcaciones en jornada normal) + horas "declaradas" (días con salida operacional/teletrabajo; se cuentan aunque no haya otra evidencia) − atrasos no justificados (misma regla del sistema: L-V, >6 min, sin justificación aprobada, sin salida operacional ese día). Jornada L-V 09:00–18:00; sábados y domingos completos. PDF horizontal para RH: resumen (horas y decimal), una fila por día con sustento y justificación técnica (tickets resueltos/cerrados + módulos de `auditoria.logs` con actividad fuera de jornada; sin commits, Cloud Run no tiene el repo) y solo las observaciones que afectan el cálculo. Lo sube a Drive (`Informes Horas Extras`) y lo envía por correo.
  - Env requeridas: `OVERTIME_REPORT_USER_EMAIL`, `OVERTIME_REPORT_RECIPIENTS`; opcional `OVERTIME_REPORT_DRIVE_ROOT_FOLDER_ID` y `OVERTIME_REPORT_MONTHLY_SALARY` (sueldo bruto; sin él no hay valor USD).
  - Teletrabajo ≠ salida operacional: total y sección propios (`isTelework` de attendanceMonthlyReport: categoría `teletrabajo` o, en registros antiguos, "teletrabajo" en destino/descripción). `declaredSeconds` sigue siendo la suma de ambos.
  - Tipo de día (Código del Trabajo art. 55, valor hora = sueldo/240): S50 L-V hasta 24:00 ×1,5; S100 L-V 00:00-06:00 ×2; E100 sáb/dom ×2; F100 feriado (`config/holidays.ec.json`) ×2. Atraso se descuenta a hora ordinaria.
  - Salida operacional a otra ciudad (`operational_destination_city` ≠ `OVERTIME_REPORT_BASE_CITY`, default Quito): sus horas extras se registran (KPI, `netSeconds`) pero no se pagan (`kpiOnlySeconds`; `payableSeconds` y `byRate` las excluyen).
  - Atrasos: un permiso/vacación aprobado (`permisos_vacaciones`) que cubre la entrada la corre hasta su fin; día completo = sin atraso.
  - Si asistencia ya calculó hora extra, la parte de una salida/teletrabajo fuera de la marcación sí se suma (antes se perdía).

- **POST /internal/jobs/attendance/overtime** (job periódico, `x-jobs-key`)
  - Job: `jobs/attendanceOvertimeScheduler.js → runOnce`.
  - **2026-12-18:** este job nunca estuvo en Cloud Scheduler (avisos 8 h, recordatorio de almuerzo y cierre automático jamás corrieron en prod). `runOnce` ahora deja el cierre automático de turnos apagado salvo `ATTENDANCE_AUTO_CLOSE_ENABLED=true` (había 222 turnos viejos que cerraría con la hora actual). Nuevo `processStaleOperationalExitReminders`: salida operacional abierta desde un día anterior → push diario al colaborador + un aviso único a talento_humano; nunca cierra.
  - Además del cierre automático y alertas operacionales, revisa pausas de almuerzo activas. Entre los minutos 50 y 60 crea una única notificación de retorno por registro de asistencia, solo por Web Push (sin correo). Requiere que el colaborador haya autorizado y mantenga una suscripción push activa.

## 3. Flujo principal

1. Colaborador marca entrada desde app/iPhone shortcut → `POST /clock-in` o `/marcar/entrada`
2. Sistema registra timestamp, geolocalización (si aplica) y tipo de marcación
3. Durante el día: marcaciones de almuerzo, visitas de campo, salidas imprevistas
4. Al final del día: `clock-out`
5. TH/Finanzas/Gerencia consultan reportes por usuario o rango de fechas
6. PDF generado por usuario bajo demanda

## 4. Validaciones
- `attendance.auth.js`: control de acceso específico para reportes (`requireAttendanceReportAccess`)
- `attendanceGeo.utils.js`: utilidades de geolocalización
- `attendanceRangeFilters.js`: filtros para reportes por rango de fechas
- Rate limit en `/range`: 30 req/min por IP
- `attendanceAudit.service.js`: registro de auditoría de cambios

## 5. Base de datos

### Tablas usadas:
- Verificado parcialmente en Neon el 2026-10-07 para las tablas de teletrabajo.

- `attendance_telework_requests`: solicitudes y aprobaciones de teletrabajo.
- `attendance_telework_access_codes`: códigos individuales, permanentes y revocables para iniciar teletrabajo sin solicitud previa (migraciones `314` y `315`). Solo el rol exacto `talento_humano` puede emitirlos o revocarlos.

### Campos relevantes:
- `attendance_telework_access_codes.is_permanent`: identifica el acceso que no vence ni se consume.
- `attendance_telework_access_codes.status`: admite `ACTIVE` y `REVOKED` para controlar el acceso permanente.

## 6. Relaciones
- `attendance.service.js` (27KB): lógica de negocio principal
- `attendanceReports.service.js` (26KB): generación de reportes
- Dependencias con otros módulos: `notifications` (probable, no verificado)

## 7. Frontend asociado
- Rutas React:
  - `/asistencia/marcar/:action` → `AttendanceAction`
  - `/dashboard/talento-humano/asistencia-reportes` → `AsistenciaReportes`
  - `/dashboard/servicio-tecnico/asistencia` → `ServicioAsistencia`
- Roles con acceso a reportes: `talento_humano`, `gerencia`, `finanzas`, `admin`

## 8. Riesgos detectados
- `attendance.controller.js` pesa 103KB — altísima concentración de lógica, difícil de mantener
- Doble ruta de acceso (`/api/v1/attendance` y `/asistencia`) puede generar confusión en logs
- La lógica de autorización de reportes está en `attendance.auth.js` separada de `roles.js` — inconsistencia con el patrón del resto de módulos

## 9. Notas técnicas
- Alias en español creados para compatibilidad con iPhone Shortcuts (`/marcar/entrada`, etc.)
- `ATTENDANCE_PRODUCTION_CHECKLIST.md` existe en el módulo — documentación de despliegue
- Directorio `__tests__` presente

## Incumplimientos del expediente (TH) — regla única

`attendanceWorkspace.service.js → evaluateRowBreaches` decide los incumplimientos de cada día; la usan los indicadores, la lista y el expediente, así siempre cuadran (2026-12-11).
- Atraso: entrada después de 09:00 + tolerancia de Puntualidad (`PUNCTUALITY_TOLERANCE_MINUTES`, 6 min: 09:06 a tiempo, 09:07 atraso).
- El atraso no cuenta si ese día hay justificación de atraso aprobada o permiso aprobado por días, o por horas que empieza hasta 09:06 (`getPermissionLateExemptions`). Con permiso por horas la entrada tiene la misma tolerancia sobre el fin del permiso: permiso 09:00–10:00 → entrada hasta 10:06 sin atraso, 10:07 es atraso (2026-12-14). Permiso por días y justificación aprobada eximen todo el día.
- Almuerzo > 60 min, salida irregular/imprevista y jornada abierta. La jornada de hoy sin salida no cuenta: solo desde el día siguiente.
- `normalizeDateKey` convierte los `Date` de pg (columnas date) a AAAA-MM-DD.

## Horas por dia calendario (salidas, teletrabajo y horas extra)

Regla (2026-12-11): todo tramo se parte a medianoche (Ecuador) y cada parte cuenta en su dia; nada se repite.
Ej.: teletrabajo mie 21:00 -> jue 03:00 y jue 20:00 -> vie 05:00 = mie 3 h, jue 7 h, vie 5 h.
- Horas extra: `buildReportModel` (`splitByDay`) da un registro por dia; lee desde el dia anterior al periodo y recorta a [from, to).
  Lo usan el informe PDF de horas extras, el PDF/Excel mensual y la pestana "Horas extra" del expediente.
- Horas oper. / Horas teletrabajo: `attendanceWorkspace.service.js → loadExitSegments` lee attendance_exceptions directo
  (la fila diaria muestra una sola salida por dia) y devuelve `exit_segments` en el expediente. El teletrabajo
  (operational_category = teletrabajo) va separado: pestana "Teletrabajo" e indicador "Horas teletrabajo".
- `operational_elapsed_hours` de la fila diaria sigue siendo la duracion total de esa salida: no sumarlo por dia.
- Limite 16 h (`MAX_EXIT_SECONDS`, el mismo del informe de horas extra): una salida o teletrabajo de mas de 16 h, o sin regreso,
  no suma horas (`too_long` / `open` en exit_segments) y se muestra para declarar las horas reales.

## Reporte de salidas operacionales (Asistencia por expediente)
- `GET /attendance/workspace/operational-exits?start&end&search` (solo `hasHrDashboardAccess`): lee `attendance_exceptions` directo
  (tipos operacion_campo/salida_oficina/viaje/campo) de los colaboradores del alcance y devuelve por salida sus marcas
  (start, arrival, op_lunch_start, op_lunch_end, departure, return) con hora y lat/lng. No usa las filas diarias porque
  esas muestran una sola salida por dia y requieren marcacion de jornada.
- UI: boton "Salidas operacionales" en `talento/pages/AsistenciaReportes.jsx` -> modal con una fila por marcacion
  (colaborador, fecha, marcacion, modalidad, ciudad, hora, ubicacion con enlace a Google Maps) y descarga CSV/PDF.

## Excel mensual (desde 2026-12-11)
Hojas: Como leer, Resumen (columnas numeradas que se suman en orden: 1+2+3=4 extra total; 6..9 por recargo = 4-5; 11 a pagar = 6+7+8+9-10; 12 KPI = 4-10), Horas extra por registro, Salidas por declarar (>16 h o sin regreso), una hoja por colaborador. Horas como número de Excel con formato [h]:mm:ss.

## Salida a permiso y cierre de jornada (2026-12-14)
- `POST /exception` con tipo `permiso`/`medico`: si el permiso aprobado activo termina a las 18:00 o despues (`permissionEndsWithWorkdayClose`), la jornada se cierra en ese momento (`closeWorkdayAtPermissionExit`: cierra almuerzo abierto, calcula horas/extras) y la salida queda COMPLETED; respuesta con `workday_closed: true`. Si termina antes, la salida queda ACTIVE y el usuario marca su regreso.
- `POST /permission-exit-finish` (boton anterior) usa el mismo `closeWorkdayAtPermissionExit`.
- Incumplimientos: una salida `permiso`/`medico` con permiso aprobado ese dia (`time_off_type = 'permiso'`) no es "salida irregular".

## Llegada con permiso al inicio de la jornada (2026-12-14)
- Con un permiso por horas que empieza a la hora de entrada (09:00), `clock-in` ya no se bloquea por ese permiso (`findStartOfDayPermissionToday` + `allowTimeOffId`): la entrada se marca con la hora real, también durante el permiso.
- El corte de marcación (09:20) se corre a fin del permiso + 20 min (`getEntryCutoffMinutes`); `/today` lo expone en `late_policy.entryCutoff` / `entryCutoffMinutes` / `startOfDayPermission` y el reloj lo usa.
- El reloj muestra «Registrar llegada» (antes «Entrada + salida a permiso», que abría una salida a permiso y no servía para quien ya llegó). `permission-entry-start` queda sin uso desde el reloj.
- Bloqueo por permiso activo dice hasta qué hora: «Tienes permiso aprobado hasta las 10:00. Podrás marcar desde esa hora.»
- `regularize-entry` acepta `arrivalTime` (HH:MM) y lo antepone al motivo («Hora de llegada indicada: …»).
- Salida a permiso que termina ≥ 18:00: el botón dice «Salida a permiso y fin de jornada» y pide confirmar.
- Si marcar la entrada da 5xx, el reloj abre la regularización con la hora del intento.

## "En camino a…" en salidas operacionales (2026-12-14, mig 396)
- Tras salir de un cliente/destino (ON_SITE, sin visita abierta) el reloj pregunta «¿A dónde vas ahora?»: Otro cliente (selector de clientes en el flujo comercial, texto en los demás), Otra gestión (texto), Almuerzo, Retorno a base (clave interna `oficina`), o «Terminar la salida aquí» (cierre con evidencia de siempre).
- `POST /attendance/exception/status` acepta `heading_kind` (cliente|gestion|almuerzo|oficina), `heading_label`, `heading_city`. Cliente/gestión exigen destino. Oficina → RETURNING; el resto → ACTIVE. Se guarda en `attendance_exceptions.heading_*` (mig 396 + `ensureOperationalDestinationColumns`), aparte de las consultas de respaldo y sin bloquear la marca.
- Vale solo en ACTIVE/RETURNING. Se limpia al llegar (`clockInDestino`, entrada a cliente `clockInField`), al iniciar el almuerzo de campo (`clockOutOperationalLunch`) y en cualquier cambio de estado sin destino (`clearExceptionHeading`).
- Reloj: «En camino a Clínica X» / «al almuerzo» / «Retorno a base» (oficina o casa: fuera de horario muchos vuelven directo a casa); llegada según destino (entrada a cliente, «Llegué», «Llegué: iniciar almuerzo», «Cerrar operación»). Presencia en vivo: `status_key = en_route`, etiqueta y destino/ciudad del tramo. El mapa en vivo (`getLiveMap`) aún no lo muestra.
