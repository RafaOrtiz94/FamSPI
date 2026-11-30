const fs = require("fs");
const B = (id) => "/_blob/" + id;
const IMG = { bo1:"dd212c0cfcde23697664b1d491e9bd9d", bo2:"25ed3602d2becf073b4ef28ba4b15813", bo3:"f591950f42737a6773153802511fb4b7", bo4:"593b21812f79b0a5d5182f51f6e5aedd", bo5:"90ed5f44116f816700513afbee06076d", lo1:"f333f65a33b3ef1907970d9f97377d05", lo2:"c0d8509d67f3b19b3fa59ac556733e44", fin:"8ee745eb0444c1e58c302daf2552114a", c00:"9d441e0ff62aab5dc6fe845ab892bde8", c02:"57ca0fa296c76d722a5cfc59ae0acafa", c06:"e65083531352001c40c7fae2f99f9b29", c09:"c1bf0e37e97afd731d918207e1c71128", c13:"bff1eecfa8dd1fe8b10275be933192c5", cf3:"3b3bedd86e7744f62c2f17693cb8c76c", c17:"d17b97dfbfc69461b37f30bd5fddcd6a", cf5:"9d3dcea79398cd555bd48cf435df24a3", o18:"392f28b3fb09505109fe4c5e77c01ec9", o28:"9e45d739def0bfeb29c1bb058a009d94", o21:"6a526937b77f12be10b1a518471a2791", l37:"b896dc85ff869614501b11dd291b721c", k38:"9a3b89156847a76f3c941e2439b20f5c", k49:"0026900bfd744b02aa12a7dcbacb8093", q9:"048181636737269715eda3dd0abfac93", q45:"c731a7349801dc857d2bebd649b33db7", q46:"969466363a2620135c9869677fdcd659" };
const out = {};
const sec = (id, html, cls = "", tr = "fade") => (out[id] = `<section id="${id}"${cls ? ` class="${cls}"` : ""} data-transition="${tr}">\n${html}\n</section>\n`);
// Diapositiva de paso: rol, titulo, pasos numerados, captura
const step = (id, role, title, steps, img, alt, note, tip) => sec(id, `<p class="role rise">${role}</p>
<h2 class="rise" style="--i:1">${title}</h2>
<div class="split">
<div class="text">
${steps.map((s, i) => `<div class="pt rise" style="--i:${i + 2}"><p class="n">${i + 1}</p><p>${s}</p></div>`).join("\n")}${tip ? `\n<p class="tip rise" style="--i:${steps.length + 2}">${tip}</p>` : ""}
</div>
<img class="shot fade" style="--i:2" src="${B(IMG[img])}" alt="${alt}">
</div>
<aside>${note}</aside>`);
const hero = (id, cls, eyebrow, title, lead, note) => sec(id, `<div class="section-hero">
<p class="eyebrow rise">${eyebrow}</p>
<h1 class="rise" style="--i:1">${title}</h1>
<p class="lead rise" style="--i:2">${lead}</p>
</div>
<aside>${note}</aside>`, cls);

hero("cover", "dark", "Capacitación · FamSPI", "Control de Consumibles", "Cómo funciona hoy y qué hace cada rol, paso a paso: del expediente del contrato a la entrega confirmada por el cliente.", "Bienvenida. Recorremos el módulo como está hoy en producción y cómo debe usarlo cada rol. Cada sección trae capturas reales del sistema.");

