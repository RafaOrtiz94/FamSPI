# FAM ERP · Pendientes para la siguiente sesión

Fecha de corte: 22/11/2026. Documento interno de continuidad (TI). Repositorio de trabajo: `PROYECTOS/fam-erp`. Sigue **sin git**: crear el repositorio y hacer el primer commit está pendiente de autorización.

## 1. Estado al cierre

| Área | Estado | Referencia |
|---|---|---|
| Fases 0 a 2 (núcleo contable, auxiliares, tesorería, activos, cierre) | Construidas en el prototipo | FASE_1, FASE_2 |
| Fase 3 (facturación electrónica) | Parcial: XML sin firma, sin envío al SRI | FASE_3 |
| Fase 4 (inventario por lote, GxP) | Construida | FASE_4 |
| Fase 5 (compras con el SRI, órdenes de compra, ventas) | Construida contra un SRI simulado | FASE_5 |
| Crédito y cobranza (ERP, LabControl y SPI) | Construido; verificación del SPI apagada por omisión | FASE_5_CREDITO, CC-ERP-009 |
| Equivalencias (determinaciones) y controles ARCSA de producto y lote | Construido | FASE_5_EQUIVALENCIAS_ARCSA, CC-ERP-010 |
| Reserva en tiempo real y aprobación de crédito de pedidos | Construido | FASE_5_RESERVAS_Y_FLUJO, CC-ERP-011 |
| Aprobación de comprobantes al SRI, retención (07) y guía de remisión (06) | Construido | FASE_5_APROBACION_SRI, CC-ERP-012 |
| Automatizaciones | 14 procesos | registry.ts |
| Validación | Paquete v0.10, 105+ requisitos, 101 pruebas automáticas en 12 archivos, migraciones ERP-001 a ERP-020 (ERP-020 aún sin registro en el paquete) | `validacion/entregables` |
| Documento del proyecto | v0.7, planteado como desarrollo desde cero, con las pantallas como diseño propuesto | `FAM-ERP_Proyecto_v0.7` |

## 1b. Avance 23/11/2026 (sin documentar todavía en el paquete VAL-ERP)

Hecho y probado (111/111 pruebas, orden de archivos aleatorio, semillas 1–4) y recorrido en la interfaz local:

- **ERP-020 · Unidad de facturación por línea**: el mismo reactivo se vende por determinaciones o por kits completos.
- **ERP-021 · Envío al SRI con reintentos y corrección** (ficha técnica offline v2.32):
  - Recepción → autorización, con espera creciente si no hay conexión. EN PROCESAMIENTO (70) no se reenvía. 43 pasa a consultar la autorización.
  - DEVUELTA o NO AUTORIZADO: se avisa a quien lo preparó y al jefe contable. Quien lo preparó pulsa «Corregir» (misma clave de acceso y secuencial; la versión anterior queda archivada sin poder alterarse). Al aprobar la corrección, el sistema lo reenvía solo.
  - Impedimentos (2, 10, 27, 28, 37, 46, 56, 57, 63): se resuelven con el SRI y el jefe contable usa «Reintentar envío».
  - Verificación previa antes de enviar a aprobación: totales (52), fecha de la guía (82), fecha extemporánea (65), estructura XSD y datos del emisor.
  - Automatización `sri_emit` cada 5 minutos, con alerta si pasan 24 horas sin respuesta.
  - Evidencias en `validacion/evidencias/envio_sri/` (01 rechazada 52, 02 en corrección, 03 reenviada y autorizada en versión 2, 04 lista).
- **ERP-022 · Listas de precios diferenciadas (estilo Oracle)**:
  - Cada cliente tiene una lista; si no tiene, usa la lista por omisión.
  - El pedido toma el precio de la lista, bloqueado en la línea. Ventas no puede digitar otro precio (409 SO_PRICE_LIST). Un producto sin precio en la lista no se pide (SO_NO_PRICE).
  - Al cambiar la lista del cliente, el mismo producto sale con el otro precio en los pedidos nuevos; los registrados no cambian.
  - Vigencias con historial: un precio nuevo cierra el anterior. Los precios no se editan ni se borran.
  - Precio por kit y por determinación (si falta, se deriva del kit).
  - Solo el jefe contable crea listas, registra precios y asigna listas.
  - Pantallas: /ventas/listas-precios. Evidencias en `validacion/evidencias/listas_precios/`.
