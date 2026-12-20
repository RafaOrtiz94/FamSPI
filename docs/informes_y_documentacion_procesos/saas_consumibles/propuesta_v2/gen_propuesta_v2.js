// Genera Propuesta_FAM-LabControl_v2.0.docx (solución digital, prototipo visual, 3 meses, agente y bonificaciones mensuales)
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, ShadingType,
  ImageRun, TableOfContents, PageBreak, Footer, PageNumber, LevelFormat, BorderStyle, VerticalAlign,
} = require("docx");

const OUT_DIR = process.argv[2];
const CAP = path.join(OUT_DIR, "propuesta_v2", "capturas");
const NAVY = "1F3864", GREY = "404040", LIGHT = "EAF1F8";
const W = 9638; // ancho útil A4 con márgenes de 2 cm (DXA)

// ---------- utilidades ----------
const runs = (text, base = {}) => text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((t) =>
  t.startsWith("**") ? new TextRun({ ...base, text: t.slice(2, -2), bold: true }) : new TextRun({ ...base, text: t }));
const P = (text, opt = {}) => { const { run, ...rest } = opt; return new Paragraph({ spacing: { after: 120, line: 276 }, ...rest, children: runs(text, run || {}) }); };
const PK = (text) => P(text, { keepNext: true, keepLines: true });
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)] });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const B = (t, level = 0) => new Paragraph({ numbering: { reference: "bullets", level }, spacing: { after: 80, line: 264 }, children: runs(t) });
const N = (t) => new Paragraph({ numbering: { reference: "decisions", level: 0 }, spacing: { after: 100, line: 264 }, children: runs(t) });
const note = (t) => new Paragraph({ keepLines: true, spacing: { before: 60, after: 160 }, shading: { type: ShadingType.CLEAR, fill: LIGHT, color: "auto" },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: NAVY, space: 6 } }, children: runs(t, { size: 20 }) });
const caption = (t) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 60, after: 200 }, children: [new TextRun({ text: t, italics: true, size: 18, color: GREY })] });

const border = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
const borders = { top: border, bottom: border, left: border, right: border };
function table(headers, rows, widths) {
  const sum = widths.reduce((a, b) => a + b, 0);
  const ws = widths.map((w) => Math.round((w / sum) * W));
  ws[ws.length - 1] += W - ws.reduce((a, b) => a + b, 0);
  const cell = (text, i, head, shade) => new TableCell({
    width: { size: ws[i], type: WidthType.DXA }, borders,
    shading: head ? { type: ShadingType.CLEAR, fill: NAVY, color: "auto" } : shade ? { type: ShadingType.CLEAR, fill: shade, color: "auto" } : undefined,
    margins: { top: 60, bottom: 60, left: 90, right: 90 }, verticalAlign: VerticalAlign.CENTER,
    children: String(text).split("\n").map((line) => new Paragraph({ spacing: { after: 0, line: 252 },
      children: runs(line, head ? { bold: true, color: "FFFFFF", size: 19 } : { size: 19 }) })),
  });
  return new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: ws,
    rows: [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, i, true)) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => {
        const hi = typeof c === "object" && c !== null;
        return cell(hi ? c.t : c, i, false, hi ? c.fill : undefined);
      }) }))],
  });
}
const gap = () => new Paragraph({ spacing: { after: 120 }, children: [] });

const img = (file, wPx, hPx) => new ImageRun({ type: "png", data: fs.readFileSync(path.join(CAP, file)), transformation: { width: wPx, height: hPx } });
// Dos capturas de móvil lado a lado (390×844 px → 215×465)
function pairOf(a, b, wPx, hPx) {
  const cw = W / 2;
  const c = (x) => new TableCell({
    width: { size: cw, type: WidthType.DXA },
    borders: { top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      left: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, right: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } },
    children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [img(x[0], x[2] || wPx, x[3] || hPx)] }), caption(x[1])],
  });
  return new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [cw, cw], rows: [new TableRow({ cantSplit: true, children: [c(a), c(b)] })] });
}
const wide = (file, wPx, hPx, cap) => [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [img(file, wPx, hPx)] }), caption(cap)];
const phonePair = (a, b) => pairOf(a, b, 215, 465);
const tabletPair = (a, b) => pairOf(a, b, 262, 377);
const desktop = (file, cap) => [new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, children: [img(file, 620, 372)] }), caption(cap)];

// ---------- contenido ----------
const cover = [
  new Paragraph({ spacing: { before: 1800, after: 120 }, children: [new TextRun({ text: "ÁREA DE TECNOLOGÍAS DE LA INFORMACIÓN", bold: true, size: 22, color: "7F7F7F" })] }),
  new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: "FAM LabControl", bold: true, size: 60, color: NAVY })] }),
  new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: "Solución digital para que cada cliente de Famproject controle sus consumibles, reciba alertas y pedidos sugeridos, y alimente el motor de predicción con su consumo real", size: 28, color: GREY })] }),
  ...[["Documento", "Propuesta de proyecto, versión 2.2"], ["Propone", "Área de TI (Enterprise IT Operations Head)"],
    ["Para aprobación de", "General Manager, Sales Manager, Finance Business Operations Head y Wellbeing & Culture Partner"],
    ["Fecha", "22 de noviembre de 2026"], ["Reemplaza a", "Propuesta v2.1 (agrega vistas en tablet y notificaciones push); la v2.1 agregó administradores por contrato, panel del asesor y productos sin etiquetas"], ["Clasificación", "Uso interno"]]
    .map(([k, v]) => new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `${k}: `, bold: true }), new TextRun(v)] })),
  new Paragraph({ children: [new PageBreak()] }),
  note("**Cómo leer este documento.** Los cuatro aprobadores deben leer la sección 1 (resumen) y la sección 11 (decisiones y firmas). La sección 3 muestra con pantallas cómo se vería la solución en teléfono, tablet y computadora, y cómo llegan las notificaciones push; la 4 detalla las funciones, incluidas la gestión de usuarios por contrato (4.1), el seguimiento del asesor comercial (4.2) y la identificación de productos que no admiten etiquetas (4.3); la 5 la compara con las herramientas de Roche, Abbott, Siemens Healthineers y Beckman Coulter; la 6 explica el valor para Famproject; las 7 y 8 detallan el plan de 3 meses, la inversión y las bonificaciones."),
  note("**Sobre las pantallas.** Las imágenes de la sección 3 son un **prototipo visual** con datos ficticios, preparado para que los aprobadores vean cómo se usaría la solución antes de decidir. No son un sistema en operación. Si se aprueba, la solución se desarrolla **desde cero** en un máximo de 3 meses, con las seguridades, pruebas y validación que exige un sistema que usarán clientes externos."),
  new Paragraph({ spacing: { before: 200, after: 120 }, children: [new TextRun({ text: "Contenido", bold: true, size: 28, color: NAVY })] }),
  new TableOfContents("Contenido", { hyperlink: true, headingStyleRange: "1-1" }),
  new Paragraph({ children: [new PageBreak()] }),
];

