# VAL-LC-08 · Protocolo de cualificación de desempeño (PQ)

| Campo | Valor |
|---|---|
| Estado | Protocolo en construcción · se ejecuta con los clientes piloto desde el arranque del piloto (cierre de la Fase 2) hasta la Fase 6 |
| Participantes | Usuarios clave capacitados de los 2 pilotos, Sales Manager y EITOH |
| Requisito previo | OQ de los módulos involucrados en `pasa`; usuarios capacitados (registro de capacitación adjunto) |

## Pruebas y estado (generado desde requisitos.yaml)

<!-- TABLA:PQ -->
| Prueba | Requisito | Criterio de aceptación | Estado | Evidencia |
|---|---|---|---|---|
| PQ-LC-CFG-001 | URS-LC-CFG-001 | Un cliente piloto queda configurado con el asistente de 6 pasos en menos de 30 minutos. | Pendiente | – |
| PQ-LC-INV-001 | URS-LC-INV-004 | Consulta de conciliación sin diferencias sobre los datos del piloto durante un mes. | Pendiente | – |
| PQ-LC-LIS-001 | URS-LC-LIS-001 | 30 días de datos del LIS de un piloto cargados sin errores. | Pendiente | – |
| PQ-LC-PRED-001 | URS-LC-PRED-002 | Informe mensual generado con M1; cambio de método sin aprobación bloqueado. | Pendiente | – |
| PQ-LC-ORD-001 | URS-LC-ORD-002 | Ciclo pedido → despacho → recepción completo desde LabControl en un piloto. | Pendiente | – |
| PQ-LC-UI-001 | URS-LC-UI-001 | ≥ 4 de 5 tareas sin ayuda en la prueba de bocetos (Fase 0) y en la PQ. | Pendiente | – |
| PQ-LC-CONT-001 | URS-LC-CONT-001 | Restauración mensual exitosa documentada en una rama de Neon. | Pendiente | – |
| PQ-LC-CRE-001 (activación en producción con el ERP productivo) | URS-LC-ORD-003 | ERP bloqueado → 409 CREDIT_BLOCKED, pedido en borrador; excepción vigente → se envía; ERP caído → se envía con credit_status erp_unreachable; SPI con bandera → 409 CREDIT_BLOCKED y ROLLBACK. | Pendiente | – |
<!-- /TABLA:PQ -->

## Escenarios del proceso real

| Escenario | Duración | Aceptación |
|---|---|---|
| Recepción de todos los despachos del mes por escaneo | 1 mes | 100 % de los despachos recibidos; recepción en ≤ 3 toques |
| Conciliación de inventario | 1 mes | 0 diferencias (URS-LC-INV-004) |
| Ciclo pedido sugerido → SPI → despacho → recepción | 1 ciclo por piloto | Completo sin intervención de TI |
| Alertas reales | 1 mes | Cada alerta crítica entregada; tasa de push ≥ 95 % |
| Precisión | 3 y 6 meses de datos | Metas de la Propuesta §6.3, medidas con M1 |
| Restauración de respaldo | Mensual | Restauración completa en una rama de Neon |
