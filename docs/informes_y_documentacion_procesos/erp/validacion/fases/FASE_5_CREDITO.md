# Registro · Crédito y cobranza (ERP, LabControl y SPI)

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Solicitud | Notificar automáticamente a los clientes con cartera vencida o castigada y prohibir que se aprueben sus facturas y que se generen sus pedidos, incluidos los que vienen del SPI y de LabControl |
| Decisiones de TI | Umbral **configurable por cliente** (días de gracia y cupo); bloqueo **con excepción temporal** autorizada por el jefe contable (la cartera castigada no admite excepción); aviso al cliente por **correo con su estado de cuenta**; alcance ERP + LabControl + contrato con el SPI probado solo en local |
| Versión | `fam-erp` sin commit (migraciones ERP-009 y ERP-010); `fam-labcontrol` sin commit (LC-005); SPI: `services/erpCredit.service.js` y una verificación en `consumableFiles.service.createOrder`, **apagada por omisión** |
| Estado | **Construido y probado en el ambiente local**, de punta a punta entre los tres sistemas |

## 1. Diseño: una sola fuente de verdad

El estado de crédito lo calcula **una sola función de la base del ERP** (`erp_sub.credit_status`). La usan:

- la base del ERP, que impide confirmar el pedido y emitir la factura;
- la pantalla "Crédito y cobranza";
- la automatización de cobranza;
- la consulta de servicio que usan el SPI y LabControl.

Así la regla no se copia en tres sistemas, que es como suelen aparecer las diferencias.

| Estado | Cuándo | Efecto |
|---|---|---|
| Al día | Sin facturas vencidas | Opera normalmente |
| Vencido en plazo de gracia | Vencida hace menos o igual que los días de gracia del cliente | Opera; el cliente recibe el recordatorio con los días que le quedan |
| Bloqueado | Mora mayor que los días de gracia, o saldo mayor que el cupo | El ERP no confirma pedidos ni emite facturas; el SPI y LabControl no crean ni aprueban pedidos |
| Bloqueado con excepción | Bloqueado, con excepción vigente (máximo 30 días, motivo, jefe contable) | Opera hasta el fin de la excepción |
| Cartera castigada | Marca del jefe contable con motivo | Bloqueo total; no admite excepciones y revoca las vigentes |

Las notas de crédito no se bloquean: reducen la deuda. El bloqueo se decide **a la fecha de hoy**, no a la del documento: fechar un documento hacia atrás o hacia adelante no lo esquiva (ERP-010).

## 2. Qué se construyó

| Pieza | Sistema | Detalle |
|---|---|---|
| Política por cliente | ERP | Días de gracia (30 por omisión), cupo opcional y correo de cobranza; solo el jefe contable los cambia, con motivo auditado |
| Bloqueo en la base | ERP | Disparadores al confirmar un pedido de venta y al emitir una factura (`ERP_CREDIT_BLOCKED`) |
| Excepciones | ERP | Tabla inalterable salvo la revocación con motivo; máximo 30 días |
| Cartera castigada | ERP | Marca con motivo, quién y cuándo; levantarla exige motivo. El asiento contable del castigo queda para la política del FBOH |
| Cobranza automática | ERP | Proceso diario 08:15: estado de cuenta al cliente el primer día de mora y luego cada 7 días; aviso interno a Ventas y Contabilidad de los bloqueados y de los clientes sin correo |
| Bandeja de correo | ERP | Inalterable; en el prototipo el envío es **simulado** (el transporte real se configura en producción) |
| Consulta de servicio | ERP | `GET /v1/service/credit-status` con una clave por sistema; cada consulta queda registrada y visible en la ficha del cliente |
| Aprobación del pedido sugerido | LabControl | Consulta el crédito antes de enviar al SPI; si está bloqueado no aprueba y muestra el motivo; guarda lo que respondió el ERP |
| Creación de pedidos | SPI | `createOrder` (pantalla del SPI y puente de LabControl) consulta el crédito; **apagado por omisión** (`ERP_CREDIT_CHECK_ENABLED`) |

**Si el ERP no responde:** LabControl y el SPI **permiten** el pedido y lo registran. Los clientes son laboratorios clínicos, y una caída del ERP no debe dejar a los pacientes sin reactivos. Solo se bloquea cuando el ERP responde "bloqueado".

## 3. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | ERP: 9 archivos, **84 pruebas** (5 de crédito), en 6 órdenes aleatorios | 84/84 PASS | `evidencias/credito/OQ-ERP-CRE_vitest_api_20261122T184500.json`, `evidencias/credito/OQ-ERP-CRE-QA_tipos_orden_aleatorio_20261122T184500.log` |
| OQ | LabControl: 104 pruebas (3 de crédito contra un ERP simulado) | 104/104 PASS | `saas_consumibles/validacion/evidencias/credito/OQ-LC-CRE_vitest_api_20261122T184500.json` |
| OQ | SPI: consumibles y puente, 64 pruebas (3 de crédito) | 64/64 PASS | `saas_consumibles/validacion/evidencias/credito/OQ-LC-CRE_jest_spi_20261122T184500.json` |
| OQ | Recorrido de punta a punta ERP ↔ LabControl con claves reales en local | PASS | `evidencias/credito/*.png` |
| OQ | Verificación en la base: estados, excepción, correos, consultas, bloqueo aunque se salte la API, correo inalterable, disparadores activos | PASS | `evidencias/credito/OQ-ERP-CRE-DB_verificacion_base_20261122T184500.log` |

**Recorrido:**

1. La automatización envía 3 estados de cuenta (simulados), avisa de 2 clientes bloqueados y de 1 sin correo.
2. Ventas intenta confirmar un pedido de Hospital del Valle, que tiene 94 días de mora: la base lo impide.
3. Laboratorio Clínico Andino (48 días de mora) intenta aprobar su pedido en LabControl: el ERP responde "bloqueado" y el pedido no sale.
4. El jefe contable autoriza una excepción de 7 días con motivo.
5. LabControl reintenta: el pedido llega al SPI (Nº 9002). La ficha del cliente en el ERP muestra las dos consultas de LabControl: bloqueado y luego permitido.

## 4. Hallazgos durante la construcción

- **Fecha de evaluación (ERP-010):** la primera versión evaluaba el crédito a la fecha del documento. La prueba automática mostró que una factura con fecha posterior ignoraba una excepción vigente hoy. Se corrigió en una migración nueva, porque una migración aplicada no se edita: el crédito se decide a la fecha actual.
- **Orden de los controles:** al confirmar un pedido, primero se valida que haya existencias y después el crédito. Un pedido sin existencias muestra ese motivo antes que el del crédito.

## 5. Riesgos

Nuevos R-32 a R-35 (VAL-ERP-03):

- bloqueo indebido de un cliente al día;
- falla del ERP que detiene pedidos clínicos;
- la verificación del SPI encendida antes de tiempo;
- correos de cobranza enviados a un destinatario equivocado.

## 6. Pendientes diferidos

1. Transporte real del correo (Gmail de Workspace) con remitente de Cobranzas. Plantilla aprobada por Finanzas.
2. Asiento contable del castigo y provisión de cartera, según la política del FBOH y la LRTI.
3. Activar la verificación en el SPI (`ERP_CREDIT_CHECK_ENABLED=true`) cuando el ERP esté en producción, con la clave en Secret Manager.
4. Cargar los días de gracia y los cupos reales por cliente (Finanzas y Comercial).

## 7. Cierre

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Finance Business Operations Head | | | |
| Jefe Comercial | | | |