const s1 = [
  H1("1. Resumen ejecutivo"),
  P("Hoy Famproject sabe qué despacha a cada cliente, pero no sabe cuánto consume realmente el cliente, cuánto le queda en su laboratorio ni cuándo se le va a acabar. Por eso el motor de predicción del SPI acierta dentro de un ±10 % solo en el 38 al 44 % de los productos (medición de noviembre de 2026): aprende de planillas y despachos, no del consumo real. El cliente, por su parte, controla sus reactivos con hojas de cálculo o de memoria, y se entera de un faltante cuando ya lo tiene."),
  P("Los grandes fabricantes resolvieron este problema con soluciones digitales propias (Roche navify Inventory, Abbott AlinIQ, Siemens Atellica Inventory Manager, Beckman Coulter DxONE). Las entregan a sus clientes como servicio de valor agregado y las usan para **ser más competitivos, diferenciarse en procesos públicos, fidelizar al cliente y vender más**, porque el pedido del laboratorio fluye directo a su casa comercial."),
  H3("Qué se propone"),
  P("Desarrollar **FAM LabControl**, una **solución digital** que Famproject entrega a cada cliente y que se configura según sus áreas, equipos, procesos y condiciones de contrato:"),
  B("**Inventario del laboratorio por lote y vencimiento**, que se actualiza solo con cada despacho de Famproject y con cada kit que se abre (escaneo del código del envase)."),
  B("**Alertas** de cobertura, consumo anómalo, vencimiento, estabilidad, pedidos y saldo de contrato, en la aplicación y como notificación push en el teléfono, la tablet o la computadora (también en iPhone)."),
  B("**Pedido sugerido** con el consumo real, que nunca supera el saldo del contrato y explica en palabras simples por qué propone cada cantidad. El cliente lo aprueba y llega directo a Famproject como pedido del expediente."),
  B("**Usuarios por contrato:** el laboratorio puede tener varios **administradores de contrato**, cada uno a cargo de contratos específicos; solo ellos (o el administrador del laboratorio) piden y aprueban el pedido de su contrato."),
  B("**Seguimiento del asesor comercial:** el asesor ve el estado de cada cliente de su cartera (si ya pidió, si tiene un pedido pendiente, cobertura, saldo y avisos) y también puede **hacer el pedido** por el cliente como pedido asistido."),
  B("**Productos que no admiten etiquetas:** para los productos que por normativa del proveedor no pueden llevar ningún código adherido, la identificación viaja aparte: **tarjeta de producto** y **hoja de escaneo** anexa al acta de entrega-recepción, con un código por línea y un **código general para el ingreso masivo** del despacho."),
  B("**Motor de predicción en circuito cerrado**: el consumo real de cada cliente corrige cada mes el motor del SPI y mejora la precisión de los business case."),
  B("**Centro de costos por cliente y proceso** para Famproject: costo real de atender cada contrato frente a lo previsto en el business case, para ajustar costos y medir con precisión la factibilidad del negocio."),
  H3("Plazo, equipo e inversión"),
  table(["Concepto", "Propuesta"], [
    ["Plazo de desarrollo", "**Máximo 3 meses**, desde cero, con entregas mensuales"],
    ["Equipo", "Enterprise IT Operations Head, apoyado por **1 agente de IA de desarrollo** (suscripción de USD 100 al mes)"],
    ["Costo del agente", "USD 100 al mes **más el impuesto a la salida de divisas (ISD, 5 %)** = USD 105 al mes; **USD 315** en los 3 meses"],
    ["Horario", "El desarrollo de código se hace **en gran porcentaje fuera del horario laboral**: noches, fines de semana, feriados y días de paro o suspensión de labores"],
    ["Seguimiento", "**Presentaciones de avance cada mes** (una demostración quincenal y una presentación mensual formal) y **acta de recepción firmada** de cada avance mensual"],
    ["Bonificación", "**Una bonificación por cada mes de desarrollo**, pagada al firmarse el acta de recepción de ese mes. Es **adicional e independiente del salario, de los KPI y de otros proyectos**"],
  ], [28, 72]),
  gap(),
  H3("Qué se pide aprobar ahora"),
  P("Las decisiones D1 a D9 de la sección 11: iniciar el desarrollo de 3 meses, la suscripción del agente, el esquema de bonificación mensual, el calendario de presentaciones y actas, los 2 clientes piloto, el modelo comercial, la regla del pedido asistido y la hoja de escaneo y tarjetas para productos sin etiquetas."),
  note("**Advertencia honesta del Área de TI.** La solución la usarán personas fuera de Famproject. Eso exige separación estricta de datos entre clientes, doble factor de autenticación y cumplimiento de la Ley Orgánica de Protección de Datos Personales como encargado del tratamiento. La solución nunca recibe datos de pacientes: solo cantidades de pruebas y consumibles. La precisión del motor mejora con los meses de datos reales que se acumulen después del desarrollo; acortar el desarrollo no acorta ese aprendizaje."),
];

const s2 = [
  H1("2. Situación actual"),
  H2("2.1 Lo que el SPI ya resuelve y se aprovecha"),
  table(["Módulo del SPI", "Qué hace hoy", "Qué aporta a FAM LabControl"], [
    ["Control de consumibles", "Expedientes por cliente y área, pedidos mensuales, despachos con lote y vencimiento, recepción confirmada por el cliente con código QR", "El circuito pedido → despacho → recepción ya existe del lado de Famproject; la solución lo lleva al cliente"],
    ["Inventario de producto", "Existencias de bodega de Famproject desde el ERP, alertas de vencimiento y de mínimo", "Disponibilidad real para responder un pedido"],
    ["Business case", "Motor de cálculo de consumibles por reglas, entorno del laboratorio (turnos, controles), datos del LIS", "Base del motor de predicción y de la configuración de cada proceso"],
    ["Notificaciones y auditoría", "Notificaciones internas y por correo, auditoría de cambios", "Trazabilidad y copia de alertas para Famproject"],
  ], [22, 39, 39]),
  gap(),
  H2("2.2 Lo que falta"),
  B("**El cliente no ve nada:** todo el control vive dentro de Famproject. El cliente no tiene su inventario, ni su consumo, ni el estado de sus pedidos."),
  B("**El consumo real es desconocido:** Famproject solo conoce lo despachado. Lo que el cliente tiene guardado, lo que venció o lo que repitió no se registra."),
  B("**Las alertas son internas:** avisan a Famproject, no al responsable del laboratorio."),
  B("**El costo real de cada contrato no se mide:** el business case estima, pero nadie compara después lo previsto con lo que realmente costó atender al cliente."),
  H2("2.3 Precisión actual del motor de predicción"),
  P("Medida contra producción entre el 10 y el 18 de noviembre de 2026, sobre 21 business cases y 669 productos entregados:"),
  table(["Indicador", "Antes de las mejoras", "Después de las mejoras (18/11/2026)"], [
    ["Cobertura (productos con predicción)", "67 %", "≈ 99 %"], ["Productos dentro de ±10 %", "9 %", "38 a 44 %"], ["Error total ponderado (WAPE)", "436 %", "74 a 88 %"],
  ], [40, 25, 35]),
  gap(),
  P("Todas las causas identificadas apuntan a lo mismo: **falta el consumo real**, que es justamente lo que esta solución captura."),
];

