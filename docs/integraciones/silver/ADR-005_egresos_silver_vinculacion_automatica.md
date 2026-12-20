# ADR-005 · Egresos de Oracle Silver vinculados automáticamente a los pedidos de consumibles

**Estado:** fases 1, 2 y 3 implementadas y probadas en staging (2026-12-10). Mig 384 y 385 en prod; mig 386 (anulaciones) también en prod (2026-12-10).
**Relacionado:** ADR-004 (inventario en vivo, mismo agente), módulo `backend/src/modules/consumable-files/` (`dispatchOrder`, `validateErpDispatch`), agente `ops/silver-inventory-agent/`.

## 1. Problema

Backoffice comercial registra cada egreso dos veces: en Silver y luego en SPI, donde digita número, fecha, factura, cantidades y lote/vencimiento, y sube el PDF. Es doble trabajo, se puede equivocar y depende de que alguien se acuerde.

## 2. Decisión

El agente que ya envía el inventario envía también las **salidas de almacén (SA)** de Silver. SPI **coteja cada egreso con los pedidos abiertos** y lo vincula solo cuando no hay duda. Lo dudoso queda en una bandeja para que backoffice lo resuelva con un clic.

Decisiones del usuario (2026-12-10):
- Se incluyen los tipos 046, 005, 010, 047 y 031 (ver §3).
- **Sin PDF:** el egreso viene de una fuente verificada.
- **Un egreso de Silver por pedido de SPI.**
- **Corte:** solo egresos con fecha desde el **2026-12-08** (en el agente y en el servidor); nada anterior.

## 3. Datos en Silver (verificado con el diagnóstico del 2026-12-10)

| Tabla | Uso |
|---|---|
| `ALM_ENTRASALI` | Cabecera. Clave `OFCN_COMPANIA, OFCN_OFICINA, TPDC_TIPODOCU, NUMERO`. `FECHA`, `EGEN_ESTADO` (VG vigente / AN anulado), `INCN_CODITRAN` (tipo de salida), `CLTE_IDCLIENTE`, `VNTA_SERIE`+`VNTA_NUMERO` (factura), `OBS`/`DESCRIPC`, `CPRE_NUMERO` (transformación) |
| `ALM_DETAMOVI` | Detalle. Une por `ENSA_COMPANIA, ENSA_OFICINA, ENSA_TIPODOCU, ENSA_NUMERO`. `ARTL_ARTICULO` (código Roche/ERP), `CANTIDAD`, `UMED_UNIDMEDI`, `SECC_CODIBODE`, `DTMV_ID` |
| `ALM_DETALOTE` | Lote por línea: `DTMV_DTMV_ID`, `LOTE_NUMELOTE`, `CANTPARC` |
| `CLI_CLIENTE` | `IDCLIENTE` → `CEDURUC` (RUC) |
| `CNT_TRANINTE` | Nombre de cada `CODITRAN` |

Salidas de los últimos 60 días: 046 consumibles a cliente (72), 005 entregas/excedentes de contrato (45), 010 ventas diferidas con factura (21), 047 consignación (12), 031 devolución/traslado de reactivos (3), 002 transformación/apertura de kit (381, sin cliente), 045 devolución a proveedor (5, sin cliente). El significado sale de las observaciones; el agente envía el nombre oficial.

Las consultas al diagnóstico tardaron 5-20 ms. Se mantienen simples (sin cruces con la vista de inventario) por el ORA-03113 de Oracle 11.2.

## 4. Agente

Bloque nuevo después del inventario; si falla, el inventario se envía igual.

1. Cabeceras SA de los tipos 046/005/010/047/031 y 002, con `FECHA >= corte` (`SILVER_EGRESOS_DESDE=2026-12-08`), vigentes y anuladas.
2. `CLI_CLIENTE` para los `IDCLIENTE` de esas cabeceras (RUC y nombre).
3. Detalle y lotes por las claves de las cabeceras; vencimiento desde `ALM_LOTE` (ya lo lee el agente).
4. Nombres de `CNT_TRANINTE`.
5. Fase 3: la entrada (EN) con el mismo `CPRE_NUMERO` de cada transformación 002.

Va en el mismo POST firmado: `{ rows, dispatches: [...] }`. Reenviar es idempotente.

## 5. SPI: modelo

- `erp_dispatch_docs`: `source_key` único (`FAMP|001|SA|16060`), número, fecha, estado, tipo y nombre de salida, cliente Silver, RUC, nombre, factura, observación, referencia de transformación, `first_seen_at`, `last_seen_at`, `annulled_at`, `match_status` (`auto` / `pending_review` / `linked` / `ignored` / `no_match`), `match_reasons` jsonb, `dispatch_batch_id`, `linked_by`, `linked_at`, `ignored_reason`.
- `erp_dispatch_doc_lines`: `dtmv_id` único, código, cantidad, unidad, bodega, lote, vencimiento, `catalog_consumable_id` (por `supplier_code` o código de unidad emparejado).

