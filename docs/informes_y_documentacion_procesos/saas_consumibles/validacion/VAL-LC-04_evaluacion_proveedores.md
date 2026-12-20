# VAL-LC-04 · Evaluación de proveedores y servicios

| Campo | Valor |
|---|---|
| Estado | Borrador 0.1 · 21/11/2026 |
| Método | Evaluación documental basada en riesgo (WHO TRS 1019 Anexo 3, Apéndice 5: el usuario es responsable de evaluar a sus proveedores) |

| Proveedor / servicio | Uso en LabControl | Impacto | Evidencia a revisar | Resultado |
|---|---|---|---|---|
| Google Cloud (Cloud Run, Secret Manager, Artifact Registry, Cloud Scheduler) | Ejecución, secretos, imágenes, jobs | Alto | Certificaciones ISO 27001/27017/27018, SOC 2 publicadas por el proveedor; acuerdo de procesamiento de datos; región elegida. Ya se usa para el SPI | Pendiente de documentar la revisión (Fase 1) |
| Neon (PostgreSQL serverless) | Base de datos, respaldos, PITR | Alto | SOC 2 Tipo 2 e informe de seguridad publicados por el proveedor; DPA; región; retención de PITR del plan contratado. Ya se usa para el SPI | Pendiente (Fase 1) |
| Servicios de push (Apple, Google FCM, Mozilla) | Entrega de notificaciones | Medio | Sin contrato directo; Web Push estándar. Control compensatorio: correo de respaldo y monitoreo de entrega (R-13) | Aceptado con control compensatorio |
| Proveedor de correo transaccional (a elegir) | Alertas por correo e invitaciones | Medio | DPA, SPF/DKIM/DMARC, región | Pendiente de selección (Fase 0/1) |
| Anthropic (Claude Code) | **Herramienta de desarrollo,** no forma parte del sistema en producción | Indirecto | Toda salida se revisa por una persona; las pruebas son deterministas; no se envían datos de clientes ni de producción a la herramienta | Aceptado: herramienta sin datos GxP; controles en VAL-LC-01 §3 y R-18 |
| Bibliotecas de código abierto (React, Express, pg, web-push, Workbox, ZXing) | Componentes del software | Medio | Licencias compatibles; versiones fijadas con lockfile; auditoría de vulnerabilidades (`npm audit`) en CI | Se verifica en IQ (lista de componentes y versiones) |

## Criterio

Un proveedor de impacto alto debe tener su revisión documentada antes de la IQ de producción. La revisión se adjunta en `evidencias/fase1/` (documentos públicos del proveedor, fecha de consulta y versión).

## Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Autor (EITOH) | | | |
| Calidad | | | |
