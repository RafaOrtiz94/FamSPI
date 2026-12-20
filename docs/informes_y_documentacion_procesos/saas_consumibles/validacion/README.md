# Expediente de validación de FAM LabControl (WHO)

**Validación prospectiva basada en riesgo**, según:

- WHO TRS 1019 (2019) Anexo 3, Apéndice 5, *Validation of computerized systems*;
- WHO TRS 1033 (2021) Anexo 4, *Guideline on data integrity*.

Se construye fase por fase, junto con el desarrollo, para que al cerrar la Fase 6 el documento final ya esté armado: solo faltan las firmas y la conclusión.

## Estructura

| Archivo | Contenido | Cuándo se actualiza |
|---|---|---|
| [VAL-LC-00](VAL-LC-00_evaluacion_impacto.md) | Uso previsto, impacto GxP, categoría | Fase 0; si cambia el uso previsto |
| [VAL-LC-01](VAL-LC-01_plan_maestro_validacion.md) | Plan maestro: alcance, roles, etapas, criterios, ALCOA+ | Fase 0; cambios con control de cambios |
| VAL-LC-02 | URS, **generada** desde [registros/requisitos.yaml](registros/requisitos.yaml) | Cada vez que cambia un requisito |
| [VAL-LC-03](VAL-LC-03_analisis_riesgos.md) | FMEA de 18 riesgos con controles | Cada cierre de fase |
| [VAL-LC-04](VAL-LC-04_evaluacion_proveedores.md) | Google Cloud, Neon, push, correo, herramientas | Fase 0/1; al cambiar de proveedor |
| [VAL-LC-05](VAL-LC-05_DQ.md) | Cualificación de diseño | Fase 0 + al diseñar cada módulo |
| [VAL-LC-06](VAL-LC-06_IQ.md) | Protocolo IQ | Ejecución en la Fase 1 y en cada cambio de infraestructura |
| [VAL-LC-07](VAL-LC-07_OQ.md) | Protocolo OQ (la tabla se genera desde el YAML) | Cierre de las Fases 1 a 6 |
| [VAL-LC-08](VAL-LC-08_PQ.md) | Protocolo PQ con los pilotos | Desde el arranque del piloto |
| [VAL-LC-09](VAL-LC-09_informe_final.md) | Informe final y liberación | Cierre de la Fase 6 |
| [registros/](registros/) | Requisitos (fuente única), RTM generada, desviaciones, control de cambios | Continuo |
| [fases/](fases/) | Registro de cada fase ([plantilla](fases/_PLANTILLA_FASE.md)) | Cierre de cada fase |
| [evidencias/](evidencias/) | Evidencia por fase + `MANIFIESTO_SHA256.txt` | Cada ejecución |
| [scripts/](scripts/) | Pruebas reproducibles y generador del paquete | – |
| `entregables/` | `VAL-LC_Paquete_Validacion_v<versión>.docx` y `.pdf` | Cierre de cada fase |

## Cómo se actualiza al cerrar una fase

1. Ejecutar las pruebas de la fase y guardar la evidencia en `evidencias/faseN/` (captura de UI cuando hay pantalla).
2. Actualizar los estados y la evidencia en `registros/requisitos.yaml`, sin cambiar los resultados originales. Si algo falla, abrir `DEV-LC-NNN`.
3. Copiar `fases/_PLANTILLA_FASE.md` a `fases/FASE_N.md` y llenarlo.
4. Revisar VAL-LC-03 (riesgos) y agregar la sección DQ de los módulos nuevos en VAL-LC-05.
5. Generar el paquete:
   ```bash
   python scripts/generar_paquete.py --version 0.N
   ```
   Falla si falta una evidencia citada. Si el `.docx` está abierto en Word, hay que cerrarlo.
6. Abrir el `.docx` en Word y actualizar el índice (F9), o usar la exportación automática a PDF.

## Estado actual

Paquete **v0.5**, del 22/11/2026: cierre técnico condicionado de las Fases 0 y 1 y **primera OQ formal** (etiqueta `v0.2.0-oq`):

- 33 requisitos;
- 19 verificaciones formales en `pasa`, 6 preliminares y 21 pendientes (IQ, PQ y fases siguientes);
- 6 desviaciones (3 mayores) y 6 observaciones de UI;
- condiciones de cierre trazadas en `fases/FASE_0.md` y `fases/FASE_1.md`.

Ninguna firma todavía.
