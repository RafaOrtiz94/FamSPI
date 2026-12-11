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
  ...[["Documento", "Propuesta de proyecto, versión 3.4"], ["Propone", "Área de TI (Enterprise IT Operations Head)"],
    ["Para aprobación de", "General Manager, Sales Manager, Finance Business Operations Head y Wellbeing & Culture Partner"],
    ["Fecha", "22 de noviembre de 2026"], ["Reemplaza a", "Propuesta v3.3 (separa ingresos y egresos)"], ["Clasificación", "Uso interno"]]
    .map(([k, v]) => new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `${k}: `, bold: true }), new TextRun(v)] })),
  new Paragraph({ children: [new PageBreak()] }),
  note("**Cómo leer este documento.** Los cuatro aprobadores deben leer la sección 1 (resumen), la 11 (contras por cargo) y la 13 (decisiones y firmas); el Anexo D responde las preguntas más frecuentes. La sección 3 muestra el prototipo visual en teléfono, tablet y computadora y las notificaciones push; la 4 detalla las funciones; la 5 compara con las herramientas de los fabricantes y con el costo de sus licencias; la 6 explica el valor y el punto de equilibrio; la 7 el plan de 3 meses con sus puertas de decisión y la fase de validación prospectiva; la 8 la inversión, la compensación, el costo por cliente, el costo total a 5 años y los ingresos y egresos; la 9 la operación y la continuidad."),
  note("**Sobre las pantallas.** Las imágenes de la sección 3 son un **prototipo visual** con datos ficticios, preparado para que los aprobadores vean cómo se usaría la solución antes de decidir. No son un sistema en operación. Si se aprueba, la solución se desarrolla **desde cero** en un máximo de 3 meses, con las seguridades, pruebas y validación que exige un sistema que usarán clientes externos."),
  new Paragraph({ spacing: { before: 200, after: 120 }, children: [new TextRun({ text: "Contenido", bold: true, size: 28, color: NAVY })] }),
  new TableOfContents("Contenido", { hyperlink: true, headingStyleRange: "1-1" }),
  new Paragraph({ children: [new PageBreak()] }),
];