const s3 = [
  H1("3. Cómo se vería la solución (prototipo visual)"),
  note("Prototipo de interfaz con **datos ficticios** (laboratorio, lotes y personas de ejemplo). Muestra el diseño propuesto: simple, con iconos e ilustraciones, sin pantallas recargadas, adaptable al teléfono y a la computadora, e instalable en el iPhone como aplicación web sin pasar por una tienda."),
  H2("3.1 Inicio y Mi laboratorio"),
  PK("Al entrar, cada persona ve solo lo que tiene que hacer hoy (recibir un despacho, usar primero un lote que vence). **Mi laboratorio** muestra cada área con sus equipos y un \"tanque\" por producto que indica cuántos días de consumo quedan: verde, ámbar o rojo según el tiempo de entrega."),
  phonePair(["01_inicio.png", "Inicio: tareas del día"], ["02_laboratorio.png", "Mi laboratorio: días de cobertura por producto"]),
  H2("3.2 Inventario por lote y recepción de despachos"),
  PK("El inventario se ve por producto y lote, con una línea de tiempo de vencimientos que marca el lote que conviene usar primero (FEFO). Cada despacho de Famproject aparece solo, con su lote y vencimiento; el laboratorio confirma la recepción en 3 toques."),
  phonePair(["03_inventario.png", "Inventario por lote con vencimientos"], ["04_recepcion.png", "Recepción de un despacho de Famproject"]),
  H2("3.3 Escaneo y avisos"),
  PK("Al abrir un kit se escanea el código del envase. Si existe un lote que vence antes, la solución lo sugiere antes de abrir. Los avisos llegan al centro de avisos y como notificación en el teléfono, con horario de silencio configurable."),
  phonePair(["05_escanear.png", "Escaneo: sugiere el lote que vence primero"], ["06_avisos.png", "Centro de avisos y activación de notificaciones"]),
  H2("3.4 Pedido sugerido y reglas de alerta"),
  PK("El pedido sugerido muestra la cantidad, el máximo que permite el contrato y, al tocar **¿Por qué esta cantidad?**, la explicación en palabras simples: consumo mensual, días que se cubren, reserva, existencias y lo que ya viene en camino. Cada laboratorio decide qué avisar, a quién y por qué canal."),
  phonePair(["07_pedido_sugerido.png", "Pedido sugerido con su explicación"], ["10_reglas.png", "Reglas de avisos configurables por el cliente"]),
  H2("3.5 Vista en computadora"),
  ...desktop("08_escritorio_laboratorio.png", "Mi laboratorio en computadora: navegación lateral y contador de avisos"),
  ...desktop("09_escritorio_pedido.png", "Pedido sugerido en computadora"),
  H2("3.6 Vista en tablet"),
  PK("En tablet (por ejemplo, la que se deja junto al refrigerador o en la bodega del laboratorio), la navegación pasa a un riel de iconos a la izquierda para dejar más espacio al contenido. En posición horizontal se muestra el menú completo, como en la computadora."),
  tabletPair(["18_tablet_laboratorio.png", "Tablet vertical: Mi laboratorio"], ["19_tablet_inventario.png", "Tablet vertical: inventario por lote y kits abiertos"]),
  PK("El pedido sugerido y su explicación también se revisan y aprueban desde la tablet."),
  tabletPair(["20_tablet_pedido.png", "Tablet vertical: pedido sugerido con explicación"], ["17_push_contador.png", "Icono de la app con el contador de avisos sin leer", 262, 228]),
  ...wide("21_tablet_horizontal_avisos.png", 600, 417, "Tablet horizontal: centro de avisos y activación de notificaciones en el dispositivo"),
  new Paragraph({ children: [new PageBreak()] }),
  H2("3.7 Notificaciones push"),
  note("Maquetas de cómo se ven las notificaciones en el teléfono. Los textos son los que genera el motor de alertas propuesto; los datos son ficticios."),
  PK("Las alertas llegan como **notificación push** al teléfono o la tablet aunque la aplicación esté cerrada, en iPhone (con la app agregada a la pantalla de inicio, iOS 16.4 o superior), Android y computadoras. Al tocarla se abre directamente la pantalla que corresponde (el pedido sugerido, el lote que vence, el contrato)."),
  phonePair(["15_push_iphone.png", "iPhone: notificaciones en la pantalla de bloqueo"], ["16_push_android.png", "Android: avisos agrupados y aviso para el asesor comercial"]),
  table(["Regla", "Cómo funciona"], [
    ["Permiso", "La solución pide permiso solo cuando la persona toca \"Activar avisos\"; cada persona elige en qué dispositivos los recibe y puede quitarlos"],
    ["A quién llega", "Según el rol y el contrato: el administrador del contrato recibe los de saldo y pedido de su contrato; bodega, los de vencimiento y recepción; el asesor comercial, los de su cartera"],
    ["Horario de silencio", "Configurable por el laboratorio (por ejemplo, de 20:00 a 07:00): durante el silencio el aviso queda en la aplicación y la notificación sale al terminar; los urgentes pueden saltarse el silencio"],
    ["Sin saturar", "La misma alerta no se repite; varios avisos del mismo tipo en pocos minutos llegan como una sola notificación"],
    ["Escalamiento", "Si una alerta urgente no se lee en el plazo configurado, se avisa al administrador del laboratorio"],
    ["Contador", "El icono de la app muestra cuántos avisos quedan sin leer"],
    ["Privacidad", "La notificación solo muestra el producto, la cantidad o el contrato; nunca datos de pacientes"],
  ], [24, 76]),
  gap(),
];

