# CONTEXT.md — dashboard

## 1. Descripción
Módulo de dashboard comercial. Expone métricas y resúmenes para el panel de control del área comercial.

## 2. Endpoints

- **GET /api/v1/dashboard/comercial/summary** — `getCommercialSummary` — verifyToken, requireRole(COMMERCIAL_DASHBOARD_ROLES)
  - Roles: `comercial`, `jefe_comercial`, `backoffice_comercial`, `acp_comercial`, `analista_comercial`, `gerencia`

## 3. Flujo principal

1. Usuario comercial accede al dashboard
2. Frontend llama a `GET /dashboard/comercial/summary`
3. Service agrega métricas comerciales y retorna resumen

## 4. Validaciones
- asyncHandler wrapping para manejo de errores async

## 5. Base de datos
- No verificado en DB

## 6. Relaciones
- `requests`: probablemente agrega datos de solicitudes
- `clients`: probablemente agrega datos de clientes
- `business-case`: métricas de business cases

## 7. Frontend asociado
- `/dashboard/comercial` → `DashboardComercial`

## 8. Riesgos detectados
- Módulo muy pequeño (1 endpoint) — puede crecer significativamente

## 9. Notas técnicas
- `dashboard.service.js` (12KB) contiene la lógica de agregación

## Inicio de Gerencia General (2026-11-28)

`GET /api/v1/dashboard/gerencia/home` (grupo `gerencia` + admin) → `gerenciaHome.service.js`. Cada fuente va protegida (`safe`): si falla llega con `error: true` y el resto se muestra.
- `actions` ("Te toca", lo que solo gerencia decide): contratos privados `pending_contract_approval` sin decisión; proformas subidas sin firmar (privadas por `extra`, públicas `waiting_signed_proforma`); requisiciones de personal `pendiente`; permisos/vacaciones pendientes del usuario (`permisosService.listarPendientes`); apelaciones de factibilidad (`modern_bc_metadata.feasibility_appeal.status = 'pending'`).
- `purchases`: en curso, nuevas y entregadas del mes, sin movimiento > 7 días (públicas excluyen `request_type = 'business_case'`).
- `business_cases`: en curso, esperando factibilidad (`bc_stage = 'esperando_calculos'`), SLA en riesgo.
- `commercial`: cumplimiento del equipo (misma fuente que el inicio del jefe comercial).
Pantalla: `spi_front/src/modules/gerencia/Dashboard.jsx` (skill diseno-ui-spi, esqueleto A). Desvinculación no tiene paso de gerencia, por eso no está en "Te toca".
- `?items=N` (máx. 50) devuelve más ítems por acción; lo usa la página de contratos de gerencia. El límite viaja por parámetro (no global) para no mezclar pedidos concurrentes.

## Contratos y compras de gerencia (2026-11-28)

`spi_front/src/modules/gerencia/PurchasesAlbumPage.jsx` (rutas `/dashboard/gerencia/aprobaciones-contratos` y `/compras-album`): contratos por aprobar con Aprobar/Rechazar (`POST /private-purchases/:id/contract/gerencia-decision`, motivo obligatorio al rechazar), proformas por firmar (de este endpoint con `items=50`) y álbum de compras que abre el expediente. Antes la página subía el contrato a `submit-contract` (borrador del backoffice), que en el flujo actual siempre falla, y no permitía aprobar. Se borraron `gerencia/components/*` (sin importadores).

## Control gerencial (2026-11-29)

`gerenciaControl.service.js` + `gerenciaTeam.service.js`, rutas `GET /dashboard/gerencia/control/{ti-assets|assignments|business-case-times|consumable-times|crm|team|team/:userId}` (grupo gerencia + admin, solo lectura). Pantalla `spi_front/src/modules/gerencia/GerenciaControlPage.jsx` (`/dashboard/gerencia/control?tab=ti|asignaciones|bc|consumibles|crm|equipo`).
- **crm** (`getCrm(user)`): reutiliza `crmInsights.getExecutiveBoard` (vendido, pipeline por fase, vendedores, pérdidas) y suma leads (estado, origen, sin atender >14 d), actividades (vencidas, sin seguimiento, por responsable), cuentas/contactos, planes de cuenta activos con avance y Blue Sheets (estado, alertas críticas, por revisar). Cada parte va en `safePart`: si falta una migración (318 planes, 354 `account_id` del Blue Sheet) esa parte llega con `error: true` y el resto sigue.
- Activos TI: custodia (bodega/colaborador/cliente), persona y área, número corporativo asignado (`ti_corporate_numbers`), accesorios activos, y QR generado en el navegador hacia la ficha pública `/activos-ti/:code` (mismo destino que la etiqueta).
- Asignaciones: `collab_deliveries` vigentes (`status = 'entregado'`) por persona + los equipos TI de cada colaborador.
- Tiempos BC: días desde `bc_created_at` hasta `first_completed_at` de cada sección (`business_case_section_ownership`), creación → decisión de factibilidad (`modern_bc_metadata.feasibility.decision.decided_at`), casos abiertos sin decisión.
- Tiempos consumibles por pedido: creado → enviado → aprobado → egreso → despacho (envío o, en pedidos anteriores al egreso, primera línea despachada) → recepción confirmada; diferencias negativas por fechas sin hora se recortan a 0; pedidos detenidos con su paso y antigüedad.


### Control gerencial › Equipo (2026-12-08)
- `GET /dashboard/gerencia/control/team?period=YYYY-MM|YYYY|all&department=<nombre>` (`month=` sigue aceptado; sin período = mes actual de Ecuador; otro formato → 400): una fila por colaborador (activos o con marcaciones en el período, sin cuentas `prueba.*`): asistencia, visitas a prospectos/clientes (`status=visited`), cumplimiento del cronograma (misma regla de `schedules/scheduleCoverage.sql.js`; en año/todo se toma el último cronograma de cada mes), actividades CRM, Business Case (creados + factibilidades decididas) y `actions[]` de otras áreas. Devuelve también `years` (desde la primera marcación) y `unavailable_sources`.
- `GET /dashboard/gerencia/control/team/:userId?period=`: en mes, detalle día a día (marcaciones, visitas); en año/todo, `by_month` (resumen por mes, la UI abre el mes al pulsarlo). Siempre: CRM, factibilidades, BC creados y acciones de otras áreas (máx. 300 c/u).
- Fase 2 (`ACTION_SOURCES` en `gerenciaTeam.service.js`, cada fuente devuelve `user_id, at, title`): Servicio (documentos del workflow, actividades técnicas realizadas), Logística (despachos de consumibles por lote, actas de entrega de equipos — por coincidencia de nombre), Operaciones (pedidos aprobados, disponibilidades cerradas, canjes revisados), Calidad (registros), TH (etapas de postulantes, entregas a colaboradores, requerimientos de personal y viáticos aprobados por TH), Finanzas (personal y viáticos), TI (tickets resueltos, actas de activos), Jefaturas (permisos aprobados/rechazados, personal, viáticos y cronogramas revisados). Una fuente cuya tabla no existe se omite y se lista en `unavailable_sources` (no rompe la respuesta).
- Reglas: horas = entrada→salida menos almuerzo (`total_hours` casi nunca se llena); sin horas extra (tienen regla propia en el informe de TH); las actividades CRM `visita` con `visit_log_id` no se cuentan (ya son visitas a clientes); factibilidades desde `modern_bc_metadata.feasibility.decision` (`decided_by_id`/`decided_by_email`). Si el esquema `crm` no existe, `crm_available=false`.