const s1 = [
  H1("1. Resumen ejecutivo"),
  P("Hoy Famproject sabe qué despacha a cada cliente, pero no sabe cuánto consume realmente el cliente, cuánto le queda en su laboratorio ni cuándo se le va a acabar. Por eso el motor de predicción del SPI acierta dentro de un ±10 % solo en el 38 al 44 % de los productos (medición de noviembre de 2026): aprende de planillas y despachos, no del consumo real. El cliente, por su parte, controla sus reactivos con hojas de cálculo o de memoria, y se entera de un faltante cuando ya lo tiene."),
  P("Los grandes fabricantes resolvieron este problema con soluciones digitales propias (Roche navify Inventory, Abbott AlinIQ, Siemens Atellica Inventory Manager, Beckman Coulter DxONE) que entregan a sus clientes como servicio de valor agregado, para **ser más competitivos, fidelizar al cliente y vender más**. Famproject puede ofrecer lo mismo para **todas las marcas que distribuye**, conectado a sus contratos y a su motor de predicción."),
  H3("Qué se propone"),
  P("Desarrollar **FAM LabControl**, una **solución digital** que Famproject entrega a cada cliente y que se configura según sus áreas, equipos, procesos y contratos:"),
  B("**Inventario del laboratorio por lote y vencimiento**, que se actualiza con cada despacho de Famproject y con cada kit que se abre (escaneo del envase, o de su tarjeta si el envase no admite códigos)."),
  B("**Alertas** de cobertura, consumo anómalo, vencimiento, estabilidad, pedidos y saldo de contrato, en la aplicación y como **notificación push** en teléfono, tablet o computadora (también en iPhone)."),
  B("**Pedido sugerido por contrato**, que nunca supera el saldo y explica por qué propone cada cantidad. Lo aprueba el **administrador del contrato** y llega directo al expediente de Famproject."),
  B("**Panel del asesor comercial** con el estado de cada cliente de su cartera y la posibilidad de hacer un **pedido asistido**."),
  B("**Productos que no admiten etiquetas:** tarjeta de producto y **hoja de escaneo** anexa al acta, con ingreso por línea o **masivo**."),
  B("**Motor de predicción en circuito cerrado** y **centro de costos por cliente y proceso**, para cotizar con datos reales y medir la factibilidad de cada negocio."),
  H3("Por qué conviene aprobarlo"),
  B("**Inversión baja y por etapas:** ≈ USD 900 al mes durante los 3 meses de desarrollo. Cada mes termina con una presentación y un acta: **si un acta no se firma, el proyecto se pausa** y la inversión en riesgo nunca supera la de ese mes."),
  B("**Una inversión que queda:** se paga una vez el desarrollo y la herramienta sigue en uso. Desde el segundo año no requiere nueva inversión, solo ≈ USD 41 al mes de soporte e infraestructura (USD 492 al año). **En 5 años cuesta ≈ USD 5.818 en total: ≈ USD 97 al mes, o ≈ USD 10 al mes por cliente con 10 clientes** (sección 8.5)."),
  B("**Punto de equilibrio alcanzable:** el costo total del primer año (≈ USD 3.850) se cubre reteniendo o ganando ventas anuales del orden de un solo contrato mediano (sección 6.5)."),
  B("**Una fracción del costo de las licencias comerciales:** ofrecer una herramienta comercial a 10 clientes costaría **desde ≈ USD 1.500 al mes** en licencias (valor mínimo de referencia). FAM LabControl cuesta ≈ USD 3.850 el primer año para todos los clientes (**≈ USD 32 al mes por cliente** con 10 clientes) y, desde el segundo año, ≈ USD 41 al mes en total (**≈ USD 4 al mes por cliente**) (secciones 5.4 y 8.4)."),
  B("**Ventaja comercial propia:** un servicio digital multimarca, conectado al distribuidor, que la competencia local no ofrece y que convierte el pedido del cliente en un pedido directo a Famproject."),
  B("**Riesgos tratados de antemano:** compensación por entregas formalizada por Talento Humano, opinión legal antes de cualquier piloto público, prueba de seguridad antes del primer cliente, propiedad intelectual de Famproject y plan de continuidad (secciones 8 a 12)."),
  H3("Cifras clave"),
  table(["Concepto", "Propuesta"], [
    ["Plazo", "**3 meses** para la solución base, desarrollada desde cero, con una entrega por mes, más una **fase de validación prospectiva** (mes 4) que entrega el paquete de validación firmado. Etapa 2 opcional, solo si el piloto lo justifica"],
    ["Equipo", "Enterprise IT Operations Head con **1 agente de IA de desarrollo** (USD 100 al mes + ISD = USD 105) solo durante los 3 meses; después, un plan de **USD 20 al mes** para soporte"],
    ["Inversión de desarrollo", "≈ **USD 2.625** en 3 meses: agente USD 315, compensación por entregas USD 2.250 (referencial) e infraestructura ≈ USD 60"],
    ["Costo del primer año", "≈ **USD 3.850** (≈ USD 321 al mes), incluidos el bono de la fase de validación (mes 4), la operación de los meses 4 a 12 (≈ USD 41 al mes) y una reserva para las tarjetas de producto (sección 8.1)"],
    ["Costo por cliente", "Con 10 clientes: **≈ USD 32 al mes por cliente el primer año** y **≈ USD 4 al mes por cliente desde el segundo** (sección 8.4)"],
    ["Desde el segundo año", "≈ **USD 41 al mes en total** (USD 492 al año): agente de soporte e infraestructura, sin bonos ni nueva inversión"],
    ["Costo total a 5 años", "≈ **USD 5.818** (promedio ≈ USD 97 al mes); con 10 clientes, **≈ USD 10 al mes por cliente** (sección 8.5)"],
    ["Ingresos posibles", "Suscripción opcional por sede, ventas retenidas o ganadas y ahorros por vencidos y urgencias; en un escenario conservador (5 sedes × USD 50), **≈ + USD 209 al mes** de resultado. Los valores reales los definen el área comercial y Finanzas (sección 8.6)"],
    ["Seguimiento", "Demostración quincenal, presentación mensual y **acta de recepción firmada** cada mes; el Sales Manager es el dueño del producto"],
    ["Horario", "El desarrollo se realiza **en horas fuera del horario laboral**; las demás actividades del Área de TI se mantienen **en horario de oficina**, para no afectar la operación (7.7)"],
    ["Piloto", "Primero con un **cliente privado** en el mes 3; el piloto público solo con opinión legal favorable"],
  ], [26, 74]),
  gap(),
  H3("Qué se pide aprobar ahora"),
  P("Las decisiones D1 a D12 de la sección 13. Las tres principales: iniciar el desarrollo de 3 meses con puertas de decisión mensuales (D1), la suscripción del agente (D2) y el bono por entrega aceptada (D3)."),
  note("**Advertencia honesta del Área de TI.** La solución la usarán personas fuera de Famproject: exige separación estricta de datos entre clientes, doble factor, una prueba de seguridad antes del primer cliente y cumplir la Ley Orgánica de Protección de Datos Personales. Nunca recibe datos de pacientes. La precisión del motor mejora con los meses de datos reales que se acumulen después del desarrollo: acortar el desarrollo no acorta ese aprendizaje."),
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
  P("Los cuatro grandes fabricantes de diagnóstico tienen su propia solución digital de inventario para el laboratorio. Los resultados citados son **publicados por los propios fabricantes** (Anexo B) y se usan solo como referencia del interés del mercado."),
  table(["Solución", "Qué ofrece al laboratorio", "Resultados que publica el fabricante"], [
    ["**Roche** navify Inventory (+ navify Portal / pedidos en línea)", "Inventario en la nube multisede y multimarca por código de barras; recepción escaneando la guía de entrega de productos Roche; control de vencimientos; reposición automática por umbrales. Pedido en línea 24/7 con **los precios del contrato del cliente con Roche**", "Encuesta global: −93 % de quiebres de stock, −74 % en costo de vencidos, −71 % en costo de pedidos"],
    ["**Abbott** AlinIQ IMS", "Inventario con RFID; varias sedes; sistema abierto que registra productos de otras marcas generando etiquetas; trazabilidad con fecha de recepción y lote", "Plantea la herramienta contra quiebres, sobrestock y desperdicio"],
    ["**Siemens Healthineers** Atellica Inventory Manager", "Nube, tablero multi-laboratorio; RFID en sus reactivos; registro de uso, lote y vencimiento; propuestas de reposición y alertas de stock bajo", "Reducción de envíos urgentes (según el fabricante)"],
    ["**Beckman Coulter** DxONE Inventory Manager", "Nube; existencias por producto, lote y ubicación; vencimientos; reposición automática en la red de laboratorios", "Caso publicado: inventario de 7 horas a 5 minutos al mes"],
    ["Software genérico (Quartzy, LabCollector y otros)", "Inventario, pedidos y alertas", "No está conectado al distribuidor: el laboratorio digita todo"],
  ], [22, 46, 32]),
  gap(),
  H2("5.2 Para qué las usan los fabricantes"),
  P("Del análisis de lo que publican se desprende que estas herramientas son también una **estrategia comercial**: hacen la oferta más competitiva (reactivo, equipo y gestión digital), **fidelizan** al cliente porque organiza su trabajo diario en ellas, y hacen que el pedido fluya **directo a su casa comercial** con reposición automática y precios del contrato."),
  H2("5.3 Qué aporta FAM LabControl: complementa, no compite"),
  P("FAM LabControl **no reemplaza** las herramientas de los fabricantes que Famproject representa: cubre lo que ellas no cubren desde la posición del distribuidor. Donde un cliente ya usa la herramienta de un fabricante, LabControl suma las demás marcas, el contrato y la predicción de Famproject. El mensaje comercial lo valida el Sales Manager con las casas representadas antes del piloto (decisión D6)."),
  table(["Aspecto", "Herramientas de los fabricantes", "FAM LabControl"], [
    ["Marcas", "Funcionan mejor con su propia marca", "**Todas las marcas que distribuye Famproject**, desde el catálogo del SPI"],
    ["Contrato del cliente", "Conocen sus precios, no el contrato con el distribuidor", "**Saldo del techo de entrega público y del comodato** por producto"],
    ["Pedido", "Va a la casa comercial del fabricante", "**Va directo al expediente de Famproject**"],
    ["Predicción", "Reposición por umbrales", "**Motor de predicción de Famproject** con consumo real"],
    ["Rentabilidad", "No visible para el distribuidor", "**Centro de costos por cliente y proceso**"],
    ["Mercado local", "Configuración y soporte globales", "Hecho para el proceso de Famproject en Ecuador (contratos públicos, comodatos, ARCSA)"],
  ], [18, 38, 44]),
  gap(),
  P("Con su motor de predicciones, Famproject puede **mejorar la relación con el cliente y su satisfacción**, llevar **mejor trazabilidad y control** y **ajustar costos**, con **mayor precisión en la factibilidad de cada negocio** gracias al centro de costos."),
  H2("5.4 Referencia: costo de licenciamiento"),
  PK("Para dimensionar la inversión, esta tabla muestra lo que cuestan las herramientas comerciales de inventario de laboratorio, con precios públicos tomados de sus páginas o de comparadores de software (Anexo B). Son precios de lista que pueden variar por país o plan, y se calculan para **un solo laboratorio con 5 usuarios**:"),
  table(["Herramienta", "Modelo de precio", "Costo anual por laboratorio", "¿Se conecta con Famproject?"], [
    ["**Roche** navify Inventory", "Suscripción por sede, bajo cotización", "No publicado (se cotiza con Roche)", "No: pedidos solo a Roche"],
    ["Quartzy (plan Industry)", "USD 250 al mes, facturación anual, 5 usuarios", "USD 3.000", "No"],
    ["Crelio Inventory", "USD 150 a 300 al mes", "USD 1.800 a 3.600", "No"],
    ["LabCollector (plan privado)", "€300 por usuario al año", "≈ €1.500", "No"],
    [{ t: "**FAM LabControl**", fill: LIGHT }, { t: "Desarrollo propio, sin licencias por usuario ni por sede", fill: LIGHT }, { t: "**≈ USD 3.850 el primer año para todos los clientes** (≈ USD 32 al mes por cliente con 10 clientes); desde el segundo año ≈ USD 41 al mes en total (≈ USD 4 al mes por cliente con 10)", fill: LIGHT }, { t: "**Sí:** contratos, despachos, pedidos y predicción", fill: LIGHT }],
  ], [22, 28, 28, 22]),
  gap(),
  P("Si Famproject quisiera ofrecer a **10 clientes** una herramienta comercial, pagaría en licencias **desde ≈ USD 1.500 al mes** (USD 18.000 al año; desde ≈ USD 150 al mes por laboratorio), y aun así ninguna estaría conectada a sus contratos, a sus despachos ni a su motor de predicción. FAM LabControl cuesta **≈ USD 3.850 el primer año para todos los clientes**, y cada cliente nuevo no suma costo de licencia. **En 5 años**, las licencias para esos 10 clientes sumarían desde ≈ USD 90.000, frente a **≈ USD 5.818** de FAM LabControl (sección 8.5)."),
  note("**Valores mínimos de referencia.** Para no sobrestimar el ahorro, el documento usa el **menor precio público** encontrado (≈ USD 150 al mes por laboratorio). El valor real de referencia por laboratorio debe **definirlo el área comercial (Sales Manager) con apoyo de Finanzas**, con cotizaciones de los proveedores para el mercado local."),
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
  H2("6.5 Caso de negocio: punto de equilibrio"),
  P("Los beneficios principales (retener contratos, evitar quiebres y vencidos, cotizar mejor) dependen de cifras que Finanzas conoce mejor que TI. Por eso, en lugar de prometer un retorno, se presenta el **punto de equilibrio**: cuánto beneficio hace falta para recuperar la inversión del primer año."),
  table(["Variable", "Valor", "Nota"], [
    ["Costo total del primer año", "≈ USD 3.850", "Sección 8.1"],
    ["Margen bruto sobre consumibles (m)", "Lo define Finanzas", "Ejemplo ilustrativo: 30 %"],
    ["Ventas anuales que hay que retener o ganar", "USD 3.850 ÷ m", "Con m = 30 %: ≈ **USD 12.800 al año**"],
    ["Mirado a 5 años", "USD 5.818 ÷ m", "Con m = 30 %: ≈ USD 19.400 en 5 años, es decir **≈ USD 3.900 de ventas por año**"],
  ], [40, 22, 38]),
  gap(),
  P("Es decir, la solución se paga si ayuda a **retener o ganar ventas anuales por el valor aproximado de un contrato mediano**, o si reduce en ese monto los vencidos, canjes y envíos urgentes que hoy absorbe Famproject. Finanzas puede comparar esa cifra con el valor anual de los contratos de comodato vigentes."),
  P("**Beneficios que se medirán en el piloto** (línea base en el mes 3, comparación a los 60 días):"),
  table(["Beneficio", "Cómo se mide"], [
    ["Quiebres de stock evitados", "Alertas de cobertura atendidas antes del quiebre; pedidos urgentes por cliente"],
    ["Vencidos y canjes evitados", "Lotes vencidos en el cliente y canjes por vencimiento registrados en el SPI"],
    ["Pedidos que llegan solos", "Porcentaje de pedidos del contrato aprobados desde la solución"],
    ["Tiempo del equipo comercial y de operaciones", "Llamadas y correos para armar pedidos; tiempo de recepción en el cliente"],
    ["Precisión del motor", "Productos dentro de ±10 % con el método fijo (6.4)"],
  ], [34, 66]),
  gap(),
  P("**Ingreso opcional:** después del piloto, la solución puede ofrecerse a clientes privados como suscripción por sede (decisión D6). La operación estimada (agente de soporte e infraestructura, ≈ USD 41 al mes) se cubriría, por ejemplo, con una sola sede a USD 50 al mes; el precio real lo fijan el Sales Manager y Finanzas. Los ingresos y egresos se presentan por separado en la sección 8.6."),
];