- **Seguridad del ambiente**: la URL de recepción del SRI se deriva de la URL de autorización configurada, para no enviar nunca a un SRI distinto del que se consulta. Se agregó SRI_RECEPTION_URL al `.env` local.

Pendiente de esta línea:

- Documentar ERP-020/021/022 en el paquete: FASE, requisitos, CC-ERP-013+, riesgos, DQ y regenerar v0.11.
- Escalas de precio por volumen.
- Contrato del cliente (venta / comodato / alquiler / reactivo por equipo / costo por resultado reportable (CPR)), comodato de equipos, rentabilidad por contrato, facturación recurrente del alquiler, CPR con datos de LabControl y compromiso de consumo mínimo.
- Corrección de la cabecera de la guía desde la interfaz (la API PATCH /waybills/:id existe; falta el formulario).

### Datos de etiqueta del lote para Calidad (ERP-023 + corrección ERP-024) · 23/11/2026
- Pedido de Calidad: registro sanitario, fecha de elaboración, caducidad (envase primario o secundario) y temperatura de almacenamiento.
- Ya existía: registro sanitario por producto (bloquea recibir/despachar), caducidad por lote, temperatura como texto libre.
- Nuevo: lote guarda elaboración, caducidad primario y secundario (rige la más próxima), RS impreso en la etiqueta, temperatura de llegada y GTIN.
  Producto: rango °C numérico + `label_check`. Ubicación: rango °C.
- La base impide liberar si falta un dato, el RS de la etiqueta no coincide, llegó fuera de rango o la elaboración es incoherente;
  e impide ubicar un producto con rango en una ubicación fuera de su rango.
- Automatización: lectura del código GS1 de la caja (DataMatrix/GS1-128: AI 01, 10, 11, 17) en la recepción; GTIN contra la equivalencia "GTIN".
- Pruebas: etiqueta_lote.test.ts (5) · suite 116/116. Evidencia: validacion/evidencias/etiqueta_lote/01–05.
- Demo local: rangos 2–8 °C en todos los productos y cámaras, `label_check` encendido; GTIN demo 07613336088001 en GLUC3-800; OC-2 recibida (lote GL3-2609 liberado).
- Pendiente: confirmar con Calidad si la temperatura de llegada es obligatoria para todo producto y qué hacer con el registrador de datos (data logger).

### Revisión fase por fase frente a ERP comerciales (SAP B1, Business Central, Odoo, Oracle) · 23-24/11/2026
Pedido del usuario: revisar desde la fase 0 hasta la última, encontrar faltantes y oportunidades, e implementarlos. Todo local, sin commit.

| Fase | Faltante frente a ERP comerciales | Implementado | Migración · pruebas · evidencia |
|---|---|---|---|
| 0 Núcleo | Adjuntos de respaldo; cambio obligatorio de contraseña temporal; restablecimiento por TI; cierre por inactividad | Adjuntos inmutables con SHA-256 (anular con motivo) en asientos, comprobantes, órdenes, documentos de inventario, lotes, activos y extractos; contraseña ≥12 con letras y números; sesión se cierra a los 30 min | ERP-025 · fase0_adjuntos_contrasenas (5) · evidencias/fase0_mejoras 01-04 |
| 1 Contabilidad | Asientos recurrentes; reversa automática de provisiones; presupuesto vs real; cierre anual | Plantillas desde un asiento ("Repetir cada mes") y job diario; marca de reversa automática + job; presupuesto por cuenta/CC con versión y aprobación (C16), informe mes/acumulado con favorable/desfavorable; asiento de cierre en período 13 | ERP-026 · fase1_planificacion (4) · evidencias/fase1_mejoras 01-05 |
| 2 Auxiliares, tesorería, activos | Propuesta de pagos (payment run) y archivo bancario; control del cambio de cuenta bancaria; baja/venta de activos | Propuesta por vencimiento → pagos en borrador → CSV para banca solo con pagos aprobados; aviso al jefe por cambio de cuenta; baja/venta con utilidad/pérdida y bloqueo de depreciación posterior | ERP-027 · fase2_pagos_y_bajas (4) · evidencias/fase2_mejoras 01-04 |