sec("flujo", `<p class="eyebrow rise">El flujo completo</p>
<h2 class="rise" style="--i:1">Seis pasos, cada uno con un dueño</h2>
<div class="flow six">
<div class="step rise" style="--i:2"><p class="num">1</p><h3>Expediente</h3><p class="who">Customer Lead lo crea y registra</p></div>
<div class="arrow fade" style="--i:3"><x-shape kind="arrow-right"></x-shape></div>
<div class="step rise" style="--i:3"><p class="num">2</p><h3>Precios</h3><p class="who">Supply and Demand Planning Lead</p></div>
<div class="arrow fade" style="--i:4"><x-shape kind="arrow-right"></x-shape></div>
<div class="step rise" style="--i:4"><p class="num">3</p><h3>Pedido</h3><p class="who">Customer Lead, cada mes</p></div>
<div class="arrow fade" style="--i:5"><x-shape kind="arrow-right"></x-shape></div>
<div class="step rise" style="--i:5"><p class="num">4</p><h3>Egreso</h3><p class="who">Order Management Specialist</p></div>
<div class="arrow fade" style="--i:6"><x-shape kind="arrow-right"></x-shape></div>
<div class="step rise" style="--i:6"><p class="num">5</p><h3>Despacho</h3><p class="who">Warehousing Distribution Lead</p></div>
<div class="arrow fade" style="--i:7"><x-shape kind="arrow-right"></x-shape></div>
<div class="step rise" style="--i:7"><p class="num">6</p><h3>Recepción</h3><p class="who">El cliente confirma</p></div>
</div>
<p class="flow-note rise" style="--i:8">Todo vive en <b>Compras y Equipos → Control de Consumibles</b>. Cada rol entra directo a su bandeja de trabajo.</p>
<aside>Este es el mapa de toda la capacitación. Si un pedido pide más del saldo del contrato, entre el paso 3 y el 4 el Supply and Demand Planning Lead aprueba el excedente.</aside>`, "dark");


sec("roles", `<p class="eyebrow rise">Quién hace qué</p>
<h2 class="rise" style="--i:1">Cada rol ve solo su trabajo</h2>
<table class="roles rise" style="--i:2">
<tr><th>Rol</th><th>Su bandeja</th><th>Qué hace</th></tr>
<tr><td><b>Customer Lead</b></td><td>Borradores · Expedientes</td><td>Crea expedientes, hace el pedido mensual, pide canjes. No ve precios.</td></tr>
<tr><td><b>Supply and Demand Planning Lead</b></td><td>Excedentes y canjes</td><td>Fija precios, aprueba excedentes y canjes, cancela.</td></tr>
<tr><td><b>Order Management Specialist</b></td><td>Por egresar</td><td>Sube el inventario del ERP, registra el egreso y luego la factura.</td></tr>
<tr><td><b>Warehousing Distribution Lead</b></td><td>Por despachar</td><td>Confirma el despacho o lo devuelve; resuelve diferencias.</td></tr>
<tr><td><b>Cliente</b></td><td>Enlace del acta</td><td>Confirma lo recibido o reporta una diferencia.</td></tr>
<tr><td><b>Consulta</b></td><td>Expedientes</td><td>Commercial Head, Warehouse Distribution Coordinator, Finance Business Operations Head y CEO.</td></tr>
</table>
<aside>Los roles de consulta ven expedientes, saldos y trazabilidad; Finance Business Operations Head y CEO ven también los valores.</aside>`);