const s7 = [
  H1("7. Plan de desarrollo en 3 meses y validación prospectiva"),
  P("El desarrollo parte **desde cero** el día de la aprobación. Para que 3 meses sean realistas, el alcance se divide en una **solución base cerrada** y una **etapa 2 opcional** que solo se aprueba si el piloto lo justifica."),
  H2("7.1 Por qué 3 meses son posibles"),
  B("**Alcance base cerrado:** lo que no es imprescindible para operar con un cliente (integración directa con el LIS, centro de costos con datos financieros del ERP, mensajería) pasa a la etapa 2."),
  B("**Diseño ya validado:** el prototipo visual de la sección 3 resolvió las pantallas y los flujos; el desarrollo no empieza por una etapa de diseño."),
  B("**Misma tecnología y conocimiento del SPI:** se reutilizan el catálogo, los expedientes, los despachos y la experiencia del equipo."),
  B("**Dedicación concentrada** durante 3 meses, fuera del horario laboral (7.7), con un agente de IA para programación, pruebas y documentación."),
  H2("7.2 Entregas mensuales"),
  table(["Mes", "Qué se desarrolla", "Qué se entrega y se presenta"], [
    ["**Mes 1**\nBase y operación del laboratorio", "Estructura multicliente con separación de datos, usuarios, roles, administradores por contrato y doble factor; configuración del cliente precargada desde el SPI; catálogo; conexión segura con el SPI; recepción de despachos; inventario por lote", "Cliente de prueba configurado y recepción de un despacho de punta a punta; pruebas de separación entre clientes aprobadas"],
    ["**Mes 2**\nControl diario, alertas y pedidos", "Escaneo y apertura con FEFO; conteos y ajustes; alertas con notificaciones push; pedido sugerido por contrato con explicación; saldo de contrato; envío al SPI; panel del asesor y pedido asistido; hoja de escaneo y tarjetas impresas desde el SPI", "Ciclo completo: alerta → pedido sugerido → aprobación del administrador del contrato → pedido en el SPI → despacho con hoja de escaneo → ingreso masivo"],
    ["**Mes 3**\nPuesta en marcha", "Consumo conciliado; primera calibración del motor de predicción; centro de costos inicial (consumo, desperdicio y costo de consumibles por cliente y proceso); tableros; guías por rol; prueba de seguridad realizada por el Área de TI; cualificación de instalación y de operación (IQ y OQ) ejecutadas antes del piloto", "Solución en producción con el **cliente piloto privado**, línea base de los indicadores del piloto y documentación de entrega"],
  ], [18, 50, 32]),
  gap(),
  P("**Etapa 2 (opcional, meses 4 a 6):** integración directa con el LIS, centro de costos con datos del ERP, piloto público (con opinión legal favorable) y más clientes. Se presenta para aprobación con los resultados del piloto; si se aprueba, el plan del agente de USD 100 se reactiva solo durante esos meses, y no incluye compensación adicional salvo nueva aprobación."),
  H2("7.3 Requisitos previos"),
  P("La solución depende de datos del SPI y de procesos de Famproject que deben estar listos. Sin ellos, el inventario y las alertas no funcionan como se describe:"),
  table(["Requisito", "Por qué", "Responsable", "Cuándo"], [
    ["Logística registra **lote y vencimiento** en cada despacho (los campos ya existen en el SPI)", "Hoy los despachos se registran sin lote; sin él no hay FEFO, alertas de vencimiento ni hoja de escaneo", "Jefe de Operaciones", "Desde el mes 1"],
    ["Cada expediente de consumibles vinculado a su cliente en el SPI", "La solución lee los contratos por cliente", "TI y Backoffice", "Mes 1"],
    ["Elección del cliente piloto privado y su usuario clave", "El mes 3 se pone en marcha con él", "Sales Manager", "Mes 1"],
    ["Acuerdo de tratamiento de datos con el piloto", "Ley Orgánica de Protección de Datos Personales", "Legal", "Mes 2"],
    ["Usuario técnico de la solución en el SPI", "Para crear los pedidos aprobados", "TI", "Mes 2"],
  ], [32, 34, 18, 16]),
  gap(),
  H2("7.4 Puertas de decisión y criterios de éxito"),
  table(["Momento", "Qué se decide", "Criterio"], [
    ["Acta del mes 1", "Continuar o pausar", "Base funcionando y pruebas de separación aprobadas"],
    ["Acta del mes 2", "Continuar o pausar", "Ciclo completo de pedido funcionando en pruebas"],
    ["Acta del mes 3", "Iniciar el piloto", "Prueba de seguridad sin hallazgos críticos abiertos; IQ y OQ aprobadas"],
    ["Acta de la fase de validación (mes 4)", "Liberar la solución para uso habitual", "Informe final de validación firmado, sin desviaciones críticas abiertas (7.8)"],
    ["60 días de piloto", "Escalar a más clientes y aprobar la etapa 2", "≥ 90 % de despachos recibidos en la solución; ≥ 1 pedido por contrato al mes aprobado desde la solución; 0 incidentes de datos; satisfacción de usuarios ≥ 4 de 5"],
  ], [20, 30, 50]),
  gap(),
  H2("7.5 Presentaciones, actas y gobierno"),
  table(["Momento", "Tipo", "Qué se muestra", "Quién participa y firma"], [
    ["Semana 2 de cada mes", "Demostración de avance (30 min)", "Lo construido en la quincena, funcionando", "Sales Manager y usuario clave de Operaciones"],
    ["Semana 4 de cada mes", "Presentación mensual (comité)", "Entrega contra lo comprometido, pruebas, riesgos y plan del mes siguiente", "General Manager, Sales Manager, Finance Business Operations Head y TI"],
    ["Cierre de cada mes", "**Acta de recepción**", "Funciones recibidas con evidencia verificable (demostración y pruebas automáticas)", "**Firman** General Manager y Sales Manager; Finance en el mes 3"],
  ], [18, 22, 32, 28]),
  gap(),
  B("**Dueño del producto:** Sales Manager (prioriza funciones y aprueba cambios de alcance en el comité mensual)."),
  B("**Responsable técnico:** Enterprise IT Operations Head (revisa y aprueba cada cambio; el agente de IA acelera la programación, las pruebas y la documentación, pero no decide)."),
  B("**Si algo no alcanza la calidad requerida**, se reprograma en el comité; **la seguridad y la separación de datos entre clientes nunca se recortan**."),
  H2("7.6 Tecnología"),
  P("La misma tecnología del SPI (backend Node.js en Google Cloud Run, base de datos PostgreSQL en Neon y frontend React en Firebase Hosting), con servicio y base de datos propios y separados del SPI: los usuarios externos nunca entran al SPI. La separación entre clientes la garantiza la base de datos y se prueba automáticamente en cada despliegue."),
  H2("7.7 Horario de trabajo"),
  note("**Compromiso de horario.** El desarrollo de FAM LabControl se realizará **en horas fuera del horario laboral**. Durante el horario de oficina, el Enterprise IT Operations Head, única persona del Área de TI, **mantiene todas sus actividades habituales**, para no afectar la operación de la empresa."),
  table(["Horario", "Actividades"], [
    ["**Horario de oficina**", "Soporte y mantenimiento del SPI, infraestructura y redes, atención a usuarios y demás funciones del cargo. Solo se incluyen del proyecto la demostración quincenal y la presentación mensual (≈ 3 horas al mes), y la coordinación puntual del piloto con el cliente"],
    ["**Fuera del horario laboral**", "Programación, pruebas y documentación de la solución"],
  ], [26, 74]),
  gap(),
  P("Ese esfuerzo se reconoce con el bono por entrega aceptada (sección 8.2). No hay trabajo obligatorio en feriados ni en los días de descanso, y la carga se revisa en cada presentación mensual: si excede lo previsto, se reprograma el alcance, no se alarga la jornada. Si una urgencia de la operación lo exige, la operación tiene prioridad y el comité ajusta el plan."),
  H2("7.8 Fase de validación prospectiva (mes 4)"),
  P("La solución registra datos de calidad de laboratorios clínicos (recepción, lote, vencimiento y consumo de reactivos). Por eso se valida de forma **prospectiva**, es decir, **antes de su uso habitual**, siguiendo las buenas prácticas de la OMS para sistemas computarizados (WHO TRS 1019, Anexo 3, Apéndice 5) e integridad de datos (WHO TRS 1033, Anexo 4, principios ALCOA+). Los documentos se elaboran durante el desarrollo, y en esta fase se completan, se firman y **se entregan como paquete de validación**."),
  table(["Documento", "Contenido", "Se elabora", "Firma"], [
    ["Plan de validación", "Alcance, enfoque basado en riesgo, responsabilidades y criterios de aceptación", "Mes 1", "Jefe de Calidad y General Manager"],
    ["Especificación de requisitos de usuario (URS)", "Requisitos del laboratorio y de Famproject, con su criticidad", "Mes 1", "Sales Manager y Jefe de Calidad"],
    ["Análisis de riesgos (FMEA)", "Riesgos para la integridad de datos y la operación, con sus controles", "Meses 1 y 2", "Jefe de Calidad"],
    ["Evaluación de proveedores", "Nube (Google Cloud, Neon, Firebase) y agente de IA", "Mes 1", "Área de TI"],
    ["Cualificación de diseño (DQ)", "El diseño cumple los requisitos", "Meses 1 y 2", "Área de TI y Jefe de Calidad"],
    ["Cualificación de instalación (IQ)", "El ambiente productivo está instalado según lo especificado", "Mes 3", "Área de TI"],
    ["Cualificación de operación (OQ)", "Pruebas funcionales, de seguridad, de integridad de datos y de separación entre clientes", "Mes 3, antes del piloto", "Área de TI y Jefe de Calidad"],
    ["Cualificación de desempeño (PQ)", "Operación real con el cliente piloto: recepciones, pedidos, alertas y consumo", "Mes 4, durante el piloto", "Usuario clave del cliente y Sales Manager"],
    ["Matriz de trazabilidad (RTM)", "Cada requisito con su diseño, su prueba y su evidencia", "Mes 4", "Área de TI"],
    ["Registros de desviaciones y de control de cambios", "Toda falla o cambio, con su análisis y cierre", "Todo el proyecto", "Jefe de Calidad"],
    ["**Informe final de validación y liberación**", "Resultados, desviaciones y conclusión: la solución queda **apta para su uso habitual**", "Mes 4", "**General Manager, Jefe de Calidad y Sales Manager**"],
  ], [24, 36, 16, 24]),
  gap(),
  B("**Regla de liberación:** el piloto opera como uso controlado dentro de la PQ; la solución se libera para más clientes **solo cuando se firma el informe final de validación**."),
  B("**Cada evidencia es verificable:** capturas de pantalla, registros de pruebas automáticas y verificaciones en la base de datos; ningún resultado se reemplaza: si algo falla, se registra una desviación."),
  B("**Valor para los clientes:** el paquete sirve como evidencia para los laboratorios acreditados o en proceso de acreditación ISO 15189."),
  B("**Costo:** la fase usa el plan de soporte del agente (USD 20 al mes + ISD); su acta de recepción da lugar al cuarto bono por entrega aceptada (8.2), y no agrega costos de licencias."),
];

