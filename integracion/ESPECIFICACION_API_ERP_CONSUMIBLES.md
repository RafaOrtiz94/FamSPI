# Especificación de integración Silver (Sinnovatec) ↔ SPI: control de consumibles e inventario de producto

| | |
|---|---|
| Versión | 1.1 (2026-11-07) |
| ERP | **Silver**, de Sinnovatec (S-Innovatec, Ambato, Ecuador) |
| Módulos SPI | `product-inventory` (existencias por lote) y `consumable-files` (expedientes, pedidos y despachos) |
| Objetivo | Que SPI obtenga de Silver las existencias y los movimientos de forma automática y deje de depender de la carga manual del CSV |
| Dirigido a | Equipo técnico de Sinnovatec (soporte de Silver) y Departamento de TI de FAM |

---

## 1. Situación actual y meta

**Hoy**, cada día logística exporta de Silver el reporte de existencias por lote (CSV, codificación latin1) y lo sube a SPI. SPI usa esa "foto" para cuatro cosas:

1. Sugerir el lote a despachar con criterio FEFO (primero en vencer, primero en salir).
2. Mostrar la existencia en bodega dentro del despacho.
3. Generar alertas: lotes por vencer, productos sin stock o bajo el mínimo y pedidos que superan la existencia.
4. Planificar: días de cobertura, lotes en riesgo de vencer y conciliación entre los egresos de SPI y lo que descontó el ERP.

El despachador también escribe a mano el número de egreso del ERP en cada despacho de SPI.

**Problemas de este esquema:**
- La existencia solo es válida el día en que se sube el archivo.
- Depende de que alguien lo suba.
- El número de egreso no se valida.
- La conciliación es aproximada, porque un ingreso de compra también mueve la existencia.

**La meta** es que SPI lea del ERP, por API, las existencias por lote, los movimientos y los documentos de egreso, sin intervención manual. Opcionalmente, en una segunda fase, SPI podría crear el egreso en el ERP.

En este documento, "el ERP" significa **Silver**. Los nombres de los endpoints son una propuesta: Sinnovatec puede usar los suyos mientras entregue los mismos campos.

Principio que no cambia: **el ERP es la fuente de verdad del inventario**. SPI no descuenta stock por su cuenta; solo lo lee y cruza.

---

## 2. Alcance por fases

| Fase | Sentido | Qué resuelve | Obligatoria |
|---|---|---|---|
| **1. Lectura** | ERP → SPI | Existencias por lote, maestro de productos y bodegas, movimientos y consulta de egresos | Sí |
| **2. Eventos** | ERP → SPI | Aviso inmediato de cambios en stock o de egresos nuevos (webhook), en lugar de consultar cada cierto tiempo | Recomendada |
| **3. Escritura** | SPI → ERP | Crear el egreso (o la reserva) desde el despacho de SPI con sus líneas, lotes y cliente | Opcional |

Con solo la fase 1 ya se elimina la carga del CSV.

---

## 3. Requisitos generales de la API

| Tema | Requisito |
|---|---|
| Protocolo | HTTPS (TLS 1.2 o superior), REST con JSON en UTF-8. Si el ERP solo ofrece SOAP u ODBC, debe documentarse y SPI desarrolla un adaptador. |
| Autenticación | OAuth 2.0 *client credentials* o API key por cliente técnico. SPI la guardará en Google Secret Manager, nunca en el código. |
| Permisos | Usuario técnico de **solo lectura** para las fases 1 y 2. Para la fase 3, permiso limitado a crear egresos o reservas en las bodegas acordadas. |
| Red | IP pública o *allowlist*. SPI corre en Google Cloud Run; si el ERP exige IP fija de origen, SPI configura una IP de salida estática. |
| Ambientes | Un ambiente de **pruebas (sandbox)** con datos representativos, además de producción. |
| Paginación | Por cursor o `page`/`page_size` (hasta 500 registros por página), indicando el total o si hay siguiente página. |
| Consulta incremental | Filtro `updated_since` (fecha y hora ISO 8601 con zona) en existencias, productos y movimientos. |
| Fechas | ISO 8601. Fechas puras `AAAA-MM-DD`; fechas con hora con zona horaria (America/Guayaquil o UTC explícito). |
| Números | Decimales con punto, sin separador de miles (hoy el CSV trae `1,234.00`). |
| Límites | Documentar el límite de llamadas. SPI no consultará más de una vez cada 5 minutos por recurso. |
| Errores | Código HTTP correcto y cuerpo `{ code, message, details }`. |
| Idempotencia (fase 3) | Aceptar una cabecera `Idempotency-Key` o una referencia externa única (el ID del despacho en SPI) para no duplicar egresos ante reintentos. |
| Disponibilidad | Horario mínimo de lunes a sábado, de 07:00 a 20:00 (hora de Ecuador). Mantenimientos avisados con anticipación. |
| Versionado | URL o cabecera con versión (`/v1/`), con aviso previo de cambios incompatibles. |

