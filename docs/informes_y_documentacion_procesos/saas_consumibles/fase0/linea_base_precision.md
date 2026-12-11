# Línea base de precisión (Fase 0)

## Línea base general (ya medida)

Medición en producción del 10 al 18 de noviembre de 2026, con 21 business cases y 669 productos entregados (Propuesta FAM-LabControl v1.1, sección 2.3):

| Indicador | Valor |
|---|---|
| Cobertura (productos con predicción) | ≈ 99 % |
| Productos dentro de ±10 % | 38 a 44 % |
| Error total ponderado (WAPE) | 74 a 88 % |
| Sesgo | −11 % |

Es la línea base contra la que se miden las metas de 3, 6 y 12 meses.

## Método fijo (versión `M1`)

Se registra en `lc_meta.metric_method` desde la Fase 5 y no cambia sin aprobación del GM y del SM.

1. **Unidad:** presentación del producto (kit o caja), por cliente, proceso y producto (`root_id`), en el horizonte del proceso.
2. **Real:**
   - **Hoy:** lo despachado en el SPI (`consumable_dispatch_lines.sent_units`).
   - **Con LabControl:** el consumo conciliado (existencia inicial + recepciones − existencia final − bajas con motivo).
3. **Predicho:** el valor de `determinationPredictions.getPredictions` en la fecha de corte, guardado antes de conocer lo real.
4. **Indicadores:**
   - % de productos con |predicho − real| ≤ 10 % del real (excluye real = 0, que se cuenta aparte);
   - WAPE = Σ|predicho − real| / Σ real;
   - sesgo = Σ(predicho − real) / Σ real;
   - RMSSE para series intermitentes (Hyndman y Koehler, 2006).
5. **Segmentación:** por cliente, por familia (reactivo, calibrador, control, material) y por tipo de compra.
6. **Publicación:** el día 5 de cada mes, con los datos hasta el último día del mes anterior.

## Línea base por piloto (pendiente)

Cuando se elijan los pilotos ([acta](acta_seleccion_pilotos.md)), se aplica el método M1 a sus business cases y se llena:

| Piloto | Productos | Dentro de ±10 % | WAPE | Sesgo | Fecha |
|---|---|---|---|---|---|
| Público | | | | | |
| Privado | | | | | |

**Herramienta:** el script existente `backend/scripts/consumable-prediction/verifyCases.js --db`, filtrado a los business cases de los pilotos. Necesita la conexión por Secret Manager (`gcloud auth login`).
