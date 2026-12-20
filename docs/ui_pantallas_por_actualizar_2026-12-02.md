# Pantallas y vistas por actualizar (barrido del 2026-12-02)

Método: análisis estático de las 109 pantallas con ruta en `AppRoutes.jsx`, incluyendo sus componentes (3 niveles).
**No se abrieron en el navegador**: las cifras indican dónde mirar, no prueban que algo se vea mal.
64 pantallas no usan el kit de diseño (`PageKit` / kit de Servicio).

## Prioridad 1 — afectan a casi todos ✅ HECHA (2026-12-02, medida a 375 px: 0 desborde, 0 texto < 12 px, 0 botones pequeños)

| Pieza / pantalla | Archivo | Señales |
|---|---|---|
| Widget de permisos y vacaciones (sale en casi todos los inicios) | `modules/shared/solicitudes/components/PermisosStatusWidget.jsx` | 23 textos de 10 px o menos |
| Viáticos (workspace) | `modules/finanzas/pages/ViaticosWorkspace.jsx` y componentes | sin kit, 56 textos diminutos, 6 `confirm/prompt` |
| Permisos y vacaciones | `modules/shared/solicitudes/pages/PermisosPage.jsx` | usa kit, 49 textos diminutos |
| Mi perfil | `modules/profile/MyProfilePage.jsx` | sin kit |
| Marcar asistencia (móvil) | `modules/shared/pages/AttendanceAction.jsx` | sin kit, 93 clases `dark:` |
| Inicios de usuario externo y pasante | `modules/ext-users/pages/ExtUserDashboard.jsx`, `modules/pasantes/pages/PasanteDashboard.jsx` | sin kit, tema oscuro, margen doble |

## Prioridad 2 — módulos completos con estilo antiguo

| Área | Pantallas | Notas |
|---|---|---|
| Calidad | 18 de 19 (`CA0101`–`CA0117`, documentos RR. HH.) | solo el inicio está rehecho; CA0101–CA0104 tienen botones oscuros |
| Business Case secundarias | plantilla, resumen de calidad, observabilidad, histórico de inversiones | sin kit |
| Comercial | FamSheets (lista, tablero, expediente), techos de entrega | el expediente tiene 24 textos diminutos |
| CRM Fam | oportunidades | sin kit |
| Firma digital | bandeja, firmar, detalle de flujo, dos páginas de verificación | sin kit |
| Entregas a colaboradores | `CollabDeliveriesFinancieroPage` y hermanas | 105 textos diminutos |
| Operativas | equipos, inventario de producto, catálogo de determinaciones, capacitaciones, mapa de equipo | sin kit |
| Kick Off y buzón de sugerencias | presentación, sala, tablero, página pública | sin kit |

## Prioridad 3 — ya usan el kit, con deuda

| Pantalla | Deuda |
|---|---|
| Business Case (workspace) | 10 fondos oscuros, 4 `confirm/prompt`, 24 textos diminutos |
| Expediente de compras | 32 textos diminutos, 3 `confirm/prompt`, clases `dark:` |
| Servicio (inicio, agenda, solicitudes, correctivos, casos externos, capacitaciones, equipos, aplicaciones) | margen doble por `core/ui/layouts/DashboardLayout`; algunos `confirm` |
| Talento: centro del colaborador y reportes de asistencia | 47 y 23 textos diminutos |
| Planificación mensual | 21 textos diminutos |
| Gerencia: contratos y control | margen doble |

## Deuda transversal (todo `modules/`)

- `window.confirm/prompt`: quedan 21 usos en 17 archivos (reemplazo directo: `useConfirmDialog` de `core/ui/components/ReasonModal.jsx`).
- Fondos oscuros: 59 en 39 archivos (incluye algunos legítimos sobre fotos o video).
- Texto de 10 px o menos: 514 usos en 107 archivos.

## Posibles pantallas huérfanas (confirmar antes de borrar)

`/requests` (`RequestsPage.jsx`), `/mantenimientos` (`MantenimientosPage.jsx`) y `/documents` (`DocumentsPage.jsx`):
no encontré enlaces directos en el frontend. Pueden llegar por notificaciones o enlaces guardados.

## Se pueden dejar como están
Inicio de Talento Humano (modelo del estándar) y formulario público de postulantes.

## Hallazgos de la prioridad 1
- `bg-primary` del tema Tailwind es `#1E293B` (casi negro): pintaba botones oscuros en Mi perfil y 3 pantallas más. Corregido en las 4.
- Viáticos dependía de 1.190 clases `fam-*` que cambian con el tema oscuro: traducidas a la paleta clara.
- Marcar asistencia tenía la cabecera de salida operacional en `#1E293B`.

## Calidad (2026-12-02)
- Rediseñadas (eran reales): CA-01-01 Temperatura, CA-01-02 Limpieza, CA-01-05 Documentos, Documentos RR. HH., inicio de Calidad.
- **Construida:** CA-01-04 Control de plagas (visitas, estaciones, productos químicos) con `QualityModuleWorkspace`.
- **Maquetas por construir (una a una):** CA-01-03 y CA-01-06 a CA-01-17.
- Fallas resueltas: ruta `/calidad/pest-control` sin montar (404), SQL con `deleted_at` ambiguo (500), cambios de estado escritos en la tabla equivocada, validaciones que no coincidían con la base, modal común tapado por la barra inferior en móvil (`Modal.jsx` z-index), componentes muertos `ComplianceDashboard` y `TemperatureHeatMap`.
- Abiertas: el botón flotante "⋮" del layout tapa parte de los formularios en móvil; migración 377 pendiente en producción (verificar antes que la 132 esté aplicada en Neon).
