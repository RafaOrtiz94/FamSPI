# Registro · Reserva en tiempo real, aprobación de crédito y flujo de venta ERP ↔ SPI

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Solicitud | El pedido verifica las existencias en tiempo real y deja el producto separado mientras está en curso; si no se hace, vuelve a estar disponible. Se verifica la mora o la cartera castigada del cliente: con mora, el pedido pasa primero a aprobación. Explicar quién factura, quién aprueba, quién despacha, cómo se registra el despacho y cómo se genera el acta de entrega, sin pisar procesos entre el SPI y el ERP |
| Versión | `fam-erp` sin commit: migraciones ERP-015 a ERP-017, módulo de ventas, formulario y detalle del pedido |
| Estado | **Construido y probado en el ambiente local** (ERP). La integración con el SPI queda propuesta (§3) |

## 1. El flujo construido en el ERP

| Paso | Quién | Qué hace el sistema |
|---|---|---|
| 1. Armar el pedido | Ventas | Mientras escribe, lo pedido queda **separado 15 minutos** y se ve lo disponible. Si no alcanza, el botón no se habilita. Si cierra el formulario, lo separado vuelve a estar disponible |
| 2. Registrar | Ventas | Lo separado pasa al pedido y se verifica el crédito. Cliente al día, en plazo de gracia o con excepción: **confirmado**. Cliente en mora (fuera de su plazo) o sobre su cupo: **espera aprobación**, con la reserva por 48 horas. Cartera castigada: **no se registra** |
| 3. Aprobar el crédito | Jefe contable (nunca quien registró el pedido) | Aprueba con motivo, y el pedido queda confirmado con su reserva fija. Si lo rechaza, el pedido se anula y lo separado vuelve a estar disponible |
| 4. Despachar | Bodega | En el pedido, "Despachar (FEFO)" con su centro de costo. Salen los lotes liberados y vigentes, con registro sanitario, y el destinatario es el cliente. Lo separado se convierte en despacho. Se genera el asiento de costo en borrador y, en las equivalencias, el saldo del cliente |
| 5. Facturar | Ventas, contador o jefe contable | Factura electrónica del pedido despachado, en determinaciones si aplica. La aprobación de crédito del pedido cubre su factura (ERP-017); una factura suelta a un cliente bloqueado se rechaza |
| 6. Contabilizar | Jefe contable | Los asientos de despacho y factura nacen en borrador; los contabiliza alguien distinto de quien los registró (C16) |

**Controles en la base:**
- Nadie despacha ni da de baja lo separado para otro pedido (`moves_reservation_guard`).
- No se separa más de lo disponible (`reservations_guard`).
- No se confirma un pedido de un cliente bloqueado sin aprobación.
- La cartera castigada no se aprueba ni se factura.

## 2. Quién aprueba la facturación

En el prototipo no hay un paso de "aprobar la factura" aparte. La aprueban, en la práctica, tres cosas:
- **solo se factura lo despachado**;
- el **crédito**, con la aprobación del pedido;
- la **contabilización** del asiento por el jefe contable.

**Propuesta pendiente de decisión:** hoy ventas puede emitir la factura. Para separar funciones, la factura la emitiría **facturación** (contador), y ventas solo pediría.

## 3. Colaboración con el SPI: cada sistema hace lo suyo

El SPI ya tiene:
- el **acta de entrega imprimible** (lotes, vencimientos y firmas);
- la **recepción del cliente con QR** y los recordatorios;
- el **expediente del contrato**, con su saldo por línea.

El ERP no los duplica.

| Responsabilidad | Sistema dueño | El otro sistema |
|---|---|---|
| Contrato y expediente, saldo contractual, pedidos del cliente (pantalla del SPI y LabControl) | **SPI** | El ERP recibe el pedido |
| Existencias reales, lotes, reservas, registro sanitario | **ERP** | El SPI consulta lo disponible |
| Crédito del cliente (mora, castigo, excepción, aprobación) | **ERP** | El SPI y LabControl consultan (ya construido, CC-ERP-009) |
| Despacho físico por FEFO | **ERP** (Bodega) | El ERP avisa al SPI con lotes, kits y determinaciones |
| Acta de entrega y recepción del cliente | **SPI** | El SPI avisa al ERP cuando el cliente confirma "recibido conforme" |
| Factura electrónica y contabilidad | **ERP** | El SPI muestra el número de la factura en el expediente |

**Integración propuesta (no construida):**

1. El pedido nace en el SPI y el SPI lo crea en el ERP por API. Ahí se separa el stock y se verifica el crédito, con la misma regla de este registro.
2. Bodega despacha en el ERP.
3. El ERP envía el despacho al SPI. El SPI lo registra en el expediente sin que nadie lo vuelva a digitar, y genera el acta con QR.
4. La confirmación de recepción vuelve al ERP.

Así nadie registra dos veces y cada dato tiene un solo dueño. En el SPI se trabaja primero en el staging local, con la bandera apagada por omisión.

## 4. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | 11 archivos, **97 pruebas** (5 de reservas y aprobación) en 6 órdenes aleatorios | 97/97 PASS | `evidencias/reservas/OQ-ERP-RES_vitest_api_20261122T210000.json`, `evidencias/reservas/OQ-ERP-RES-QA_tipos_orden_aleatorio_20261122T210000.log` |
| OQ | Recorrido: dos vendedores piden el mismo producto a la vez; pedido confirmado con reserva; cliente en mora que espera aprobación; aprobación del jefe contable | PASS | `evidencias/reservas/*.png` |

## 5. Hallazgos durante la construcción

- **ERP-016:** la disponibilidad no descontaba las reservas cuando no se indicaba el pedido, así que dos vendedores veían lo mismo como disponible. Lo detectó la prueba automática.
- **ERP-017:** la aprobación del pedido no cubría su factura, que se rechazaba por el mismo bloqueo de crédito. Se detectó al revisar el flujo completo.
- **Recorrido:** la página quedó en blanco tras recompilar con la pestaña abierta (fragmentos viejos). Pasa solo en desarrollo y se resuelve recargando.

## 6. Cierre

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
| Jefe Comercial | | | |
| Jefe de Logística | | | |
