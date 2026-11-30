# Guía de uso — Control de Consumibles

> **Para quién es esta guía:** asesores comerciales, jefe comercial, jefe de operaciones, operaciones, jefe de logística, logística, backoffice comercial (facturación) y gerencia. También explica lo que ve el cliente cuando confirma que recibió un envío.
>
> Las capturas se tomaron el 25/11/2026 en el ambiente de pruebas con las cuentas de prueba de cada rol, recorriendo un caso completo de principio a fin: expediente → pedido → excedente → canje → despacho → factura → recepción del cliente → diferencia resuelta.

---

## ¿Para qué sirve este módulo?

Control de Consumibles reemplaza la hoja de cálculo que usaba Logística. Por cada contrato con un cliente se crea un **expediente**, que fija las **cantidades máximas** de reactivos, calibradores, controles y materiales que el contrato permite entregar.

Sobre ese máximo, el asesor hace un **pedido mensual**. Operaciones aprueba lo que pase del máximo (**excedente**). Logística registra cada **despacho** con su número de egreso y el lote. Backoffice comercial **factura cada egreso** en el ERP y anota el número de factura. El cliente confirma lo que recibió. El sistema lleva el saldo en tiempo real: cuánto se pidió, cuánto se envió, cuánto falta por enviar y cuánto queda libre del contrato.

El orden del proceso es: **pedido → (excedente aprobado) → despacho → factura → confirmación del cliente**. Se factura lo que realmente salió de bodega, no lo pedido.

Dos reglas importantes:

- **Lo registrado no se modifica.** Un expediente registrado, un pedido enviado y un despacho confirmado quedan fijos, igual que el registro de una bodega. Si algo está mal, se cancela y se vuelve a hacer; no se edita.
- **Lo que no se envía no se pierde.** Si un despacho sale incompleto, lo que falta queda pendiente y aparece solo en el pedido del mes siguiente, como "Pendiente". Nadie tiene que acordarse de volver a pedirlo.

---

## ¿Dónde está?

Menú **Compras y Equipos → Control de Consumibles**. Es el único lugar donde se trabajan los consumibles: la ficha de una compra de equipos solo sirve para crear el expediente o enlazarlo.

---

## ¿Quién puede usarlo y qué hace cada uno?

| Rol | Qué ve al entrar | Qué puede hacer |
|---|---|---|
| **Comercial (asesor)** | Borradores · Expedientes | Crear expedientes, cargar cantidades, registrar, hacer pedidos mensuales, cancelar sus propios pedidos mientras no tengan despachos, solicitar canjes. **Solo ve sus propios expedientes** y nunca ve precios ni valores. |
| **Jefe comercial** | Borradores · Expedientes · Trazabilidad de lotes | **Solo consulta:** ve los expedientes y borradores de todo el equipo. No hace pedidos ni canjes. No ve precios. |
| **Jefe de operaciones** | Excedentes y canjes · Expedientes · Trazabilidad de lotes · Resumen económico | Fijar precios, aprobar o rechazar excedentes y canjes (siempre con motivo), cancelar pedidos o expedientes, crear versiones de producto. |
| **Operaciones** | Expedientes · Trazabilidad de lotes · Resumen económico | Consulta: saldos, precios, valor enviado y trazabilidad. |
| **Jefe de logística** | Por despachar · Expedientes · Trazabilidad de lotes | **Única persona que registra despachos.** Imprime el acta de entrega y resuelve las diferencias que reporta el cliente. |
| **Logística** | Por despachar · Expedientes · Trazabilidad de lotes | Consulta lo que hay por despachar. No registra despachos. |
| **Backoffice comercial** | Por facturar · Expedientes | **Factura cada egreso** en el ERP y registra el número de factura. Ve precios, valores y existencias. No hace pedidos ni edita expedientes. Funciona igual si el rol se asignó como **rol extra** a otra persona (por ejemplo, alguien de Finanzas). |
| **Jefe financiero** | Expedientes · Trazabilidad de lotes · Resumen económico | **Solo consulta:** ve todos los expedientes registrados, existencias, precios y valores, igual que Operaciones para fines de control financiero. No aprueba excedentes, no fija precios y no modifica expedientes. |
| **Gerencia** | Expedientes · Trazabilidad de lotes · Resumen económico | **Solo consulta:** ve todo, valores incluidos. No hace pedidos ni canjes. |
| **Cliente** | Una página pública abierta con el código del acta | Confirma lo que recibió o reporta una diferencia. No necesita usuario. |

Así se ve la pantalla de entrada para cada rol:

