# Registro · Aprobación de todos los comprobantes al SRI, comprobante de retención y guía de remisión

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Solicitud | La facturación debe ser aprobada para todos los documentos que Famproject genera para el SRI (retenciones, facturas, guías de remisión y demás), y el sistema debe emitirlos |
| Versión | `fam-erp` sin commit: migraciones ERP-018 y ERP-019, módulo fiscal (aprobación, retención y guía), pantallas de comprobantes, comprobante recibido, despacho y pedido |
| Estado | **Construido y probado en el ambiente local.** Firma electrónica y envío al SRI pendientes del certificado de la empresa (Fase 3) |

## 1. El flujo, igual para todos los comprobantes

| Paso | Quién | Qué pasa |
|---|---|---|
| Preparar | Factura: ventas (desde el pedido) o contador. Nota de crédito: contador. **Retención: contador**, desde la factura del proveedor registrada. **Guía de remisión: Bodega**, desde el despacho | Queda en borrador. Las retenciones y las guías se arman solas con los datos de origen: bases, códigos, productos y lotes |
| Enviar a aprobación | Quien lo preparó | Pasa a **por aprobar** y ya no se puede editar. El jefe contable recibe un aviso |
| Aprobar | **Jefe contable**, nunca quien lo preparó | **El sistema emite en el acto:** secuencial sin huecos por punto y tipo, clave de acceso, XML validado e inmutable y, si corresponde, el asiento en borrador. Queda registrado quién preparó, quién aprobó y que emitió el sistema |
| Rechazar | Jefe contable, con motivo | Vuelve a borrador con el motivo para que se corrija |

**Controles en la base:**
- Un comprobante no pasa a emitido sin aprobación (`ERP_SRI_APPROVAL`, también con SQL directo).
- El que lo aprueba no puede ser quien lo preparó.
- Por aprobar no se edita.
- Emitido no cambia ni se borra.

| Comprobante | Código | Asiento al emitirse |
|---|---|---|
| Factura | 01 | Cliente contra ventas e IVA |
| Nota de crédito | 04 | Inverso de la factura |
| **Comprobante de retención** | **07** (XML versión 2.0.0, con documentos sustento) | Proveedor contra retenciones de renta y de IVA por pagar |
| **Guía de remisión** | **06** (XML versión 1.1.0) | Sin asiento. Lleva transportista, placa, ruta, destinatario y el detalle con **lote y vencimiento** (trazabilidad ARCSA) |

**Retenciones:**
- El catálogo de códigos lo mantiene el jefe contable.
- Nace **por validar**, porque las fuentes públicas consultadas no coinciden en varios porcentajes (por ejemplo, el 312 aparece al 1,75 % o al 2 %, y el 307 al 2 % o al 3 %).
- La pantalla muestra "por validar" hasta que se confirme con la tabla oficial vigente del SRI.
- La retención avisa si se emite después de los 5 días desde la factura.

## 2. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | 12 archivos, **100 pruebas** (3 de aprobación, retención y guía) en 6 órdenes aleatorios | 100/100 PASS | `evidencias/aprobacion_sri/OQ-ERP-SRI-AP_vitest_api_20261122T220000.json`, `evidencias/aprobacion_sri/OQ-ERP-SRI-AP-QA_tipos_orden_aleatorio_20261122T220000.log` |
| OQ | Recorrido: Bodega genera la guía desde el despacho; ventas solicita la factura; el contador genera la retención; el jefe contable los ve en su bandeja, los aprueba y el sistema los emite | PASS | `evidencias/aprobacion_sri/*.png` |
| OQ | Verificación en la base: quién preparó, aprobó y emitió; secuenciales por tipo; asiento de la retención; guía con lotes; emisión con SQL sin aprobación rechazada | PASS | `evidencias/aprobacion_sri/OQ-ERP-SRI-AP-DB_verificacion_base_20261122T220000.log` |

## 3. Hallazgo durante la construcción

- **ERP-019 (crítico, corregido antes del recorrido):** con el paso "por aprobar", el control de crédito al emitir la factura solo miraba el paso desde "borrador". Una factura de un cliente bloqueado **se habría emitido al aprobarse**. Lo detectaron las pruebas de crédito y de reservas, y se corrigió para cualquier paso a "emitida".

## 4. Pendientes

1. Firma electrónica (XAdES-BES) y envío al SRI. Cuando exista el certificado, el sistema firmará y enviará al aprobar, y la automatización diaria ya consulta la autorización.
2. Validación de los XML contra los XSD oficiales y del catálogo de retenciones por el asesor tributario.
3. Nota de débito (05) y liquidación de compra (03), con el mismo flujo de aprobación.
4. RIDE imprimible de la retención y de la guía.

## 5. Cierre

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
| Asesor tributario | | | |
