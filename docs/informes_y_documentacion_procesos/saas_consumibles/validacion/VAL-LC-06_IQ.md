# VAL-LC-06 · Protocolo de cualificación de instalación (IQ)

| Campo | Valor |
|---|---|
| Estado | Protocolo borrador · **No ejecutado.** La Fase 1 se construyó y probó en el entorno local; la IQ de staging y producción se ejecuta al crear la infraestructura (requiere la propuesta firmada) |
| Requisito previo | Propuesta firmada; checklist de infraestructura ejecutado; proveedores de impacto alto evaluados (VAL-LC-04) |

| ID | Verificación | Método | Criterio de aceptación | Requisito | Resultado | Evidencia |
|---|---|---|---|---|---|---|
| IQ-LC-ENV-001 | Proyecto GCP, región y APIs habilitadas | `gcloud services list` | Coincide con el checklist | INF-001 | Pendiente | |
| IQ-LC-ENV-002 | Cloud Run usa la cuenta de servicio `labcontrol-api` | `gcloud run services describe` | No usa la cuenta por defecto | INF-001 | Pendiente | |
| IQ-LC-ENV-003 | Secretos solo en Secret Manager; ninguno en el repositorio | Listado de secretos + escaneo de secretos del repositorio | 0 hallazgos | INF-001 | Pendiente | |
| IQ-LC-DB-001 | La app se conecta con un rol sin privilegios | `SELECT current_user, rolsuper, rolbypassrls` | `lc_app_login`, false, false | INF-001, SEC-001 | Pendiente | |
| IQ-LC-DB-002 | Migraciones LC-NNN aplicadas y registradas con checksum | `SELECT * FROM lc_meta.migrations` vs. el repositorio | Todas presentes, checksums iguales | DI-004 | Pendiente | |
| IQ-LC-DB-003 | PITR activo de ≥ 7 días y respaldo diario | Consola o API de Neon | Configuración vigente | CONT-001 | Pendiente | |
| IQ-LC-APP-001 | Versión desplegada = commit liberado | `/health` devuelve commit y versión | Coincide con la etiqueta git | – | Pendiente | |
| IQ-LC-APP-002 | Lista de componentes y versiones (SBOM) | Lockfiles + `npm audit` | Sin vulnerabilidades altas sin justificar | VAL-LC-04 | Pendiente | |
| IQ-LC-APP-003 | PWA: manifest, service worker e iconos servidos | Lighthouse (PWA) | Instalable | PWA-001 | Pendiente | |
| IQ-LC-APP-004 | Claves VAPID configuradas y distintas de las del SPI | Comparación de huellas (sin revelar valores) | Distintas | PUSH-001 | Pendiente | |
| IQ-LC-SPI-001 | Migraciones 360 y 361 del SPI aplicadas en Neon antes del despliegue | Consulta de columnas y llave foránea | Presentes | INT-001 | Pendiente: hoy no aplicadas (correcto, no se ha desplegado) | `evidencias/fase2/IQ-LC-SPI-003_004_neon_produccion_solo_lectura_20261122T000040.log` |
| IQ-LC-SPI-002 | Secretos HMAC del SPI y de LabControl coinciden | Huella SHA-256 de ambos (sin revelar valores) | Iguales | SEC-004 | Pendiente | |
| IQ-LC-SPI-003 | SQL del bridge contra el esquema real: las lecturas responden sin error | (a) Columnas y tablas en Neon (solo lectura). (b) Llamadas firmadas con un cliente habilitado | (a) Las 8 columnas existen · (b) 200 en las rutas | INT-001, CFG-002 | **(a) PASS** con hallazgo DEV-LC-006 (tabla de clientes equivocada, corregida) · (b) Pendiente de despliegue | `evidencias/fase2/IQ-LC-SPI-003_004_neon_produccion_solo_lectura_20261122T000040.log` |
| IQ-LC-SPI-004 | Migración 353 (versiones de producto) aplicada en Neon antes que la 360 | `to_regclass('catalog_consumable_family')` | Vista presente | INT-001 | **PASS** (22/11/2026) | `evidencias/fase2/IQ-LC-SPI-003_004_neon_produccion_solo_lectura_20261122T000040.log` |
| IQ-LC-MON-001 | Alertas de presupuesto y de errores 5xx creadas | Consola | Presentes | – | Pendiente | |

## Firmas de ejecución

| Entorno | Ejecutado por | Fecha | Revisado por | Fecha |
|---|---|---|---|---|
| Staging | | | | |
| Producción | | | | |