const s4 = [
  H1("4. Funciones de la solución"),
  table(["Función", "Qué hace", "Quién la usa"], [
    ["Configuración por cliente", "Sedes, áreas, equipos y procesos (por ejemplo, un contrato público y un comodato privado a la vez), cada uno con vigencia, techo de entrega, turnos, controles y tiempo de entrega. Precargada desde el SPI", "Administrador del cliente, soporte de Famproject"],
    ["Inventario inteligente", "Existencias por lote, vencimiento y ubicación (ambiente, 2–8 °C, congelado); entradas automáticas desde los despachos; conteos rápidos; ajustes con motivo; traslados", "Bodega y jefe de laboratorio"],
    ["Apertura de kit por escaneo", "Lee el código del envase (o la tarjeta del producto, si el envase no admite códigos), descuenta el inventario, sugiere el lote FEFO y controla la estabilidad desde la apertura", "Analistas"],
    ["Consumo real", "Consumo conciliado (aperturas y diferencias de conteo) y, cuando sea posible, totales diarios del sistema del laboratorio (LIS) sin datos de pacientes", "Jefe de laboratorio, Famproject"],
    ["Alertas y notificaciones", "Seis tipos de alerta con umbral, destinatarios, canal (aplicación, notificación en el teléfono, correo), horario de silencio y escalamiento; sin repetir la misma alerta", "Todos, según su rol"],
    ["Pedido sugerido por contrato", "Calcula cuánto pedir con el consumo real, la reserva y lo que viene en camino, contrato por contrato; limitado por el saldo de ese contrato; explicado; lo aprueba el administrador del contrato y llega al expediente del SPI", "Administrador de contrato (aprueba); jefe de laboratorio (prepara)"],
    ["Gestión de usuarios por contrato", "Varios administradores de contrato, cada uno con sus contratos (titular y suplente); los avisos de saldo y de pedido llegan a quien está a cargo (4.1)", "Administrador del laboratorio"],
    ["Panel del asesor comercial", "Estado de cada cliente y contrato de su cartera y pedido asistido (4.2)", "Asesor comercial de Famproject"],
    ["Identificación sin etiquetas", "Tarjeta de producto y hoja de escaneo anexa al acta, con ingreso por línea o masivo (4.3)", "Bodega, analistas; Logística de Famproject"],
    ["Saldo de contrato", "Saldo del techo de entrega o del comodato por producto, leído del SPI, con alerta antes de agotarse", "Cliente, asesor comercial, Operaciones"],
    ["Motor de predicción", "Compara cada mes lo predicho con lo consumido y ajusta el motor por cliente, equipo y producto", "Famproject (Comercial y Operaciones)"],
    ["Centro de costos", "Costo real de atender cada cliente y proceso frente al business case (sección 6.3)", "Finanzas, General Manager, Sales Manager"],
    ["Tableros e informes", "Para el cliente: consumo, cobertura, vencidos evitados, historial de lotes (útil para ISO 15189). Para Famproject: demanda prevista, clientes en riesgo de quiebre, precisión del motor, adopción", "Cliente y Famproject"],
    ["Seguridad", "Separación de datos entre clientes garantizada por la base de datos, doble factor obligatorio para administradores, auditoría de todo cambio, registros inmutables", "Transversal"],
  ], [20, 56, 24]),
  H2("4.1 Gestión de usuarios y administradores de contrato"),
  P("En un laboratorio, sobre todo en hospitales públicos, cada contrato suele tener un **administrador de contrato** designado, que es quien responde por él y quien hace el pedido. Un laboratorio puede tener varios contratos a la vez (por ejemplo, un contrato público de química y un comodato de hematología), cada uno con su administrador. La solución lo refleja así:"),
  table(["Rol", "Alcance", "Qué puede hacer"], [
    ["Administrador del laboratorio", "Todos los contratos del cliente", "Configura sedes, áreas y equipos; invita usuarios; asigna administradores a cada contrato; ve y aprueba todo"],
    ["**Administrador de contrato**", "Solo los contratos que tiene asignados (como titular o suplente)", "Prepara, ajusta y **aprueba el pedido de su contrato**; ve el saldo y el estado de los pedidos; recibe los avisos de saldo y de pedido pendiente de sus contratos"],
    ["Jefe de laboratorio", "Su laboratorio o área", "Ve cobertura, consumo y avisos; puede preparar el pedido sugerido, que aprueba el administrador del contrato"],
    ["Analista", "Su área", "Abre kits y registra consumo"],
    ["Bodega", "Sus ubicaciones", "Recibe despachos, cuenta, ajusta y traslada"],
    ["Solo lectura", "Lo que se le asigne", "Consulta (por ejemplo, Calidad o auditoría)"],
  ], [24, 30, 46]),
  gap(),
  P("**Reglas:**"),
  B("Cada contrato debe tener al menos un administrador **titular**; puede tener uno o más **suplentes** para vacaciones o ausencias."),
  B("Una persona puede administrar varios contratos, y un contrato puede tener varios administradores."),
  B("El pedido sugerido se calcula y se aprueba **por contrato**: nadie puede pedir con cargo a un contrato que no administra."),
  B("Cada pedido registra quién lo preparó, quién lo aprobó y cuándo, en la auditoría."),
  ...wide("14_equipo_contratos.png", 620, 257, "Maqueta: equipo del laboratorio con administradores por contrato (datos ficticios)"),
  H2("4.2 Seguimiento y pedidos del asesor comercial"),
  P("El asesor comercial de Famproject tiene un panel con **el estado de cada cliente y contrato de su cartera**, para anticiparse en lugar de enterarse del faltante por una llamada:"),
  B("**Pedido del mes:** realizado (con fecha), pendiente (con el plazo), sugerido sin aprobar o plazo vencido."),
  B("**Riesgo de quiebre:** el producto con menor cobertura en días."),
  B("**Saldo del contrato** y avisos abiertos del cliente."),
  B("**Avisos para el asesor:** cuando un cliente de su cartera no ha pedido a pocos días del cierre del período o tiene un producto en cobertura crítica."),
  P("El asesor **también puede hacer el pedido** por el cliente (por ejemplo, cuando el cliente lo solicita por teléfono o en una visita). Se registra como **pedido asistido**, con el nombre del asesor, y el administrador del contrato recibe un aviso. Cada contrato define una de dos reglas (decisión D8):"),
  table(["Regla", "Cómo funciona", "Recomendado para"], [
    ["Con aprobación del cliente", "El pedido del asesor queda en espera hasta que el administrador del contrato lo aprueba en la solución", "Contratos públicos (el administrador del contrato responde por cada pedido)"],
    ["Directo con aviso", "El pedido se envía a Famproject y el administrador del contrato recibe el aviso y el detalle", "Clientes privados que así lo autoricen"],
  ], [24, 46, 30]),
  gap(),
  P("El asesor solo ve los clientes de su cartera, y el pedido asistido respeta el mismo tope por saldo del contrato que el pedido del cliente."),
  ...wide("13_panel_asesor.png", 620, 269, "Maqueta: panel del asesor comercial (datos ficticios)"),
  H2("4.3 Productos que no admiten etiquetas ni códigos adheridos"),
  P("Algunos productos, por normativa del proveedor, **no pueden llevar ninguna etiqueta ni código pegado** sobre el envase. Para esos productos la identificación no va en el envase, sino **aparte**. Se proponen cuatro formas que se combinan:"),
  table(["Solución", "Cómo funciona", "Cuándo se usa"], [
    ["**A. Tarjeta de producto**", "Famproject entrega con el despacho una tarjeta por producto y lote (nombre, lote, vencimiento, temperatura y un código QR). Se guarda en el estante, la gaveta o la puerta del refrigerador del producto, nunca adherida al envase. Al abrir un envase, se escanea la tarjeta", "Productos con restricción de etiquetado, en la apertura diaria de kits"],
    ["**B. Hoja de escaneo anexa al acta**", "Junto al acta de entrega-recepción, el SPI imprime una hoja con **un código por cada línea** del despacho (producto, lote, vencimiento y cantidad) y **un código general**. El código general hace el **ingreso masivo** de todo el despacho; los de línea permiten recibir uno a uno o en ubicaciones distintas", "Todos los despachos (recomendado), tengan o no restricción"],
    ["**C. Selección en pantalla**", "Sin escanear: se elige el producto en la lista del inventario, que ya muestra primero el lote que vence antes (FEFO)", "Respaldo si se pierde la tarjeta o no hay cámara"],
    ["**D. Tablero de códigos por ubicación**", "Una hoja plastificada con los códigos de los productos de una ubicación (por ejemplo, el refrigerador de química), fijada en la ubicación y no en los envases", "Ubicaciones con muchos productos restringidos"],
  ], [22, 52, 26]),
  gap(),
  P("**Cómo se genera:** el SPI ya emite el acta de entrega-recepción con un código QR para confirmar la recepción. Se amplía para imprimir la hoja de escaneo con cada acta y las tarjetas de los productos marcados en el catálogo como \"sin etiquetas\". Cada código es **único y firmado** por Famproject: solo funciona para ese despacho y ese cliente, no se puede copiar a otro laboratorio y, si se pierde, se reimprime desde la solución."),
  ...wide("11_hoja_escaneo.png", 460, 502, "Maqueta: hoja de escaneo anexa al acta, con código general de ingreso masivo y códigos por línea (datos ficticios)"),
  ...wide("12_tarjetas.png", 540, 199, "Maqueta: tarjetas de producto para envases que no admiten códigos (datos ficticios)"),
];