| Comercial | Jefe de operaciones |
|---|---|
| ![Inicio comercial](img/control-consumibles/00-inicio-comercial.png) | ![Inicio jefe de operaciones](img/control-consumibles/00-inicio-jefe_operaciones.png) |
| **Jefe de logística** | **Backoffice comercial** |
| ![Inicio jefe de logística](img/control-consumibles/00-inicio-jefe_logistica.png) | ![Inicio backoffice comercial](img/control-consumibles/00-inicio-backoffice_comercial.png) |

---

## Pantalla principal

Arriba de las bandejas hay **indicadores** que cambian según tu rol:

- **Comercial:** Expedientes activos, Sin pedido este mes, Pedidos en revisión y Borradores.
- **Jefe de operaciones / operaciones / jefe financiero:** Excedentes por revisar, Canjes por revisar, Valor despachado del mes, Líneas sin precio y Diferencias en entregas (30 días). Para jefe financiero son indicadores de consulta.
- **Logística:** pedidos por despachar, días del pedido más antiguo, despachos del mes, recepciones sin confirmar y diferencias.
- **Backoffice comercial:** egresos por facturar, días del más antiguo y facturados del mes.

Las bandejas de trabajo vacías (Por despachar, Por facturar, Excedentes y canjes) muestran un ✓ con **"Todo despachado"**, **"Nada por facturar"** o **"Sin pendientes de revisión"**: significa que estás al día.

Debajo están las **bandejas**. El número de cada botón indica cuántos casos tiene. A la izquierda se listan los expedientes de esa bandeja; al hacer clic en uno, su detalle se abre a la derecha.

Cada tarjeta de expediente muestra el responsable, el último pedido, cuántos ítems tiene y unas etiquetas de color:

| Etiqueta | Qué significa |
|---|---|
| **listo(s)** (celeste) | Pedidos aprobados que Logística todavía no envía |
| **parcial(es)** (naranja) | Pedidos enviados en parte; queda algo por despachar |
| **excedente(s)** (ámbar) | Pedidos que piden más del máximo y esperan a Operaciones |
| **canje(s)** (violeta) | Canjes que esperan a Operaciones |
| **por facturar** (azul, solo backoffice) | Egresos despachados que aún no tienen número de factura |

Si tu rol carga el inventario del ERP (operaciones y logística) y la carga de hoy no se ha hecho, verás el aviso **"Sube el inventario del ERP de hoy"** con el botón **Subir CSV**. Sin esa carga, la columna "Bodega" y la sugerencia de lotes no estarán al día.

### Estados del expediente

| Lo que ves | Qué significa |
|---|---|
| **borrador** | Lo estás armando. Puedes cambiar cantidades, agregar o quitar ítems y subir documentos. |
| **registrado** | Quedó fijo. Ya se pueden hacer pedidos. Las cantidades máximas solo cambian mediante un canje aprobado. |
| **cancelado** | Operaciones lo anuló. Queda guardado como historia. |

### Estados del pedido

| Lo que ves | Qué significa |
|---|---|
| **excedente por aprobar** | Pediste más de lo que queda en el contrato en algún ítem. Espera a Operaciones. |
| **aprobado** | Listo para que Logística lo despache. |
| **despacho parcial** | Salió una parte; el resto sigue pendiente. |
| **despachado** | Todo enviado. |
| **cancelado** | Anulado por Operaciones antes de que se despachara. |

---

## 1. Crear un expediente (Comercial)

### Paso 1 — Abrir el formulario

Haz clic en **Nuevo expediente**, arriba a la derecha.

![Formulario de nuevo expediente](img/control-consumibles/01-nuevo-expediente-formulario.png)

> **Atajo:** si ya tienes el business case resuelto en Excel o CSV, usa **Subir archivo** en el recuadro verde **"Leer business case resuelto"**. El sistema llena solo el código, cliente, entidad, objeto, equipos y cantidades máximas. Después revisa lo que trajo.

### Paso 2 — Llenar los datos del proceso

- **Nombre del proceso \*** — cómo lo vas a reconocer. Ej.: *Reactivos Laboratorio Clínico 2026*.
- **Código del proceso** — el del portal de compras públicas, si existe. Ej.: *SIE-HGP-2026-014*.
- **Entidad contratante \*** — quien firma el contrato. Ej.: *Hospital General Puyo*. Si es la misma institución que el cliente, marca **"Cliente y entidad contratante son la misma"**.
- **Cliente** — escribe **al menos 2 letras** y elige el cliente con **Elegir**. Solo aparecen los clientes de tu cartera.
  - Si el cliente no existe, usa **Registrar cliente**.
  - Si existe pero lo tiene asignado otro asesor, puedes pedir que te lo asignen. La solicitud llega al jefe de operaciones.
