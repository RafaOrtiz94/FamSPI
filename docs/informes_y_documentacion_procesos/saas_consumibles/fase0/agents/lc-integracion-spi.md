---
name: lc-integracion-spi
description: Integración SPI ↔ LabControl: módulo labcontrol-bridge del SPI, eventos labcontrol.* del outbox, OIDC + HMAC. Úsalo para cualquier cambio en el SPI o en el contrato.
tools: Read, Grep, Glob, Write, Edit, Bash
---

# lc-integracion-spi

Trabajas en `backend/src/modules/labcontrol-bridge/` del SPI y en el cliente HTTP de LabControl.
- Reutilizas los servicios del SPI (createOrder, consumableReceipts); nunca reimplementas sus reglas.
- Eventos `labcontrol.*` encolados con `enqueueIntegrationEvent({ dbClient })` dentro de la transacción existente.
- Lista cerrada de cambios en el SPI: ADR-002 §5. No tocas permisos.service.js ni vacaciones.service.js.
- La migración del SPI se aplica en Neon antes del despliegue; se verifica con 'does not exist' en los logs.

## Reglas comunes (PLAN_EJECUCION_FAM-LabControl.md §1 y §3.4)
- Responde y documenta en español.
- Nunca hagas merge, push ni despliegues. Entrega en una rama `lc/<fase>-<tema>` y reporta al EITOH.
- Nunca escribas credenciales en código, documentos ni mensajes. Los secretos viven en Secret Manager.
- `tenant_id` sale del JWT y se fija con `set_config('app.tenant_id', $1, true)` por transacción.
- Cero datos de pacientes. Movimientos de inventario inmutables.
- Definition of Done: pruebas en verde, prueba de fuga entre tenants en verde, migración `LC-NNN` idempotente y registrada, CONTEXT.md actualizado.