---

## 4. Datos requeridos (fase 1)

### 4.1 Existencias por lote — **imprescindible** (reemplaza el CSV)

Una fila por producto, bodega y lote, solo con existencia distinta de cero (o con un parámetro para incluir las que están en cero).

`GET /v1/stock/lots?warehouse=BG1&updated_since=...`

| Campo | Tipo | Obligatorio | Equivalente en el CSV actual | Uso en SPI |
|---|---|---|---|---|
| `product_code` | texto | Sí | Artículo | Cruce con el catálogo (código del proveedor) |
| `product_name` | texto | Sí | Nombre | Visualización |
| `group_code` / `group_name` | texto | Sí | Grupo | Excluir de alertas los grupos de alquiler y servicios |
| `class` | texto | No | Clase | Filtro |
| `unit` | texto | Sí | Unidad (UND) | Unidad de empaque |
| `warehouse_code` | texto | Sí | Bodega (BG1, BG2…) | Existencia por bodega |
| `office_code` | texto | No | Oficina (001-MAT) | Filtro |
| `location` | texto | No | Sección / Stand | Ubicar el lote al despachar |
| `lot` | texto | Sí, si el producto maneja lotes | Lote | FEFO y trazabilidad |
| `manufactured_at` | fecha | No | F.Elaboración | Información |
| `expires_at` | fecha | Sí, si el lote vence | F.Vencimiento | FEFO, alertas y riesgo de vencimiento |
| `qty_on_hand` | decimal | Sí | Existencia Lote | Existencia real del lote |
| `qty_reserved` | decimal | Recomendado | — | Existencia disponible = disponible − reservado |
| `sanitary_registry` | texto | No | N.º Reg. Sanitario | Información regulatoria |
| `updated_at` | fecha y hora | Sí | — | Sincronización incremental |

Además: `GET /v1/stock/snapshot-time`, o un campo en la respuesta, con la **fecha y hora exactas de la foto**. Con eso SPI sabe qué tan actual es la existencia y deja de mostrar el aviso "sube el inventario de hoy".

### 4.2 Maestro de productos — **imprescindible**

`GET /v1/products?updated_since=...`

| Campo | Obligatorio | Uso en SPI |
|---|---|---|
| `product_code`, `name`, `group`, `unit` | Sí | Catálogo y enlace con el catálogo de consumibles de SPI |
| `supplier_code` (código del fabricante, p. ej. Roche) | Sí | Enlace automático con el catálogo de SPI y con las ofertas del business case |
| `units_per_package` (tests o unidades por kit o caja) | Sí | Convertir entre empaques (como cuenta el ERP) y unidades internas (como cuentan los expedientes). Hoy ese dato no existe en el catálogo y se completó a partir de las ofertas. |
| `lot_tracked` / `expiry_tracked` | Sí | Saber si el lote y el vencimiento son exigibles en el despacho |
| `gtin` (código de barras GS1) | Recomendado | Reconocer el producto al escanear el empaque en el despacho |
| `min_stock` / `reorder_point` | No | Mínimo de existencia (hoy se configura a mano en SPI) |
| `active` | Sí | Ocultar productos dados de baja |

### 4.3 Bodegas

`GET /v1/warehouses`: `warehouse_code`, `name`, `active`, y si la bodega es **de despacho** o de otro tipo (cuarentena, consignación, alquiler). SPI solo considera disponible la existencia de las bodegas de despacho.

### 4.4 Movimientos de inventario — **imprescindible para conciliar**

`GET /v1/stock/moves?from=2026-11-01&to=2026-11-07&type=egreso,ingreso,ajuste`

| Campo | Obligatorio | Uso en SPI |
|---|---|---|
| `move_id` | Sí | Identificador único |
| `document_type` (egreso, ingreso, transferencia, ajuste, devolución) | Sí | Separar salidas a clientes de las compras y los ajustes |
| `document_number` | Sí | Número de egreso (el que hoy se escribe a mano) |
| `document_date` | Sí | Fecha contable del movimiento |
| `product_code`, `lot`, `warehouse_code` | Sí | Cruce con el despacho de SPI |
| `qty` (positiva o negativa según el sentido) | Sí | Cantidad movida |
| `customer_id` / `customer_tax_id` (RUC) | Sí en egresos | Saber a qué cliente fue y validarlo contra el expediente |
| `external_reference` | Recomendado | Referencia a SPI (ID del despacho) si el egreso nació de SPI |
| `status` (borrador, confirmado, anulado) | Sí | Ignorar los anulados |