- **Objeto de contratación \*** — un párrafo con lo que se contrató. Ej.: *Adquisición de reactivos, calibradores y controles para química clínica, con equipo en comodato, por 12 meses.*

![Datos llenos](img/control-consumibles/02-nuevo-expediente-lleno-arriba.png)

**¿Por qué el cliente es obligatorio?** Sin cliente, el expediente no queda en la cartera del asesor y no se puede saber a quién se le entrega.

### Paso 3 — Elegir los equipos

En **Equipos vinculados \*** busca el equipo (nombre, modelo o área) y pulsa **Agregar**. A la derecha, la **Vista previa de consumibles** muestra cuántos reactivos, calibradores, controles y materiales trae ese equipo, agrupados por área.

![Equipos y vista previa](img/control-consumibles/04-borrador-creado.png)

Pulsa **Crear expediente**. Queda en la bandeja **Borradores**.

> Los datos del encabezado (cliente, entidad, equipos) **quedan fijos desde la creación** para no perder la trazabilidad. Si te equivocaste de cliente o de equipo, crea otro expediente.

### Paso 4 — Subir los documentos previos

Estos expedientes corresponden a procesos que ocurrieron fuera del sistema, por eso se pide la evidencia. Hay cuatro documentos obligatorios (\*) y uno opcional:

1. Oferta firmada por el cliente \*
2. Contrato firmado por el cliente \*
3. Inspección de ambiente (F.ST-07) \*
4. Acta de entrega (F.ST-10) \*
5. Evidencia de recepción visual (F.ST-14), opcional

Pulsa **Subir** en cada uno. Arriba a la derecha verás **"Faltan N"** hasta que estén todos. Entonces cambia a **Completo**, y con **Ver documentos** puedes revisarlos.

| Faltan documentos | Completo |
|---|---|
| ![Faltan documentos](img/control-consumibles/05-borrador-documentos-previos.png) | ![Documentos completos](img/control-consumibles/06-documentos-completos.png) |

### Paso 5 — Cargar las cantidades máximas

Debajo de los datos aparece una pestaña por área (ej. **Química (0)**; el número indica cuántos ítems ya tienen cantidad). Al abrirla se muestra la ventana **Subexpediente: Química**.

El sistema ya trae como sugerencia todos los insumos de los equipos elegidos, **pero con cantidad 0**, para que no entre al contrato nada que no se vendió. Para cargarlos:

1. Pulsa **Mostrar sugeridos sin cantidad (N)**.
2. En **Cantidades máximas / caja**, escribe las cajas que permite el contrato en cada ítem que sí se vendió. El sistema calcula solo las **unidades** (cajas × DET/KIT).
3. Los que dejes en 0 quedan fuera del control.

![Sugeridos sin cantidad](img/control-consumibles/08-sugeridos-sin-cantidad.png)

![Cajas cargadas](img/control-consumibles/09-cajas-cargadas.png)

**¿Falta un ítem?** En **Agregar desde catálogo**, busca por nombre o código del proveedor (mínimo 2 letras), pon las **Cajas** y pulsa **Agregar**. Si el ítem ya estaba en la lista, el sistema suma a esa línea y no la duplica.

![Agregar desde catálogo](img/control-consumibles/11-agregar-desde-catalogo.png)

Otras formas de cargar:

- **Importar desde equipo**: trae los insumos de un equipo de la compra con una cantidad de cajas.
- **Traer consumos del business case**: cuando el expediente nace de una compra con business case.
- **Nuevo subexpediente**: para separar por área. Ej.: *Hematología, gases arteriales, microbiología*.

Para quitar un ítem, usa el ícono de basura de su fila.

### Paso 6 — Plazo del contrato

En el borrador aparece la tarjeta **Plazo del contrato (obligatorio para registrar)**. Pulsa **Editar**, pon la fecha de **inicio** y de **fin** del contrato y **Guardar**.

**¿Por qué es obligatorio?** Con esas fechas el sistema calcula el ritmo de consumo, propone el pedido sugerido de cada mes y avisa con **"Quiebre proyectado"** si el saldo de un ítem se va a acabar antes del fin del contrato. Sin plazo, nada de eso funciona.

![Plazo en el borrador](img/control-consumibles/f8-plazo-en-borrador.png)

### Paso 7 — Registrar

Pulsa **Registrar**. El sistema muestra un resumen antes de congelar el expediente:

![Confirmar registro](img/control-consumibles/13-confirmar-registro.png)

> *"Se congelarán 6 línea(s) con cantidad máxima; 123 sugerido(s) sin cantidad quedarán fuera del control. Después no se podrán editar cantidades ni líneas."*

Pulsa **Confirmar**. El expediente pasa a la bandeja **Expedientes** con la etiqueta **registrado**.

