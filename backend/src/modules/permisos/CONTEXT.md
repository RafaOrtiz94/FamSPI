# CONTEXT.md — permisos

## 1. Descripción
Módulo de gestión de permisos laborales (ausencias justificadas). Cubre el flujo completo de solicitud, aprobación parcial/final por jefe, carga de justificantes, cancelaciones, plan de recuperación, matrícula de estudios y verificación legal de firma. Incluye generación de PDF y soporte para Drive.

## 2. Endpoints

- **GET /api/v1/permisos/legal-verification/:token** — `verifyLegalToken` — pública (sin verifyToken)
- **POST /api/v1/permisos/** — `create` — verifyToken
- **POST /api/v1/permisos/estudios/matricula** — `registerStudyEnrollment` — verifyToken, multer.single('matricula')
- **GET /api/v1/permisos/estudios/matricula/activa** — `getActiveStudyEnrollment` — verifyToken
- **GET /api/v1/permisos/estudios/matriculas** — `listMyStudyEnrollments` — verifyToken
- **GET /api/v1/permisos/estudios/matriculas/pendientes** — `listPendingStudyEnrollments` — verifyToken
- **POST /api/v1/permisos/estudios/matriculas/:id/revisar** — `reviewStudyEnrollment` — verifyToken
- **POST /api/v1/permisos/:id/aprobar-parcial** — `aprobarParcial` — verifyToken
- **POST /api/v1/permisos/:id/justificantes** — `uploadJustificantes` — verifyToken, multer.any()
- **POST /api/v1/permisos/:id/aprobar-final** — `aprobarFinal` — verifyToken
- **POST /api/v1/permisos/:id/rechazar** — `rechazar` — verifyToken
- **POST /api/v1/permisos/:id/cancelar** — `cancelar` — verifyToken
- **POST /api/v1/permisos/:id/cancelar/revisar** — `revisarCancelacion` — verifyToken
- **POST /api/v1/permisos/:id/recovery-plan** — `updateRecoveryPlan` — verifyToken
- **GET /api/v1/permisos/pendientes** — `listarPendientes` — verifyToken
- **GET /api/v1/permisos/mis-solicitudes** — `listarMias` — verifyToken
- **GET /api/v1/permisos/resumen-colaboradores** — `listarResumenColaboradores` — verifyToken
- **GET /api/v1/permisos/legal-coverage** — `getLegalCoverage` — verifyToken

## 3. Flujo principal

1. Colaborador crea solicitud de permiso via `POST /permisos/`
2. Jefe ve pendientes en `GET /pendientes` y aprueba parcialmente
3. Colaborador sube justificantes via `POST /:id/justificantes`
4. Jefe aprueba final via `POST /:id/aprobar-final`
5. Si el permiso requiere recuperación de horas: `POST /:id/recovery-plan`
6. En caso de cancelación: flujo cancelar + revisar cancelación

## 4. Validaciones
- `permisos.validation.js` (7KB): validaciones de campos
- `permisos.pdf.js` (27KB): generación de PDF del permiso
- `permisos.drive.js` (6KB): almacenamiento en Google Drive
- Ruta pública de verificación legal por token

## 5. Base de datos
- No verificado en DB

## 6. Relaciones
- `signature`: firma digital aplicada a permisos
- `notifications`: notificación al jefe cuando hay permiso pendiente
- `files`/Drive: `permisos.drive.js` indica uso de Google Drive

## 7. Frontend asociado
- `/dashboard/talento-humano/permisos` → `PermisosPage`

## 8. Riesgos detectados
- `permisos.service.js` (161KB) — el archivo más grande del repositorio — extrema concentración de lógica
- `multer.any()` en justificantes — sin filtro de tipo de archivo ni límite de tamaño visible

## 9. Notas técnicas
- Módulo con flujo de estado complejo (parcial → final → cancelar)
- Integración con firma digital para cobertura legal (`legal-coverage`, `legal-verification`)

## Días compensatorios (feriados trabajados) — 2026-11-30
- Migración `374_permisos_dias_compensatorios.sql` (tabla `permisos_dias_compensatorios`, columna `permisos_vacaciones.compensatorio_id`, CHECK de `tipo_permiso` ampliado con `compensatorio`). Aplicada en Neon producción el 2026-11-30.
- Servicio `diasCompensatorios.service.js`; rutas `/permisos/compensatorios/*` (mios, registrar, pendientes y historial y verificar solo `talento_humano`/`gerencia`).
- Registro: el colaborador declara un feriado ya ocurrido (validado con `security.holidays.ec`). Se cruza con `user_attendance_records`: salida marcada y `total_hours` >= jornada estándar (`ATTENDANCE_STANDARD_WORK_HOURS`, 8) => se verifica solo (`verificacion_origen='asistencia'`); si no, queda `registrado` y lo verifica Talento Humano con el motivo del cruce a la vista.
- 1 feriado = 1 día, sin caducidad. Estado efectivo derivado de la solicitud ligada: disponible / reservado / usado (rechazar o cancelar libera el día).
- Canje: `tipo_permiso='compensatorio'`, 1 día, aprobación definitiva del jefe en un paso (`AUTO_FINAL_PERMISO_TYPES`).

## Día libre por cumpleaños — 2026-12-07
- Migrado desde Asistencia (antes `attendance/attendanceBirthdayBenefit.service.js` + pestaña Cumpleaños del expediente). Ahora `permisos/cumpleanos.service.js`, rutas `/permisos/cumpleanos/*`, UI en Permisos > pestaña **Cumpleaños** (`PermisosCumpleanos.jsx`, `?tab=cumpleanos`).
- Migración `379_permisos_dia_libre_cumpleanos.sql`: tabla `attendance_birthday_day_off_benefits` (nombre conservado por los datos existentes) + `solicitud_id`; CHECK de `tipo_permiso` ampliado con `cumpleanos`.
- Se habilita solo si la ficha (`collaborator_profiles.profile.personal.fecha_nacimiento`) tiene fecha; vigencia = del cumpleaños a la víspera del siguiente. El QR se crea al consultar.
- Flujo: el colaborador sube evidencia de coordinación (Drive) → elige un día laborable, desde hoy, dentro de la vigencia y sin cruce con otro permiso o vacación → se crea `permisos_vacaciones` aprobado (`tipo_permiso='cumpleanos'`, 1 día, sin descontar vacaciones) + evento de calendario + aviso general. Ya no se escriben marcaciones en `user_attendance_records`: Asistencia lo justifica como permiso aprobado.
- Cancelar (colaborador o TH) solo antes del día: anula el permiso y el evento. TH (`ADMIN_ROLES` del servicio, gerencia incluida): lista del equipo, tarjeta imprimible y QR nuevo.
- `/cumpleanos/canje/:token` solo valida la tarjeta (dueño o TH) y redirige a Permisos > Cumpleaños.
