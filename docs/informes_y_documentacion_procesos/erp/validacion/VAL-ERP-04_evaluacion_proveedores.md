# VAL-ERP-04 · Evaluación de proveedores

| Proveedor | Servicio | Uso en FAM ERP | Evidencia de calidad | Estado |
|---|---|---|---|---|
| Google Cloud | Cloud Run (API), Secret Manager, registros | Igual que el SPI | ISO 27001, SOC 2 (informes públicos de Google Cloud) | Aceptado por uso actual en el SPI; IQ pendiente |
| Neon | PostgreSQL gestionado (ramas para staging y restauración) | Base del ERP, en un proyecto o base separada del SPI | SOC 2 Tipo 2 (publicado por Neon) | Aceptado por uso actual en el SPI; IQ pendiente |
| Firebase Hosting | Web estática | Igual que el SPI | Infraestructura de Google | Aceptado |
| Herramientas de desarrollo | Node 24, PostgreSQL 17, Vitest, TypeScript | Construcción y pruebas | Versiones registradas en la evidencia | Registrado |

Los informes de cada proveedor se archivan al ejecutar la IQ. Esta tabla no sustituye esa revisión.