const s8 = [
  H1("8. Inversión y compensación"),
  H2("8.1 Costo total del primer año"),
  table(["Concepto", "Meses 1 a 3 (desarrollo)", "Meses 4 a 12 (operación)", "Nota"], [
    ["Agente de IA + ISD 5 %", "USD 315\n(plan de USD 100)", "USD 189\n(plan de USD 20)", "El plan de USD 100 no se mantiene: desde el mes 4 se baja a uno de USD 20 para soporte. Finanzas confirma la tarifa del ISD"],
    ["Bono por entrega aceptada (8.2)", "USD 2.250\n(3 actas)", "USD 750\n(acta del mes 4)", "Referencial; la fija Talento Humano. El del mes 4 corresponde a la fase de validación"],
    ["Infraestructura en la nube (Cloud Run, Neon, Firebase)", "≈ USD 60", "≈ USD 180", "≈ USD 20 al mes, la misma referencia del SPI con esa arquitectura; escala con el uso y se vigila con alertas de presupuesto"],
    ["Prueba de seguridad", "USD 0", "—", "La realiza el Área de TI antes de abrir la solución al primer cliente (9.2)"],
    ["Tarjetas de producto (piloto)", "Reserva USD 100", "Según clientes", "Las hojas de escaneo se imprimen con el acta"],
    ["Correo de avisos", "USD 0", "USD 0", "Plan gratuito del proveedor para el volumen del piloto"],
    [{ t: "**Total**", fill: LIGHT }, { t: "**≈ USD 2.725**", fill: LIGHT }, { t: "**≈ USD 1.119**", fill: LIGHT }, { t: "**Primer año: ≈ USD 3.850**", fill: LIGHT }],
  ], [26, 20, 20, 34]),
  gap(),
  P("Como referencia, la propuesta v1.1 estimó que un equipo tradicional (2 desarrolladores y 1 científico de datos) costaría ≈ **USD 88.000** por unos 10 meses de construcción."),
  H2("8.2 Compensación del esfuerzo adicional"),
  P("El desarrollo se realiza **en horas fuera del horario laboral**, y las demás actividades del Área de TI se mantienen en horario de oficina (sección 7.7). Ese esfuerzo adicional se reconoce con un **bono por entrega aceptada** (decisión D3):"),
  table(["Concepto", "Detalle"], [
    ["Cómo funciona", "Por cada acta de recepción firmada se paga un bono referencial de **USD 750** (medio sueldo, sobre un sueldo referencial de USD 1.500). Son **4 actas**: las 3 mensuales del desarrollo y la de la fase de validación (mes 4), es decir **USD 3.000** en total"],
    ["Qué premia", "Resultados verificables (funciones recibidas con demostración y pruebas), no horas ni líneas de código"],
    ["Cuándo se paga", "En el rol del mes en que se firma el acta; si el acta tiene observaciones, cuando se firma la que las da por resueltas"],
    ["Formalización", "Talento Humano fija el monto final y lo formaliza por escrito, con su tratamiento ante el IESS y el impuesto a la renta"],
  ], [24, 76]),
  gap(),
  P("**Cuidado del bienestar:** no hay trabajo obligatorio en feriados ni en los días de descanso; la carga se revisa en cada presentación mensual y, si excede lo previsto, **se reprograma el alcance, no se alarga la jornada**."),
  P("**Control y transparencia:** Talento Humano propone el monto final, y cada acta se firma con evidencia verificable (demostración y pruebas automáticas), no con un informe propio de horas. Así se evita el conflicto de interés de que quien propone el proyecto defina su propia compensación."),
  note("**Independencia de otras remuneraciones.** El bono por entrega aceptada es **adicional y distinto del salario actual**, de cualquier pago variable ligado a **KPI** o a la evaluación de desempeño y de las bonificaciones de **otros proyectos**. No los reemplaza, no se descuenta de ellos y no cuenta para medir los KPI del cargo."),
  H2("8.3 Propiedad intelectual"),
  P("La solución, su código, su diseño, su documentación y los datos son **propiedad de Famproject**, sin importar el horario en que se desarrollen. El Enterprise IT Operations Head firma la cesión de derechos que corresponda según la normativa de propiedad intelectual vigente, y el código se guarda desde el primer día en el repositorio de la empresa."),
  H2("8.4 Costo por cliente y desde el segundo año"),
  PK("La inversión es una sola para todos los clientes: no hay licencias por usuario ni por sede. Por eso, **cada cliente que se suma reduce el costo por cliente**. Desde el segundo año ya no hay bonos ni plan de desarrollo: solo quedan el agente de soporte (USD 20 al mes + ISD = USD 21) y la infraestructura (≈ USD 20 al mes), es decir **≈ USD 41 al mes en total** (USD 492 al año)."),
  table(["Clientes activos", "Primer año, por cliente al mes", "Desde el segundo año, por cliente al mes", "Referencia anual por cliente (primer año / desde el segundo)"], [
    ["1 (piloto)", "≈ USD 321", "USD 41", "USD 3.850 / USD 492"],
    ["5", "≈ USD 64", "≈ USD 8", "USD 770 / ≈ USD 98"],
    [{ t: "**10**", fill: LIGHT }, { t: "**≈ USD 32**", fill: LIGHT }, { t: "**≈ USD 4**", fill: LIGHT }, { t: "USD 385 / ≈ USD 49", fill: LIGHT }],
    ["20", "≈ USD 16", "≈ USD 2", "≈ USD 193 / ≈ USD 25"],
  ], [20, 24, 26, 30]),
  gap(),
  P("Como referencia, una licencia comercial cuesta **desde ≈ USD 150 al mes por laboratorio** (USD 1.800 al año, valor mínimo de referencia que define el área comercial, sección 5.4). Con 10 clientes, FAM LabControl cuesta **≈ USD 32 al mes por cliente el primer año** y **≈ USD 4 al mes por cliente desde el segundo**."),
  note("Supuestos: la infraestructura se mantiene en ≈ USD 20 al mes, la referencia real del SPI con la misma arquitectura; si el número de clientes o de usuarios lo exige, crece de forma gradual y se vigila con alertas de presupuesto. No incluye la etapa 2, que se aprueba aparte. El soporte de primer nivel lo da el equipo existente (sección 9.1)."),
  H2("8.5 Costo total a 5 años: una inversión que queda"),
  PK("FAM LabControl es un **activo propio de Famproject**: se paga una vez su desarrollo y queda en uso. A diferencia de una licencia, **no hay que volver a comprarla cada año** ni pagar por cada cliente o usuario nuevo. Desde el segundo año no requiere nueva inversión: solo se pagan el agente de soporte y la infraestructura."),
  table(["Año", "Qué se paga", "Al mes", "Total del año", "Acumulado", "Por cliente al mes (10 clientes)"], [
    ["Año 1", "Desarrollo (3 meses), validación (mes 4) y operación", "≈ USD 321", "USD 3.850", "USD 3.850", "≈ USD 32"],
    ["Año 2", "Solo agente de soporte e infraestructura", "USD 41", "USD 492", "USD 4.342", "≈ USD 4"],
    ["Año 3", "Solo agente de soporte e infraestructura", "USD 41", "USD 492", "USD 4.834", "≈ USD 4"],
    ["Año 4", "Solo agente de soporte e infraestructura", "USD 41", "USD 492", "USD 5.326", "≈ USD 4"],
    ["Año 5", "Solo agente de soporte e infraestructura", "USD 41", "USD 492", "USD 5.818", "≈ USD 4"],
    [{ t: "**5 años**", fill: LIGHT }, { t: "", fill: LIGHT }, { t: "**Promedio ≈ USD 97 al mes**", fill: LIGHT }, { t: "**USD 5.818**", fill: LIGHT }, { t: "", fill: LIGHT }, { t: "**≈ USD 10 al mes**", fill: LIGHT }],
  ], [10, 30, 15, 15, 14, 16]),
  gap(),
  PK("**Costo promedio mensual a 5 años según el número de clientes:**"),
  table(["Clientes activos", "Promedio por cliente al mes", "Por cliente en 5 años", "Licencia comercial por laboratorio al mes (mínimo)"], [
    ["1 (piloto)", "≈ USD 97", "USD 5.818", "Desde USD 150"],
    ["5", "≈ USD 19", "≈ USD 1.164", "Desde USD 150"],
    [{ t: "**10**", fill: LIGHT }, { t: "**≈ USD 10**", fill: LIGHT }, { t: "≈ USD 582", fill: LIGHT }, { t: "Desde USD 150", fill: LIGHT }],
    ["20", "≈ USD 5", "≈ USD 291", "Desde USD 150"],
  ], [20, 26, 24, 30]),
  gap(),
  P("En 5 años, **10 clientes con licencias comerciales costarían desde ≈ USD 1.500 al mes** (desde USD 90.000 en total); con FAM LabControl, **≈ USD 97 al mes** (USD 5.818 en total). La diferencia es una inversión que Famproject no tiene que hacer y que queda disponible para su operación."),
  note("Supuestos: los años 2 a 5 mantienen el agente de soporte (USD 21 al mes con ISD) y la infraestructura (≈ USD 20 al mes); las correcciones y ajustes menores se hacen con ese plan de soporte. Las mejoras grandes (por ejemplo, la etapa 2) son opcionales y se aprueban aparte. Los precios de las licencias comerciales son los de la sección 5.4 y pueden variar."),
  H2("8.6 Ingresos y egresos"),
  PK("Para que Finanzas vea el proyecto completo, se separan lo que **sale** (egresos, ya calculados) y lo que **puede entrar o dejar de salir** (ingresos y ahorros). Los egresos son cifras del proyecto; los ingresos dependen de decisiones comerciales y se muestran con **ejemplos ilustrativos**: sus valores reales los definen el **área comercial (Sales Manager) y Finanzas**."),
  H3("Egresos"),
  table(["Concepto", "Tipo", "Monto"], [
    ["Agente de IA para el desarrollo (plan de USD 100 + ISD, 3 meses)", "Único, año 1", "USD 315"],
    ["Bono por entrega aceptada (4 actas)", "Único, año 1", "USD 3.000"],
    ["Tarjetas de producto para el piloto (reserva)", "Único, año 1", "USD 100"],
    ["Infraestructura durante el desarrollo (3 meses)", "Único, año 1", "≈ USD 60"],
    ["Agente de soporte (plan de USD 20 + ISD)", "Recurrente", "USD 21 al mes"],
    ["Infraestructura (Cloud Run, Neon, Firebase)", "Recurrente", "≈ USD 20 al mes"],
    [{ t: "**Total recurrente**", fill: LIGHT }, { t: "", fill: LIGHT }, { t: "**≈ USD 41 al mes**", fill: LIGHT }],
    [{ t: "**Total a 5 años**", fill: LIGHT }, { t: "", fill: LIGHT }, { t: "**USD 5.818** (≈ USD 97 al mes en promedio)", fill: LIGHT }],
  ], [56, 20, 24]),
  gap(),
  H3("Ingresos y ahorros posibles"),
  table(["Fuente", "Tipo", "Cómo se calcula", "Quién lo define", "Ejemplo ilustrativo"], [
    ["Suscripción por sede para clientes privados (opcional, después del piloto)", "Ingreso directo", "Sedes suscritas × precio mensual", "Sales Manager y Finanzas", "5 sedes × USD 50 = **USD 250 al mes**"],
    ["Ventas retenidas o ganadas gracias a la herramienta (contratos renovados, licitaciones, clientes nuevos)", "Ingreso indirecto", "Ventas anuales retenidas o ganadas × margen bruto", "Sales Manager y Finanzas", "1 contrato de USD 20.000 al año × 30 % = **USD 500 al mes**"],
    ["Pedidos que llegan antes del quiebre (ventas que hoy se pierden por falta de producto en el cliente)", "Ingreso indirecto", "Pedidos adicionales × margen", "Sales Manager", "Se mide en el piloto"],
    ["Vencidos y canjes evitados que hoy absorbe Famproject", "Ahorro", "Valor de vencidos y canjes × reducción lograda", "Operaciones y Finanzas", "Se mide en el piloto"],
    ["Envíos urgentes evitados", "Ahorro", "Envíos urgentes evitados × costo de cada envío", "Operaciones y Logística", "Se mide en el piloto"],
    ["Licencias comerciales que no hay que comprar", "Costo evitado (referencia)", "Laboratorios × licencia mensual", "Área comercial, con cotizaciones", "10 laboratorios × desde USD 150 = desde **USD 1.500 al mes**"],
  ], [26, 14, 22, 16, 22]),
  gap(),
  H3("Balance ilustrativo desde el segundo año"),
  table(["Escenario", "Ingresos al mes", "Egresos al mes", "Resultado al mes", "Resultado en 5 años"], [
    ["Sin suscripción ni ventas medidas", "USD 0", "≈ USD 41", "≈ − USD 41", "− USD 5.818 (la inversión total)"],
    ["Conservador: solo suscripción (5 sedes × USD 50)", "USD 250", "≈ USD 41", "**≈ + USD 209**", "≈ + USD 6.182"],
    ["Con retención de un contrato (suscripción + USD 500 de margen)", "USD 750", "≈ USD 41", "**≈ + USD 709**", "≈ + USD 30.182"],
  ], [32, 16, 16, 16, 20]),
  gap(),
  P("Aun **sin suscripción**, los egresos recurrentes (≈ USD 41 al mes) se cubren si la herramienta ayuda a retener o ganar ventas por apenas **≈ USD 1.640 al año** con un margen del 30 %. Los ahorros por vencidos, canjes y envíos urgentes, que se medirán en el piloto, se suman a este balance."),
  note("Cómo se leen los escenarios: el resultado en 5 años resta los egresos totales (USD 5.818) a los ingresos de los años 2 a 5 (48 meses). Los precios de suscripción, el valor de los contratos y el margen son **ejemplos**: el área comercial y Finanzas fijan los valores reales antes de usar estas cifras para decidir."),
];