Con esto la conciliación de SPI pasa de comparar fotos a cruzar **egreso contra egreso**: qué despachó SPI, qué egresó el ERP y qué no cuadra.

### 4.5 Consulta de un egreso

`GET /v1/dispatch-notes/{document_number}` devuelve la cabecera (fecha, cliente con RUC, bodega, estado) y las líneas (producto, lote, vencimiento, cantidad).

Uso: cuando logística escribe el número de egreso en el despacho de SPI, SPI lo valida al momento:
- que el egreso exista y no esté anulado;
- que sea del cliente correcto;
- que los lotes y cantidades coincidan.

SPI también puede **precargar** los lotes y las cantidades desde el egreso.

### 4.6 Clientes

`GET /v1/customers?tax_id=...`: `customer_id`, `tax_id` (RUC o cédula), `name`, `active`. Sirve para vincular el expediente de SPI con el cliente del ERP y validar los egresos.

### 4.7 Precios (opcional)

`GET /v1/price-lists?customer_id=...` devuelve precio por producto y cliente o lista. Hoy operaciones fija el precio unitario de cada línea del expediente (o lo toma de la oferta del business case). Si el ERP tiene listas de precios por contrato, SPI puede sugerirlas.

---

## 5. Eventos (fase 2, recomendada)

En lugar de que SPI consulte cada 5 a 15 minutos, el ERP envía un `POST` firmado (HMAC-SHA256 con secreto compartido en la cabecera `X-Signature`) a un endpoint de SPI:

| Evento | Cuándo | Contenido mínimo |
|---|---|---|
| `stock.changed` | Cambia la existencia de un producto, lote o bodega | `product_code`, `lot`, `warehouse_code`, `qty_on_hand`, `updated_at` |
| `dispatch_note.confirmed` | Se confirma un egreso | Número, cliente, líneas (producto, lote, cantidad) |
| `dispatch_note.cancelled` | Se anula un egreso | Número |
| `product.updated` | Alta o cambio en el maestro de productos | `product_code` y campos del punto 4.2 |

Requisitos:
- Reintentos con espera creciente si SPI no responde 2xx.
- Un `event_id` único para descartar duplicados.
- El orden no está garantizado: SPI resuelve por `updated_at`.

---

## 6. Escritura desde SPI (fase 3, opcional)

`POST /v1/dispatch-notes` crea el egreso al confirmar el despacho en SPI:

```json
{
  "external_reference": "spi-dispatch-<uuid>",
  "customer_tax_id": "1790000000001",
  "warehouse_code": "BG1",
  "date": "2026-11-07",
  "notes": "Pedido #6 · Expediente E2E-001",
  "lines": [
    { "product_code": "8058750190", "lot": "90978601", "qty": 5 }
  ]
}
```

Respuesta: `document_number`, `status` y errores por línea (sin stock, lote inexistente, lote vencido).

Requisitos:
- Idempotencia por `external_reference`.
- Validación de stock y lote del lado del ERP.
- Posibilidad de crearlo en borrador para que logística lo confirme en el ERP.

**Alternativa más simple:** `POST /v1/reservations` aparta stock al aprobar el pedido en SPI y el egreso se sigue haciendo en el ERP.

---

## 7. Qué hace SPI con la integración (para dimensionar el trabajo)

| Hoy (CSV) | Con la API |
|---|---|
| Carga manual diaria; la existencia solo vale el día de la carga | Sincronización automática (cada 15 minutos o por evento) con fecha y hora de la foto |
| Recordatorio "sube el inventario de hoy" | Se retira; queda una alerta si la sincronización falla |
| FEFO y existencia en el despacho con datos del día | Datos actuales y disponibilidad real (descontando reservas) |
| Número de egreso escrito a mano y sin validar | Validado contra el ERP y con lotes precargados (o creado desde SPI en la fase 3) |
| Conciliación aproximada entre fotos | Conciliación exacta, egreso contra egreso |
| Unidades por kit completadas a partir de las ofertas | Tomadas del maestro del ERP |

Lado SPI (estimado, una vez disponible el sandbox):
- un adaptador `erpClient` con autenticación, paginación y reintentos;
- un job de sincronización que reutiliza el modelo actual de cargas (cada sincronización equivale a una carga con origen `api`);
- el endpoint de webhooks;
- la validación del egreso en el despacho;
- un panel de estado de la sincronización.

La carga por CSV se mantiene como respaldo manual.

---

