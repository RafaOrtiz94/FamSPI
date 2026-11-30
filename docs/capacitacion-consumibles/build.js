const fs = require("fs");
const pptxgen = require("pptxgenjs");
const { D } = require("./data.json");
const { applyTheme } = require("C:/Users/Departamento de TI/.claude/skills/synced/e1076209-3035-48af-b155-0c16697e07eb_0595ebca-b725-46a1-807c-d119fd6f61df/pptx/scripts/apply_theme.js");
const IMGDIR = "C:/Users/Departamento de TI/Desktop/PROYECTOS/FamSPI/docs/capacitacion-consumibles/img/";
const FILE = { bo1: "bo-1-bandeja", bo2: "bo-2-gate", bo3: "bo-3-preview", bo4: "bo-4-form", bo5: "bo-5-registrado", bo6: "bo-6-por-facturar", p1: "p-1-crear-desde-compra", p3: "p-3-cantidades-bc", o2: "o-2-modal-excedente", lo1: "lo-1-por-despachar", lo2: "lo-2-despachado", fin: "fin-tablero", c00: "00-inicio-comercial", c02: "02-nuevo-expediente-lleno-arriba", c06: "06-documentos-completos", c09: "09-cajas-cargadas", c13: "13-confirmar-registro", cf3: "f3-confirmar-pedido", c17: "17-pedido-enviado", cf5: "f5-excedente-con-motivo", o18: "18-jefe-ops-bandeja-excedentes", o28: "28-revisar-canje", o21: "21-consumo-y-saldos-con-precio", l37: "37-acta-de-entrega", k38: "38-recepcion-cliente-movil", k49: "49-diferencia-en-sistema", q9: "f9-historial-completo", q45: "45-trazabilidad-lote", q46: "46-resumen-economico" };
const img = (k) => { const p = IMGDIR + FILE[k] + ".png"; const b = fs.readFileSync(p); return { path: p, w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

const THEME = { name: "FamSPI Consumibles", headFontFace: "Calibri", bodyFontFace: "Calibri",
  colors: { dk1: "14213D", lt1: "FFFFFF", dk2: "4A5568", lt2: "F6F8FB", accent1: "2563EB", accent2: "DCE7FD", accent3: "8FB2FF", accent4: "E9EEF6", accent5: "BFCBE0", accent6: "1E2E52", hlink: "2563EB", folHlink: "1E2E52" } };
const INK = "14213D", PAPER = "F6F8FB", TINT = "E9EEF6", BLUE = "2563EB", SOFT = "DCE7FD", ONDARK = "8FB2FF", BODY = "4A5568", BODYDARK = "BFCBE0", STEP = "1E2E52";

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
pres.title = "Capacitación — Control de Consumibles";
const C = pres.SchemeColor;
const num = (color) => ({ x: 12.3, y: 6.95, w: 0.6, h: 0.3, fontSize: 11, color, align: "right" });
pres.defineSlideMaster({ title: "CONTENIDO", background: { color: PAPER }, slideNumber: num(BODY),
  objects: [{ placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.85, w: 12.1, h: 0.75, fontSize: 32, bold: true, color: INK, valign: "top", align: "left", margin: 0 }, text: "" } }] });
pres.defineSlideMaster({ title: "TINTE", background: { color: TINT }, slideNumber: num(BODY),
  objects: [{ placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.85, w: 12.1, h: 0.75, fontSize: 32, bold: true, color: INK, valign: "top", align: "left", margin: 0 }, text: "" } }] });
pres.defineSlideMaster({ title: "OSCURO", background: { color: INK }, slideNumber: num(BODYDARK),
  objects: [{ placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.85, w: 12.1, h: 0.75, fontSize: 32, bold: true, color: "F6F8FB", valign: "top", align: "left", margin: 0 }, text: "" } }] });
pres.defineSlideMaster({ title: "PORTADA", background: { color: INK },
  objects: [{ placeholder: { options: { name: "title", type: "title", x: 0.9, y: 2.75, w: 11.5, h: 1.2, fontSize: 54, bold: true, color: "F6F8FB", valign: "top", align: "left", margin: 0 }, text: "" } }] });
pres.defineSlideMaster({ title: "SECCION", background: { color: BLUE }, slideNumber: num("E6EEFF"),
  objects: [{ placeholder: { options: { name: "title", type: "title", x: 0.9, y: 2.75, w: 11.5, h: 1.6, fontSize: 44, bold: true, color: "FFFFFF", valign: "top", align: "left", margin: 0 }, text: "" } }] });