![Expediente registrado](img/control-consumibles/14-expediente-registrado.png)

**El sistema no te deja registrar si falta algo de esto, y te dice qué falta:**

- el cliente,
- la entidad contratante,
- el objeto de contratación,
- al menos un equipo,
- los 4 documentos obligatorios,
- al menos un ítem con cantidad mayor a 0,
- el plazo del contrato (inicio y fin).

---

## 2. Hacer el pedido mensual (Comercial)

1. Abre el expediente en **Expedientes** → pestaña **Pedidos y despachos** → **Nuevo pedido**.
2. Revisa el **Periodo** (por defecto, el mes actual).
3. En cada ítem verás:
   - **Disponible**: lo que queda del máximo del contrato.
   - **Pendiente**: lo que se pidió antes y todavía no se envía, más lo que Logística decidió **reponer** por una diferencia de entrega. Se agrega solo a este pedido, aunque no pidas nada nuevo de ese ítem.
   - **Sugerido**: promedio de tus últimos pedidos. Si aún no hay historia, es el máximo dividido para los meses del contrato. A ese valor se le resta lo pendiente.
   - **Bodega**: si hay existencia según el último inventario del ERP: **Disponible**, **Parcial** (alcanza solo en parte) o **Sin stock**. No muestra cantidades. Te sirve para avisar al cliente si algo puede llegar incompleto.
4. Escribe en **Solicitar** lo que necesita el cliente este mes, o pulsa **Usar sugeridos** para llenar todo con la sugerencia.
5. Añade **Notas del pedido** si hace falta. Ej.: *El cliente aumentó la demanda de colesterol por una campaña de salud.*
6. Pulsa **Enviar pedido**. El sistema muestra un resumen (periodo, cuántos ítems, cuántas unidades nuevas y cuáles van con excedente). Revisa y pulsa **Confirmar**.

![Semáforo de bodega en el pedido](img/control-consumibles/f6-semaforo-bodega.png)

![Confirmar pedido](img/control-consumibles/f3-confirmar-pedido.png)

**Si pides más de lo disponible**, la fila muestra *"N excedente: requiere aprobación de operaciones"* y, abajo, el aviso *"El pedido supera el saldo en algunos ítems: quedará en 'excedente por aprobar'…"*. Puedes enviarlo igual; el pedido espera a que el jefe de operaciones decida.

**Si pides más del doble de tu promedio**, el sistema te avisa. No te bloquea: solo te pide revisar si es un error de dedo.

**¿Te equivocaste?** El pedido no se edita, pero puedes **cancelarlo tú mismo** con **Cancelar pedido** mientras Logística no haya despachado nada. El sistema pide el motivo. Lo que ese pedido traía pendiente de meses anteriores vuelve a quedar pendiente para el siguiente pedido: no se pierde.

Si Operaciones revisó un excedente, verás su motivo debajo del periodo: *Revisión de operaciones: "…"*.

![Pedido enviado](img/control-consumibles/17-pedido-enviado.png)

La tabla del pedido se lee así:

| Columna | Qué significa |
|---|---|
| **Pendiente previo** | Lo que arrastra de pedidos anteriores sin despachar |
| **Nuevo** | Lo que pediste este mes |
| **Extra** | La parte que excede el saldo del contrato |
| **Aprobado** | Lo que Logística puede despachar |
| **Enviado** | Lo que ya salió |
| **Restante** | Lo que falta despachar |

### El mes siguiente: los faltantes se arrastran solos

Si el despacho anterior salió incompleto, en el nuevo pedido esos ítems aparecen en la columna **Pendiente**. En el ejemplo: 4 cajas de colesterol y 1 de Cfas que no salieron en noviembre. **No tienes que volver a pedirlos.** La sugerencia ya los descuenta.

![Pedido siguiente con arrastre](img/control-consumibles/41-pedido-diciembre-arrastre.png)

---

## 3. Precios, excedentes y cancelaciones (Jefe de operaciones)

### Tu bandeja

**Excedentes y canjes** reúne todo lo que espera tu decisión. Los indicadores de arriba te dicen cuántos excedentes y canjes hay por revisar, cuántas líneas siguen sin precio y cuántas entregas tuvieron diferencias en los últimos 30 días.

![Bandeja de excedentes](img/control-consumibles/18-jefe-ops-bandeja-excedentes.png)

### Fijar precios

En el expediente → **Consumo y saldos**, cada ítem tiene el campo **Precio unit.** Escribe el precio por caja del contrato y pulsa el visto azul que aparece a la derecha (**Guardar precio**).

