# Registro · Venta por equivalencias y revisión regulatoria (ARCSA, SRI, LOPDP)

| Campo | Valor |
|---|---|
| Fechas | 22/11/2026 (prototipo) |
| Solicitud | Revisar todas las etapas, flujos, usuarios y permisos del ERP para alinearlos con ARCSA y otras entidades. Facturar por equivalencias: un kit de N determinaciones se despacha completo, se factura lo pedido y el sobrante queda en el laboratorio |
| Decisiones de TI | (1) El sobrante queda como **saldo del cliente** y se descuenta del siguiente despacho; al cerrar el contrato se bonifica. (2) Mientras está en el laboratorio es **inventario en poder del cliente**. (3) Se corrigen ya las brechas **ARCSA de producto y lote**; las de usuarios, responsable técnico y guía de remisión quedan propuestas |
| Versión | `fam-erp` sin commit: migraciones ERP-011 a ERP-014, módulos de inventario y ventas, pantallas de productos, despacho, devoluciones, trazabilidad del lote y pedido de venta |
| Estado | **Construido y probado en el ambiente local** |

## 1. El problema de las equivalencias

Ejemplo real de presentación: **Roche GLUC3 Glucose HK Gen.3, cobas c pack de 800 determinaciones** (ref. 04404483190).

- El contrato pide **2.000 determinaciones**. El cassette no se divide, así que salen **3 packs = 2.400 det**.
- La factura dice **2.000 det** al precio por determinación.
- Quedan **400 det** en el laboratorio sin facturar.

**Qué existía:**
- El SPI rechaza despachar más de lo pendiente (`DISPATCH_EXCEEDS_REMAINING` en `consumableFiles.service.js`), así que no puede registrar los 3 packs que realmente salen.
- El ERP solo conocía kits enteros.
- El sobrante no quedaba en ninguna parte.

## 2. La solución: un solo dato para el usuario

El usuario escribe **las determinaciones que pide el cliente**. El sistema calcula y muestra, antes de guardar:

| Pedido | Saldo del cliente | Se despachan | Factura | Nuevo saldo |
|---|---|---|---|---|
| 2.000 det | 0 | **3 packs** (2.400 det) | 2.000 det | 400 det |
| 1.600 det | 400 | **2 packs** (1.600 det) | 1.600 det | 400 det |
| 300 det | 400 | **ningún pack** | 300 det | 100 det |
| Cierre del contrato | 100 | — | — | 0 (bonificación, con motivo del jefe contable) |

**Lo físico y lo regulatorio:** salen kits completos con su lote, y la trazabilidad del lote es exacta. El saldo del cliente se lleva en un libro inalterable por cliente y producto.

**Lo contable:**
- El despacho carga a costo de ventas los kits que salen.
- El sobrante se reclasifica a **inventario en poder de clientes** (1.1.03.03, borrador), a su costo proporcional.
- Cuando el saldo se usa, vuelve a costo de ventas con la factura que lo consume.
- Así el costo queda junto a su ingreso. Si el FBOH define esa cuenta como cuenta de control por cliente, el asiento lleva al cliente.

**Controles:**
- Dos pedidos del mismo cliente no usan el mismo saldo (bloqueo por cliente y producto).
- El saldo no queda negativo.
- La equivalencia de un producto con pedidos ya no cambia, porque cambiaría el sentido de lo registrado.

## 3. Revisión regulatoria de todas las etapas

**Fuentes leídas y verificadas en su texto:**
- **Res. ARCSA-DE-2026-003-DASP**, normativa de registro sanitario, control y vigilancia de dispositivos médicos. Deroga la ARCSA-DE-026-2016-YMIH.
- **Instructivo externo de BPADT de ARCSA** para comercializadoras de dispositivos médicos y reactivos de diagnóstico in vitro (versión 1.0, publicada como borrador en 2024; se debe confirmar la versión vigente).