| 3 Facturación SRI | ATS mensual; envío del comprobante autorizado al cliente | ATS (compras con retenciones, ventas por cliente, ventas por establecimiento) con vista previa y avisos; correo al cliente al quedar AUTORIZADO + reenvío manual; aviso si el cliente no tiene correo | ERP-028 · fase3_ats_envio_cliente (3) · evidencias/fase3_mejoras 01-02 |
| 4 Inventario | Reabastecimiento (punto de pedido, máximo, plazo, proveedor) | Cobertura con consumo real 90 días, disponible y en camino; sugerencia → órdenes de compra por proveedor al último costo; aviso diario a Compras | ERP-029 · fase4_reabastecimiento (2) · evidencias/fase4_mejoras 01-03 |
| 5 Compras y ventas | Cotización/proforma al cliente | Precio de la lista, validez, enviada (inmutable), aceptada → pedido con precio pactado, rechazo con motivo, vencimiento automático, tasa de cierre, proforma imprimible | ERP-030 · fase5_cotizaciones (2) · evidencias/fase5_mejoras 01-04 |
| 6 Corte de Oracle | Herramientas de migración y conciliación paralela | Mapeo Oracle→ERP (CSV), saldos iniciales con validación en seco y apertura en borrador, conciliación mensual inmutable con huella del archivo y criterio "dos cierres seguidos sin diferencias" | ERP-031 · fase6_corte_oracle (3) · evidencias/fase6_mejoras 01-02 |

Suite: 139/139 (22 archivos, 3 órdenes aleatorios). Automatizaciones: 18.
Pendiente de validar con el asesor tributario: estructura del ATS (incluido si van o no las ventas electrónicas en detalle) y en el DIMM del SRI. Formato del archivo bancario: CSV genérico hasta contratar la banca electrónica.
Demo adicional: cuentas bancarias de 2 proveedores; planificación de GLUC3-800 y REAC-GLU-500 → OC-3 en borrador; cotización CT-1 aceptada → PV-7; mapeo Oracle ficticio (40 cuentas) y conciliación de noviembre con 2 diferencias (comisión bancaria).
(Fases 0-2: suite 129/129 al terminar la fase 2.) Usuario demo nuevo: prueba.asistente@famerp.test (contraseña propia, no la de demo).
Demo: presupuesto 2026 aprobado; asiento recurrente "Provisión mensual de servicios básicos e internet"; propuesta PP-1 con 2 pagos aprobados.
Revisión completa de las fases 0 a 6. Siguiente: actualizar el paquete de validación (VAL-ERP) con ERP-020 a ERP-031 y decidir el bloque contratos/comodato.

### Integración con el SPI y LabControl: reabastecimiento y cotizaciones (ERP-032 + corrección ERP-033) · 24/11/2026

Pedido del usuario: el reabastecimiento debe usar los datos del SPI y de LabControl, y las cotizaciones deben conectarse a las ofertas del SPI. Decisiones del usuario: **el SPI manda y el ERP refleja**; construir con datos simulados y medir con datos reales en solo lectura.