- Si el expediente vino de un business case, el botón **Tomar precios del BC** llena los que falten.
- Cambiar un precio **no altera el valor de lo que ya se despachó**.
- **¿Por qué importa?** Sin precio, ese ítem no suma al resumen económico y no se puede usar en un canje.

![Consumo y saldos con precios](img/control-consumibles/21-consumo-y-saldos-con-precio.png)

### Aprobar o rechazar un excedente

En **Pedidos y despachos**, el pedido en estado **excedente por aprobar** tiene una columna **Aprobar extra**, con el excedente ya escrito. Puedes bajar esa cifra para **aprobar solo una parte** de lo pedido de más.

Escribe el **motivo de la decisión** en el cuadro bajo el periodo. Es obligatorio, tanto para aprobar como para rechazar: el asesor lo ve en su pedido y queda en el historial. Ej.: *Campaña de diabetes confirmada por el laboratorio del hospital.* Luego:

- **Aprobar excedente**: el pedido pasa a **aprobado** y le llega a Logística.
- **Rechazar excedente**: se despacha solo lo que estaba dentro del saldo.

![Excedente con motivo](img/control-consumibles/f5-excedente-con-motivo.png)

> Lo aprobado como excedente **no consume el máximo del contrato**: es una entrega adicional autorizada por Operaciones. Para que no crezca sin control, en **Consumo y saldos** cada ítem muestra **"Excedente +N · X % del máximo"**. La etiqueta se pone roja cuando lo aprobado de más supera el 10 % del máximo. En contratos públicos conviene revisarlo antes de seguir aprobando.

Si un pedido sin excedente aparece como aprobado en el historial, verás **"Automático (sin excedente)"**: no requiere revisión.

### Cancelar

- **Cancelar pedido**: solo si todavía no tiene despachos. Si ya salió algo, el sistema lo rechaza, porque lo enviado no se puede deshacer. Lo que el pedido traía pendiente vuelve a quedar pendiente para el siguiente.
- **Cancelar expediente**: cancelación administrativa del contrato completo.

El jefe de operaciones puede cancelar cualquier pedido. El asesor solo puede cancelar **sus propios** pedidos sin despachos. Los expedientes solo los cancela el jefe de operaciones.

### Tablero operativo

En la pestaña **Tablero operativo** del expediente verás los **Extras pendientes**, los **Pedidos por despachar**, los **Faltantes acumulados** y las **Líneas al máximo** (ítems que ya agotaron el contrato).

![Tablero operativo](img/control-consumibles/44-tablero-operativo.png)

---

## 4. Canjes: reforzar un ítem con saldo de otro

Un canje sirve cuando el cliente usa más de un reactivo y menos de otro. Se cede saldo que no se va a usar de algunos ítems para reforzar otro **del mismo expediente**, por un valor igual o mayor.

### Solicitar (Comercial)

1. En el expediente → **Consumo y saldos** → sección **Canjes** → **Solicitar canje**.
2. **Ítem que necesitas reforzar \***: elige el ítem. Solo aparecen los que tienen precio; si falta alguno, pide a Operaciones que lo fije.
3. **Unidades extra \***: cuántas unidades más necesitas.
4. **Ítems que cedes**: pulsa **Sugerir automáticamente**. El sistema propone los ítems con más saldo libre. También puedes elegirlos a mano con **Agregar ítem**.
5. Revisa la **Cobertura del valor necesario**: debe llegar a **100 % o más**. Lo que pase del 100 % no se aprovecha.
6. Escribe el **Motivo**. Ej.: *El cliente consume más colesterol por la campaña; la albúmina se usa menos de lo previsto.*
7. **Enviar a aprobación**.

![Formulario de canje](img/control-consumibles/f5-canje-cobertura-servidor.png)

El comercial ve el porcentaje de cobertura, **no los montos**: el cálculo lo hace el servidor con los precios del contrato, y estos nunca llegan a su navegador.

### Aprobar (Jefe de operaciones)

El canje aparece en **Excedentes y canjes** con la etiqueta violeta. Dentro del expediente → **Consumo y saldos** → **Canjes** verás el valor de lo que se pide y de lo que se cede, el motivo, y los botones **Aprobar** o **Rechazar**. Al **rechazar**, el sistema pide el motivo (obligatorio, mínimo 5 caracteres) para que el asesor sepa qué corregir. Al aprobar puedes dejar una nota opcional.

![Revisar canje](img/control-consumibles/28-revisar-canje.png)

Al aprobar, el sistema vuelve a comprobar el saldo de ese momento, baja el máximo de los ítems cedidos y sube el del ítem reforzado. Es la única forma de cambiar el máximo de un expediente registrado, y queda en el historial.

![Canje aprobado](img/control-consumibles/29-canje-aprobado.png)