hero("s-comercial", "accent", "Rol 1 · Customer Lead", "El Customer Lead arma el contrato y pide cada mes", "Crear el expediente, cargar las cantidades máximas, registrarlo y enviar el pedido mensual.", "Sección para Customer Leads.");
step("com-inicio", "Customer Lead", "Tu pantalla de entrada", ["Entra a <b>Compras y Equipos → Control de Consumibles</b>.", "Arriba ves tus indicadores: expedientes activos, sin pedido este mes, en revisión y borradores.", "Trabaja desde <b>Borradores</b> y <b>Expedientes</b>: solo ves los tuyos."], "c00", "Pantalla de entrada del Customer Lead", "Muestren dónde está el módulo y los indicadores. El Customer Lead nunca ve precios ni valores.");
sec("com-origen", `<p class="eyebrow rise">De dónde salen las cantidades máximas</p>
<h2 class="rise" style="--i:1">Del business case, por uno de dos caminos</h2>
<aside>Las cantidades máximas del contrato vienen del business case. Si el proceso está activo en FamSPI, se importan desde su BC; si el contrato se ganó fuera del sistema, se lee el BC resuelto. Nadie las carga ni las edita a mano.</aside>`);
step("com-compra", "Customer Lead · Camino A", "Desde un proceso de compra activo", ["Abre la compra en <b>Compras y Equipos</b>.", "Con el contrato disponible se habilita la pestaña <b>Control de Insumos</b>.", "Pulsa <b>Crear expediente</b>: cliente, proceso y business case vienen de la compra.", "Pulsa <b>Abrir en Control de Consumibles</b>."], "p1", "Crear expediente desde una compra", "No hay que subir documentos previos: la compra ya los tiene. El expediente queda ligado a la compra y a su business case.");
step("com-bc", "Customer Lead · Camino A", "Importar las cantidades del business case", ["Abre el subexpediente del área, por ejemplo <b>Química</b>.", "Pulsa <b>Importar consumos BC</b>.", "Revisa las cajas y unidades; cada ítem queda marcado <b>Business case</b>."], "p3", "Cantidades importadas desde el business case", "Las cantidades máximas no se cargan ni se editan a mano. Si algo no cuadra, se corrige el business case y se vuelve a importar.", "Nadie edita las cantidades: solo cambian con el business case o con un canje aprobado.");
step("com-crear", "Customer Lead · Camino B", "Proceso previo, fuera del sistema", ["Pulsa <b>Nuevo expediente</b>.", "Usa <b>Leer business case resuelto</b> (Excel o CSV): llena datos y cantidades máximas.", "Revisa lo que trajo y pulsa <b>Crear expediente</b>."], "c02", "Formulario de nuevo expediente", "Este camino es para contratos ganados antes o fuera de FamSPI. Cliente, entidad y equipos quedan fijos desde la creación.", "Sin business case resuelto no hay cantidades: no se cargan a mano.");
step("com-docs", "Customer Lead · Camino B", "Subir documentos previos", ["Sube los 4 obligatorios: oferta, contrato, F.ST-07 y F.ST-10.", "El aviso <b>Faltan N</b> cambia a <b>Completo</b>."], "c06", "Documentos previos completos", "Como el proceso no pasó por el sistema, se pide la evidencia. En el camino A no hace falta.");
step("com-registrar", "Customer Lead", "Registrar el expediente", ["En <b>Plazo del contrato</b> pon inicio y fin; aplica a los dos caminos.", "Pulsa <b>Registrar</b> y lee el resumen.", "Pulsa <b>Confirmar</b>: pasa a <b>Expedientes</b> como registrado."], "c13", "Confirmación de registro", "Si falta cliente, entidad, objeto, equipo, documentos, cantidades o plazo, el sistema dice qué falta y no deja registrar. Después del registro las cantidades solo cambian con un canje aprobado.");
step("com-pedido", "Customer Lead", "Hacer el pedido del mes", ["En el expediente: <b>Pedidos y despachos → Nuevo pedido</b>.", "Escribe en <b>Solicitar</b> (hasta el disponible) o pulsa <b>Usar sugeridos</b>.", "Revisa <b>Bodega</b>: Disponible, Parcial o Sin stock.", "Pulsa <b>Enviar pedido</b> y luego <b>Confirmar</b>."], "cf3", "Confirmación del pedido mensual", "Lo pendiente de meses anteriores se arrastra solo; no hay que volver a pedirlo. Si pide más del doble del promedio, el sistema avisa pero no bloquea.");
step("com-excedente", "Customer Lead", "Llegaste al máximo: solicita un excedente", ["<b>Solicitar</b> no deja pasar del disponible; en 0 verás <b>Máximo del contrato alcanzado</b>.", "Pulsa <b>Solicitar excedente</b>: unidades por encima del máximo y el motivo.", "Pulsa <b>Agregar excedente</b> y envía el pedido: queda <b>excedente por aprobar</b>."], "o2", "Ventana para solicitar un excedente", "El motivo es obligatorio (mínimo 10 caracteres) y lo ve el Supply and Demand Planning Lead al decidir. El pedido lleva todo el disponible más el excedente.");
step("com-enviado", "Customer Lead", "Después de enviar", ["Sin excedente, el pedido queda <b>aprobado</b> y pasa a Order Management.", "Con excedente, queda en <b>excedente por aprobar</b> hasta que decida el Supply and Demand Planning Lead.", "¿Error? <b>Cancelar pedido</b> mientras no tenga egresos."], "c17", "Pedido enviado", "La tabla del pedido muestra pendiente previo, nuevo, extra, aprobado, enviado y restante.");

