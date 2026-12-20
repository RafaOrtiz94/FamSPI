# Registro de fase 5 · Compras con el SRI, órdenes de compra y ventas

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Versión | `fam-erp` **sin commit**: migración ERP-008, cliente SRI (`src/sri/client.ts`), módulos de compras y ventas de la API, pantallas de comprobantes recibidos, órdenes de compra y pedidos de venta, dos automatizaciones del SRI |
| Orden del plan | En producción entra después de la Fase 4 estabilizada. Este avance es de prototipo |
| Estado | **Construido y probado en el ambiente local contra un SRI simulado.** Pendiente para su mes o para producción (CC-ERP-008): prueba contra el servicio real del SRI, notas de crédito y retenciones recibidas, liquidaciones de importación, guía de remisión y comodatos serializados |

## 1. Criterio único para todo lo que viene del SRI

Por instrucción de TI, toda automatización con el SRI sigue el mismo criterio:

1. Se **identifica** el comprobante por su clave de acceso de 49 dígitos, que llega de dos formas:
   - el TXT de "comprobantes recibidos" que se descarga del portal del SRI;
   - la clave del RIDE (el lector de código de barras la escribe en el campo; se aceptan espacios y guiones).
2. Se **consulta** cada clave en el servicio oficial `AutorizacionComprobantesOffline` y se guarda el XML autorizado, inalterable y con su huella SHA-256.
3. Lo que no se encuentra todavía se **reintenta** con espera creciente: no encontrado 1 h, 6 h, 1 día y 3 días; sin conexión 1, 15, 120 y 1.440 minutos.

El mismo criterio se aplica a **nuestros** comprobantes emitidos: una automatización diaria consulta por clave su estado ante el SRI.

## 2. Qué se construyó

| Épica | Estado |
|---|---|
| Importar el TXT de recibidos | ✅ Columnas leídas por nombre, sin duplicar por clave ni por archivo (huella SHA-256), consulta en el acto |
| Ingreso por la clave del RIDE | ✅ Campo apto para lector de código de barras; consulta inmediata |
| Consulta al SRI con reintentos | ✅ Automatización cada 15 minutos; avisa de las facturas listas para registrar y de las no autorizadas |
| Comprobaciones del XML | ✅ Clave, comprador = nuestro RUC, proveedor, total e IVA contra el TXT |
| Proveedor creado por su RUC | ✅ Si no existe, se crea con la razón social del XML |
| Registro contable de la factura del proveedor | ✅ Asiento en borrador: gasto con centro de costo, o recepciones por facturar si hay orden; IVA en compras contra el proveedor con vencimiento |
| Órdenes de compra | ✅ Quien registra no aprueba (C16); compras no aprueba |
| Recepción contra la orden | ✅ Ingreso a cuarentena al costo de la orden; tolerancia de 5 % |
| Conciliación de tres vías | ✅ Factura ≤ lo recibido y no facturado de la orden + 1 % |
| Pedido de venta → despacho → factura | ✅ Confirmación solo con existencias liberadas y vigentes; despacho FEFO por Bodega con asiento de costo; factura electrónica con la lógica de la Fase 3 |
| Estado ante el SRI de nuestros comprobantes | ✅ Automatización diaria (en el prototipo constan como no encontrados porque aún no se firman ni se envían) |
| Notas de crédito y retenciones recibidas | ❌ Se importan y consultan; su registro contable se difiere |
| Liquidación de importación, guía de remisión, comodatos serializados | ❌ Diferidos |

## 3. Port del SPI y por qué es mejor

La importación del TXT y la consulta al SRI ya existían en el SPI (módulo de viáticos: `viaticos.service.js` `uploadSriTxtInvoices` y `viaticosSriEnrichment.service.js`). Se **reutilizó** lo que funciona y se mejoró lo demás. Cada fila está verificada en el código del SPI y demostrada con una prueba:

| Aspecto | SPI (viáticos) | FAM ERP | Demostración |
|---|---|---|---|
| Reintentos | 60/360/1.440/4.320 min y 1/15/120/1.440 min | **El mismo calendario** (se reutiliza) | Prueba "la automatización reintenta los pendientes" |
| Comprador | Comparación con el RUC de la empresa según política | Obligatoria: una factura a otro nombre no se registra (`SRI_BUYER`) | Prueba de registro |
| Importes | `parseFloat` (coma flotante): 1.250,10 + 187,52 + 0,10 + 0,20 + 368,07 + 92,03 = **1898,0199999999998**; 1,005 redondea a **1** | Texto exacto → NUMERIC: **1898,02**; 1,005 → **1,01** | `OQ-ERP-SRI-R-006_importes_spi_vs_erp_*.log` y la prueba "importes exactos" |
| Tipo de comprobante | Texto de la columna del TXT; el enriquecimiento lee la sección de factura | Tomado de la clave (posiciones 9-10), validado por la base; se leen facturas y notas de crédito | Prueba "importes exactos… tipo tomado de la clave" (una NC importada y autorizada) |
| Cruce con el TXT | — | Total e IVA del XML contra el TXT; una diferencia bloquea el registro (`SRI_TOTAL_MISMATCH`) | Prueba de registro |
| Ámbito | Atado a un viático (rango de fechas del viaje) | Bandeja de compras de la empresa, con proveedor y contabilidad | Recorrido |
| Duplicados | Por documento ya existente | Clave única en la base y huella del archivo: el mismo TXT no se importa dos veces | Prueba "no duplica" |
| Resultado | Gasto del viático | Asiento en borrador con IVA en compras, proveedor y conciliación de tres vías contra la orden | `OQ-ERP-DB-005` |