---

## 5. Despachar (Jefe de logística)

### Tu bandeja

**Por despachar** muestra los expedientes con pedidos aprobados (**listo**) o a medio despachar (**parcial**). El número cuenta pedidos, no expedientes.

![Bandeja por despachar](img/control-consumibles/31-jefe-log-por-despachar.png)

### Registrar un despacho

1. Abre el expediente → pedido aprobado → **Registrar despacho** (o **Continuar despacho** si ya salió una parte).
2. Llena **Fecha de envío \*** (por defecto, hoy) y **Número de egreso \*** (ej. *EG-004512*). **¿Por qué son obligatorios?** Son los datos que permiten cruzar el despacho con la salida registrada en el ERP.
3. En cada ítem, escribe en **Enviar** lo que sale **físicamente** en este egreso. Lo que no envíes queda pendiente. **Enviar todo el restante** llena todo de una vez.
4. **Lote / vence**: si el inventario del ERP está cargado, el sistema propone el lote que vence primero. **Si el inventario tiene lotes de ese ítem, el lote es obligatorio**: sin él aparece *"Falta el lote de …"* y no se puede confirmar. **¿Por qué?** Es lo que permite encontrar a qué clientes llegó un lote si hay que retirarlo del mercado. Para ítems sin lotes en el inventario solo verás un aviso.
5. Revisa el **Resumen** y marca **"Confirmo que los datos son correctos. El despacho registrado no se podrá modificar."**
6. **Confirmar despacho**. El botón solo se activa con la casilla marcada, un egreso, una fecha y al menos una unidad.

![Despacho lleno](img/control-consumibles/34-despacho-modal-lleno.png)

![Resumen y confirmación](img/control-consumibles/34b-despacho-resumen-confirmacion.png)

![Lote obligatorio](img/control-consumibles/f6-lote-obligatorio.png)

Al confirmar el despacho, el sistema:

- crea el **enlace de recepción** del cliente y se lo envía por correo, si el cliente tiene correo registrado;
- avisa al asesor, a operaciones y a **backoffice** (para que facture ese egreso).

En el despacho verás **Recepción pendiente** y el botón **Enlace de recepción**, que copia el enlace para enviarlo por WhatsApp si hace falta.

**El sistema no te deja enviar más que el Restante.** Si lo intentas, aparece *"Hay cantidades mayores al restante o inválidas"*.

Si la existencia en bodega es menor que lo pedido o el inventario no está actualizado, verás un aviso para **verificar físicamente** antes de despachar.

![Despacho registrado](img/control-consumibles/35-despacho-registrado.png)

### Acta de entrega

En **Despachos registrados**, pulsa **Acta de entrega**. Se abre una hoja lista para imprimir o guardar como PDF con:

- el cliente, el proceso, el egreso, la fecha y el pedido;
- cada ítem con su lote, su vencimiento y las unidades;
- un **código QR con el enlace** para que el cliente confirme lo que recibió (el mismo enlace que ya se envió por correo);
- espacios de firma de quien entrega y de quien recibe.

El acta **no muestra precios**.

![Acta de entrega](img/control-consumibles/37-acta-de-entrega.png)

> **Logística** (sin jefatura) ve la misma bandeja y el detalle, pero no tiene el botón de despacho.

---

## 6. Facturar cada egreso (Backoffice comercial)

Primero se despacha y luego se factura **lo que salió**, egreso por egreso. Así la factura siempre coincide con lo que recibió el cliente, aunque el despacho haya sido parcial.

1. Entra a la bandeja **Por facturar**. Lista los expedientes con egresos sin factura; el número cuenta egresos. Los indicadores te dicen cuántos faltan y desde hace cuántos días.
2. Abre el expediente. En **Pedidos y despachos** → **Despachos registrados**, cada egreso muestra su fecha, el número de egreso, los ítems con lote, el **Valor** (unidades enviadas × precio del contrato) y la etiqueta **Por facturar**.
3. En la tabla del pedido tienes además **Precio unit.**, **Valor enviado** y **Bodega** por ítem.
4. Emite la factura en el ERP. Luego, en ese egreso, escribe el **N.º de factura** (ej. *001-002-000004512*) y la **Fecha**, y pulsa **Registrar factura**.
5. El egreso pasa a **Factura 001-002-… · fecha**, sale de tu bandeja y queda en el historial y en el Excel.

| Bandeja Por facturar | Registrar factura |
|---|---|
| ![Por facturar](img/control-consumibles/f1-bandeja-por-facturar.png) | ![Registrar factura](img/control-consumibles/f1-registrar-factura.png) |

![Factura registrada](img/control-consumibles/f1-factura-registrada.png)

