# VAL-ERP-01 · Plan maestro de validación

| Campo | Valor |
|---|---|
| Versión | 0.1 · 22/11/2026 |
| Alcance | Repositorio `fam-erp` (API, web y migraciones `ERP-NNN`) y su infraestructura (Cloud Run, Neon y Firebase Hosting) |
| Estado | Borrador por aprobar |

## 1. Roles

| Rol | Responsabilidad en la validación |
|---|---|
| Enterprise IT Operations Head (EITOH) | Autor del expediente; diseño; ejecución de IQ y OQ; desviaciones |
| Finance Business Operations Head (FBOH) | Dueño del proceso contable: aprueba la URS contable, el plan de cuentas, las reglas de asiento y el cierre en paralelo (PQ) |
| Calidad y regulatorio | Revisa el expediente; aprueba la parte GxP (fases 4 y 5) |
| General Manager | Aprueba el plan y la liberación |
| Auditor externo | Consultado en el diseño contable y en la PQ |

## 2. Etapas

| Etapa | Qué se verifica | Documento | Cuándo |
|---|---|---|---|
| URS | Requisitos con criterio de aceptación | VAL-ERP-02 (generado desde `registros/requisitos.yaml`) | Fase 0 y cada cambio |
| Riesgos | FMEA con controles | VAL-ERP-03 | Cierre de cada fase |
| DQ | Diseño frente a requisitos | VAL-ERP-05 | Al diseñar cada módulo |
| IQ | Infraestructura instalada como se diseñó | VAL-ERP-06 | Primer despliegue en staging y cada cambio de infraestructura |
| OQ | Funciones y controles contra la URS, sobre una versión etiquetada | VAL-ERP-07 | Cierre de cada fase |
| PQ | Cierre en paralelo con Oracle con datos reales | VAL-ERP-08 | Fases 1 y 2 y la puerta de estabilización |
| Informe | Conclusión y liberación | VAL-ERP-09 | Por fase y al final |

## 3. Reglas

1. **No se fabrica evidencia.** El generador del paquete falla si falta un archivo citado. Cada evidencia lleva SHA-256 en `evidencias/MANIFIESTO_SHA256.txt`.
2. **El resultado real se registra tal cual.** Si no coincide con el esperado, se abre una desviación `DEV-ERP-NNN`; nunca se ajusta el esperado.
3. **Evidencia de UI por defecto:** captura de pantalla cuando la función tiene pantalla, y la terminal o la base solo si no la tiene.
4. **Ejecución formal** solo sobre una versión con commit y etiqueta. Antes de eso, el estado es `preliminar_pasa`.
5. **Entornos:**
   - pruebas automáticas en un PostgreSQL temporal;
   - recorridos en el ambiente local con las cuentas `prueba.<rol>`;
   - IQ y OQ formales en staging (rama de Neon);
   - **nunca en producción sin confirmación**.
6. **Cambios:** se registran en `registros/control_cambios.md` (CC-ERP-NNN) con su impacto en requisitos y revalidación.

## 4. Integridad de datos (ALCOA+)

| Principio | Cómo lo cumple el diseño |
|---|---|
| Atribuible | Usuario propio, doble factor en roles críticos; `app.user_id` en cada transacción; auditoría automática |
| Legible | Libros en pantalla, CSV e impresión |
| Contemporáneo | Fecha de registro puesta por el servidor (`now()`), no editable |
| Original | Asientos contabilizados inmutables; corrección por reversa enlazada |
| Exacto | Partida doble, numeración y períodos controlados por la base; importes `NUMERIC(18,2)` sin coma flotante |
| Completo, consistente, duradero, disponible | Auditoría que no se puede borrar; respaldo diario y prueba de restauración (IQ) |

## 5. Criterio de liberación de una fase

- Todos los requisitos críticos de la fase en `pasa` con ejecución formal.
- 0 desviaciones mayores abiertas.
- PQ firmada por el FBOH cuando la fase la exige.
- Registro de fase firmado.
