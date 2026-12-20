# VAL-ERP-06 · Protocolo de cualificación de instalación (IQ)

| Campo | Valor |
|---|---|
| Estado | **Pendiente.** El prototipo solo corre en el ambiente local; no hay staging ni producción |
| Entorno objetivo | Staging: rama de Neon, Cloud Run y Firebase Hosting |

## Verificaciones previstas

| ID | Verificación | Criterio |
|---|---|---|
| IQ-ERP-001 | Versiones de Node, PostgreSQL y dependencias | Coinciden con `package-lock.json` y con la etiqueta |
| IQ-ERP-002 | Migraciones aplicadas | `erp_meta.migrations` = archivos `ERP-NNN` con el mismo SHA-256 |
| IQ-ERP-003 | Disparadores de control activos (R-03) | Los 8 disparadores de control y de auditoría, más los de vaciado, habilitados |
| IQ-ERP-004 | Rol de la aplicación sin privilegios de dueño | `erp_app` sin UPDATE ni DELETE sobre `audit.logs` y sin propiedad de tablas |
| IQ-ERP-SEC-005 | Secretos desde Secret Manager | Ninguna variable sensible en el repositorio ni en la imagen |
| IQ-ERP-OPS-001 | Respaldo y restauración | Restauración probada en una rama de Neon |
| IQ-ERP-006 | Cabeceras de seguridad y HTTPS | HSTS, CSP, `X-Frame-Options` y `nosniff` presentes |