## 8. Lo que necesitamos de Sinnovatec

No encontramos documentación pública de una API de Silver. Como Sinnovatec ofrece Silver en línea y publica la app móvil **Silver PLUS**, es probable que exista una capa de servicios que la app ya consume. Lo primero es confirmarlo.

1. Confirmar si Silver tiene API o servicios web y de qué tipo (REST, SOAP u otra), y si es la misma que usa Silver PLUS. Entregar la documentación (OpenAPI/Swagger si existe).
2. Credenciales de un usuario técnico de solo lectura en **sandbox** y luego en producción.
3. Endpoints o vistas para cada recurso del punto 4, indicando los que no existen y si pueden desarrollarse (con plazo y costo).
4. Si el ERP no tiene API: una alternativa aceptable, en orden de preferencia:
   - vistas de base de datos de solo lectura con las mismas columnas, expuestas por un servicio intermedio;
   - exportación automática programada del mismo reporte (CSV o JSON, en UTF-8) a una carpeta SFTP o Google Drive, cada hora.
5. Límites de uso, horario de mantenimiento y contacto técnico.
6. Dónde está alojada la instancia de FAM (nube de Sinnovatec o servidor propio) y qué motor de base de datos usa. Esto define si la alternativa de vistas de solo lectura es viable.
7. Si Silver puede programar el reporte de existencias por lote (el que hoy se exporta a mano) para que se genere solo, en UTF-8 y con columnas fijas.
8. Para la fase 3: reglas de numeración de egresos, validaciones de stock y lote, y si admite borradores e idempotencia.

## 9. Criterios de aceptación

- [ ] Durante 5 días hábiles seguidos, la existencia por lote leída por API coincide con el reporte CSV del mismo momento (las mismas filas que hoy procesa SPI, unas 730).
- [ ] La consulta incremental (`updated_since`) devuelve solo lo cambiado.
- [ ] Un egreso confirmado en el ERP aparece en SPI en menos de 15 minutos (menos de 1 minuto con eventos).
- [ ] La validación de un egreso escrito en SPI detecta un número inexistente, un egreso anulado o un cliente distinto.
- [ ] La conciliación de una semana muestra cada egreso de SPI con su egreso del ERP.
- [ ] Si se corta la conexión, SPI mantiene la última foto válida, avisa a logística y se recupera solo cuando vuelve la conexión.

---

## Anexo A: caminos de integración con Silver, de mejor a peor

| Opción | Cómo funciona | Qué hace SPI | Frescura | Esfuerzo de Sinnovatec |
|---|---|---|---|---|
| **1. API o servicios web de Silver** (ideal) | SPI consulta los recursos del punto 4 con un usuario técnico | Adaptador `erpClient` y job cada 15 minutos | Minutos | Bajo si la API ya existe (la de Silver PLUS); medio si hay que exponer recursos nuevos |
| **2. Endpoint a medida** | Sinnovatec publica solo los 4 recursos imprescindibles (existencias por lote, productos, movimientos y consulta de egreso) | Igual que la opción 1 | Minutos | Medio (desarrollo puntual) |
| **3. Vistas de solo lectura** | Vistas en la base de datos de Silver expuestas por un servicio intermedio seguro (nunca la base abierta a internet) | Consulta las vistas a través del servicio | Minutos | Medio; depende del alojamiento |
| **4. Reporte automático** | Silver genera cada hora el reporte de existencias por lote y los egresos (CSV o JSON en UTF-8) y los deja en SFTP o Google Drive | Lee el archivo automáticamente con el parser actual, sin carga manual | 1 hora | Bajo |

Las opciones 1 y 2 cubren las tres fases. La 3 cubre lectura y conciliación. La 4 elimina la carga manual pero no permite validar egresos al momento ni escribir desde SPI.

Datos de Silver que SPI necesita en cualquiera de los caminos:
- reporte de existencias por lote;
- maestro de artículos, con código del fabricante, unidades por empaque y GTIN;
- egresos de bodega, con número, cliente (RUC), artículo, lote y cantidad;
- clientes, con su RUC.

## Anexo B: campos del CSV actual

Para referencia del proveedor, el reporte que hoy se exporta trae, por fila de lote: Oficina, Clase, Grupo, Artículo, Nombre, Unidad, Bodega, N.º Reg. Sanitario, Existencia (total del producto), Existencia Lote, Sección, Lote, Observación, Stand, F.Elaboración y F.Vencimiento.

Problemas conocidos del archivo, que la API debe evitar:
- La cabecera se repite en cada fila.
- Los nombres contienen comas sin comillas.
- Los números vienen con separador de miles.
- Al final aparecen filas de totales del reporte.