- **Una factura por egreso, y no se modifica.** Si te equivocaste de número, avisa a TI.
- Si un egreso lleva más de un día sin factura, recibes un **recordatorio** de lunes a viernes a las 9:00.
- Si el cliente reporta una **diferencia** en un egreso que ya facturaste, te llega un aviso por si corresponde una nota de crédito.

---

## 7. Confirmación del cliente y diferencias

Quien recibe abre el enlace que le llegó por correo, o escanea el QR del acta, desde su celular. No necesita usuario.

1. Ve la lista de lo enviado, con lote y vencimiento.
2. Si algo no llegó completo, escribe en **Llegó** la cantidad recibida.
3. Llena **Nombre de quien recibe \*** y, si quiere, la **Cédula**.
4. **Observaciones**: obligatorias si hay diferencia. Ej.: *Llegaron 3 cajas de PreciControl; una vino golpeada y se devolvió al transportista.*
5. Pulsa **Recibí todo conforme** o **Reportar diferencia**.

| Lo que ve el cliente | Diferencia reportada |
|---|---|
| ![Recepción en celular](img/control-consumibles/38-recepcion-cliente-movil.png) | ![Recepción enviada](img/control-consumibles/40-recepcion-enviada.png) |

La respuesta aparece enseguida dentro del sistema, en el despacho (**"Diferencia reportada: …"**), y suma al indicador **Diferencias en entregas (30 d)** de Operaciones. Si es una diferencia, avisa al jefe de logística, al asesor, a operaciones y a backoffice. Mientras el cliente no responda, el despacho muestra **Recepción pendiente**. Si pasan 3 días sin respuesta, el jefe de logística recibe un recordatorio.

![Diferencia visible en el sistema](img/control-consumibles/49-diferencia-en-sistema.png)

### Resolver una diferencia (Jefe de logística)

Toda diferencia reportada se resuelve. Debajo del despacho aparecen dos botones:

- **Reponer**: el sistema ya trae lo que falta por ítem (lo enviado menos lo que el cliente dijo que llegó) y puedes ajustarlo. Escribe el motivo y pulsa **Confirmar reposición**. Esas unidades aparecen como **Pendiente** en el siguiente pedido del asesor y **no descuentan del máximo del contrato**: es una reposición, no un consumo nuevo.
- **Cerrar con motivo**: cuando no corresponde reponer. Ej.: *el cliente encontró la caja en su bodega; llegó completo.*

En los dos casos el motivo es obligatorio y queda en el historial. Avisa al asesor, a operaciones y a backoffice.

![Reponer diferencia](img/control-consumibles/f9-reponer-precargado.png)

---

## 8. Consultas para todos los roles

### Consumo y saldos

Por cada ítem: **Máximo**, **Pedido**, **Enviado**, **Por enviar**, **Saldo libre** y una barra de uso con su estado (*En rango*, *En alerta*, *Saldo agotado*). Si se aprobaron excedentes, la etiqueta **Excedente +N · X % del máximo**. Operaciones, jefe financiero, logística y backoffice ven además **Bodega** (existencia según el último inventario del ERP). Operaciones, jefe financiero, gerencia y backoffice ven también **Precio unit.** y **Valor enviado**.

Los filtros de arriba son: Todos, En alerta, Agotados, Por enviar y Quiebre proyectado. **Quiebre proyectado** significa que, al ritmo actual, el saldo se acabará antes del fin del contrato.

**Plazo del contrato**: con **Editar** se fijan las fechas de inicio y de fin. Con ellas, el sistema calcula el ritmo de consumo y la fecha estimada en que se agotará cada ítem.

**Versiones**: el jefe de operaciones puede registrar versiones de un producto (por ejemplo, un cambio de presentación). Logística elige la versión al despachar.

**Exportar Excel**: descarga el control y los despachos, con la **factura** de cada egreso. Comercial, jefe comercial y logística lo reciben **sin columnas de precio ni de valor**.

### Historial

En la pestaña **Historial** → **Historial del expediente** (pulsa para desplegar) aparece todo lo que pasó, con fecha y quién lo hizo:

- creación y registro (con quién registró);
- pedidos, aprobaciones con el motivo de operaciones, y cancelaciones;
- canjes;
- despachos con su egreso y facturas;
- respuestas del cliente y resoluciones de diferencias;
- cambios de precio (estos solo los ven operaciones, gerencia y backoffice).

![Historial](img/control-consumibles/f9-historial-completo.png)

### Trazabilidad de lotes

Bandeja **Trazabilidad de lotes**: escribe el **Número de lote** y pulsa **Buscar**. Verás a qué clientes y expedientes llegó ese lote, con el egreso, la fecha y las unidades. Úsala ante una alerta de retiro de producto.