const s5 = [
  H1("5. Comparación con soluciones de fabricantes"),
  H2("5.1 Qué ofrecen Roche, Abbott, Siemens Healthineers y Beckman Coulter"),
  P("Los cuatro grandes fabricantes de diagnóstico tienen su propia solución digital de inventario para el laboratorio. Los datos de resultados son **publicados por los propios fabricantes** (Anexo B)."),
  table(["Solución", "Qué ofrece al laboratorio", "Resultados que publica el fabricante"], [
    ["**Roche** navify Inventory (+ navify Portal / pedidos en línea)", "Inventario en la nube multisede y multimarca por código de barras; recepción escaneando la guía de entrega de productos Roche; control de vencimientos; reposición automática por umbrales. Pedido en línea 24/7 con **los precios del contrato del cliente con Roche**", "Encuesta global: −93 % de quiebres de stock, −74 % en costo de vencidos, −71 % en costo de pedidos. Un hospital en Dinamarca hace más del 98 % de sus pedidos Roche desde la herramienta"],
    ["**Abbott** AlinIQ IMS", "Inventario con RFID sin necesidad de escanear uno por uno; varias sedes; sistema abierto que también registra productos de otras marcas generando etiquetas; trazabilidad completa con fecha de recepción y lote", "Plantea la herramienta contra quiebres de insumos críticos, sobrestock y desperdicio"],
    ["**Siemens Healthineers** Atellica Inventory Manager", "Nube, tablero multi-laboratorio; reactivos Siemens con RFID (ingreso con un clic); registro de uso, lote y vencimiento para la acreditación; propuestas de reposición automáticas y alertas de stock bajo", "Reducción de envíos urgentes (según el fabricante)"],
    ["**Beckman Coulter** DxONE Inventory Manager", "Nube; existencias por producto, lote, cantidad y ubicación; control de vencimientos; órdenes de reposición automática en toda la red de laboratorios", "Caso publicado: el tiempo de inventario bajó de 7 horas a 5 minutos al mes; otro hospital pasó de al menos 8 horas a 30–60 minutos"],
    ["Software genérico (Quartzy, LabCollector y otros)", "Inventario, pedidos y alertas", "No está conectado al distribuidor: el laboratorio digita todo"],
  ], [22, 46, 32]),
  gap(),
  H2("5.2 Para qué las usan los fabricantes"),
  P("Estas herramientas no son solo un servicio técnico: son una **estrategia comercial**. Del análisis de lo que publican los fabricantes se desprende que las usan para:"),
  B("**Ser más competitivos:** la oferta ya no es solo reactivo y equipo, sino reactivo, equipo y gestión digital del laboratorio."),
  B("**Diferenciarse en procesos públicos y renovaciones:** una herramienta de control de consumibles, trazabilidad y reportes para la acreditación es un valor agregado que puede presentarse en las ofertas técnicas."),
  B("**Fidelizar al cliente:** el laboratorio organiza su trabajo diario dentro de la herramienta del fabricante; cambiar de proveedor significa perder esa organización."),
  B("**Vender más y controlar los pedidos directos:** la reposición automática y el pedido en línea con precios del contrato hacen que el pedido fluya directo a su casa comercial, sin intermediarios y antes de que el cliente busque otra opción."),
  H2("5.3 Qué puede hacer Famproject con FAM LabControl"),
  P("Famproject puede usar la misma estrategia, con ventajas que las herramientas de los fabricantes no tienen:"),
  table(["Aspecto", "Herramientas de los fabricantes", "FAM LabControl"], [
    ["Marcas", "Funcionan mejor con su propia marca; otras marcas requieren etiquetas o registro manual", "**Todas las marcas que distribuye Famproject**, desde el mismo catálogo del SPI"],
    ["Contrato del cliente", "Conocen sus precios, no el contrato del laboratorio con su distribuidor", "**Saldo del techo de entrega público y del comodato** por producto, en el mismo lugar"],
    ["Pedido", "Va a la casa comercial del fabricante", "**Va directo al expediente de Famproject** y sigue el flujo actual de despacho"],
    ["Predicción", "Reposición por umbrales", "**Motor de predicción de Famproject** con consumo real, que se corrige cada mes"],
    ["Rentabilidad", "No visible para el distribuidor", "**Centro de costos por cliente y proceso** frente al business case"],
    ["Mercado local", "Configuración y soporte globales", "Hecho para el proceso de Famproject en Ecuador (contratación pública, comodatos, ARCSA)"],
  ], [18, 38, 44]),
  gap(),
  P("Con su motor de predicciones, Famproject puede **mejorar la relación con el cliente y su satisfacción** (nunca quedarse sin reactivo, menos vencidos), llevar **mejor trazabilidad y control** (lote, recepción, apertura y consumo de cada envase) y **ajustar costos**, con una **precisión mucho mayor en la factibilidad de cada negocio** gracias al centro de costos."),
];

const s6 = [
  H1("6. Valor del desarrollo"),
  H2("6.1 Para el cliente (argumento comercial)"),
  table(["Beneficio", "Qué significa para el laboratorio"], [
    ["Nunca quedarse sin reactivo", "Alertas de cobertura antes del quiebre y pedido sugerido con su consumo real"],
    ["Menos vencidos", "Sugerencia FEFO al abrir kits y alerta de lotes que vencerán antes de usarse"],
    ["Control del contrato", "Saldo del techo de entrega o del comodato visible en todo momento"],
    ["Evidencia para su sistema de calidad", "Recepción, lote, vencimiento y apertura de cada kit registrados: útil para ISO 15189"],
    ["Fácil de usar", "Desde el teléfono, con escaneo, iconos y explicaciones simples; sin instalar nada"],
  ], [32, 68]),
  gap(),
  H2("6.2 Para Famproject"),
  table(["Área", "Valor"], [
    ["General Manager", "Diferenciación comercial frente a la competencia local, fidelización, activo digital propio y datos de consumo agregados que quedan en Famproject"],
    ["Sales Manager", "Argumento de venta en licitaciones, renovaciones y negociaciones privadas; visibilidad de cada cuenta (consumo, cobertura, saldo); ventas anticipadas porque el pedido llega antes del quiebre; detección de oportunidades (consumo que crece, equipo saturado)"],
    ["Operaciones y Logística", "Demanda anticipada por cliente y producto: menos urgencias de importación, menos sobrestock y despachos mejor planificados"],
    ["Finance Business Operations Head", "Bajo costo de desarrollo; menos capital inmovilizado; control para no entregar por encima de lo facturable; centro de costos por cliente (6.3)"],
    ["Calidad", "Trazabilidad del lote que entrega Famproject hasta su uso en el laboratorio (ARCSA)"],
  ], [26, 74]),
  gap(),
  H2("6.3 Centro de costos por cliente y proceso"),
  P("FAM LabControl permite abrir un **centro de costos por cliente y por proceso** (contrato público o comodato) y comparar lo que realmente cuesta atenderlo con lo que se previó en el business case:"),
  table(["Componente", "Fuente", "Para qué sirve"], [
    ["Consumibles entregados (a costo)", "Despachos del SPI y costos del ERP", "Costo directo real del contrato"],
    ["Consumo real, desperdicio y vencidos en el cliente", "FAM LabControl", "Saber si el cliente consume lo previsto o si hay pérdidas que explican pedidos extra"],
    ["Equipos en comodato", "Business case e inventario de equipos del SPI", "Costo del equipo asignado al contrato"],
    ["Logística y servicio técnico", "Despachos y visitas registradas en el SPI", "Costo de atención"],
    ["Ingresos del contrato", "Facturación (ERP)", "Margen real"],
  ], [32, 30, 38]),
  gap(),
  P("Con esa comparación mensual, Famproject puede **ajustar costos** en los contratos vigentes y, sobre todo, **cotizar los nuevos business case con datos reales** de clientes parecidos, lo que da una **mejor precisión en la factibilidad del negocio** antes de comprometer equipos y reactivos."),
  note("El centro de costos se alimenta de datos del SPI y del ERP. En los 3 meses se entrega su primera versión (consumo, desperdicio y costo de consumibles por cliente y proceso); los componentes financieros que dependen del ERP se incorporan a medida que esos datos estén disponibles."),
  H2("6.4 Precisión del motor de predicción"),
  P("Ningún método predice con exactitud total la demanda de reactivos (repeticiones, fallas de equipo, campañas, cambios de lote). Por eso se proponen metas medibles, contadas **desde que los pilotos empiezan a registrar consumo real**, con un método de medición fijo:"),
  table(["Indicador", "Hoy (sin consumo real)", "3 meses de datos", "6 meses", "12 meses"], [
    ["Productos dentro de ±10 %", "38–44 %", "≥ 60 %", "≥ 75 %", "≥ 85 %"],
    ["Error total ponderado (WAPE)", "74–88 %", "≤ 40 %", "≤ 25 %", "≤ 15 %"],
    ["Quiebres de stock en clientes de la solución", "Sin medición", "Medidos", "−50 %", "0 evitables"],
    ["Vencidos evitables", "Sin medición", "Medidos", "−50 %", "0"],
  ], [34, 18, 16, 16, 16]),
  gap(),
  P("La meta operativa que sí puede prometerse comercialmente es **cero quiebres evitables**, apoyada en la predicción más una reserva calculada; no un pronóstico perfecto."),
];