hero("s-operaciones", "accent", "Rol 2 · Supply and Demand Planning Lead", "Supply and Demand Planning pone precios y decide lo excepcional", "Precios del contrato, excedentes, canjes y cancelaciones. Siempre con motivo.", "Sección para el Supply and Demand Planning Lead.");
step("ops-bandeja", "Supply and Demand Planning Lead", "Tu bandeja: Excedentes y canjes", ["Entra a <b>Excedentes y canjes</b>: todo lo que espera tu decisión.", "Los indicadores muestran excedentes, canjes, líneas sin precio y diferencias de entrega."], "o18", "Bandeja de excedentes y canjes", "Bandeja vacía con check verde: está al día.");
step("ops-excedente", "Supply and Demand Planning Lead", "Aprobar o rechazar un excedente", ["Abre el pedido en <b>excedente por aprobar</b>.", "En <b>Aprobar extra</b> puedes bajar la cifra para aprobar solo una parte.", "Escribe el motivo (obligatorio) y pulsa <b>Aprobar excedente</b> o <b>Rechazar excedente</b>."], "cf5", "Excedente con motivo", "El Customer Lead ve el motivo en su pedido. Lo aprobado de más no consume el máximo; Consumo y saldos lo marca en rojo si supera el 10 % del máximo.");
step("ops-canje", "Supply and Demand Planning Lead", "Revisar un canje", ["El Customer Lead pide reforzar un ítem con saldo de otro.", "Revisa la cobertura en valor que calcula el sistema.", "Aprueba o rechaza con motivo."], "o28", "Revisar canje", "El canje usa precios del expediente, por eso un ítem sin precio no puede entrar en un canje.");
step("ops-precios", "Supply and Demand Planning Lead", "Fijar precios", ["En <b>Consumo y saldos</b>, escribe el <b>Precio unit.</b> por caja.", "Pulsa el visto azul para guardar.", "Con business case: <b>Tomar precios del BC</b> llena los que falten."], "o21", "Consumo y saldos con precios", "Cambiar un precio no altera el valor de lo ya despachado. Sin precio, el ítem no suma al resumen económico.");

hero("s-backoffice", "accent", "Rol 3 · Order Management Specialist", "Order Management egresa con el stock real", "Nuevo: cada egreso empieza subiendo el inventario del ERP del día.", "Sección para el Order Management Specialist.");
step("bo-bandeja", "Order Management Specialist", "Tu bandeja: Por egresar", ["Entra a <b>Por egresar</b>: pedidos aprobados sin egreso.", "Abre el expediente → <b>Pedidos y despachos</b>.", "Pulsa <b>Registrar egreso</b> en el pedido."], "bo1", "Bandeja Por egresar", "El indicador muestra cuántos pedidos esperan y los días del más antiguo. Hay recordatorio diario si un pedido pasa más de un día sin egreso.");
step("bo-inventario", "Order Management Specialist", "Paso 1: subir el inventario del ERP", ["Si la última carga es anterior al pedido o al último egreso, el sistema lo pide.", "Pulsa <b>Seleccionar CSV</b> y elige el reporte de existencias del ERP."], "bo2", "Aviso para subir el inventario", "Por qué: sin inventario al día no sabemos si el lote existe. La regla compara con el último egreso de cualquier pedido.", "Sin la carga actualizada no se puede continuar.");
step("bo-carga", "Order Management Specialist", "Revisar y confirmar la carga", ["Revisa el resumen y las diferencias contra la carga anterior.", "Si hay avisos, marca que es el reporte completo.", "Pulsa <b>Confirmar carga</b>."], "bo3", "Vista previa de la carga del inventario", "La carga reemplaza las existencias vigentes para todos los roles.");
step("bo-egreso", "Order Management Specialist", "Paso 2: registrar el egreso", ["Llena <b>Número de egreso</b> y <b>Fecha de egreso</b>; la factura es opcional.", "En cada ítem: lote, vencimiento y unidades a <b>Enviar</b>.", "Marca la confirmación de que el egreso ya está en el ERP.", "Pulsa <b>Registrar egreso</b>."], "bo4", "Formulario de egreso y factura", "Lo que no se envía queda pendiente. Enviar todo el restante llena las cantidades. Registrar el lote permite rastrear un retiro de producto.");
step("bo-listo", "Order Management Specialist", "Egreso registrado", ["El egreso queda <b>Por despachar</b> y le llega al Warehousing Distribution Lead.", "Mientras no se despache, no puedes registrar otro egreso de ese pedido.", "Si el Warehousing Distribution Lead lo devuelve, el pedido vuelve a tu bandeja con el motivo."], "bo5", "Egreso registrado", "Si el Warehousing Distribution Lead devuelve el egreso, se anulan sus líneas y factura en el sistema; hay que anularlo también en el ERP y volver a subir el inventario.");
step("bo-factura", "Order Management Specialist", "Registrar la factura cuando se emita", ["Si el egreso salió sin factura, queda en la bandeja <b>Por facturar</b>.", "En el egreso, escribe el <b>N.º de factura</b> y la <b>Fecha</b>.", "Pulsa <b>Registrar factura</b>: puede ser antes o después del despacho."], "bo6", "Bandeja Por facturar", "Una factura por egreso; una vez registrada no se modifica. El indicador muestra los egresos sin facturar.");