// "<b>x</b>" -> runs
const runs = (html, base = {}) => html.split(/(<b>.*?<\/b>)/).filter(Boolean).map((t) => t.startsWith("<b>") ? { text: t.slice(3, -4), options: { ...base, bold: true } } : { text: t, options: { ...base } });
const text = (s, html, o) => s.addText(runs(html), { isTextBox: true, margin: 0, valign: "top", ...o });
const eyebrow = (s, t, color = BLUE, y = 0.45, x = 0.6) => s.addText(t.toUpperCase(), { isTextBox: true, x, y, w: 10, h: 0.35, fontSize: 13, bold: true, color, charSpacing: 3, margin: 0 });
const pill = (s, t) => { const w = Math.min(0.11 * t.length + 0.5, 8); s.addText(t, { isTextBox: true, shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.2, x: 0.6, y: 0.32, w, h: 0.4, fontSize: 13, bold: true, color: BLUE, fill: { color: SOFT }, align: "center", valign: "middle", margin: 0 }); };
const shot = (s, k, x, y, maxW, maxH, alt) => {
  const i = img(k); let w = maxW, h = (maxW * i.h) / i.w; if (h > maxH) { h = maxH; w = (maxH * i.w) / i.h; }
  const ox = x + (maxW - w), oy = y + (maxH - h) / 2;
  s.addImage({ path: i.path, x: ox, y: oy, w, h, altText: alt, shadow: { type: "outer", color: "14213D", opacity: 0.18, blur: 12, offset: 4, angle: 90 }, line: { color: "D5DCE8", width: 0.75 } });
};
let sectionTitle = "Introducción";
const sections = { cover: "Introducción", "s-comercial": "Customer Lead", "s-operaciones": "Supply and Demand Planning Lead", "s-backoffice": "Order Management Specialist", "s-logistica": "Warehousing y cliente", "s-consulta": "Consultas y cierre" };
const add = (id, masterName) => { if (sections[id]) { sectionTitle = sections[id]; pres.addSection({ title: sectionTitle }); } return pres.addSlide({ masterName, sectionTitle }); };