const s7 = [
  H1("7. Plan de desarrollo en 3 meses"),
  P("El desarrollo parte **desde cero** el día de la aprobación y se organiza en tres entregas mensuales. Cada entrega se presenta, se prueba con los aprobadores y se recibe con un acta firmada."),
  table(["Mes", "Qué se desarrolla", "Qué se entrega y se presenta"], [
    ["**Mes 1**\nBase y operación del laboratorio", "Estructura multicliente con separación de datos, usuarios, roles y doble factor; administradores por contrato (titular y suplente); configuración del cliente (sedes, áreas, equipos, procesos) precargada desde el SPI; catálogo de productos; conexión segura con el SPI; recepción automática de despachos; inventario por lote", "Configuración de un cliente de prueba y recepción de un despacho de punta a punta. Pruebas de separación entre clientes aprobadas"],
    ["**Mes 2**\nControl diario, alertas y pedidos", "Escaneo y apertura de kits con FEFO y estabilidad; conteos, ajustes y traslados; motor de alertas con notificaciones en el teléfono (incluido iPhone); pedido sugerido con explicación y aprobación por contrato; saldo de contrato; envío del pedido aprobado al SPI; panel del asesor comercial y pedido asistido; hoja de escaneo anexa al acta (ingreso por línea y masivo) y tarjetas de producto, impresas desde el SPI", "Ciclo completo: alerta → pedido sugerido → aprobación del administrador del contrato → pedido en el SPI → despacho con hoja de escaneo → ingreso masivo"],
    ["**Mes 3**\nConsumo real, predicción y puesta en marcha", "Consumo conciliado y carga del archivo diario del LIS; motor de predicción en circuito cerrado (primera calibración); primera versión del centro de costos; tableros para el cliente y para Famproject; guías por rol; validación y salida a producción con los 2 clientes piloto", "Solución en producción con los pilotos, primera medición de precisión publicada con el método fijo y documentación de entrega"],
  ], [18, 50, 32]),
  gap(),
  P("Si alguna función no alcanza el nivel de calidad requerido dentro del mes, se informa en la presentación mensual y se repriorizan las demás: **la seguridad y la separación de datos entre clientes nunca se recortan**."),
  H2("7.1 Presentaciones de avance y actas de recepción"),
  table(["Momento", "Tipo", "Qué se muestra", "Quién participa y firma"], [
    ["Semana 2 de cada mes", "Demostración de avance (30 min)", "Lo construido en la quincena, funcionando", "Sales Manager y usuario clave de Operaciones (sin acta)"],
    ["Semana 4 de cada mes", "Presentación mensual formal", "Entrega del mes contra lo comprometido, pruebas realizadas, riesgos y plan del mes siguiente", "General Manager, Sales Manager y Finance Business Operations Head"],
    ["Cierre de cada mes", "**Acta de recepción del avance**", "Lista de funciones recibidas y observaciones (modelo en el Anexo C)", "**Firman** General Manager y Sales Manager; Finance Business Operations Head en el mes 3 (centro de costos)"],
  ], [18, 22, 32, 28]),
  gap(),
  P("En total se proponen **6 presentaciones** (3 demostraciones quincenales y 3 presentaciones mensuales formales) y **3 actas de recepción**. El acta firmada de cada mes es la condición para pagar la bonificación de ese mes (sección 8.2)."),
  H2("7.2 Forma de trabajo y horario"),
  B("El **desarrollo de código se hace en gran porcentaje fuera del horario laboral**: noches, fines de semana, feriados y días de paro o suspensión de labores. Meta: al menos el 80 % de las horas de programación fuera de la jornada."),
  B("Dentro de la jornada se reservan solo las reuniones, presentaciones, coordinación con los pilotos y pruebas con usuarios, para no afectar las funciones habituales del Área de TI ni el soporte del SPI."),
  B("Las horas se registran en el informe mensual de actividades que acompaña a cada presentación formal."),
  B("Cada cambio de código lo revisa y aprueba el Enterprise IT Operations Head; el agente de IA acelera la programación, las pruebas automatizadas y la documentación, pero no decide."),
  H2("7.3 Tecnología"),
  P("La misma tecnología del SPI (Node.js, PostgreSQL en Neon, React, Google Cloud Run), con servicio y base de datos propios y separados del SPI: los usuarios externos nunca entran al SPI. La separación entre clientes la garantiza la propia base de datos (seguridad a nivel de fila forzada) y se prueba automáticamente en cada despliegue."),
];