const s9 = [
  H1("9. Operación y continuidad"),
  H2("9.1 Soporte"),
  table(["Nivel", "Quién", "Qué atiende"], [
    ["Primer nivel", "Asesor comercial y Servicio Técnico, con guías por rol", "Uso, capacitación, dudas de pedidos"],
    ["Segundo nivel", "Área de TI", "Fallas, accesos, datos"],
    ["Incidentes críticos (sin acceso o datos incorrectos)", "Área de TI", "Atención el mismo día hábil durante el piloto; sin compromiso 24/7 hasta escalar"],
  ], [30, 34, 36]),
  gap(),
  H2("9.2 Seguridad"),
  B("**Prueba de seguridad realizada por el Área de TI** antes de abrir la solución al primer cliente: análisis de vulnerabilidades, intentos de acceso a datos de otro cliente y revisión de permisos por rol; los hallazgos críticos se corrigen antes del piloto."),
  B("Doble factor obligatorio para administradores, auditoría de todo cambio y registros que no se pueden alterar."),
  B("Respaldos diarios con prueba de restauración mensual y monitoreo de disponibilidad."),
  H2("9.3 Continuidad si el responsable falta"),
  B("Código en el repositorio de Famproject, documentación por módulo, pruebas automáticas y manual de operación."),
  B("La misma tecnología del SPI, para que otro desarrollador o un proveedor pueda continuar."),
  B("Un proveedor de respaldo identificado y un plan de traspaso escrito al cierre del mes 3."),
  H2("9.4 Uso del agente de IA"),
  B("La suscripción está a nombre de Famproject y se paga con tarjeta corporativa."),
  B("El código vive en el repositorio de la empresa; no se cargan en el agente datos personales de clientes ni datos de pacientes."),
  B("Se revisan las condiciones de uso de datos del proveedor según la política de TI; si la política lo exige, se cambia a un plan empresarial."),
];

