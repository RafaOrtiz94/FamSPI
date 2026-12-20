# Guía de uso — Control de consumibles

> **Para quién es esta guía:** asesores comerciales, jefe de operaciones, backoffice comercial, jefe de logística y logística, y para quienes solo consultan: operaciones, gerencia, jefe comercial y jefe financiero.
>
> **Actualizada:** diciembre 2026. Incluye el inventario del ERP, los pedidos en kits o unidades sueltas y la conversión de kits a unidades.

---

## ¿Para qué sirve este módulo?

Cada contrato de reactivos, calibradores, controles y materiales tiene un **máximo**: lo que el cliente puede recibir durante todo el contrato. El Control de consumibles lleva la cuenta de ese máximo, mes a mes, desde que el asesor pide hasta que el cliente confirma que recibió.

En un solo lugar ves:

- cuánto se pidió, cuánto se envió y cuánto queda por enviar;
- qué salió de bodega en cada egreso, con su lote, su código del ERP y el PDF del egreso;
- si el cliente recibió completo o reportó una diferencia;
- si cada egreso ya se facturó.

El ERP sigue siendo el que manda sobre las existencias. SPI no descuenta stock por su cuenta: compara contra el inventario que se sube del ERP cada día y no deja sacar más de lo que hay.

**¿Dónde está?** Menú **Compras y Equipos › Control de consumibles**. El inventario del ERP está en **Compras y Equipos › Inventario de producto**.

---

## El recorrido completo en una mirada