| Parte | Qué hace | Dónde |
|---|---|---|
| Ofertas → cotizaciones | La oferta enviada, aceptada o rechazada en el SPI aparece como cotización "SPI", que nadie edita en el ERP (trigger `ERP_QUOTE_FROM_SPI`). Aceptada: queda aceptada **sin pedido** (es un contrato anual), sus precios pasan a la lista de contrato `SPI-<RUC>` del cliente (manda sobre su lista general en `list_price`) y su cantidad anual entra como demanda. Las filas en 0 del catálogo del equipo no se reflejan; las que no tienen equivalencia se avisan. | `fam-erp/migrations/ERP-032`, `ERP-033`, `apps/api/src/modules/integration.routes.ts`, `pages/Quotes.tsx`, `pages/Prices.tsx` |
| Pronóstico por cliente | Prioridad por cliente: consumo real en LabControl (menos el stock del laboratorio sobre 30 días) > ritmo de despacho del contrato del SPI > oferta aceptada (contrato nuevo sin despachos) > despachos del ERP. El saldo del contrato es tope. Se suma lo firme: pedido en el SPI y no despachado, y pedidos aprobados en LabControl sin enviar. La pantalla muestra de dónde sale cada número y una confianza. | `stock.routes.ts` (`demandForecast`), `pages/Replenishment.tsx` |
| SPI | `/internal/erp/v1/offers` y `/demand`, solo lectura, firma HMAC, **apagado por omisión** (`ERP_BRIDGE_ENABLED`, `ERP_BRIDGE_HMAC`). | `FamSPI/backend/src/modules/erp-bridge/` (+ prueba jest), montado en `registerRoutes.js` |
| LabControl | `GET /v1/service/erp-demand` con `x-service-key` = `ERP_PULL_KEY` (sin clave responde 404). | `fam-labcontrol/apps/api/src/modules/service.routes.ts` (+ `test/erp-demand.test.ts`) |
| Automatización | `spi_labcontrol_sync` cada 60 min (19 automatizaciones); avisa códigos sin equivalencia y fallas. Variables del ERP: `SPI_ERP_BRIDGE_URL/HMAC`, `LABCONTROL_ERP_URL/KEY`. | `jobs/registry.ts` |

**Medición en producción (24/11/2026, `BEGIN READ ONLY` + `ROLLBACK`, nada escrito):**
- Las consultas del bridge corren sobre el esquema real: 15 ofertas (14 enviadas, 1 rechazada, **ninguna aceptada todavía**), solo 7 con RUC del cliente; 1.271 filas, de las cuales solo 35 tienen cantidad > 0.
- Los **9 expedientes registrados no tienen cliente, Business Case ni fin de contrato**: el bridge se ajustó para entregarlos igual (identificados por el proceso).
- Backtest con 552 líneas despachadas (ene-oct 2026), 10 cortes, horizonte 60 días, por producto: solo historial WAPE 79 % / sesgo −50 %; **historial + lo pedido y no despachado: WAPE 67 % / sesgo −11 %** (adoptado); repartir el saldo del contrato en el tiempo: WAPE > 50.000 % (descartado: los topes superan con mucho el consumo real).
- LabControl y las ofertas aceptadas no se pudieron medir: aún no hay datos reales.

Pruebas: ERP 144/144 (23 archivos, 3 órdenes aleatorios) · LabControl 106/106 · SPI bridges 30/30. Evidencias: `validacion/evidencias/integracion_spi_labcontrol/` (01 a 05). Demo local con SPI y LabControl simulados: `node scripts/fake-spi-lc.ts` (puerto 8197) y la API con las cuatro variables.

**Para que funcione con datos reales hace falta (decisiones/datos):**
- Ligar cada expediente de consumibles a su cliente (`client_id`) y fecha de fin en el SPI; hoy están vacíos.
- RUC del cliente en las ofertas (8 de 15 no lo tienen) y equivalencias de productos SPI → ERP (alias `SPI` o `SPI_CATALOG`).
- IVA de las líneas reflejadas: hoy se usa el código 4 (15 %) por omisión; confirmar el IVA de reactivos y consumibles con el asesor tributario.
- Activar en producción: `ERP_BRIDGE_ENABLED` en el SPI y `ERP_PULL_KEY` en LabControl, con las claves en Secret Manager.

### Contratos, entregas parciales, comodato por determinación y determinación efectiva, pedidos por origen e inventario en tiempo real (ERP-034) · 24/11/2026