## 6. Cotejo automático

Se ejecuta al recibir egresos nuevos o modificados y al aprobar un pedido (por si el egreso llegó antes).

**Candidatos:** pedidos `approved` / `partially_dispatched` de expedientes cuyo cliente (`client_requests.ruc_cedula`) tiene el mismo RUC que el egreso, aprobados antes de la fecha del egreso.

**Cotejo por línea:** cada línea de Silver se convierte a unidades base del pedido con la conversión kit/unidad existente (código kit = empaques × unidades por caja; código `-FAM`/unidad = unidades) y se busca en las líneas pendientes del pedido.

**Señales:**
- Código del proceso del expediente en la observación (comparado sin guiones ni espacios): confirma el expediente.
- Cobertura: todas las líneas de Silver están en el pedido y no superan lo pendiente.
- Fecha del egreso igual o posterior a la aprobación del pedido.

**Vinculación automática** solo si se cumplen todas:
1. Egreso vigente, con fecha desde el corte y de un tipo incluido.
2. RUC igual al del expediente.
3. Cobertura completa: ninguna línea fuera del pedido ni por encima de lo pendiente, y todos los códigos enlazados al catálogo.
4. Exactamente un pedido cumple 1-3. Si hay varios, desempata el código del proceso en la observación; si sigue habiendo más de uno, no se vincula.

Si se cumple, SPI registra el egreso como si lo hiciera backoffice (`dispatchOrder` con actor "Sincronización Silver"):
- número `SA 16060`, fecha, factura de la venta diferida y lotes y vencimientos de Silver;
- sin PDF;
- sin la comprobación de stock del CSV: en Silver la salida ya ocurrió y el stock ya bajó, así que `validateErpDispatch` no se aplica a egresos de Silver.

Luego notifica a backoffice ("Egreso SA 16060 vinculado al pedido #9") y a logística ("por despachar").

**Pendiente de revisión** (no se vincula solo) en estos casos, cada uno con la razón visible:
- varios pedidos posibles;
- un producto que no está en el pedido;
- una cantidad mayor a lo pendiente (excedente);
- un código sin enlace al catálogo;
- RUC sin expediente.

Backoffice lo resuelve en la bandeja: **Vincular** a un pedido (aplica las mismas validaciones y el excedente sigue el flujo de aprobación existente) o **No corresponde a SPI** (con motivo).

**Deshacer:** backoffice puede desvincular un egreso automático mientras logística no lo haya despachado. Vuelve a la bandeja.

## 7. Anulaciones

- Egreso anulado en Silver antes de vincularse: no se coteja.
- Ya vinculado y no despachado: el egreso de SPI se anula, lo pendiente vuelve al pedido y se avisa a backoffice y logística.
- Ya despachado: se bloquea y se pide resolución (devolución), porque el material ya salió.

## 8. Pantallas

- **Bandeja "Egresos de Silver"** (backoffice; lectura para operaciones y gerencia): pestañas *Por revisar*, *Vinculados automáticamente* (últimos 7 días, con Desvincular) y *No corresponde*. Aviso si un egreso lleva más de 2 días por revisar.
- **"Registrar egreso"**: sin paso de CSV ni PDF. Muestra los egresos de Silver candidatos del pedido con **Vincular**. Se mantiene la sugerencia kit + unidades sueltas. La carga manual queda solo si el agente lleva más de 30 minutos sin sincronizar, con motivo obligatorio; cuando el egreso aparece, SPI lo empareja con el manual por número.
- **Estado del agente**: la última sincronización de egresos junto a la del inventario.

## 9. Fases

| Fase | Contenido |
|---|---|
| 1 | Agente (consultas y envío), migración, recepción idempotente, bandeja de solo lectura con el resultado del cotejo (sin vincular todavía) |
| 2 | Vinculación automática y manual, desvincular, "Registrar egreso" sin CSV ni PDF |
| 3 | Anulaciones, aperturas de kit desde las transformaciones 002, conciliación mensual SPI frente a Silver |

La fase 1 deja ver, con datos reales, cuántos egresos se habrían vinculado solos antes de encenderlo.

## Ajuste 2026-12-10 (caso SA 16030)

SA 16030 salio de Silver antes de que se aprobaran los pedidos #9 y #10 y cubria parte de ambos. Cambios:

1. **Aprobacion tardia**: un pedido aprobado hasta 3 dias despues del egreso es candidato a mano (nunca automatico). Despues de 3 dias no se coteja y el motivo lo dice.
2. **Reparto entre pedidos** (relaja la decision "un egreso por pedido"): si ningun pedido cubre todo, se propone repartir entre pedidos del mismo expediente; lo confirma backoffice. Un egreso de SPI por pedido (mig 387, `dispatch_batch_ids`).
3. **Motivos claros**: se nombran los pedidos aprobados despues del egreso.