| # | Quién | Qué hace | Dónde en esta guía |
|---|---|---|---|
| 0 | Logística / Operaciones | Sube el inventario del ERP del día y revisa los códigos de cada producto | [Inventario de producto](#0-inventario-de-producto-logística-y-operaciones) |
| 1 | Asesor comercial | Crea el expediente con el business case y lo registra | [Crear el expediente](#1-crear-el-expediente-asesor-comercial) |
| 2 | Asesor comercial | Hace pedidos cuando el cliente los necesita (uno o varios en el mes), en kits completos o, si el ERP la tiene, en unidades sueltas | [Pedidos](#2-hacer-pedidos-asesor-comercial) |
| 3 | Jefe de operaciones | Aprueba o rechaza el excedente y carga los precios | [Excedentes y precios](#3-excedentes-y-precios-jefe-de-operaciones) |
| 4 | Backoffice comercial | Registra el egreso tal como salió en el ERP | [Registrar el egreso](#4-registrar-el-egreso-backoffice-comercial) |
| 5 | Jefe de logística | Arma el pedido con la lista de picking y confirma el despacho | [Despachar](#5-despachar-jefe-de-logística) |
| 6 | Cliente | Confirma desde su celular lo que recibió | [Recepción del cliente](#6-el-cliente-confirma-la-recepción) |
| 7 | Jefe de logística | Resuelve las diferencias que reporte el cliente | [Diferencias](#7-resolver-una-diferencia-jefe-de-logística) |
| 8 | Backoffice comercial | Registra la factura de cada egreso | [Facturar](#8-facturar-el-egreso-backoffice-comercial) |
| 9 | Todos | Consultan saldos, historial y conversiones de kits | [Consultas y control](#9-consultas-y-control) |

---

## ¿Quién hace qué?

| Rol | Puede hacer | Solo consulta |
|---|---|---|
| **Asesor comercial** | Crear y registrar expedientes, hacer pedidos, pedir excedentes, cancelar su pedido mientras no tenga despachos | Saldos e historial de sus expedientes |
| **Jefe de operaciones** | Aprobar o rechazar excedentes, cargar precios, cancelar pedidos o expedientes, revisar códigos del inventario | Todo el módulo, con valores en dinero |
| **Backoffice comercial** | Registrar egresos (con el inventario del día y el PDF) y facturas | Precios y existencias |
| **Jefe de logística** | Confirmar despachos, devolver egresos a backoffice, resolver diferencias, subir el inventario del ERP, revisar códigos | Todo lo operativo |
| **Logística** | Subir el inventario del ERP y revisar códigos | Lo que está por despachar |
| **Operaciones, gerencia, jefe comercial, jefe financiero** | — | Saldos, historial, tablero y, según el rol, valores |

> Cada persona ve primero la bandeja con su trabajo pendiente. Si no tienes nada pendiente, se abre la lista de expedientes.

---

## Palabras que vas a ver

| Palabra | Qué significa |
|---|---|
| **Expediente** | El contrato de consumibles de un cliente: equipos, ítems y máximos. |
| **Máximo** | Lo que el cliente puede recibir de un ítem en todo el contrato. |
| **Saldo / Disponible** | Lo que queda del máximo después de lo ya pedido. |
| **Determinaciones (det)** | Pruebas que rinde un reactivo. Un kit de TSH trae 300 determinaciones. |
| **Kit** | La caja completa como la vende el fabricante (por ejemplo, PRECINORM PUC trae 4 frascos). |
| **Unidad suelta** | Un frasco o pieza que se vende por separado, fuera de su kit. |
| **Código ERP** | El código con que el ERP controla el producto. Un mismo producto puede tener dos: uno para el kit (`3121313122`) y otro para la unidad suelta (`3121313122-FAM`). |
| **Conversión de kits** | Abrir un kit en el ERP: baja 1 kit y suben sus unidades al código de unidad suelta. |
| **Egreso** | La salida de bodega registrada en el ERP, con su número y su PDF. |
| **Despacho** | La salida física hacia el cliente, que confirma logística. |
| **Diferencia** | Lo que el cliente dice que no recibió completo. |
| **Reposición** | Lo que falta por una diferencia; entra solo en el siguiente pedido sin gastar el máximo. |

### ¿En qué están los números?

Las cantidades se guardan en la **unidad base** de cada producto: **determinaciones (det)** en los reactivos y **unidades (u)** en calibradores, controles y materiales. En la **ventana de pedido** los reactivos se muestran solo en kits (sin determinaciones). En el resto de pantallas (historial de pedidos, consumo y saldos, egreso y excedentes para operaciones) el sistema muestra:

- bajo el nombre del ítem, cuánto trae un kit: *"Kit = 300 det"* o *"Kit = 4 u"*;
- bajo cada cantidad, su equivalencia en kits: *"1.854 = 6 kits + 54 det"*, *"5 = 1 kit + 1 u"*;
- en el historial de cada pedido, lo que pidió el asesor: *"Pidió: 1 kit(s)"* o *"Pidió: 4 unidad(es)"*.

---

## 0. Inventario de producto (Logística y Operaciones)

Todo el control depende de que SPI conozca lo que hay en bodega. Por eso hay dos tareas de logística que van antes del resto.

### 0.1 Subir el inventario del ERP cada día

1. Entra a **Inventario de producto** y abre la pestaña **Cargas**.
2. Haz clic en **Seleccionar CSV** y elige el reporte de existencias del ERP del día.
3. Revisa la vista previa: SPI te muestra qué productos cambiaron, cuáles desaparecieron y si falta alguna bodega.
4. Confirma la carga.

![Pestaña Cargas del inventario](img/control-consumibles/v2/g-20-inventario-cargas.png)

**¿Por qué es obligatorio?** Backoffice no puede registrar un egreso con un inventario más viejo que el pedido o que el último egreso. Así nadie saca producto mirando existencias de ayer.

### 0.2 Unir el kit y su unidad suelta (una sola vez por producto)

Cuando el ERP tiene un código para el kit y otro para la unidad suelta, SPI necesita saber que son el mismo producto. Sin eso, el asesor solo puede pedir en kits o determinaciones y no en unidades.

1. En **Existencias**, busca el código (por ejemplo `3121313122`).
2. Abre el código de la unidad suelta (`3121313122-FAM`).
3. Si SPI reconoce el par, verás el aviso amarillo **"Parece la unidad suelta del kit…"** con las **Unidades por kit** ya llenas: las toma del nombre, por ejemplo "4 X 3 ML" = 4 unidades.
4. Revisa que el número sea correcto y haz clic en **Confirmar como unidad suelta**.

![Sugerencia para unir el kit con su unidad suelta](img/control-consumibles/v2/g-22-emparejar-sugerencia.png)

> **Confirma solo si es así.** SPI sugiere el par, pero no lo da por hecho: el código `-FAM` podría usarse para otra cosa. Si el kit no tiene su equivalencia revisada como kit, primero revisa el kit.

Desde ese momento, al abrir el producto ves el total de las dos presentaciones juntas:

![Resumen del producto: kits completos y unidades sueltas](img/control-consumibles/v2/g-23-producto-kits-sueltas.png)

*"5 kits completos + 2 unidades sueltas (= 22 unidades base)"*. Cada código sigue saliendo por separado en el egreso: el resumen es solo para que veas el total.

### 0.3 Alertas

La pestaña **Alertas** reúne los lotes por vencer, los productos sin existencia o bajo el mínimo y los pedidos que no alcanzan a despacharse con lo que hay.

![Alertas del inventario](img/control-consumibles/v2/g-21-inventario-alertas.png)

> El código de unidad suelta en **0** no genera alerta: es normal que esté vacío hasta que se convierta un kit.

---

## 1. Crear el expediente (Asesor comercial)

Al entrar ves tus bandejas (**Borradores**, **Expedientes**) y el botón **Nuevo expediente**.

![Inicio del asesor](img/control-consumibles/v2/g-01-inicio-comercial.png)

### Paso 1 — Abrir el formulario

Haz clic en **Nuevo expediente**.

![Formulario vacío](img/control-consumibles/v2/g-02-nuevo-expediente.png)

### Paso 2 — Leer el business case

Haz clic en **Subir archivo** y elige el Excel del business case resuelto. SPI completa solo:

- **Nombre del proceso**, a partir del nombre del archivo; puedes cambiarlo;
- **Código del proceso**, **Entidad contratante** y **Objeto de contratación**;
- los **equipos vinculados** y las **cantidades máximas** de todas las hojas, incluida Inmunología.

![Business case leído](img/control-consumibles/v2/g-03-bc-leido.png)

**Si el cliente del business case no coincide** con ninguno registrado, verás un aviso amarillo y un buscador. Búscalo por otro nombre o razón social, o usa **Registrar cliente** si de verdad es nuevo.

**Si algunos ítems no coinciden con el catálogo**, al crear el expediente un aviso te dice cuántos y te da ejemplos. Esos ítems no se cargan solos: agrégalos desde el catálogo antes de registrar.

### Paso 3 — Revisar, poner el plazo y registrar

1. Revisa las cantidades máximas por área. Las cajas se pueden corregir en la misma fila.
2. Sube los documentos obligatorios.
3. Llena el **Plazo del contrato** (inicio y fin). **Es obligatorio:** con él SPI calcula el ritmo de consumo y avisa si el saldo se acabará antes de tiempo. Si intentas registrar sin plazo, SPI te lo pide antes de mostrar la confirmación.
4. Haz clic en **Registrar** y confirma.

> **Después de registrar ya no se pueden cambiar** cantidades ni líneas. Los ítems sugeridos que quedaron sin cantidad quedan fuera del control.

![Expediente registrado](img/control-consumibles/v2/g-04-expediente-detalle.png)

---

## 2. Hacer pedidos (Asesor comercial)

**No hay un solo pedido al mes.** Pides cada vez que el cliente lo necesita: puede haber varios pedidos en el mismo mes, y cada uno sigue su propio camino (egreso, despacho, recepción y factura).

![Sección de pedidos del expediente](img/control-consumibles/v2/h-01-pedidos-card.png)

### Paso 1 — Abrir el pedido

Dentro del expediente, haz clic en **Nuevo pedido**. El **Periodo** es el mes en curso; puedes cambiarlo si el pedido corresponde a otro mes.

![Ventana del pedido](img/control-consumibles/v2/g-05-pedido-modal.png)

Para no perderte entre muchos ítems:

- escribe en **Buscar item…** (por ejemplo "TSH");
- elige un área en **Todas las áreas** (Química, Inmunología…);
- **Usar sugeridos** llena cada ítem con lo que falta para cubrir **un mes de consumo**, redondeado a cajas completas.

Columnas: **Disponible** (lo que queda del máximo), **Pendiente** (lo que no se alcanzó a enviar y las reposiciones por diferencias; se suma solo), **Sugerido**, **Bodega** (si hay existencia en el ERP) y **Solicitar**.

**¿Cómo se calcula el sugerido?**

| Parte | De dónde sale |
|---|---|
| Consumo de un mes | El promedio de lo pedido en los últimos meses (sumando todos los pedidos de cada mes). Si todavía no hay al menos dos meses con pedidos: el máximo dividido entre los meses del contrato. |
| − Lo ya pedido este mes | Todo lo que ya pediste en el mes en curso, enviado o no. |
| − Lo pendiente | Lo que quedó sin enviar de meses anteriores. |

Así, un segundo pedido en el mismo mes sugiere **solo lo que falta**, y no se pide dos veces lo mismo. Ejemplo: si TSH consume 300 determinaciones al mes y este mes ya pediste 27, el sugerido es 273.

### Paso 2 — Elegir en qué pides: kits o unidades sueltas

**El kit no se parte.** Un reactivo es como un cartucho de tinta de 5.000 páginas: no se pueden entregar solo 4.000. Por eso:

| Si el producto… | Se pide en |
|---|---|
| no tiene unidad suelta en el ERP (todos los reactivos, la mayoría de calibradores y materiales) | **solo kits completos** |
| tiene unidad suelta en el ERP (por ejemplo, controles de 4 frascos que se venden por frasco) | **Kit** o **Unidad** |

**Ejemplo con unidades:** PRECINORM PUC, **Unidad**, 4. Debajo verás *"Kit de 4 unidades"*.

![Pedido en unidades sueltas](img/control-consumibles/v2/g-06-pedido-unidad.png)

**Ejemplo con kits:** TSH, 2. Debajo verás *"2 kit(s)"*. En la ventana de pedido **no aparecen determinaciones**: los reactivos se ven en kits (Disponible *"6 kits"*, Pendiente y Sugerido en kits) y los productos que se venden por unidad, en unidades. Si escribes más kits de los que caben en el saldo, SPI te deja solo los kits completos que alcanzan.

![Pedido en kits](img/control-consumibles/v2/g-07-pedido-kit.png)

> **¿Por qué a veces dice "Elegir…"?** En productos que se piden en Kit o Unidad, SPI **no elige por ti**: 3 kits son 12 unidades, y esa confusión cuesta caro. Toma lo que pediste la vez anterior; si es la primera vez, tienes que elegir antes de escribir la cantidad.

**Si el saldo no completa un kit** (por ejemplo, quedan 54 det de un kit de 300), verás *"El saldo no completa un kit: pide el kit con Solicitar excedente"*. El último kit se pide como excedente y lo aprueba operaciones.

En el excedente de un producto que no se parte, escribes **Kits adicionales** y SPI te dice cómo queda el pedido: *"El pedido de este ítem será de 7 kit(s). El kit no se parte."*

En el egreso pasa lo mismo: esos productos salen solo en **Kits completos**, y SPI no deja registrar fracciones de kit.

### Paso 3 — Si necesitas más del máximo: pide un excedente

Cuando un ítem llegó a su máximo, verás *"Máximo del contrato alcanzado"*. Haz clic en **Solicitar excedente**, escribe las unidades extra y el **motivo** (mínimo 10 caracteres; lo lee operaciones) y pulsa **Agregar excedente**.

![Solicitar excedente](img/control-consumibles/v2/g-08-excedente.png)

Ejemplo de motivo: *"El hospital amplió la campaña de control renal y duplicó las pruebas de albúmina este mes."*

### Paso 4 — Confirmar y enviar

Haz clic en **Enviar pedido**. La confirmación repite cada ítem **en la presentación que elegiste** (por ejemplo, "PRECINORM PUC: 4 unidad(es); TSH: 1 kit(s)"). Léela antes de confirmar.

![Confirmación del pedido](img/control-consumibles/v2/g-09-pedido-confirmar.png)

> **El pedido no se puede editar.** Puedes cancelarlo mientras no tenga despachos. Si lleva excedente, queda **en espera** hasta que operaciones lo revise.

![Pedido enviado](img/control-consumibles/v2/g-10-pedido-enviado.png)

---

### Canjes: reforzar un ítem con el saldo de otro

Si un ítem se va a quedar corto y otro tiene saldo que no se usará, puedes pedir un **canje** en vez de un excedente:

1. En **Consumo y saldos**, baja hasta **Canjes** y haz clic en **Solicitar canje**.
2. Elige el **ítem que necesitas reforzar** y las **unidades extra**.
3. Agrega los **ítems que cedes** (o usa **Sugerir automáticamente**) hasta que la **Cobertura del valor necesario** llegue al 100 %.
4. Escribe el motivo (ejemplo: *"El cliente consume más ALB2 y no usa CREA"*) y haz clic en **Enviar a aprobación**.

![Sección de canjes](img/control-consumibles/v2/h-05-canjes-panel.png)

![Solicitar canje](img/control-consumibles/v2/h-06-solicitar-canje.png)

> Solo aparecen ítems con precio, porque el canje se hace por igual o mayor valor. Si falta un precio, pídele a operaciones que lo cargue. El canje lo aprueba el jefe de operaciones.

---

## 3. Excedentes y precios (Jefe de operaciones)

![Inicio de operaciones](img/control-consumibles/v2/g-11-inicio-operaciones.png)

### Aprobar o rechazar un excedente

1. Abre la bandeja **Excedentes y canjes** y entra al expediente.
2. Lee el bloque **"Excedente solicitado"**: qué ítems, cuánto y la **nota del asesor** con su motivo.
3. Escribe el **motivo de tu decisión** (es obligatorio: queda en el historial).
4. Haz clic en **Aprobar excedente** o en **Rechazar excedente**.

![Revisar el excedente](img/control-consumibles/v2/g-12-aprobar-excedente.png)

Al aprobar, el pedido pasa a backoffice para el egreso. Si rechazas, el pedido sigue solo con lo que estaba dentro del máximo.

### Cargar los precios

Los expedientes creados sin compra no traen precios. En **Consumo y saldos**:

- **Cargar lista de precios**: sube un Excel o CSV con las columnas **CODIGO** o **DESCRIPCION** y **PRECIO** (precio por caja o kit). SPI solo completa los ítems **sin precio**, así que no pisa lo que ya revisaste.
- **Tomar precios del BC**: aparece si el expediente viene de una compra con oferta.
- También puedes poner el precio ítem por ítem.

![Consumo y saldos con la carga de precios](img/control-consumibles/v2/g-13-consumo-precios.png)

> El precio de una **unidad suelta** es el precio del kit dividido entre sus unidades. Si un mismo nombre corresponde a productos distintos (por ejemplo, reactivo y calibrador "Colesterol"), SPI no le pone precio por nombre: ponlo a mano.

### Tablero operativo y cancelaciones

En el expediente, la pestaña **Tablero operativo** resume **Extras pendientes**, **Pedidos por despachar**, **Faltantes acumulados** y **Líneas al máximo**, y debajo los excedentes en revisión, los faltantes por entregar y las líneas que ya agotaron su máximo.

![Tablero operativo](img/control-consumibles/v2/h-07-tablero-operativo.png)

Desde el expediente también puedes **Cancelar pedido** (si no tiene despachos) o **Cancelar expediente**, siempre con motivo.

---

## 4. Registrar el egreso (Backoffice comercial)

El egreso en SPI debe decir **exactamente** lo mismo que el egreso del ERP: los mismos códigos y las mismas cantidades.

![Inicio de backoffice](img/control-consumibles/v2/g-14-inicio-backoffice.png)

### Paso 1 — Inventario del día

Haz clic en **Registrar egreso**. Si el inventario cargado es más viejo que el pedido o que el último egreso, SPI te pide subir el CSV del ERP actual (botón **Seleccionar CSV**).

![Paso 1: inventario actualizado](img/control-consumibles/v2/g-15-egreso-paso1-inventario.png)

### Paso 2 — Datos del egreso

1. **Número de egreso** (como en el ERP; por ejemplo EG-2027-0105).
2. **Fecha de egreso**.
3. **PDF del egreso** (obligatorio: queda como respaldo).
4. **Número de factura** (opcional; si todavía no hay, se registra después).
5. **Enviar lo disponible en bodega** llena cada línea con lo que queda por enviar, **sin pasar de lo que hay en el ERP**.

![Datos del egreso](img/control-consumibles/v2/g-16-egreso-datos.png)

En cada línea verás **Código ERP que sale**, **Modo de salida**, lote y vencimiento (se propone el lote que vence primero) y **El asesor pidió**.

### Paso 3 — Kits y unidades sueltas: las reglas

| Si el asesor pidió… | Sale del código… | Modo |
|---|---|---|
| Kits | del **kit** (`3121313122`) | Kits completos |
| Unidades | de la **unidad suelta** (`3121313122-FAM`) | Unidades |

- Del código del kit **solo salen kits completos**. Para unidades sueltas, el código siempre es el de la unidad.
- **Si las unidades sueltas no alcanzan**, primero conviertes kits en el ERP y después registras el egreso.

**Ejemplo:** el asesor pidió 7 unidades y en el ERP hay 2 sueltas. SPI te pide la conversión:

![Conversión pendiente](img/control-consumibles/v2/g-17-egreso-conversion-pendiente.png)

1. En el ERP, convierte **2 kits** del código `3121313122` a unidades (`3121313122-FAM`): baja 2 kits y suben 8 unidades.
2. Vuelve a SPI y marca **"Ya convertí en el ERP 2 kit(s)…"**. SPI te dice cuántas sueltas quedan después del egreso (aquí, 3).

![Conversión confirmada](img/control-consumibles/v2/g-18-egreso-conversion-confirmada.png)

> **¿Por qué no deja seguir sin marcarlo?** Porque si no conviertes en el ERP, el egreso del ERP no cuadra con lo que dice SPI y la bodega queda descuadrada. SPI además comprueba la conversión con el siguiente inventario (ver [Kits convertidos](#kits-convertidos-a-unidades)).

### Paso 4 — Confirmar

1. Revisa el **Resumen**.
2. Marca **"Confirmo que el egreso ya está registrado en el ERP con estos datos…"**.
3. Haz clic en **Registrar egreso**.

![Resumen y confirmación del egreso](img/control-consumibles/v2/g-19-egreso-resumen.png)

El botón **no se activa** si:

- falta el lote de un ítem que tiene lotes en el ERP (sin lote no se puede rastrear un retiro de producto);
- falta confirmar una conversión, o no hay kits suficientes para convertir;
- una cantidad supera lo que hay en el ERP;
- falta el número, la fecha o el PDF.

---

## 5. Despachar (Jefe de logística)

![Inicio de logística](img/control-consumibles/v2/g-24-inicio-logistica.png)

### Paso 1 — Arma el pedido con la lista de picking

En **Por despachar** abre el egreso. Cada línea dice el ítem, el lote, el **código ERP** y la cantidad **en su presentación** (cajas, kits o unidades), no en fracciones.

Si hubo conversión de kits, verás la instrucción en amarillo:

> *"Usa primero las 2 unidad(es) sueltas que ya hay; abre 2 kit(s) de 3121313122 (ya convertidos en el ERP), envía 7 unidad(es) en total y guarda 3 unidad(es) sueltas en bodega como 3121313122-FAM."*

![Lista de picking](img/control-consumibles/v2/g-25-picking.png)

Guarda las unidades que sobran **con su lote**, en la ubicación de unidades sueltas: el próximo pedido en unidades sale de ahí.

### Acta de entrega

Haz clic en **Acta de entrega** en el egreso. Se abre el acta con cliente, egreso, ítems, lotes y cantidades (sin precios) y un código QR que lleva a la página de recepción del cliente. Usa **Imprimir / guardar PDF** y que la firme quien recibe.

![Acta de entrega](img/control-consumibles/v2/h-11-acta-entrega.png)

### Paso 2 — Confirmar el despacho

1. Revisa la **Fecha de envío** y escribe las **Notas del envío** (por ejemplo, *"Sale con transporte propio, guía 4581"*).
2. Haz clic en **Confirmar despacho**. SPI te pide confirmar porque **no se puede deshacer**.

![Confirmar despacho](img/control-consumibles/v2/g-26-confirmar-despacho.png)

Al confirmar se genera el **enlace de recepción** para el cliente (botón **Enlace de recepción** para copiarlo).

![Egreso despachado](img/control-consumibles/v2/g-27-despachado.png)

### Si no se puede despachar: devolver

¿Falta un lote en bodega o el código no coincide? Haz clic en **Devolver**, escribe el motivo y pulsa **Devolver a backoffice**. El egreso se anula en SPI y el pedido vuelve a backoffice para registrar uno nuevo.

![Devolver el egreso a backoffice](img/control-consumibles/v2/h-12-devolver-egreso.png)

> Backoffice también debe anular ese egreso en el ERP.

---

## 6. El cliente confirma la recepción

El cliente abre el enlace en su celular, sin usuario ni contraseña, y ve lo que se le envió **en cajas, kits o unidades**:

![Recepción del cliente](img/control-consumibles/v2/g-28-recepcion-cliente.png)

- Si todo llegó bien: **Recibí todo conforme**.
- Si algo no llegó completo: escribe en **Llegó** la cantidad recibida, su nombre y una nota, y pulsa **Reportar diferencia**.

![El cliente reporta una diferencia](img/control-consumibles/v2/g-29-recepcion-diferencia.png)

![Diferencia registrada](img/control-consumibles/v2/g-30-recepcion-enviada.png)

---

## 7. Resolver una diferencia (Jefe de logística)

Las diferencias reportadas aparecen en la bandeja **Diferencias**, con el número de casos pendientes.

![Bandeja de diferencias](img/control-consumibles/v2/g-31-bandeja-diferencias.png)

1. Abre el egreso con la diferencia.
2. Elige:
   - **Reponer**: lo que falta entra solo en el **siguiente pedido**, sin gastar el máximo del contrato;
   - **Cerrar diferencia**: no se repone (por ejemplo, el cliente se equivocó al contar).
3. Escribe el motivo y confirma.

![Resolver la diferencia](img/control-consumibles/v2/g-32-resolver-diferencia.png)

Ejemplo de motivo: *"Una unidad se quedó en bodega al armar el pedido; sale en el próximo envío."*

---

## 8. Facturar el egreso (Backoffice comercial)

Cuando el egreso está despachado y tienes la factura del ERP:

1. Abre el egreso (bandeja **Por facturar**).
2. Escribe el número de factura (por ejemplo, 001-002-000004875) y la fecha.
3. Haz clic en **Registrar factura**.

![Registrar la factura](img/control-consumibles/v2/g-34-factura.png)

El egreso queda con su factura, su despacho y lo que respondió el cliente:

![Egreso completo](img/control-consumibles/v2/g-35-facturado.png)

---

## 9. Consultas y control

### Consumo y saldos

Por ítem: máximo, pedido, enviado, saldo libre, alertas (*sin saldo*, *sobre el 80 %*, *se agotaría antes del fin del contrato*) y, para operaciones y gerencia, el valor enviado. **Exportar Excel** descarga el control completo.

![Consumo y saldos](img/control-consumibles/v2/h-04-consumo-saldos.png)

### Historial

En la pestaña **Historial**, abre **Historial del expediente**: todo lo que pasó (pedidos, excedentes con su motivo, egresos, despachos, recepciones, diferencias y facturas), con quién y cuándo, del más nuevo al más viejo.

![Historial del expediente](img/control-consumibles/v2/h-03-historial.png)

### Trazabilidad de lotes (operaciones, logística, comercial y gerencia)

En la pestaña **Trazabilidad de lotes**, escribe el número de lote (mínimo 3 caracteres) y pulsa **Buscar**: ves a qué clientes, en qué egresos y cuántas unidades salieron de ese lote. Es la herramienta para un retiro de producto; por eso el lote es obligatorio en el egreso cuando el ERP lo tiene.

![Trazabilidad de un lote](img/control-consumibles/v2/h-09-trazabilidad-lote.png)

### Resumen económico (operaciones, finanzas y gerencia)

La pestaña **Resumen económico** muestra el valor enviado por expediente y periodo, y avisa cuántas unidades salieron **sin precio** (no suman al valor). Para que el valor sea real, operaciones debe cargar los precios.

![Resumen económico](img/control-consumibles/v2/h-08-resumen-economico.png)

### Planificación del inventario (logística y operaciones)

En **Inventario de producto › Planificación** ves los **días de cobertura** de cada producto (existencia menos lo pendiente, dividida por la demanda diaria), los lotes en riesgo de vencer antes de usarse y la conciliación entre los egresos de SPI y lo que bajó en el ERP. **Exportar Excel** descarga la pestaña abierta.

![Planificación del inventario](img/control-consumibles/v2/h-10-planificacion.png)

### Kits convertidos a unidades

En **Inventario de producto › Existencias**, la tarjeta **Kits convertidos a unidades** lista cada conversión registrada en un egreso:

![Kits convertidos](img/control-consumibles/v2/g-33-kits-convertidos.png)

| Estado | Qué significa | Qué hacer |
|---|---|---|
| **Por verificar** | Todavía no se ha subido un inventario posterior a la conversión. | Subir el CSV del día. |
| **Reflejado en ERP** | En el inventario siguiente, el kit bajó al menos lo convertido. | Nada. |
| **Revisar en ERP** | Hay un inventario posterior y el kit **no** bajó. | Revisar en el ERP si se hizo la conversión. Ojo: un ingreso de compra del mismo kit también puede tapar la baja. |

---

## Cuando algo sale mal

| Mensaje | Por qué pasa | Qué hacer |
|---|---|---|
| *"Sube el inventario del ERP actualizado antes de registrar el egreso"* | El último CSV es anterior al pedido o al último egreso. | Subir el CSV del día (paso 1 del egreso). |
| *"Las unidades sueltas salen del código …-FAM, no del kit"* | Se intentó sacar unidades desde el código del kit. | Elegir el código de unidad y, si no alcanza, convertir kits. |
| *"Supera la existencia del ERP del código …"* | Sale más de lo que hay en el inventario. | Ajustar la cantidad, convertir kits o subir el inventario actualizado. |
| *"Falta confirmar la conversión de kits en el ERP"* | Faltan unidades sueltas y no se marcó la conversión. | Convertir en el ERP y marcar la casilla. |
| *"Falta el lote de …"* | El ERP tiene lotes de ese ítem. | Escribir o escanear el lote. |
| *"Elige Kit o Unidad en: …"* | Un ítem kit/unidad no tiene presentación elegida. | Elegirla en la fila. |
| *"Máximo del contrato alcanzado"* | Ya se pidió todo el máximo de ese ítem. | Pedir un excedente con su motivo. |
| *"Registra el plazo del contrato…"* | El expediente no tiene inicio y fin. | Llenar el plazo y volver a registrar. |

---

## Preguntas frecuentes

**¿Puedo hacer más de un pedido en el mismo mes?**
Sí. Pide cada vez que el cliente lo necesite. Cada pedido sigue su camino (egreso, despacho, factura) y el sugerido descuenta lo que ya pediste en el mes.

**¿Por qué no puedo pedir en unidades un producto que sí se vende suelto?**
Porque logística todavía no unió su código de kit con el de unidad suelta en Inventario de producto ([paso 0.2](#02-unir-el-kit-y-su-unidad-suelta-una-sola-vez-por-producto)). Pídeselo; hasta entonces pide en kits.

**Pedí 7 unidades y había 2 sueltas. ¿Qué pasa con las que sobran?**
Backoffice convierte 2 kits en el ERP (8 unidades), salen 7 en total y quedan 3 sueltas en el código de unidad. El siguiente pedido en unidades sale de esas 3 antes de abrir otro kit.

**¿El saldo del contrato se descuenta en kits o en unidades?**
Siempre en la unidad base del producto (determinaciones o unidades). Kit y Unidad son solo la forma de pedir: SPI hace la cuenta.

**¿Puedo cambiar un pedido ya enviado?**
No. Cancélalo (si aún no tiene despachos) y haz uno nuevo.

**¿Qué pasa con lo que no alcanzó a salir este mes?**
Queda **Pendiente** y se suma solo al siguiente pedido.

**El cliente reportó una diferencia, ¿eso gasta el máximo?**
No. La reposición entra en el siguiente pedido sin consumir el máximo del contrato.

**¿Por qué el código de unidad suelta aparece en 0 y no hay alerta?**
Es normal: las unidades sueltas aparecen cuando se convierte un kit en el ERP.

**¿Quién ve los precios?**
Operaciones, gerencia y backoffice comercial. El acta y la página del cliente no muestran precios.

---

## Resumen rápido

| Si necesitas… | Haz esto |
|---|---|
| Subir las existencias del día | Inventario de producto › Cargas › **Seleccionar CSV** |
| Que un producto se pueda pedir en unidades | Inventario › Existencias › código `-FAM` › **Confirmar como unidad suelta** |
| Crear un contrato | Control de consumibles › **Nuevo expediente** › **Subir archivo** (BC) › plazo › **Registrar** |
| Pedir (las veces que haga falta) | Expediente › **Nuevo pedido** › kits completos (o Kit / Unidad si hay unidad suelta) › **Enviar pedido** |
| Reforzar un ítem con saldo de otro | Consumo y saldos › **Solicitar canje** |
| Pedir más del máximo | En la fila › **Solicitar excedente** con motivo |
| Aprobar un excedente | Bandeja **Excedentes y canjes** › motivo › **Aprobar excedente** |
| Poner precios | Consumo y saldos › **Cargar lista de precios** |
| Registrar la salida del ERP | **Registrar egreso** › número, fecha, PDF › convertir kits si hace falta › **Registrar egreso** |
| Despachar | **Por despachar** › lista de picking › **Confirmar despacho** |
| Atender una diferencia | Bandeja **Diferencias** › **Reponer** o **Cerrar diferencia** |
| Facturar | **Por facturar** › número de factura › **Registrar factura** |
| Revisar las conversiones de kits | Inventario › Existencias › **Kits convertidos a unidades** |