const s10 = [
  H1("10. Riesgos y plan de mitigación"),
  table(["Riesgo", "Nivel inicial", "Cómo se mitiga", "Residual"], [
    ["Plazo de 3 meses ajustado", "Alto", "Alcance base cerrado, etapa 2 opcional, demostraciones quincenales y comité mensual que reprograma; la seguridad nunca se recorta", "Medio"],
    ["Datos del SPI incompletos (lotes, cliente del expediente)", "Alto", "Requisitos previos con responsable y fecha (7.3); la solución exige lote y vencimiento al recibir si el despacho no lo trae", "Bajo"],
    ["Formalización de la compensación", "Medio", "Bono por entrega aceptada formalizado por escrito por Talento Humano (8.2); sin trabajo obligatorio en feriados ni descansos", "Bajo"],
    ["Un cliente ve datos de otro", "Alto", "Separación forzada en la base de datos, pruebas automáticas en cada despliegue y prueba de seguridad del Área de TI", "Bajo"],
    ["Dependencia de una sola persona", "Alto", "Plan de continuidad (9.3), código y documentación en la empresa, propiedad intelectual de Famproject", "Medio"],
    ["Contratación pública", "Medio", "Opinión legal previa; el primer piloto es privado", "Bajo"],
    ["Relación con los fabricantes representados", "Medio", "Posicionamiento complementario y mensaje validado por el Sales Manager (5.3)", "Bajo"],
    ["Expectativa de 100 % de precisión", "Alto", "Metas por etapa (6.4) y promesa comercial de cero quiebres evitables, no de pronóstico perfecto", "Bajo"],
    ["Baja adopción del cliente", "Medio", "Despachos automáticos, escaneo en segundos, criterios de éxito medidos a los 60 días", "Medio"],
    ["Pedido asistido sin conocimiento del cliente", "Medio", "Regla por contrato y aviso al administrador del contrato", "Bajo"],
    ["Tarjeta u hoja de escaneo perdida", "Bajo", "Reimpresión desde la solución y selección en pantalla con FEFO", "Bajo"],
  ], [26, 11, 49, 14]),
];