hero("s-logistica", "accent", "Rol 4 · Warehousing Distribution Lead", "Warehousing despacha lo que ya tiene egreso", "Confirmar la salida con la fecha real, o devolver a Order Management si algo no cuadra.", "Sección para el Warehousing Distribution Lead.");
step("lo-despachar", "Warehousing Distribution Lead", "Confirmar el despacho", ["Entra a <b>Por despachar</b> y abre el expediente.", "En el egreso <b>Por despachar</b>, pon la <b>Fecha de envío</b> y notas (guía, transporte).", "Pulsa <b>Confirmar despacho</b>.", "¿No se puede enviar? <b>Devolver</b> con el motivo."], "lo1", "Egreso por despachar", "Devolver exige un motivo de al menos 5 caracteres; por ejemplo, lote no encontrado en bodega. Order Management recibe el aviso.");
step("lo-despachado", "Warehousing Distribution Lead", "Despachado: sale el enlace al cliente", ["El egreso queda <b>Despachado por</b> tu nombre.", "El cliente recibe el enlace para confirmar la recepción.", "Imprime el <b>Acta de entrega</b> desde el mismo egreso."], "lo2", "Egreso despachado", "El enlace de recepción se envía solo cuando Warehousing confirma el despacho, no al registrar el egreso.");
step("lo-acta", "Warehousing Distribution Lead", "Acta de entrega", ["Pulsa <b>Acta de entrega</b> para imprimirla.", "Lleva el código que el cliente usa para confirmar."], "l37", "Acta de entrega", "El acta acompaña físicamente la entrega.");

sec("cliente", `<p class="role rise">Cliente y Warehousing Distribution Lead</p>
<h2 class="rise" style="--i:1">El cliente confirma; Warehousing resuelve diferencias</h2>
<div class="client">
<div class="text">
<div class="pt rise" style="--i:2"><p class="n">1</p><p>El cliente abre el enlace, sin usuario, y confirma lo recibido.</p></div>
<div class="pt rise" style="--i:3"><p class="n">2</p><p>Si falta algo, reporta la diferencia.</p></div>
<div class="pt rise" style="--i:4"><p class="n">3</p><p>El Warehousing Distribution Lead decide: <b>reponer</b> en el próximo pedido o <b>cerrar</b> con motivo.</p></div>
</div>
<img class="phone fade" style="--i:2" src="${B(IMG.k38)}" alt="Recepción del cliente en el celular">
<img class="mini fade" style="--i:3" src="${B(IMG.k49)}" alt="Diferencia en el sistema">
</div>
<aside>Lo repuesto aparece solo como pendiente en el siguiente pedido del Customer Lead.</aside>`);

hero("s-consulta", "accent", "Para todos", "Consultas y control", "Historial, trazabilidad de lotes y resumen económico.", "Sección de consulta para todos los roles.");
step("q-historial", "Todos los roles", "Historial del expediente", ["Pestaña <b>Historial</b>: cada paso con fecha y responsable.", "Incluye egresos, despachos, devoluciones, aprobaciones y recepciones."], "q9", "Historial completo", "Útil para auditoría: quién hizo qué y cuándo.");
step("q-traza", "Supply and Demand Planning · Warehousing", "Trazabilidad de lotes", ["Pestaña <b>Trazabilidad de lotes</b>.", "Busca un lote y ve a qué clientes y egresos salió."], "q45", "Trazabilidad de un lote", "Clave ante un retiro de producto: por eso el lote se registra en el egreso.");
step("q-economico", "Supply and Demand Planning · Finance · CEO", "Resumen económico", ["Pestaña <b>Resumen económico</b>: valor despachado por expediente y mes.", "El Finance Business Operations Head lo consulta sin modificar nada."], "q46", "Resumen económico", "Usa los precios del expediente congelados al momento de cada egreso.");