const s8 = [
  H1("8. Inversión y bonificaciones"),
  H2("8.1 Inversión"),
  table(["Concepto", "Mensual", "Total 3 meses", "Nota"], [
    ["Agente de IA de desarrollo (1 suscripción)", "USD 100,00", "USD 300,00", "Plan de USD 100 al mes"],
    ["Impuesto a la salida de divisas (ISD, 5 %)", "USD 5,00", "USD 15,00", "Finanzas confirma la tarifa aplicable a Famproject en 2026"],
    [{ t: "**Subtotal agente**", fill: LIGHT }, { t: "**USD 105,00**", fill: LIGHT }, { t: "**USD 315,00**", fill: LIGHT }, { t: "", fill: LIGHT }],
    ["Bonificación mensual (referencial, 8.2)", "USD 750,00", "USD 2.250,00", "Se paga solo con acta de recepción firmada"],
    ["Infraestructura en la nube para los pilotos", "≈ USD 50–150", "≈ USD 50–150 en el mes 3", "Estimado; crece con el número de clientes"],
    [{ t: "**Total del desarrollo**", fill: LIGHT }, { t: "", fill: LIGHT }, { t: "**≈ USD 2.615 a 2.715**", fill: LIGHT }, { t: "", fill: LIGHT }],
  ], [36, 16, 22, 26]),
  gap(),
  P("Como referencia, un equipo tradicional de 2 desarrolladores y 1 científico de datos cuesta ≈ USD 8.800 al mes (sueldos y cargas sociales): **solo 3 meses de ese equipo costarían ≈ USD 26.400**, unas 10 veces más."),
  H2("8.2 Bonificación por cada mes de desarrollo"),
  PK("**Cómo funciona:** por cada mes de desarrollo cuyo avance se reciba con acta firmada, el Enterprise IT Operations Head recibe una bonificación. Se premian entregas que funcionan y se presentan, no horas ni líneas de código. El monto referencial es de **USD 750 por mes** (medio sueldo, con el mismo sueldo referencial de USD 1.500 usado en la propuesta FAM-ERP), es decir **USD 2.250** en los 3 meses. El General Manager, el Finance Business Operations Head y el Wellbeing & Culture Partner fijan el valor final."),
  table(["Mes", "Condición", "Bonificación referencial", "Se paga"], [
    ["Mes 1", "Acta de recepción del avance del mes 1 firmada", "USD 750", "En el rol del mes en que se firma el acta"],
    ["Mes 2", "Acta de recepción del avance del mes 2 firmada", "USD 750", "En el rol del mes en que se firma el acta"],
    ["Mes 3", "Acta de recepción final firmada (solución en producción con los pilotos)", "USD 750", "En el rol del mes en que se firma el acta"],
  ], [12, 46, 20, 22]),
  gap(),
  B("Si un avance mensual se recibe con observaciones, la bonificación se paga cuando se firma el acta que las da por resueltas."),
  B("Los retrasos causados por decisiones pendientes de la Gerencia o por terceros (clientes piloto, proveedores del LIS) no penalizan la bonificación."),
  note("**Independencia de otras remuneraciones.** Estas bonificaciones son **adicionales y distintas del salario actual**, de cualquier pago variable ligado a **KPI** o a la evaluación de desempeño y de las bonificaciones de **otros proyectos** (incluido FAM-ERP). No reemplazan ni reducen ninguno de esos conceptos, no se descuentan de ellos, no se usan para compensarlos y no cuentan para medir el cumplimiento de los KPI del cargo. Reconocen que el desarrollo se hace en gran porcentaje fuera del horario laboral. El Wellbeing & Culture Partner valida su tratamiento ante el IESS y el impuesto a la renta y lo formaliza por escrito."),
];

const s9 = [
  H1("9. Riesgos y plan de mitigación"),
  table(["Riesgo", "Nivel inicial", "Cómo se mitiga", "Residual"], [
    ["Plazo de 3 meses ajustado", "Alto", "Alcance cerrado por mes, demostraciones quincenales para detectar desvíos a tiempo, repriorización en la presentación mensual; la seguridad nunca se recorta", "Medio"],
    ["Un cliente ve datos de otro", "Alto", "Separación forzada en la base de datos, usuario de aplicación sin privilegios, filtro también en el programa, pruebas automáticas de separación en cada despliegue", "Bajo"],
    ["Dependencia de una sola persona", "Alto", "Documentación y pruebas automatizadas en el repositorio, código estándar con la misma tecnología del SPI, actas mensuales y bonificación por avance recibido", "Medio"],
    ["Desgaste por trabajo fuera de horario", "Medio", "Plan limitado a 3 meses, registro mensual de horas y revisión de carga en cada presentación formal", "Bajo"],
    ["Expectativa de 100 % de precisión", "Alto", "Metas por etapa aprobadas (6.4), meta operativa de cero quiebres evitables y medición mensual con método fijo", "Bajo"],
    ["Baja adopción del cliente", "Medio", "Despachos automáticos, escaneo en segundos, explicaciones simples, acompañamiento de Comercial y Servicio Técnico", "Medio"],
    ["Pedido asistido sin conocimiento del cliente", "Medio", "Regla por contrato (con aprobación del cliente o directo con aviso), registro del asesor en la auditoría y aviso al administrador del contrato", "Bajo"],
    ["Productos sin etiquetas mal identificados o tarjeta perdida", "Medio", "Hoja de escaneo con cada acta, tarjeta por lote, reimpresión desde la solución y selección en pantalla con FEFO como respaldo", "Bajo"],
    ["Protección de datos", "Medio", "Acuerdo de tratamiento de datos con cada cliente, sin datos de pacientes, auditoría, cifrado en tránsito y en reposo", "Bajo"],
    ["Implicaciones de contratación pública", "Medio", "Revisión legal antes de habilitar a un cliente público y modelo comercial explícito (D6)", "Bajo"],
  ], [24, 12, 50, 14]),
];

const s10 = [
  H1("10. Datos, privacidad y normas"),
  B("**Ley Orgánica de Protección de Datos Personales:** Famproject actúa como encargado del tratamiento de los datos que registra el cliente; se firma un acuerdo de tratamiento de datos con cada cliente."),
  B("**Sin datos de pacientes:** la solución solo guarda cantidades (pruebas, envases, lotes). La carga del LIS envía totales agregados."),
  B("**Propiedad de los datos:** los datos de cada cliente son del cliente y puede exportarlos. Famproject usa datos agregados y anonimizados para mejorar el motor de predicción, con una cláusula explícita en el acuerdo."),
  B("**ISO 15189:2022:** los laboratorios acreditados deben controlar recepción, almacenamiento, lote e inventario de reactivos; la solución les da esa evidencia."),
  B("**ARCSA (Resolución ARCSA-DE-2026-003-DASP):** trazabilidad por lote de lo que Famproject entrega, extendida hasta su uso en el laboratorio."),
  B("**Validación:** al tratarse de registros de calidad para laboratorios clínicos, el desarrollo se documenta con las buenas prácticas de la OMS para sistemas computarizados e integridad de datos (WHO TRS 1019 Anexo 3 y TRS 1033 Anexo 4), con un paquete de validación que se entrega en el mes 3."),
];

const s11 = [
  H1("11. Decisiones y firmas de aprobación"),
  P("Se solicita a los cuatro cargos aprobadores tomar las decisiones siguientes. Cada decisión indica quién la aprueba."),
  N("**D1.** Aprobar el desarrollo de FAM LabControl desde cero en un máximo de 3 meses, con las entregas de la sección 7. Aprueba: General Manager."),
  N("**D2.** Aprobar 1 suscripción del agente de IA de desarrollo por USD 100 al mes más ISD (≈ USD 105 al mes, USD 315 en total). Aprueba: General Manager y Finance Business Operations Head."),
  N("**D3.** Aprobar la bonificación por cada mes de desarrollo (referencial USD 750 por mes, USD 2.250 en total), pagada con el acta de recepción firmada de cada mes, adicional e independiente del salario, de los KPI y de otros proyectos. Aprueba: General Manager, Finance Business Operations Head y Wellbeing & Culture Partner."),
  N("**D4.** Aprobar el calendario de presentaciones (demostración quincenal y presentación mensual formal) y las actas de recepción mensuales, con sus firmantes. Aprueba: General Manager y Sales Manager."),
  N("**D5.** Elegir 2 clientes piloto, uno público y uno privado, que empiezan a usar la solución en el mes 3. Aprueba: General Manager y Sales Manager."),
  N("**D6.** Modelo comercial: servicio de valor agregado incluido en contratos y comodatos (recomendado para los pilotos) o suscripción por sede o equipo; con revisión legal para clientes públicos. Aprueba: General Manager, Sales Manager y Finance Business Operations Head."),
  N("**D7.** Aprobar las metas de precisión por etapa de la sección 6.4 como compromiso medible en lugar de un 100 % de predicción, y alinear con ellas el mensaje comercial. Aprueba: General Manager y Sales Manager."),
  N("**D8.** Regla del pedido asistido del asesor comercial: con aprobación del administrador del contrato (recomendada, y obligatoria en contratos públicos) o directo con aviso para clientes privados que lo autoricen. Aprueba: General Manager y Sales Manager."),
  N("**D9.** Imprimir la hoja de escaneo con cada acta de entrega-recepción y entregar tarjetas de producto para los productos que no admiten etiquetas; Logística marca esos productos en el catálogo. Aprueba: General Manager y Sales Manager, con el Jefe de Operaciones como responsable."),
  H3("Firmas de aprobación"),
  PK("Con su firma, los aprobadores autorizan el inicio del desarrollo y las decisiones D1 a D9 en los términos de este documento."),
  table(["Rol", "Cargo", "Nombre", "Firma", "Fecha"], [
    ["Elaborado por", "Enterprise IT Operations Head", "", "", ""], ["Aprobado por", "General Manager", "", "", ""],
    ["Aprobado por", "Sales Manager", "", "", ""], ["Aprobado por", "Finance Business Operations Head", "", "", ""],
    ["Aprobado por", "Wellbeing & Culture Partner", "", "", ""],
  ], [16, 30, 22, 18, 14]),
];