const s11 = [
  H1("11. Contras por cargo y cómo se mitigan"),
  P("Ninguna propuesta es solo beneficios. Estos son los contras que cada aprobador debe conocer:"),
  table(["Cargo", "Contra", "Cómo se mitiga"], [
    ["General Manager", "El proyecto se suma a las tareas de la única persona de TI", "Desarrollo fuera del horario laboral, actividades de TI en horario de oficina (7.7) y puertas de decisión mensuales"],
    ["General Manager", "Una herramienta para usuarios externos expone a Famproject si falla", "Prueba de seguridad, condiciones de uso revisadas por Legal y piloto controlado"],
    ["Sales Manager", "El equipo comercial suma acompañamiento y primer soporte a clientes", "Guías por rol, usuario clave por cliente y TI como segundo nivel"],
    ["Sales Manager", "El cliente ve su consumo real y puede negociar cantidades a la baja", "Es también la base para negociar con datos: nivel de servicio, cero quiebres y saldo de contrato muestran el valor de Famproject"],
    ["Finance Business Operations Head", "Costo recurrente que crece con los clientes", "Costo por cliente medido cada mes y opción de suscripción para clientes privados"],
    ["Finance Business Operations Head", "El beneficio en precisión tarda meses en verse", "Punto de equilibrio basado en retención y vencidos, no solo en precisión (6.5)"],
    ["Wellbeing & Culture Partner", "Carga adicional para una sola persona durante 4 meses (3 de desarrollo y 1 de validación)", "Proyecto limitado a 4 meses, descansos respetados, revisión mensual de carga y reprogramación del alcance (7.7 y 8.2)"],
  ], [24, 38, 38]),
];

const s12 = [
  H1("12. Datos, privacidad y aspectos legales"),
  B("**Protección de datos:** Famproject actúa como encargado del tratamiento de los datos que registra el cliente (nombres y correos de su personal, inventario); se firma un acuerdo de tratamiento de datos con cada cliente."),
  B("**Transferencia internacional:** los servidores en la nube están fuera del Ecuador; el acuerdo con cada cliente lo informa y aplica las garantías que exige la ley, y se evalúa alojar en la región disponible más cercana."),
  B("**Sin datos de pacientes:** solo cantidades (pruebas, envases, lotes)."),
  B("**Contratación pública:** antes de cualquier piloto con un hospital público se obtiene una opinión legal sobre cómo ofrecer la herramienta (incluida en la oferta o en el contrato, en igualdad de condiciones)."),
  B("**Condiciones de uso y responsabilidad:** la solución apoya el control del laboratorio, no lo reemplaza; las condiciones de uso y la limitación de responsabilidad las revisa Legal antes del piloto."),
  B("**Normas:** ISO 15189:2022 (control de reactivos en laboratorios acreditados), ARCSA (trazabilidad por lote, Resolución ARCSA-DE-2026-003-DASP) y buenas prácticas de la OMS para sistemas computarizados e integridad de datos (validación prospectiva con paquete firmado en la fase de validación, sección 7.8)."),
];