**Prueba de que funciona:** 79/79 pruebas automáticas, también en 6 órdenes aleatorios, y el recorrido completo en el navegador.

## 4. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | Suite de la API: 8 archivos, **79 pruebas** (8 de la Fase 5) contra un SRI simulado | 79/79 PASS, también en 6 órdenes aleatorios | `evidencias/fase5/OQ-ERP-F5_vitest_api_20261122T165203.json`, `evidencias/fase5/OQ-ERP-QA-005_tipos_compilacion_orden_20261122T165203.log` |
| OQ | Recorrido con compras, Bodega, el contador, ventas y TI: 21 capturas | PASS tras dos ajustes menores (ver §5) | `evidencias/fase5/OQ-ERP-*.png` |
| OQ | Verificación en la base: huella del TXT, 5 recibidos con comprobaciones y huella del XML, dos asientos de proveedor, orden recibida con C16, cadena pedido → despacho → factura, XML inalterable | PASS | `evidencias/fase5/OQ-ERP-DB-005_verificacion_base_20261122T165203.log` |
| OQ | Importes del TXT: SPI frente a FAM ERP | PASS (diferencia demostrada) | `evidencias/fase5/OQ-ERP-SRI-R-006_importes_spi_vs_erp_20261122T165203.log` |

**Casos de la demostración:**

| Caso | Resultado |
|---|---|
| TXT de noviembre con 4 claves | 3 autorizadas con el XML; 1 "no encontrada aún", que queda para reintento |
| Factura de mantenimiento sin orden (1.437,50) | Gasto 6.1.04 con centro de costo SER 1.250,00 + IVA 187,50 contra el proveedor 1.437,50 |
| Orden OC-1: 50 controles a 100,00 | Recibida en cuarentena (lote CTL2711B, 5.000,00) |
| Factura del proveedor ingresada por la clave del RIDE (5.750,00) | Tres vías: recepciones por facturar 5.000,00 + IVA 750,00 contra el proveedor 5.750,00 |
| Pedido de 200 kits de glucosa | Bloqueado: solo hay 170 liberados (el lote en cuarentena no cuenta) |
| Pedido PV-2: 20 kits de glucosa y 10 controles | Despacho FEFO de los lotes liberados que vencen antes (GLU2703B y CTL2704A); factura electrónica emitida |

**Simulación declarada:** el SRI es un servidor local (`scripts/fake-sri.ts`) que responde con el mismo formato SOAP del servicio oficial. La consulta al servicio real se hace en la entrada a producción (URS-ERP-SRI-R-007).

## 5. Desviaciones y cambios

Sin desviaciones mayores. Ajustes menores durante el recorrido, corregidos antes de las capturas finales:

- las comprobaciones "contra el TXT" de un comprobante ingresado por la clave del RIDE aparecían con un signo de pregunta; ahora dicen "no aplica: ingresó por la clave del RIDE";
- el resumen de la automatización del estado ante el SRI salía con códigos internos (`not_found: 3`); ahora dice "3 consultados: 3 aún no constan en el SRI".

Durante la construcción, el orden aleatorio de las pruebas reveló dos dependencias entre archivos (la cuenta de recepciones por facturar y la numeración del emisor); se corrigieron en las pruebas, no en el producto.

- **CC-ERP-008:** construcción de la Fase 5 en el prototipo, con dos roles nuevos (compras y ventas) y el criterio único del SRI.

## 6. Riesgos

Nuevos R-28 a R-31 (VAL-ERP-03): SRI no disponible, factura registrada sin recepción, diferencias entre el SRI simulado y el real, y venta de un lote no liberado.

## 7. Pendientes diferidos (CC-ERP-008)

1. Prueba contra el servicio real del SRI con la clave del certificado de la empresa.
2. Registro contable de notas de crédito y retenciones recibidas.
3. Liquidación de importación con su costo en destino.
4. Guía de remisión electrónica y comodatos serializados por equipo.

## 8. Cierre de fase

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Jefe de Compras | | | |
| Jefe Comercial | | | |
| Finance Business Operations Head | | | |
