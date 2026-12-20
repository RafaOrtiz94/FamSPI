# Expediente de validación de FAM ERP

**Validación prospectiva basada en riesgo**, según:

- GAMP 5, categoría 5;
- WHO TRS 1019 (2019) Anexo 3, Apéndice 5;
- WHO TRS 1033 (2021) Anexo 4, integridad de datos.

Se construye fase por fase junto con el desarrollo. FAM ERP es una aplicación **aparte del SPI** (repositorio `fam-erp`, CC-ERP-001) y hoy es un **prototipo previo a la aprobación** (CC-ERP-002).

## Estructura

| Archivo | Contenido |
|---|---|
| [VAL-ERP-00](VAL-ERP-00_evaluacion_impacto.md) | Uso previsto, impacto, categoría |
| [VAL-ERP-01](VAL-ERP-01_plan_maestro_validacion.md) | Plan maestro, roles, etapas, ALCOA+ |
| VAL-ERP-02 | URS **generada** desde [registros/requisitos.yaml](registros/requisitos.yaml) |
| [VAL-ERP-03](VAL-ERP-03_analisis_riesgos.md) | FMEA |
| [VAL-ERP-04](VAL-ERP-04_evaluacion_proveedores.md) | Proveedores |
| [VAL-ERP-05](VAL-ERP-05_DQ.md) | Cualificación de diseño |
| [VAL-ERP-06](VAL-ERP-06_IQ.md) / [07](VAL-ERP-07_OQ.md) / [08](VAL-ERP-08_PQ.md) | Protocolos IQ, OQ y PQ |
| [VAL-ERP-09](VAL-ERP-09_informe_final.md) | Informe y liberación |
| [registros/](registros/) | Requisitos, RTM generada, desviaciones, control de cambios |
| [fases/](fases/) | Registro de cada fase |
| [evidencias/](evidencias/) | Evidencia por fase + `MANIFIESTO_SHA256.txt` |
| `entregables/` | `VAL-ERP_Paquete_Validacion_v<versión>.docx` y `.pdf` |

## Cómo se regenera

```bash
python scripts/generar_paquete.py --version 0.1 --estado "PROTOTIPO · EJECUCIÓN PRELIMINAR"
```

Falla si falta una evidencia citada. Después hay que actualizar el índice en Word (F9) o exportar a PDF.