const s13 = [
  H1("13. Decisiones y firmas de aprobación"),
  P("Se solicita a los cuatro cargos aprobadores tomar las decisiones siguientes. Cada decisión indica quién la aprueba."),
  N("**D1.** Aprobar el desarrollo de la solución base desde cero en 3 meses, con puertas de decisión mensuales (7.4). Aprueba: General Manager."),
  N("**D2.** Aprobar 1 suscripción del agente de IA a nombre de Famproject: plan de USD 100 al mes + ISD durante los 3 meses de desarrollo y, desde el mes 4, plan de USD 20 al mes + ISD solo para soporte. Aprueba: General Manager y Finance Business Operations Head."),
  N("**D3.** Aprobar el bono por entrega aceptada: USD 750 referencial por cada acta firmada, 3 del desarrollo y 1 de la fase de validación (USD 3.000 en total), adicional e independiente del salario, de los KPI y de otros proyectos; Talento Humano fija el monto final y lo formaliza. Aprueba: Wellbeing & Culture Partner, Finance Business Operations Head y General Manager."),
  N("**D4.** Calendario de demostraciones, comité mensual y actas de recepción, con el Sales Manager como dueño del producto. Aprueba: General Manager y Sales Manager."),
  N("**D5.** Primer piloto con un cliente privado en el mes 3; piloto público solo con opinión legal favorable. Aprueba: General Manager y Sales Manager."),
  N("**D6.** Modelo comercial: servicio incluido para el piloto y opción de suscripción por sede para clientes privados después; mensaje complementario validado con las casas representadas. Aprueba: General Manager, Sales Manager y Finance Business Operations Head."),
  N("**D7.** Metas de precisión por etapa (6.4) y criterios de éxito del piloto (7.4). Aprueba: General Manager y Sales Manager."),
  N("**D8.** Regla del pedido asistido: con aprobación del administrador del contrato (recomendada, obligatoria en contratos públicos) o directo con aviso. Aprueba: General Manager y Sales Manager."),
  N("**D9.** Hoja de escaneo con cada acta y tarjetas para productos que no admiten etiquetas. Aprueba: General Manager y Sales Manager, con el Jefe de Operaciones como responsable."),
  N("**D10.** Requisitos previos de la sección 7.3, en especial el registro de lote y vencimiento en cada despacho. Aprueba: General Manager, con el Jefe de Operaciones como responsable."),
  N("**D11.** Cesión de la propiedad intelectual a Famproject (8.3) y prueba de seguridad realizada por el Área de TI antes del primer cliente (9.2). Aprueba: General Manager."),
  N("**D12.** Aprobar la fase de validación prospectiva (mes 4) con sus documentos y firmantes, incluido el Jefe de Calidad, y la regla de liberación: la solución se usa con más clientes solo con el informe final de validación firmado (7.8). Aprueba: General Manager y Sales Manager."),
  H3("Firmas de aprobación"),
  PK("Con su firma, los aprobadores autorizan el inicio del desarrollo y las decisiones D1 a D12 en los términos de este documento."),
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
    ["Validación prospectiva", "Validación que se completa antes de que el sistema entre en uso habitual, con evidencia documentada de que cumple sus requisitos"],
    ["IQ, OQ y PQ", "Cualificación de instalación, de operación y de desempeño: pruebas de que el sistema está bien instalado, funciona según lo especificado y rinde en la operación real"],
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
  B("Propuesta FAM-LabControl v1.1."),
  H3("Externas"),
  B("Roche Diagnostics, navify Inventory: navify.roche.com/marketplace/products/navify-inventory; encuesta global de clientes (MC-13126, navify.roche.com) y caso Horsens, Dinamarca (MC-14295); pedidos en línea: diagnostics.roche.com/us/en/eservice-overview/online-ordering.html."),
  B("Abbott Core Laboratory, AlinIQ IMS: corelaboratory.abbott/int/es/offerings/brands/aliniq/aliniq-ims."),
  B("Siemens Healthineers, Atellica Inventory Manager: siemens-healthineers.com/diagnostics-it/atellica-diagnostics-it/atellica-inventory-manager."),
  B("Precios de referencia de herramientas comerciales (consultados en noviembre de 2026): Quartzy, quartzy.com/pricing; Crelio Inventory, creliohealth.com/lab-software/inventory-pricing; LabCollector, capterra.com/p/94168/LabCollector-LIMS/pricing. navify Inventory no publica precio."),
  B("Beckman Coulter, DxONE Inventory Manager y caso Owensboro Regional Health: beckmancoulter.com/products/advanced-informatics/dxone/dxone-inventory-manager."),
  B("Impuesto a la salida de divisas 2026 (tarifa general 5 % y Decreto Ejecutivo 272): siigo.com/ec/blog/obligaciones-fiscales/impuesto-a-la-salida-de-divisas; vistazo.com (31/12/2025)."),
  B("Resolución ARCSA-DE-2026-003-DASP; ISO 15189:2022; Ley Orgánica de Protección de Datos Personales; WHO TRS 1019 Anexo 3 y TRS 1033 Anexo 4."),
  new Paragraph({ children: [new PageBreak()] }),
  H1("Anexo C. Modelo de acta de recepción de avance mensual"),
  table(["Campo", "Contenido"], [
    ["Proyecto", "FAM LabControl, solución digital"], ["Avance", "Mes __ de 4 (el mes 4 es la fase de validación)"], ["Fecha de la presentación", ""],
    ["Funciones comprometidas para el mes", "(lista de la sección 7)"], ["Funciones recibidas", "(lista, con la demostración realizada)"],
    ["Pruebas mostradas", "(pruebas automáticas y recorrido con usuarios)"], ["Observaciones y plazo para resolverlas", ""],
    ["Evidencia verificable", "(demostración realizada y resultado de las pruebas automáticas)"],
    ["Resultado", "☐ Recibido   ☐ Recibido con observaciones   ☐ No recibido"],
    ["Bono del mes (D3)", "☐ Procede   ☐ Procede al resolver observaciones   ☐ No procede"],
  ], [34, 66]),
  gap(),
  table(["Rol", "Cargo", "Nombre", "Firma", "Fecha"], [
    ["Entrega", "Enterprise IT Operations Head", "", "", ""], ["Recibe", "General Manager", "", "", ""],
    ["Recibe", "Sales Manager", "", "", ""], ["Recibe (mes 3)", "Finance Business Operations Head", "", "", ""],
  ], [16, 30, 22, 18, 14]),
  new Paragraph({ children: [new PageBreak()] }),
  H1("Anexo D. Preguntas frecuentes de los aprobadores"),
  table(["Pregunta", "Respuesta"], [
    ["¿La solución queda validada?", "Sí: se valida de forma prospectiva, antes de su uso habitual, según las guías de la OMS; en el mes 4 se entrega el paquete de validación firmado (plan, requisitos, riesgos, DQ, IQ, OQ, PQ, trazabilidad e informe final) (7.8)"],
    ["¿Cuánto costaría comprar una herramienta comercial?", "Desde ≈ USD 150 al mes por laboratorio en licencias (desde ≈ USD 1.500 al mes para 10 clientes), sin conexión con Famproject; el valor real lo define el área comercial con cotizaciones; navify no publica precio y se cotiza por sede (5.4)"],
    ["¿Qué es el prototipo de la sección 3?", "Una maqueta navegable con datos ficticios, preparada para validar diseño y flujos antes de decidir. No es la solución productiva: no tiene la seguridad, la integración validada ni las pruebas necesarias para operar con clientes. Su valor es que elimina la etapa de diseño del plan"],
    ["¿Por qué 3 meses si la v1.1 decía de 6 a 11,5?", "La v1.1 planificaba todo el alcance (LIS directo, meses de calibración, escalamiento). Esta versión cierra una solución base, pasa el resto a una etapa 2 opcional y parte de un diseño ya validado (7.1)"],
    ["¿Qué pasa si no se cumple un mes?", "No se firma el acta, no se paga la compensación de ese mes y el comité decide reprogramar o pausar. La inversión en riesgo es la de ese mes (≈ USD 900)"],
    ["¿Cuánto cuesta después del desarrollo?", "≈ USD 41 al mes (agente de soporte USD 21 con ISD e infraestructura ≈ USD 20). Desde el segundo año sigue en ≈ USD 41 al mes en total: con 10 clientes, ≈ USD 4 al mes por cliente (8.4)"],
    ["¿Hay que volver a invertir después del primer año?", "No: la herramienta es un activo propio y queda en uso. Desde el segundo año solo se pagan el agente de soporte y la infraestructura (≈ USD 41 al mes); en 5 años el promedio es ≈ USD 97 al mes. Las mejoras grandes son opcionales y se aprueban aparte (8.5)"],
    ["¿Cuánto cuesta por cliente?", "El primer año, ≈ USD 321 al mes repartidos entre los clientes activos: ≈ USD 64 al mes por cliente con 5, ≈ USD 32 con 10 y ≈ USD 16 con 20. Desde el segundo año, ≈ USD 4 al mes por cliente con 10 (8.4)"],
    ["¿Cómo gana Famproject?", "Retención y ventas por contrato, menos vencidos, canjes y urgencias, mejores business case y, opcionalmente, suscripción de clientes privados. Los ingresos y egresos se separan en la sección 8.6"],
    ["¿Es legal entregarlo a un hospital público?", "Se obtiene una opinión legal antes de cualquier piloto público; el primer piloto es privado (12)"],
    ["¿Y si una alerta falla y el cliente se queda sin reactivo?", "La solución apoya, no reemplaza el control del laboratorio; las condiciones de uso las revisa Legal, y el piloto mide la confiabilidad antes de escalar"],
    ["¿Compite con Roche u otros fabricantes?", "No: complementa sus herramientas con las demás marcas, el contrato y la predicción de Famproject; el mensaje se valida con las casas representadas (5.3)"],
    ["¿Afecta las actividades actuales del Área de TI?", "No: el desarrollo se hace fuera del horario laboral y todas las actividades habituales de TI se mantienen en horario de oficina (7.7)"],
    ["¿Y si el responsable deja la empresa?", "El código, la documentación y la propiedad son de Famproject, con un plan de traspaso y un proveedor de respaldo (9.3)"],
  ], [32, 68]),
];

const doc = new Document({
  creator: "Área de TI · Famproject",
  title: "Propuesta FAM LabControl v3.4",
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
      new TextRun({ text: "FAM LabControl · Propuesta v3.4 · Uso interno · Página ", size: 16, color: "7F7F7F" }),
      new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "7F7F7F" })] })] }) },
    children: [...cover, ...s1, ...s2, ...s3, ...s4, ...s5, ...s6, ...s7, ...s8, ...s9, ...s10, ...s11, ...s12, ...s13, ...annex],
  }],
});

Packer.toBuffer(doc).then((buf) => {
  const out = path.join(OUT_DIR, "Propuesta_FAM-LabControl_v3.4.docx");
  fs.writeFileSync(out, buf);
  console.log("OK", out, buf.length);
});