| Requerimiento del usuario | Solución | Dónde |
|---|---|---|
| Contrato público: una sola factura, entregas parciales | `erp_sales.contracts` con líneas contratadas; cada entrega es un pedido del contrato que descuenta del saldo (la base impide superar lo contratado: `ERP_CONTRACT_EXCEEDED`). Facturación `single`: una factura por lo contratado; las entregas hechas y las siguientes quedan facturadas con ella. También `per_delivery`. | `migrations/ERP-034`, `contracts.routes.ts`, `pages/Contracts.tsx` |
| Centro de costos para el control | Al activar el contrato (jefe contable, nunca quien lo registró) se crea su centro `CT-<id>`. El despacho lleva el centro en el costo de ventas y la factura en el ingreso. Rentabilidad: facturado, costo del reactivo, costo de los incluidos, margen y % de incluidos sobre lo facturado. | `stock.routes.ts` (stockEntry), `fiscal.routes.ts` (línea de ingreso), `loadContract` |
| Comodato por **determinación** | El reactivo se factura por determinaciones; calibradores, controles y materiales son líneas "incluidas" (precio 0 obligatorio, no salen en la factura, su costo carga al contrato). Se mantiene el saldo del cliente en determinaciones (kits completos). | `contract_lines.role`, `order_lines.bundled` |
| Comodato por **determinación efectiva** | Todo se entrega sin facturar; cada mes se registran las determinaciones efectivas (LabControl, LIS o manual con respaldo) y se factura efectivas × precio. Indicadores: eficiencia (efectivas / capacidad entregada) y costo por determinación efectiva. Lo facturado no se modifica (nota de crédito). | `effective_reports`, `PUT /contracts/:id/effective/:period`, `POST …/invoice` |
| Pedidos diferenciados LabControl / SPI / ERP | `orders.origin` + `external_ref` único (reintentar no duplica). `POST /v1/service/orders` (`x-service-key`): del SPI entra confirmado y separado (o espera crédito); de LabControl entra en **borrador** con aviso a Ventas para revisar y confirmar. Si el cliente tiene un solo contrato activo con esos productos, el pedido va a ese contrato con sus precios. Lista de pedidos con filtro por origen. | `orderService.routes.ts`, `pages/Commerce.tsx` |
| Inventario en tiempo real antes de pedir y facturar | `GET /v1/service/availability`: se calcula en cada consulta en la misma base que despacha (sin caché, `Cache-Control: no-store`), descuenta reservas, muestra en camino y próxima llegada. El SPI (comercial) y el ERP ven cantidades; **LabControl solo ve estado** (disponible, parcial, bajo pedido, sin stock) y fecha estimada. Cada consulta queda registrada. Ficha del contrato y factura única muestran la disponibilidad de lo pendiente. | `availability.ts`, `erp_ops.availability_checks` |

Pruebas: 150/150 (24 archivos, 6 órdenes aleatorios; `contratos_comodato.test.ts` con 6 casos). Se corrigió una prueba frágil de `equivalencias.test.ts` que dependía del orden alfabético de cuentas. Evidencias: `validacion/evidencias/contratos_comodato/` (01 a 05). Demo: contratos SIE-HDV-2026-014 (público, determinación, factura única) y DE-CSR-2026 (determinación efectiva, noviembre 1.480 det facturadas), pedidos PV-10 (LabControl) y PV-11 (SPI). Para la demo el API se levantó con una clave de servicio `spi` adicional solo en el proceso (no está en `.env`).

**Por validar / decidir:**
- **Contable (FBOH):** con factura única antes de entregar todo, hoy el ingreso se reconoce al facturar. Según NIIF 15 lo no entregado podría ir a un pasivo de contrato (ingreso diferido) y reconocerse con cada entrega.
- **Costo del equipo en comodato:** la depreciación del analizador aún no se carga al centro de costo del contrato (activo fijo → centro). Es el siguiente paso para la rentabilidad completa.
- **Determinaciones efectivas:** LabControl registra kits abiertos, no resultados de pacientes; la fuente real es el LIS. Definir de dónde se toma el dato mensual.
- **Conexión del lado del SPI y LabControl:** hoy LabControl envía sus pedidos al SPI. Decidir si pasan a enviarse al ERP (`/v1/service/orders`) y si el SPI consulta `/v1/service/availability` antes del pedido del comercial (detrás de un flag apagado).
- **IVA** de las líneas que llegan por servicio: código 4 (15 %) por omisión; confirmar con el asesor tributario.