const annex = [
  new Paragraph({ children: [new PageBreak()] }),
  H1("Anexo A. Glosario"),
  table(["Término", "Significado"], [
    ["Solución digital", "Aplicación web que el cliente usa por internet desde el teléfono o la computadora, sin instalar nada; Famproject la opera"],
    ["Prototipo visual", "Pantallas de ejemplo con datos ficticios que muestran cómo se vería y se usaría la solución antes de desarrollarla"],
    ["Agente de IA de desarrollo", "Herramienta de inteligencia artificial que asiste en la programación, las pruebas y la documentación, bajo la revisión del Enterprise IT Operations Head"],
    ["Administrador de contrato", "Persona del laboratorio designada para un contrato específico; prepara y aprueba los pedidos de ese contrato"],
    ["Pedido asistido", "Pedido que el asesor comercial de Famproject registra por el cliente; queda identificado y el administrador del contrato recibe aviso"],
    ["Hoja de escaneo", "Anexo del acta de entrega-recepción con un código por línea del despacho y un código general para el ingreso masivo"],
    ["Tarjeta de producto", "Tarjeta con el código del producto y lote que se guarda junto al producto, para envases que no admiten etiquetas"],
    ["ISD", "Impuesto a la salida de divisas, que grava los pagos al exterior (por ejemplo, suscripciones de software)"],
    ["LIS", "Sistema de información del laboratorio del cliente, donde se registran las pruebas"],
    ["FEFO", "Primero en vencer, primero en salir"],
    ["Cobertura", "Días que alcanzan las existencias al ritmo de consumo actual"],
    ["Centro de costos", "Agrupación de los costos e ingresos de un cliente o proceso para medir su rentabilidad real"],
    ["WAPE", "Error absoluto total dividido por el consumo total; mide el error en volumen"],
  ], [26, 74]),
  gap(),
  H1("Anexo B. Fuentes consultadas"),
  H3("Internas"),
  B("Código del SPI: módulos de consumibles, inventario de producto, business case y notificaciones."),
  B("Mediciones de precisión del motor de predicción contra producción, 10 al 18 de noviembre de 2026."),
  B("Propuesta FAM-LabControl v1.1 y Propuesta FAM-ERP v1.5 (sueldo referencial y esquema de bonificaciones)."),
  H3("Externas"),
  B("Roche Diagnostics, navify Inventory: navify.roche.com/marketplace/products/navify-inventory; encuesta global de clientes (MC-13126, navify.roche.com) y caso Horsens, Dinamarca (MC-14295); pedidos en línea: diagnostics.roche.com/us/en/eservice-overview/online-ordering.html."),
  B("Abbott Core Laboratory, AlinIQ IMS: corelaboratory.abbott/int/es/offerings/brands/aliniq/aliniq-ims."),
  B("Siemens Healthineers, Atellica Inventory Manager: siemens-healthineers.com/diagnostics-it/atellica-diagnostics-it/atellica-inventory-manager."),
  B("Beckman Coulter, DxONE Inventory Manager y caso Owensboro Regional Health: beckmancoulter.com/products/advanced-informatics/dxone/dxone-inventory-manager."),
  B("Impuesto a la salida de divisas 2026 (tarifa general 5 % y Decreto Ejecutivo 272): siigo.com/ec/blog/obligaciones-fiscales/impuesto-a-la-salida-de-divisas; vistazo.com (31/12/2025)."),
  B("Resolución ARCSA-DE-2026-003-DASP; ISO 15189:2022; Ley Orgánica de Protección de Datos Personales; WHO TRS 1019 Anexo 3 y TRS 1033 Anexo 4."),
  new Paragraph({ children: [new PageBreak()] }),
  H1("Anexo C. Modelo de acta de recepción de avance mensual"),
  table(["Campo", "Contenido"], [
    ["Proyecto", "FAM LabControl, solución digital"], ["Avance", "Mes __ de 3"], ["Fecha de la presentación", ""],
    ["Funciones comprometidas para el mes", "(lista de la sección 7)"], ["Funciones recibidas", "(lista, con la demostración realizada)"],
    ["Pruebas mostradas", "(pruebas automáticas y recorrido con usuarios)"], ["Observaciones y plazo para resolverlas", ""],
    ["Horas de desarrollo del mes", "Dentro de la jornada: __ h · Fuera de la jornada: __ h"],
    ["Resultado", "☐ Recibido   ☐ Recibido con observaciones   ☐ No recibido"],
    ["Bonificación del mes", "☐ Procede   ☐ Procede al resolver observaciones   ☐ No procede"],
  ], [34, 66]),
  gap(),
  table(["Rol", "Cargo", "Nombre", "Firma", "Fecha"], [
    ["Entrega", "Enterprise IT Operations Head", "", "", ""], ["Recibe", "General Manager", "", "", ""],
    ["Recibe", "Sales Manager", "", "", ""], ["Recibe (mes 3)", "Finance Business Operations Head", "", "", ""],
  ], [16, 30, 22, 18, 14]),
];

const doc = new Document({
  creator: "Área de TI · Famproject",
  title: "Propuesta FAM LabControl v2.2",
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: "Calibri", size: 22 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: "Calibri", size: 32, bold: true, color: NAVY }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: "Calibri", size: 26, bold: true, color: NAVY }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { font: "Calibri", size: 22, bold: true, color: GREY }, paragraph: { spacing: { before: 200, after: 100 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: { config: [
    { reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } },
      { level: 1, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1080, hanging: 270 } } } }] },
    { reference: "decisions", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] },
  ] },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
      new TextRun({ text: "FAM LabControl · Propuesta v2.2 · Uso interno · Página ", size: 16, color: "7F7F7F" }),
      new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "7F7F7F" })] })] }) },
    children: [...cover, ...s1, ...s2, ...s3, ...s4, ...s5, ...s6, ...s7, ...s8, ...s9, ...s10, ...s11, ...annex],
  }],
});

Packer.toBuffer(doc).then((buf) => {
  const out = path.join(OUT_DIR, "Propuesta_FAM-LabControl_v2.2.docx");
  fs.writeFileSync(out, buf);
  console.log("OK", out, buf.length);
});