![Trazabilidad de lote](img/control-consumibles/45-trazabilidad-lote.png)

### Resumen económico (operaciones y gerencia)

El **valor enviado** se puede ver por periodo o para todos los periodos, desglosado por expediente. Las unidades sin precio se muestran aparte y no suman al valor.

![Resumen económico](img/control-consumibles/46-resumen-economico.png)

---

## Preguntas frecuentes

**Busco el cliente y no aparece.**
Escribe al menos 2 letras. Si sigue sin aparecer, no está en tu cartera: regístralo con **Registrar cliente** o pide su asignación.

**Me equivoqué en una cantidad máxima después de registrar.**
Ya no se puede editar. Si necesitas más de un ítem, solicita un **canje**. Si el error es grande, el jefe de operaciones puede cancelar el expediente para que crees uno nuevo.

**Envié un pedido con un número mal escrito.**
Cancélalo tú mismo con **Cancelar pedido**, siempre que Logística no haya despachado nada todavía, y vuelve a hacerlo. Lo que traía pendiente no se pierde.

**No me deja registrar el expediente.**
El mensaje dice qué falta. Lo más común es el **plazo del contrato**: complétalo en la tarjeta del borrador.

**Soy jefe comercial (o gerencia) y no veo "Nuevo pedido".**
Es lo esperado: esos roles son de consulta. Los pedidos y canjes los hace el asesor dueño del expediente.

**¿Por qué el pedido dice "Sin stock" en un ítem?**
Según el último inventario del ERP no hay existencia. Puedes pedirlo igual; Logística lo enviará cuando llegue y quedará pendiente para el mes siguiente.

**¿Qué pasa con lo que Logística no alcanzó a enviar?**
Queda como **Restante** en ese pedido y aparece como **Pendiente** en tu siguiente pedido. No hay que volver a pedirlo.

**¿Por qué no aparece un ítem al solicitar un canje?**
Porque no tiene precio. Pide al jefe de operaciones que lo fije.

**El botón "Confirmar despacho" está gris.**
Falta marcar la casilla de confirmación, el número de egreso, la fecha, al menos una cantidad en **Enviar**, o el **lote** de un ítem que tiene lotes en el inventario.

**Facturé un egreso con el número equivocado.**
La factura registrada no se edita; avisa a TI para corregirla.

**¿Puedo despachar un pedido que tiene excedente por aprobar?**
No. Aparece en **Por despachar** cuando el jefe de operaciones lo aprueba o rechaza el excedente.

**El cliente dice que no le llegó algo.**
Pídele que lo reporte con el enlace que le llegó por correo o con el QR del acta. Después, el jefe de logística decide si se **repone** (va al siguiente pedido) o se **cierra con motivo**.

---

## Resumen rápido

| Necesito… | Quién | Dónde |
|---|---|---|
| Crear un expediente | Comercial | **Nuevo expediente** |
| Cargar cantidades máximas | Comercial | Borrador → pestaña del área → **Mostrar sugeridos sin cantidad** |
| Fijar el plazo del contrato | Comercial | Borrador → **Plazo del contrato** → **Editar** |
| Congelar el contrato | Comercial | **Registrar** → **Confirmar** |
| Pedir el mes | Comercial | Expediente → **Nuevo pedido** → **Enviar pedido** → **Confirmar** |
| Corregir un pedido sin despachos | Comercial (el suyo) / Jefe de operaciones | **Cancelar pedido** y volver a pedir |
| Reforzar un ítem | Comercial | **Consumo y saldos** → **Solicitar canje** |
| Fijar precios | Jefe de operaciones | **Consumo y saldos** → Precio unit. → ✓ |
| Aprobar excedentes y canjes | Jefe de operaciones | Bandeja **Excedentes y canjes** (motivo obligatorio) |
| Cancelar un expediente | Jefe de operaciones | **Cancelar expediente** |
| Despachar | Jefe de logística | **Por despachar** → **Registrar despacho** |
| Imprimir el acta o copiar el enlace | Jefe de logística / logística | **Despachos registrados** → **Acta de entrega** / **Enlace de recepción** |
| Facturar un egreso | Backoffice comercial | **Por facturar** → **Registrar factura** |
| Confirmar la recepción | Cliente | Enlace del correo o QR del acta |
| Resolver una diferencia | Jefe de logística | Despacho → **Reponer** / **Cerrar con motivo** |
| Rastrear un lote | Operaciones, logística, jefe comercial, gerencia | **Trazabilidad de lotes** |
| Ver valores | Operaciones, gerencia, backoffice | **Resumen económico** (operaciones, gerencia) · pedido y despachos (backoffice) |
