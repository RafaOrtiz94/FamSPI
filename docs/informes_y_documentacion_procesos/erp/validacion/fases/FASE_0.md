# Registro de fase 0 · Descubrimiento y diseño contable

| Campo | Valor |
|---|---|
| Fechas | Inicio 22/11/2026 (prototipo previo a la aprobación) |
| Versión | Repositorio `fam-erp` creado; sin commit |
| Estado | **Parte técnica avanzada; parte contable pendiente.** La parte contable la define y firma el FBOH, y no se puede producir desde TI |

## 1. Entregables (plan §6, Fase 0)

| # | Entregable | Estado | Dónde |
|---|---|---|---|
| 1 | Plan de cuentas jerárquico firmado por el FBOH | ❌ Pendiente. Existe un **borrador de 60 cuentas** solo para el prototipo | `fam-erp/apps/api/scripts/seed-demo.ts` |
| 2 | Políticas contables (costeo D4, depreciación, provisiones, redondeo, materialidad) | ❌ Pendiente (FBOH) | – |
| 3 | Reglas de asiento por tipo de documento, firmadas | ❌ Pendiente (FBOH) | – |
| 4 | Diarios, numeración y matriz de permisos con segregación (C16) | ⚠️ Propuesta técnica implementada (6 diarios, numeración por diario y año, 4 roles); falta la validación del FBOH | VAL-ERP-05 §DQ-02 |
| 5 | Inventario de reportes de Oracle y habilitación del acceso desde AuditERP | ❌ Pendiente: confirmar la fuente, crear el usuario de solo lectura y rotar `SYSTEM` | Plan §5.3 |
| 6 | ADR-001 (datos y controles), ADR-002 (repositorio y despliegue aparte del SPI), ADR-003 (interfaz con Oracle) | ✅ ADR-001 y ADR-002 · ⚠️ ADR-003 como borrador | `fam-erp/docs/` |
| 7 | Terceros únicos (depuración por RUC o cédula) | ❌ Pendiente | AuditERP |
| 8 | Plantillas de acta y de validación | ✅ Expediente VAL-ERP creado | Esta carpeta |
| 9 | Backlog de las fases 1 y 2 con criterios de aceptación | ✅ Requisitos URS-ERP con criterios | `registros/requisitos.yaml` |

## 2. Validación

| Etapa | ID | Resultado | Evidencia |
|---|---|---|---|
| DQ | DQ-01 a DQ-04 | Revisado por TI | VAL-ERP-05 |
| DQ | DQ-ERP-COA-002 (plan de cuentas firmado) | Pendiente | – |

## 3. Cambios

CC-ERP-001 (repositorio aparte del SPI) y CC-ERP-002 (prototipo previo a la firma).

## 4. Riesgos

R-09 (plan de cuentas), R-10 (convivencia con Oracle) y R-15 (acceso a Oracle) siguen **abiertos** hasta completar esta fase.

## 5. Pendientes

1. Firma de la propuesta (D1 a D10) y elección del ritmo (D10).
2. Sesiones con el FBOH: plan de cuentas, políticas y reglas de asiento.
3. Habilitación del acceso a Oracle desde AuditERP.

## 6. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
| General Manager | | | |