## 2. Decisiones que esperan respuesta del usuario

1. **Aprobación de pedidos:** ¿solo los clientes con mora pasan por aprobación (así está construido) o todo pedido?
2. **Cartera castigada:** hoy no se registran sus pedidos ni se aprueban (decisión de CC-ERP-009). El usuario pidió que "pase a aprobación": confirmar si se mantiene el rechazo.
3. **Quién emite la factura:** se propuso que la prepare facturación (contador) y no ventas. Hoy ventas la solicita desde el pedido y el jefe contable la aprueba.
4. **Integración con el SPI** (despacho → expediente y acta con QR → recepción → ERP): construirla en el staging local del SPI con la bandera apagada.
5. **Propuestas de usuarios y permisos:**
   - cambio obligatorio de la contraseña temporal;
   - nadie cambia su propio rol, con motivo;
   - doble factor para calidad;
   - revisión trimestral de accesos.
6. **Propuestas ARCSA:**
   - rol de responsable técnico;
   - responsable del retiro de mercado;
   - tecnovigilancia por lote;
   - política de retención (un año después de la expiración o cinco años).
7. **Git:** autorizar `git init` y el primer commit de `fam-erp`, para que las ejecuciones dejen de ser preliminares.

## 2b. Comparativo con ERP comerciales (22/11/2026)

- **Documento:** `FAM-ERP_Comparativo_ERP_comerciales_v1.0` (generador `comparativo/gen_comparativo.py`).
- **Ya aplicado:** unidad de facturación por línea (ERP-020): por determinaciones o por kits completos. Las líneas anteriores quedan con unidad nula y se interpretan por el producto.
- **Mejoras propuestas, pendientes de decisión:**
  1. Contrato del cliente: modalidad, precios por determinación o kit y saldo contractual con el SPI.
  2. Comodato de equipos: activo serializado en poder del cliente, acta, mantenimiento y renovación.
  3. Rentabilidad por contrato.
  4. Alquiler con facturación recurrente.
  5. Costo por resultado reportable con datos de LabControl.
  6. Compromiso mínimo de consumo.
  7. Precios por volumen.
- **Recomendación:** construir 1 a 3 como un solo bloque.

## 3. Faltantes técnicos (por construir)

### SRI
- [ ] Firma XAdES-BES y envío al SRI al aprobar. Requiere el certificado de la empresa; la consulta de autorización ya existe.
- [ ] Validación contra los XSD oficiales: factura 1.1.0, nota de crédito 1.1.0, retención 2.0.0 y guía 1.1.0.
- [ ] Validar el catálogo de retenciones con el asesor tributario. Las fuentes difieren: 312 al 1,75 % o 2 %, 307 al 2 % o 3 %, 303A al 3 % o 5 %.
- [ ] Nota de débito (05) y liquidación de compra (03) con el mismo flujo de aprobación.
- [ ] RIDE imprimible de la retención y de la guía.
- [ ] Registro contable de notas de crédito y retenciones **recibidas** (URS-ERP-SRI-R-006).
- [ ] Prueba contra el servicio real del SRI (URS-ERP-SRI-R-007).
- [ ] ATS.

### SPI e integraciones
- [ ] El despacho del SPI rechaza enviar más de lo pendiente (`DISPATCH_EXCEEDS_REMAINING` en `consumableFiles.service.js`), así que no registra el kit completo. Aplicar la regla de equivalencias del ERP.
- [ ] Pedido SPI → ERP por API (reserva y crédito); despacho ERP → SPI (expediente y acta); recepción SPI → ERP.
- [ ] Activar `ERP_CREDIT_CHECK_ENABLED` en el SPI solo cuando el ERP esté en producción, con la clave en Secret Manager.
- [ ] Fase 1: puente con Oracle (AuditERP), saldos iniciales y conciliación. Fase 6: corte de Oracle (requiere Oracle real).