| Requisito | Fuente | En el ERP | Estado |
|---|---|---|---|
| Comercializar solo con registro sanitario vigente; la suspensión o cancelación implica el retiro | Res. 2026-003, Disp. General Segunda | Registro, vigencia y estado por producto; sin registro vigente no se recibe ni se despacha (disparador `moves_arcsa_guard`) | ✅ Implementado |
| Conservar la autorización del titular para distribuir | Res. 2026-003, Art. 71 | Referencia y vigencia de la autorización por producto; sin ella no se recibe ni se despacha | ✅ Implementado |
| Software: trazabilidad, estado del producto (cuarentena, aprobado, rechazado), impedir movimientos no autorizados | BPADT, sistemas informáticos 1 a 5 | Lotes en cuarentena, liberación por Calidad, bloqueos en la base, inmutabilidad (Fase 4) | ✅ Implementado |
| Identificación de lote para cada destinatario | BPADT, distribución y transporte | Todo despacho exige cliente destinatario | ✅ Implementado |
| Registros de distribución para recuperar el producto de los clientes; responsable de retiro designado | BPADT, retiro del mercado | Trazabilidad del lote hacia cada cliente, con lista exportable para el retiro | ✅ Trazabilidad · ⏳ responsable designado |
| Devoluciones en área separada bajo el responsable técnico; registro de motivo, investigación y acción | BPADT, reclamos y devoluciones | Área de devoluciones; no se despacha desde ella; Calidad investiga y decide (reintegrar o dar de baja); quien recibe no decide | ✅ Implementado |
| Conservar los documentos un año después de la expiración (cinco años si no expira) | BPADT, documentación | Registros inalterables y sin borrado; falta la política de retención y respaldo firmada | ⏳ Política pendiente |
| Colaborar con la tecnovigilancia y reportar eventos adversos | Res. 2026-003, Art. 70 | No hay registro de eventos asociados al lote | ⏳ Propuesto |
| Responsable técnico: químico farmacéutico o bioquímico farmacéutico | Res. 2026-003, definiciones | El rol "calidad" hace sus funciones, pero no se identifica como responsable técnico | ⏳ Propuesto |
| Temperatura y humedad registradas en almacenamiento y transporte | BPADT | Fuera del ERP (equipos de monitoreo) | ⏳ Fuera de alcance; se puede enlazar |

**Otras entidades:**

| Entidad | Requisito | Estado |
|---|---|---|
| SRI | Factura electrónica con la cantidad y la unidad que se venden (determinaciones) | ✅ La factura dice las determinaciones; firma y envío pendientes (Fase 3) |
| SRI | Guía de remisión para el traslado de la mercadería (los kits físicos con su lote) | ⏳ Propuesto |
| SRI | Comprobantes recibidos y retenciones | ✅ / ⏳ (Fase 5, CC-ERP-008) |
| LOPDP | Mínimo privilegio, autenticación fuerte, registro de accesos y de cambios | ✅ Auditoría y doble factor para jefe contable y TI · ⏳ ver §4 |
| Supercias / NIIF | Plan de cuentas y políticas firmadas | ⏳ FBOH (Fase 0) |
| SERCOP / contratos | Facturar lo contratado (determinaciones) | ✅ Con la equivalencia |

## 4. Revisión de usuarios y permisos

| Hallazgo | Riesgo | Estado |
|---|---|---|
| Bodega y calidad no podían leer los clientes, así que no podían elegir el destinatario de un despacho ni de una devolución | Despachos sin destinatario | ✅ Corregido (DEV-ERP-011), solo lectura y con prueba |
| La contraseña temporal la ve TI y no se obliga a cambiarla en el primer ingreso | No repudio (LOPDP, firma electrónica) | ⏳ Propuesto |
| TI puede cambiar el rol de cualquier usuario, incluido el suyo | Escalamiento de privilegios | ⏳ Propuesto: nadie cambia su propio rol, con motivo obligatorio |
| El doble factor es obligatorio solo para jefe contable y TI | Calidad libera lotes y decide devoluciones (decisión GxP) | ⏳ Propuesto: doble factor para calidad |
| No hay una revisión periódica de accesos | Cuentas activas que ya no corresponden | ⏳ Propuesto: automatización trimestral |
| Ventas ve el enlace a la factura del pedido pero su rol no puede abrirla | Usabilidad | Observación OBS-ERP-001 |