sec("reglas", `<p class="eyebrow rise">Reglas que el sistema hace cumplir</p>
<h2 class="rise" style="--i:1">Seis reglas para recordar</h2>
<div class="rules">
<div class="rule rise" style="--i:2"><h3>Inventario antes del egreso</h3><p>Sin una carga posterior al pedido y al último egreso, no hay egreso.</p></div>
<div class="rule rise" style="--i:3"><h3>Máximos solo del business case</h3><p>Nadie los carga ni los edita a mano; solo un canje aprobado los cambia.</p></div>
<div class="rule rise" style="--i:4"><h3>Ninguna factura se pierde</h3><p>Todo egreso sin factura queda en Por facturar hasta registrarla.</p></div>
<div class="rule rise" style="--i:5"><h3>Solo Warehousing despacha</h3><p>Y solo Warehousing puede devolver, siempre con motivo.</p></div>
<div class="rule rise" style="--i:6"><h3>Excedente solo con aprobación</h3><p>Sobre el máximo solo se pide con motivo; Supply and Demand Planning decide.</p></div>
<div class="rule rise" style="--i:7"><h3>El cliente confirma</h3><p>La entrega se cierra con su confirmación o una diferencia resuelta.</p></div>
</div>
<aside>Estas reglas no dependen de la memoria de nadie: el sistema no deja avanzar si no se cumplen.</aside>`, "dark");

sec("rapido", `<p class="eyebrow rise">Resumen rápido</p>
<h2 class="rise" style="--i:1">Si necesitas… haz esto</h2>
<table class="quick rise" style="--i:2">
<tr><th>Necesitas</th><th>Quién</th><th>Dónde</th></tr>
<tr><td>Expediente de una compra activa</td><td>Customer Lead</td><td>Compra → Control de Insumos → Crear expediente</td></tr>
<tr><td>Expediente de un contrato previo</td><td>Customer Lead</td><td>Nuevo expediente → Registrar</td></tr>
<tr><td>Pedir el mes</td><td>Customer Lead</td><td>Pedidos y despachos → Nuevo pedido</td></tr>
<tr><td>Pedir sobre el máximo</td><td>Customer Lead</td><td>Nuevo pedido → Solicitar excedente</td></tr>
<tr><td>Aprobar más del saldo</td><td>Supply and Demand Planning Lead</td><td>Excedentes y canjes</td></tr>
<tr><td>Registrar el egreso</td><td>Order Management Specialist</td><td>Por egresar → Registrar egreso</td></tr>
<tr><td>Registrar la factura</td><td>Order Management Specialist</td><td>Por facturar → Registrar factura</td></tr>
<tr><td>Enviar o devolver</td><td>Warehousing Distribution Lead</td><td>Por despachar → Confirmar despacho</td></tr>
<tr><td>Diferencia del cliente</td><td>Warehousing Distribution Lead</td><td>Egreso → Reponer o cerrar</td></tr>
</table>
<aside>Diapositiva de referencia para dejar proyectada en la ronda de preguntas.</aside>`, "tint");

hero("cierre", "dark", "Gracias", "Preguntas", "Cualquier duda sobre un caso real, consúltenla con su jefe directo o con el Departamento de TI.", "Cierre y ronda de preguntas.");

for (const [id, html] of Object.entries(out)) fs.writeFileSync(`project/slides/${id}.html`, html);
const deck = { v: 5, createdOnFiles: { v: 1, at: "2026-11-26T09:00:00Z" }, lists: "css", format: { v: 1, shared: ["project/deck.css"] }, title: "Capacitación — Control de Consumibles",
  order: Object.keys(out),
  sections: { s1: { description: "El flujo completo y quién hace qué", start: "cover" }, s2: { description: "Customer Lead: expediente y pedido mensual", start: "s-comercial" }, s3: { description: "Supply and Demand Planning Lead: precios, excedentes y canjes", start: "s-operaciones" }, s4: { description: "Order Management: inventario, egreso y factura", start: "s-backoffice" }, s5: { description: "Warehousing y cliente: despacho, devolución y recepción", start: "s-logistica" }, s6: { description: "Consultas, reglas y resumen", start: "s-consulta" } },
  cover: "cover",
  faces: { "space-grotesk": { family: "Space Grotesk", href: "https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@300..700&display=swap" }, inter: { family: "Inter", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" } }, designSystems: [] };
fs.writeFileSync("project/deck.json", JSON.stringify(deck));
console.log(deck.order.length, deck.order.join(","));