### Contables (FBOH)
- [ ] Plan de cuentas oficial; cuentas definitivas de "inventario en poder de clientes", retenciones por pagar y bonificación.
- [ ] Política del castigo de cartera y de la provisión.
- [ ] Política de costeo; días de gracia y cupos reales por cliente.

### Producción
- [ ] Transporte real del correo de cobranza (Gmail de Workspace) y plantilla aprobada.
- [ ] Ambiente de staging, IQ y OQ formal sobre una versión etiquetada; respaldo y restauración.
- [ ] Liquidación de importación, comodatos serializados por equipo.

## 4. Observaciones conocidas

| Código | Observación |
|---|---|
| OBS-ERP-001 | Ventas ve el enlace a la factura del pedido, pero su rol no abre la pantalla del comprobante |
| — | Tras recompilar la web con una pestaña abierta, la página puede quedar en blanco hasta recargar (solo en desarrollo) |
| — | La pantalla de inicio de módulos tiene "Cerrar sesión" como botón de icono (en las pruebas de navegador: `getByRole('button', { name: 'Cerrar sesión' })`) |

## 5. Entorno local para retomar

| Servicio | Cómo |
|---|---|
| Base | PostgreSQL 17 local en el puerto 5555 (`psql` en `C:/Program Files/PostgreSQL/17/bin`) |
| API | `npm run dev:api` en `fam-erp` (puerto 8195, se recarga sola) |
| Web | Vista previa de la compilación en el puerto 4185 (`npx vite build` en `apps/web`) |
| SRI simulado | `node scripts/fake-sri.ts .demo-sri 8199` en `apps/api` |
| LabControl | API 8091 y web 4175; claves de crédito en `.env`: `ERP_CREDIT_URL` y `ERP_SERVICE_KEY` |
| SPI y LabControl simulados | `node scripts/fake-spi-lc.ts` en `fam-erp` (puerto 8197) y la API con `SPI_ERP_BRIDGE_URL=http://127.0.0.1:8197/spi SPI_ERP_BRIDGE_HMAC=demo-spi-erp-hmac LABCONTROL_ERP_URL=http://127.0.0.1:8197/lc LABCONTROL_ERP_KEY=demo-lc-erp-key` |

**Usuarios y datos de la demo:**
- Usuarios `prueba.<rol>@famerp.test`. La contraseña de la demo solo está en el entorno local.
- El jefe contable y TI piden doble factor. Para la demo se restablece con `UPDATE core.users SET mfa_enabled=false, mfa_secret_enc=NULL WHERE email=...` y el código se calcula del secreto que muestra la pantalla.
- Siembra completa: `bash scripts/dev-local.sh`. En la base local hay además datos de las demostraciones: pedidos PV-1 a PV-6, el producto GLUC3-800 y comprobantes 5 a 7.

**Pruebas:**
- `npx vitest run` en `apps/api`.
- Siempre repetir en orden aleatorio con `--sequence.shuffle.files --sequence.seed=N`, de 1 a 6.

**Regenerar entregables:**
- `python validacion/scripts/generar_paquete.py --version X`;
- `python proyecto/gen_proyecto.py`;
- exportar a PDF con Word (COM). LibreOffice falló en esta máquina.

## 6. Reglas que siguen vigentes

- Las migraciones aplicadas no se editan: cada corrección va en una migración nueva.
- Nada se despliega ni toca producción sin confirmación. En el SPI, todo cambio queda detrás de una bandera apagada y se prueba en el staging local.
- La evidencia no se fabrica: cada hallazgo se registra como DEV-ERP-NNN o como corrección en una migración.
- Responder en español. Credenciales nunca en documentos ni en el código.