## 5. Validación realizada (preliminar)

| Etapa | Prueba | Resultado | Evidencia |
|---|---|---|---|
| OQ | 10 archivos, **92 pruebas** (8 de equivalencias y ARCSA) en 6 órdenes aleatorios | 92/92 PASS | `evidencias/equivalencias/OQ-ERP-EQ_vitest_api_20261122T200000.json`, `evidencias/equivalencias/OQ-ERP-EQ-QA_tipos_orden_aleatorio_20261122T200000.log` |
| OQ | Recorrido: producto GLUC3 con registro sanitario, pedido de 2.000 det (3 packs, quedan 400), factura en determinaciones, siguiente pedido con saldo, devolución decidida por Calidad, trazabilidad del lote, despacho bloqueado por registro suspendido | PASS tras DEV-ERP-011 a 013 | `evidencias/equivalencias/*.png` |
| OQ | Verificación en la base: pedidos y libro del saldo, asiento de equivalencias, factura, destinatarios, devoluciones, recepción sin registro sanitario y salida del área de devoluciones sin decisión (ambas rechazadas) | PASS | `evidencias/equivalencias/OQ-ERP-EQ-DB_verificacion_base_20261122T200000.log` |

## 6. Desviaciones y hallazgos

- **DEV-ERP-011 (mayor):** bodega y calidad recibían 403 al listar los clientes, y la devolución no se podía registrar en la pantalla. Se les dio acceso de solo lectura, con prueba de regresión.
- **DEV-ERP-012 (mayor):** en el plan de cuentas borrador, el costo de ventas exige centro de costo, y la devolución no lo pedía. Las pruebas usaban una cuenta sin esa exigencia. Ahora la devolución, la baja y la bonificación piden el centro de costo, con prueba de regresión.
- **DEV-ERP-013 (mayor):** al asignar determinaciones a un producto que ya tenía pedidos en kits, esos pedidos se reinterpretaban. Ahora la equivalencia queda fija si el producto tiene pedidos; para otra presentación se crea otro producto.
- **Durante la construcción** (prueba automática, antes del recorrido), dos correcciones en migraciones nuevas, porque una migración aplicada no se edita:
  - ERP-013: la regla de origen y destino no contemplaba la devolución;
  - ERP-014: la guardia de devoluciones no permitía enlazar el documento de la decisión.
- **Formulario de despacho:** ya no ofrece el área de devoluciones (la base igual lo impedía).
- **OBS-ERP-001:** el enlace a la factura que ve ventas.

## 7. Pendientes y propuestas

1. **SPI:** permitir que el despacho registre kits completos por encima de lo pendiente y llevar el sobrante como saldo del cliente, con la misma regla del ERP. Hoy lo impide `DISPATCH_EXCEEDS_REMAINING`. Se hace en el staging local del SPI, con la regla de no tocar producción sin validar.
2. **Usuarios (§4):** cambio obligatorio de la contraseña temporal, nadie cambia su propio rol, doble factor para calidad y revisión trimestral de accesos.
3. **ARCSA:**
   - rol de responsable técnico;
   - responsable de retiro de mercado;
   - registro de tecnovigilancia por lote;
   - política de retención (un año tras la expiración o cinco años).
4. **SRI:** guía de remisión electrónica con los kits y lotes.
5. **FBOH:** política contable del inventario en poder de clientes y de la bonificación.

## 8. Cierre

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| EITOH | | | |
| Responsable técnico | | | |
| Finance Business Operations Head | | | |
| Jefe Comercial | | | |