function stepSlide([id, role, title, steps, k, alt, note, tip]) {
  const s = add(id, "CONTENIDO");
  pill(s, role);
  s.addText(title, { placeholder: "title" });
  let y = 1.95;
  const big = steps.length <= 3;
  steps.forEach((st, i) => {
    s.addText(String(i + 1), { isTextBox: true, shape: pres.shapes.OVAL, x: 0.6, y, w: 0.42, h: 0.42, fill: { color: BLUE }, color: "FFFFFF", bold: true, fontSize: 14, align: "center", valign: "middle", margin: 0, objectName: `paso ${i + 1}` });
    const h = big ? 1.15 : 0.98;
    text(s, st, { x: 1.2, y: y + 0.03, w: 3.75, h, fontSize: 16, color: INK, lineSpacingMultiple: 1.1 });
    y += h + 0.12;
  });
  if (tip) text(s, tip, { x: 0.6, y: y + 0.05, w: 4.35, h: 0.8, fontSize: 13, italic: true, color: BODY });
  shot(s, k, 5.3, 1.9, 7.43, 4.9, alt);
  s.addNotes(note);
}
function heroSlide([id, cls, eb, title, lead, note]) {
  const cover = id === "cover" || id === "cierre";
  const s = add(id, cover ? "PORTADA" : "SECCION");
  eyebrow(s, eb, cover ? ONDARK : "E6EEFF", 2.2, 0.9);
  s.addText(title, { placeholder: "title" });
  s.addText(lead, { isTextBox: true, x: 0.9, y: cover ? 4.15 : 4.6, w: 9.5, h: 1.2, fontSize: 20, color: cover ? BODYDARK : "EEF3FF", margin: 0, valign: "top" });
  s.addNotes(note);
}
const custom = {
  "com-origen"() {
    const s = add("com-origen", "TINTE"); eyebrow(s, "De dónde salen las cantidades máximas");
    s.addText("Del business case, por uno de dos caminos", { placeholder: "title" });
    const card = (x, tag, h3, items, accent) => {
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 2.0, w: 5.85, h: 4.6, rectRadius: 0.2, fill: { color: "FFFFFF" }, line: accent ? { color: BLUE, width: 2.5 } : { color: "FFFFFF", width: 0 }, shadow: { type: "outer", color: "14213D", opacity: 0.08, blur: 10, offset: 3, angle: 90 } });
      s.addText(tag, { isTextBox: true, shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.18, x: x + 0.45, y: 2.35, w: 1.4, h: 0.38, fill: { color: accent ? BLUE : TINT }, color: accent ? "FFFFFF" : BODY, fontSize: 13, bold: true, align: "center", valign: "middle", margin: 0 });
      s.addText(h3, { isTextBox: true, x: x + 0.45, y: 2.9, w: 5, h: 0.9, fontSize: 22, bold: true, color: INK, margin: 0, valign: "top" });
      s.addText(items.flatMap((t, i) => { const r = runs(t); r[0].options = { ...r[0].options, bullet: true, paraSpaceAfter: 8 }; if (i < items.length - 1) r[r.length - 1].options = { ...r[r.length - 1].options, breakLine: true }; return r; }), { isTextBox: true, x: x + 0.45, y: 3.85, w: 5, h: 2.5, fontSize: 16, color: INK, margin: 0, valign: "top" });
    };
    card(0.6, "Camino A", "Proceso de compra activo en FamSPI", ["Se crea desde la compra, pestaña <b>Control de Insumos</b>.", "Cantidades: <b>Importar consumos BC</b> del business case vinculado.", "Sin documentos previos: la compra ya los tiene."], true);
    card(6.85, "Camino B", "Contrato previo, fuera del sistema", ["Se crea con <b>Nuevo expediente</b>.", "Cantidades: <b>Leer business case resuelto</b> (Excel o CSV).", "Exige los 4 documentos previos como evidencia."]);
    s.addNotes("Las cantidades máximas vienen solo del business case: se importan desde el BC de la compra o se lee el BC resuelto. Nadie las carga ni las edita a mano. En ambos caminos se registra el plazo del contrato antes de registrar.");
  },
  flujo() {
    const s = add("flujo", "OSCURO"); eyebrow(s, "El flujo completo", ONDARK);
    s.addText("Seis pasos, cada uno con un dueño", { placeholder: "title" });
    const st = [["Expediente", "Customer Lead lo crea y registra"], ["Precios", "Supply and Demand Planning Lead"], ["Pedido", "Customer Lead, cada mes"], ["Egreso", "Order Management Specialist"], ["Despacho", "Warehousing Distribution Lead"], ["Recepción", "El cliente confirma"]];
    const w = 1.7, gap = 0.38;
    st.forEach(([t, who], i) => {
      const x = 0.6 + i * (w + gap);
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 2.2, w, h: 2.6, rectRadius: 0.15, fill: { color: STEP }, objectName: `paso ${t}` });
      s.addText(String(i + 1), { isTextBox: true, x: x + 0.2, y: 2.4, w: 1, h: 0.7, fontSize: 36, bold: true, color: ONDARK, margin: 0 });
      s.addText(t, { isTextBox: true, x: x + 0.2, y: 3.2, w: w - 0.3, h: 0.45, fontSize: 18, bold: true, color: "F6F8FB", margin: 0 });
      s.addText(who, { isTextBox: true, x: x + 0.2, y: 3.7, w: w - 0.35, h: 1.05, fontSize: 13, color: BODYDARK, margin: 0, valign: "top" });
      if (i < 5) s.addShape(pres.shapes.RIGHT_ARROW, { x: x + w + 0.06, y: 3.35, w: gap - 0.12, h: 0.3, fill: { color: ONDARK } });
    });
    text(s, "Todo vive en <b>Compras y Equipos → Control de Consumibles</b>. Cada rol entra directo a su bandeja de trabajo.", { x: 0.6, y: 5.3, w: 12, h: 0.8, fontSize: 18, color: BODYDARK });
    s.addNotes("Este es el mapa de toda la capacitación. Si un pedido pide más del saldo del contrato, entre el paso 3 y el 4 el Supply and Demand Planning Lead aprueba el excedente.");
  },
  cambio() {
    const s = add("cambio", "TINTE"); eyebrow(s, "Qué cambió");
    s.addText("Order Management egresa y factura; logística despacha", { placeholder: "title" });
    const card = (x, tag, h3, p, now) => {
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y: 2.1, w: 5.85, h: 3.9, rectRadius: 0.2, fill: { color: "FFFFFF" }, line: now ? { color: BLUE, width: 2.5 } : { color: "FFFFFF", width: 0 }, shadow: { type: "outer", color: "14213D", opacity: 0.08, blur: 10, offset: 3, angle: 90 } });
      s.addText(tag, { isTextBox: true, shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: 0.18, x: x + 0.45, y: 2.5, w: 1.1, h: 0.38, fill: { color: now ? BLUE : TINT }, color: now ? "FFFFFF" : BODY, fontSize: 13, bold: true, align: "center", valign: "middle", margin: 0 });
      s.addText(h3, { isTextBox: true, x: x + 0.45, y: 3.1, w: 5, h: 0.95, fontSize: 22, bold: true, color: INK, margin: 0, valign: "top" });
      text(s, p, { x: x + 0.45, y: 4.1, w: 5, h: 1.7, fontSize: 16, color: INK });
    };
    card(0.6, "Antes", "Logística registraba el egreso", "Backoffice facturaba después, en la bandeja <b>Por facturar</b>, sin mirar el stock al momento de la salida.");
    card(6.85, "Ahora", "Backoffice registra egreso y factura juntos", "Antes de cada egreso sube el inventario del ERP del día. Logística solo confirma el despacho o lo devuelve con un motivo.", true);
    s.addNotes("El cambio principal: quien factura ve el stock real antes de comprometer la salida. Logística ya no registra egresos. \"Por facturar\" solo aparece para egresos antiguos que quedaron sin factura.");
  },
  roles() {
    const s = add("roles", "CONTENIDO"); eyebrow(s, "Quién hace qué");
    s.addText("Cada rol ve solo su trabajo", { placeholder: "title" });
    table(s, ["Rol", "Su bandeja", "Qué hace"], [
      ["Customer Lead", "Borradores · Expedientes", "Crea expedientes, hace el pedido mensual, pide canjes. No ve precios."],
      ["Supply and Demand Planning Lead", "Excedentes y canjes", "Fija precios, aprueba excedentes y canjes, cancela."],
      ["Order Management Specialist", "Por egresar", "Sube el inventario del ERP, registra el egreso y luego la factura."],
      ["Warehousing Distribution Lead", "Por despachar", "Confirma el despacho o lo devuelve; resuelve diferencias."],
      ["Cliente", "Enlace del acta", "Confirma lo recibido o reporta una diferencia."],
      ["Consulta", "Expedientes", "Commercial Head, Warehouse Distribution Coordinator, Finance Business Operations Head y CEO."]], [3.6, 2.6, 5.9]);
    s.addNotes("Los roles de consulta ven expedientes, saldos y trazabilidad; Finance Business Operations Head y CEO ven también los valores.");
  },
  cliente() {
    const s = add("cliente", "CONTENIDO"); pill(s, "Cliente y Warehousing Distribution Lead");
    s.addText("El cliente confirma; Warehousing resuelve diferencias", { placeholder: "title" });
    const st = ["El cliente abre el enlace, sin usuario, y confirma lo recibido.", "Si falta algo, reporta la diferencia.", "El Warehousing Distribution Lead decide: <b>reponer</b> en el próximo pedido o <b>cerrar</b> con motivo."];
    let y = 1.95;
    st.forEach((t, i) => {
      s.addText(String(i + 1), { isTextBox: true, shape: pres.shapes.OVAL, x: 0.6, y, w: 0.42, h: 0.42, fill: { color: BLUE }, color: "FFFFFF", bold: true, fontSize: 14, align: "center", valign: "middle", margin: 0 });
      text(s, t, { x: 1.2, y: y + 0.03, w: 3.3, h: 1.15, fontSize: 16, color: INK }); y += 1.3;
    });
    const p = img("k38"); const ph = 4.9, pw = (ph * p.w) / p.h;
    s.addImage({ path: p.path, x: 4.8, y: 1.9, w: pw, h: ph, altText: "Recepción del cliente en el celular", shadow: { type: "outer", color: "14213D", opacity: 0.18, blur: 12, offset: 4, angle: 90 }, line: { color: "D5DCE8", width: 0.75 } });
    const x2 = 4.8 + pw + 0.35; shot(s, "k49", x2, 1.9, 12.73 - x2, 4.9, "Diferencia en el sistema");
    s.addNotes("Lo repuesto aparece solo como pendiente en el siguiente pedido del Customer Lead.");
  },
  reglas() {
    const s = add("reglas", "OSCURO"); eyebrow(s, "Reglas que el sistema hace cumplir", ONDARK);
    s.addText("Seis reglas para recordar", { placeholder: "title" });
    const R = [["Inventario antes del egreso", "Sin una carga posterior al pedido y al último egreso, no hay egreso."], ["Máximos solo del business case", "Nadie los carga ni los edita a mano; solo un canje aprobado los cambia."], ["Ninguna factura se pierde", "Todo egreso sin factura queda en Por facturar hasta registrarla."], ["Solo Warehousing despacha", "Y solo Warehousing puede devolver, siempre con motivo."], ["Excedente solo con aprobación", "Sobre el máximo solo se pide con motivo; Supply and Demand Planning decide."], ["El cliente confirma", "La entrega se cierra con su confirmación o una diferencia resuelta."]];
    R.forEach(([h, p], i) => {
      const x = 0.6 + (i % 2) * 6.2, y = 2.0 + Math.floor(i / 2) * 1.6;
      s.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w: 5.9, h: 1.4, rectRadius: 0.12, fill: { color: STEP } });
      s.addText(h, { isTextBox: true, x: x + 0.3, y: y + 0.2, w: 5.3, h: 0.45, fontSize: 20, bold: true, color: "F6F8FB", margin: 0 });
      s.addText(p, { isTextBox: true, x: x + 0.3, y: y + 0.68, w: 5.3, h: 0.6, fontSize: 15, color: BODYDARK, margin: 0, valign: "top" });
    });
    s.addNotes("Estas reglas no dependen de la memoria de nadie: el sistema no deja avanzar si no se cumplen.");
  },
  rapido() {
    const s = add("rapido", "TINTE"); eyebrow(s, "Resumen rápido");
    s.addText("Si necesitas… haz esto", { placeholder: "title" });
    table(s, ["Necesitas", "Quién", "Dónde"], [["Expediente de una compra activa", "Customer Lead", "Compra → Control de Insumos → Crear expediente"], ["Expediente de un contrato previo", "Customer Lead", "Nuevo expediente → Registrar"], ["Pedir el mes", "Customer Lead", "Pedidos y despachos → Nuevo pedido"], ["Pedir sobre el máximo", "Customer Lead", "Nuevo pedido → Solicitar excedente"], ["Aprobar más del saldo", "Supply and Demand Planning Lead", "Excedentes y canjes"], ["Registrar el egreso", "Order Management Specialist", "Por egresar → Registrar egreso"], ["Registrar la factura", "Order Management Specialist", "Por facturar → Registrar factura"], ["Enviar o devolver", "Warehousing Distribution Lead", "Por despachar → Confirmar despacho"], ["Diferencia del cliente", "Warehousing Distribution Lead", "Egreso → Reponer o cerrar"]], [3.6, 3.4, 5.1]);
    s.addNotes("Diapositiva de referencia para dejar proyectada en la ronda de preguntas.");
  },
};
function table(s, head, rows, colW) {
  const cell = (t, o = {}) => ({ text: t, options: { fontSize: 15, color: INK, valign: "middle", margin: [0.06, 0.12, 0.06, 0.12], border: { type: "solid", color: "D5DCE8", pt: 0.75 }, fill: { color: "FFFFFF" }, ...o } });
  s.addTable([head.map((h) => cell(h, { bold: true, color: "FFFFFF", fill: { color: BLUE } })), ...rows.map((r) => r.map((t, i) => cell(t, i === 0 ? { bold: true } : {})))], { x: 0.6, y: 1.95, w: 12.1, colW, rowH: rows.length > 8 ? 0.47 : rows.length > 7 ? 0.52 : 0.62 });
}

for (const d of D) {
  if (d.k === "step") stepSlide(d.a);
  else if (d.k === "hero") heroSlide(d.a);
  else custom[d.a[0]]();
}
(async () => {
  const out = "C:/Users/Departamento de TI/Desktop/PROYECTOS/FamSPI/docs/capacitacion-consumibles/Capacitacion_Control_de_Consumibles_v3.pptx";
  await pres.writeFile({ fileName: out });
  await applyTheme(out, THEME);
  console.log("ok", out);
})();
