# VAL-ERP-09 · Informe de validación

| Campo | Valor |
|---|---|
| Estado | Informe parcial del prototipo. No hay liberación |

## Estado actual (generado)

<!-- RESUMEN:ESTADO -->
Paquete v0.10 · BORRADOR · EN EJECUCIÓN · generado el 22/11/2026.

- Requisitos: 112 (69 críticos, 107 de integridad de datos).
- Diseño revisado (DQ): 90/112 · aprobado: 0/112.
- Verificados formalmente: 0/112 (0/69 críticos).
- Ejecuciones preliminares: 207 (no cuentan para la liberación).
- Fallas abiertas: 0.
<!-- /RESUMEN:ESTADO -->

## Conclusión

El prototipo de FAM ERP demuestra en el ambiente local que funcionan como se diseñaron:

- los controles contables C1 a C8, C10 a C14 y C16;
- la auditoría inalterable;
- los libros (diario, mayor y balance de comprobación);
- los módulos de la Fase 2: auxiliares con cruces, tesorería con conciliación, activos fijos con depreciación, cierre guiado y estados financieros;
- en la Fase 3, la factura y la nota de crédito hasta el XML sin firma, con secuencial, clave de acceso y asiento automático;
- 14 automatizaciones con avisos por rol y registro inalterable;
- en la Fase 4, el inventario por lote (GxP) con cuarentena, FEFO, kardex valorado igual al mayor y toma física;
- en la Fase 5, las compras obtenidas del SRI por el TXT y la clave del RIDE (contra un SRI simulado), las órdenes de compra con tres vías y el ciclo de ventas hasta la factura;
- el crédito y la cobranza: estado por cliente con umbral propio, bloqueo de pedidos y facturas en el ERP, el SPI y LabControl, excepción auditada, cartera castigada y estado de cuenta automático al cliente;
- la venta por equivalencias (factura en determinaciones, kits completos y saldo del cliente) y los controles ARCSA de producto y lote: registro sanitario vigente, autorización del titular, destinatario en cada despacho, devoluciones con decisión de Calidad y trazabilidad para el retiro de mercado;
- la reserva de existencias en tiempo real y la aprobación de crédito de los pedidos;
- la aprobación de todos los comprobantes al SRI, que el sistema emite al aprobarse, con el comprobante de retención y la guía de remisión.

Lo demuestran:

- 100 pruebas automáticas, también en orden aleatorio;
- el recorrido en navegador;
- la verificación en la base.

Todas las ejecuciones son **preliminares**: no hay commit ni etiqueta, la propuesta no está firmada, el plan de cuentas es un borrador y no hay infraestructura de staging.

**No se libera para uso con datos reales.** Para liberar la Fase 1 faltan:

1. firma de la propuesta;
2. Fase 0 contable firmada por el FBOH;
3. interfaz y conciliación con Oracle, incluidos los saldos abiertos de clientes y proveedores;
4. IQ en staging;
5. OQ formal sobre una versión etiquetada;
6. PQ con un cierre de prueba;
7. para la facturación electrónica: XSD oficial, certificado y firma, autorización en el ambiente de pruebas del SRI y validación del asesor tributario;
8. para el inventario: validación GxP con Calidad, inventario real y fin del CSV.

Por instrucción de TI (CC-ERP-006), estos pendientes se atienden en el mes de cada fase o al entrar a producción.

## Firmas

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
| Calidad | | | |
| General Manager | | | |
