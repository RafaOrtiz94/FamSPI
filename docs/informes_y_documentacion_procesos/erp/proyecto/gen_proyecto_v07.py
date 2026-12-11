"""Documento del proyecto FAM ERP v0.7 · propuesta de desarrollo desde cero.
Uso: python gen_proyecto_v07.py   → ../FAM-ERP_Proyecto_v0.7.docx
Las pantallas son el diseño funcional propuesto (maquetas de referencia). Se usan copias en proyecto/img_v07 sin la franja superior
de ambiente; las imágenes originales de validacion/evidencias no se modifican."""
from pathlib import Path
from PIL import Image
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

HERE = Path(__file__).resolve().parent
EVD = HERE.parent / "validacion" / "evidencias"
IMGDIR = HERE / "img_v07"; IMGDIR.mkdir(exist_ok=True)
OUT = HERE.parent / "FAM-ERP_Proyecto_v0.7.docx"
BLUE = RGBColor(0x1E, 0x40, 0xAF)
BANNER, PAGE_BG = (253, 243, 227), (245, 247, 251)

doc = Document()
st = doc.styles["Normal"]; st.font.name = "Arial"; st.font.size = Pt(10.5)
for lvl, size in ((1, 17), (2, 13), (3, 11)):
    h = doc.styles[f"Heading {lvl}"]; h.font.name = "Arial"; h.font.size = Pt(size); h.font.color.rgb = BLUE
    rf = h.element.get_or_add_rPr().get_or_add_rFonts()
    for k in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"): rf.set(qn(k), "Arial")
    for k in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"): rf.attrib.pop(qn(k), None)
sec = doc.sections[0]; sec.page_width, sec.page_height = Cm(21), Cm(29.7)
for s in ("left_margin", "right_margin"): setattr(sec, s, Cm(2))
hp = sec.header.paragraphs[0]; hp.text = "FAM ERP · Proyecto de desarrollo · Uso interno"; hp.runs[0].font.size = Pt(8)


def bg(cell, hex_):
    tcPr = cell._tc.get_or_add_tcPr(); shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_); tcPr.append(shd)


def P(text, bold_prefix=None, italic=False):
    p = doc.add_paragraph()
    if bold_prefix: r = p.add_run(bold_prefix); r.bold = True
    r = p.add_run(text); r.italic = italic
    return p


def B(items):
    for it in items:
        p = doc.add_paragraph(style="List Bullet")
        if isinstance(it, tuple): r = p.add_run(it[0]); r.bold = True; p.add_run(it[1])
        else: p.add_run(it)


def T(header, rows, widths):
    t = doc.add_table(rows=1 + len(rows), cols=len(header)); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER; t.autofit = False
    for j, w in enumerate(widths): t.columns[j].width = Cm(w)
    for i, row in enumerate([header] + rows):
        for j, v in enumerate(row):
            c = t.cell(i, j); c.width = Cm(widths[j]); c.text = ""
            r = c.paragraphs[0].add_run(str(v)); r.font.size = Pt(9)
            if i == 0: bg(c, "1E40AF"); r.bold = True; r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            elif i % 2 == 0: bg(c, "EEF2FB")
    doc.add_paragraph()


def clean(src: Path) -> Path:
    """Copia de la pantalla sin la franja superior de ambiente (solo para este documento)."""
    dst = IMGDIR / src.name
    im = Image.open(src).convert("RGB"); w, h = im.size
    if im.getpixel((w - 300, 2)) == BANNER:
        bottom = next((y for y in range(2, min(80, h)) if im.getpixel((w - 300, y)) == PAGE_BG), 34)
        left = next((x for x in range(0, w) if im.getpixel((x, 5)) == BANNER), 0)
        im.paste(PAGE_BG, (left, 0, w, bottom))
    im.save(dst)
    return dst


def IMG(name, caption, width=15.5):
    path = IMGDIR / name if name.startswith("diseno_") else clean(next(p for p in EVD.rglob(name)))
    doc.add_picture(str(path), width=Cm(width))
    p = doc.add_paragraph(); r = p.add_run(caption); r.italic = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor(0x47, 0x55, 0x69)


def PAGE():
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)


# ---------------------------------------------------------------- portada
for _ in range(6): doc.add_paragraph()
p = doc.add_paragraph(); r = p.add_run("FAM ERP"); r.bold = True; r.font.size = Pt(34); r.font.color.rgb = BLUE
p = doc.add_paragraph(); r = p.add_run("Proyecto de desarrollo del sistema de gestión empresarial de Famproject"); r.font.size = Pt(16)
p = doc.add_paragraph(); r = p.add_run("Aplicación propia, separada del SPI, en modo SaaS de una sola empresa"); r.font.size = Pt(11)
doc.add_paragraph()
T(["Dato", "Valor"], [
    ["Versión", "0.7 · 22 de noviembre de 2026"],
    ["Estado", "Propuesta para aprobación (decisiones D1 a D10). El desarrollo empieza desde cero después de la firma"],
    ["Novedades de esta versión", "Crédito y cobranza; venta por equivalencias (determinaciones); controles ARCSA de producto y lote; reserva de existencias y aprobación de pedidos; aprobación de todos los comprobantes al SRI, comprobante de retención y guía de remisión; compras obtenidas del SRI"],
    ["Pantallas", "Diseño funcional propuesto (maquetas de referencia con datos de ejemplo)"],
    ["Clasificación", "Uso interno"],
], [4.5, 12])
PAGE()

# ---------------------------------------------------------------- 1
doc.add_heading("1. Resumen", 1)
P("FAM ERP será el sistema de gestión propio de Famproject: contabilidad, cuentas por cobrar y por pagar, tesorería, activos fijos, facturación electrónica, inventario por lote, compras, ventas, crédito y cobranza. "
  "Reemplazará a Oracle como libro oficial al final del proyecto y trabajará junto al SPI y a FAM LabControl, sin duplicar lo que ellos hacen.")
B([("Por qué: ", "unir en un solo sistema la contabilidad, el inventario regulado por ARCSA y la facturación electrónica, con controles que no dependan de la disciplina de cada usuario."),
   ("Cómo se entra: ", "una pantalla de inicio con todos los módulos como iconos grandes; cada persona ve los que su rol permite."),
   ("Qué lo hará confiable: ", "las reglas críticas (partida doble, inmutabilidad, períodos cerrados, segregación de funciones, lotes no liberados, crédito, aprobación de comprobantes) vivirán en la base de datos, no solo en las pantallas."),
   ("Cómo se valida: ", "cada fase se valida con GAMP 5 y WHO TRS 1019/1033 (requisitos, riesgos, diseño, IQ, OQ, PQ) antes de usarse con datos reales."),
   ("Qué depende de otras áreas: ", "el plan de cuentas y las políticas contables (FBOH), el certificado de firma electrónica y el catálogo de retenciones (asesor tributario), el responsable técnico (Calidad).")])
doc.add_heading("Alcance por áreas", 2)
T(["Área", "Módulos"], [
    ["Finanzas y contabilidad", "Contabilidad general, cuentas por cobrar y por pagar, crédito y cobranza, tesorería y bancos, activos fijos, cierre y estados financieros, facturación electrónica y SRI"],
    ["Inventario y operaciones", "Productos y maestros, inventario por lote (GxP), despacho y logística, devoluciones y retiro de mercado"],
    ["Compras y ventas", "Comprobantes recibidos del SRI, órdenes de compra, pedidos de venta con reserva y equivalencias"],
    ["Control y administración", "Automatizaciones y avisos, auditoría, usuarios y seguridad, integraciones (Oracle, SPI y LabControl)"],
], [4.5, 12])
PAGE()

# ---------------------------------------------------------------- 2
doc.add_heading("2. Arquitectura propuesta", 1)
P("FAM ERP tendrá su propio repositorio, su propia base de datos y su propio despliegue. Un fallo o un despliegue de un sistema no afectará al otro. Se integrará con el SPI y LabControl solo por API.")
T(["Capa", "Tecnología", "Notas"], [
    ["Web", "React + Vite + Tailwind", "Pensada para escritorio y adaptable a tablet; en español"],
    ["API", "Express + TypeScript (Node)", "Servicio propio en Cloud Run"],
    ["Base de datos", "PostgreSQL (Neon)", "Base propia; controles contables y regulatorios en disparadores"],
    ["Secretos", "Google Secret Manager", "Nunca en el repositorio"],
    ["Integración", "API entre servicios con clave por sistema", "Ningún sistema lee la base del otro; cada consulta queda registrada"],
    ["Automatizaciones", "Cloud Scheduler", "Procesos con usuario técnico; lo contable nace en borrador"],
], [3.2, 5.3, 8])
doc.add_heading("Quién es dueño de cada dato", 2)
T(["Responsabilidad", "Dueño", "Los demás sistemas"], [
    ["Contrato y expediente del cliente, saldo contractual, acta de entrega y recepción con QR", "SPI", "El ERP le envía cada despacho con lotes y cantidades"],
    ["Pedido del laboratorio con su consumo real", "LabControl", "Consulta el crédito al ERP antes de aprobar"],
    ["Existencias, lotes, reservas, registro sanitario, crédito del cliente", "FAM ERP", "El SPI y LabControl consultan por API"],
    ["Despacho físico, factura electrónica, retenciones, guías y contabilidad", "FAM ERP", "El SPI muestra el número de factura en el expediente"],
], [7, 2.5, 7])
PAGE()

# ---------------------------------------------------------------- 3
doc.add_heading("3. Fases", 1)
P("El orden es obligatorio: primero la contabilidad. Las duraciones cuentan desde la firma y dependen del ritmo elegido en la decisión D10.")
T(["Fase", "Contenido", "Duración (base / acelerado)"], [
    ["0 · Diseño contable", "Plan de cuentas, políticas, reglas de asiento, acceso de solo lectura a Oracle", "4 sem. / 2 sem."],
    ["1 · Contabilidad general", "Asientos con revisión, períodos, libros, saldos iniciales, interfaz con Oracle", "2 meses / 1 mes"],
    ["2 · Auxiliares, tesorería y activos", "Cuentas por cobrar y por pagar, crédito y cobranza, bancos, activos fijos, cierre y estados financieros", "2 meses / 1 mes"],
    ["Puerta contable", "Cierres en paralelo con Oracle sin diferencias", "2 meses"],
    ["3 · Facturación electrónica", "Factura, nota de crédito, retención y guía de remisión con aprobación; firma y envío al SRI; ATS", "1,5 meses / en paralelo"],
    ["4 · Inventario por lote (GxP)", "Lotes, cuarentena, FEFO, registro sanitario, devoluciones, trazabilidad para el retiro de mercado, toma física", "2,5 meses / en paralelo"],
    ["5 · Compras, ventas y despacho", "Compras desde el SRI, órdenes de compra, pedidos con reserva y equivalencias, integración con el SPI y LabControl", "2 meses / meses 5,5 a 6"],
    ["6 · Corte de Oracle", "FAM ERP pasa a ser el libro oficial", "1 mes"],
], [4, 8.5, 4])
P("Cada fase cerrará con pruebas automáticas, un recorrido en pantalla con capturas, el registro de la fase en el expediente de validación y un acta firmada por el dueño del proceso.")
PAGE()

# ---------------------------------------------------------------- 4 pantallas
doc.add_heading("4. Diseño funcional en pantallas", 1)
P("Las pantallas de esta sección son el diseño propuesto, con datos de ejemplo. Muestran qué verá cada rol y cómo funcionará cada regla.", italic=True)

doc.add_heading("4.1 Todos los módulos en una sola pantalla", 2)
IMG("diseno_modulos_pagina_completa.png", "Pantalla de inicio: los módulos agrupados en cuatro áreas, con buscador por función; cada rol ve los que puede usar.", width=12.5)
PAGE()

doc.add_heading("4.2 Contabilidad general", 2)
B(["El asistente registra; el jefe contable contabiliza (nunca lo propio).", "Lo contabilizado no se edita ni se borra: se corrige con reversa y motivo.",
   "Numeración consecutiva sin huecos; períodos cerrados que nadie puede tocar.", "Libro diario, mayor y balance de comprobación que siempre cuadran."])
IMG("OQ-ERP-GL-001_02_nuevo_asiento_descuadrado.png", "Registrar un asiento: la diferencia entre debe y haber se ve antes de guardar.", width=13)
IMG("OQ-ERP-GL-002_02_contabilizado_con_numero_y_auditoria.png", "Asiento contabilizado con número e historial de auditoría.", width=13)
PAGE()
IMG("OQ-ERP-RPT-003_01_balance_de_comprobacion.png", "Balance de comprobación.", width=13)
IMG("OQ-ERP-SEC-003_01_jefe_no_contabiliza_lo_propio.png", "Segregación: quien registra no contabiliza.", width=13)
PAGE()

doc.add_heading("4.3 Auxiliares, tesorería, activos y cierre", 2)
IMG("OQ-ERP-AR-001_01_cartera_por_antiguedad.png", "Cartera por antigüedad que cuadra con la cuenta de clientes.", width=13)
IMG("OQ-ERP-TRE-002_02_conciliado_falta_registrar_comision.png", "Conciliación bancaria: el sistema muestra lo que falta registrar.", width=13)
PAGE()
IMG("OQ-ERP-FA-001_02_tabla_de_depreciacion.png", "Activos fijos: tabla de depreciación.", width=13)
IMG("OQ-ERP-CL-001_01_cierre_guiado_noviembre.png", "Cierre mensual guiado: el mes no se cierra mientras falte un control.", width=13)
PAGE()

doc.add_heading("4.4 Crédito y cobranza", 2)
P("Cada cliente tendrá su plazo de gracia y su cupo. El estado de crédito se calculará en un solo lugar y lo usarán el ERP, el SPI y LabControl:")
T(["Estado", "Cuándo", "Efecto"], [
    ["Al día", "Sin facturas vencidas", "Opera normalmente"],
    ["En plazo de gracia", "Vencido dentro de los días de gracia del cliente", "Opera; recibe recordatorio"],
    ["Bloqueado", "Mora mayor que su plazo o saldo mayor que su cupo", "Sus pedidos esperan la aprobación del jefe contable; sin ella no se despacha ni se factura"],
    ["Cartera castigada", "Marca del jefe contable con motivo", "Bloqueo total"],
], [3.5, 6, 7])
B(["Estado de cuenta automático por correo al cliente el primer día de mora y luego cada 7 días.",
   "Excepción temporal autorizada por el jefe contable (máximo 30 días), con motivo y auditada.",
   "El SPI y LabControl consultarán el crédito antes de aprobar pedidos; si el ERP no responde, se permitirá el pedido y quedará registrado (los clientes son laboratorios clínicos)."])
IMG("OQ-ERP-CRE-001_01_credito_y_cobranza_lista.png", "Crédito y cobranza: clientes bloqueados y en plazo de gracia.", width=13)
PAGE()
IMG("diseno_ficha_credito.png", "Ficha del cliente: estado de cuenta enviado, excepción vigente y consultas de LabControl.", width=13)
IMG("OQ-LC-CRE-001_01_labcontrol_pedido_bloqueado_por_credito.png", "En LabControl, el laboratorio ve por qué no puede aprobar su pedido.", width=11)
PAGE()

doc.add_heading("4.5 Pedido de venta: reserva en tiempo real, crédito y equivalencias", 2)
P("El flujo del pedido:")
T(["Paso", "Quién", "Qué hará el sistema"], [
    ["Armar el pedido", "Ventas", "Lo pedido queda separado 15 minutos mientras se arma; otro vendedor ve solo lo libre; si no se registra, vuelve a estar disponible"],
    ["Registrar", "Ventas", "Cliente al día: queda confirmado. Cliente en mora: espera la aprobación del jefe contable con su reserva por 48 horas. Cartera castigada: no se registra"],
    ["Aprobar el crédito", "Jefe contable (nunca quien registró)", "Aprueba o rechaza con motivo; al rechazar, lo separado se libera"],
    ["Despachar", "Bodega", "Salen los lotes liberados y vigentes que vencen primero, con registro sanitario; nadie puede despachar lo separado para otro pedido"],
    ["Solicitar la factura", "Ventas", "La factura queda por aprobar del jefe contable; al aprobarla, el sistema la emite"],
], [3.2, 3.8, 9.5])
IMG("OQ-ERP-RES-001_02_vendedor_2_ve_lo_separado_por_otro.png", "Un segundo vendedor ve que no alcanza: lo demás está separado para otros pedidos.", width=13)
PAGE()
IMG("OQ-ERP-RES-003_01_pedido_espera_aprobacion_de_credito.png", "Pedido de un cliente en mora: espera la aprobación del jefe contable con su reserva.", width=13)
doc.add_heading("Venta por equivalencias (determinaciones)", 3)
P("Muchos reactivos vienen en kits o cassettes de N determinaciones que no se pueden separar. Ejemplo: Roche GLUC3, cobas c pack de 800 determinaciones. El usuario escribirá solo las determinaciones que pide el cliente; el sistema calculará:")
T(["Pedido", "Saldo del cliente", "Se despachan", "La factura dice", "Nuevo saldo"], [
    ["2.000 det", "0", "3 kits (2.400 det)", "2.000 det", "400 det"],
    ["1.600 det", "400", "2 kits (1.600 det)", "1.600 det", "400 det"],
    ["300 det", "400", "ningún kit", "300 det", "100 det"],
], [3, 3, 3.5, 3.5, 3.5])
P("El sobrante quedará como saldo del cliente (inventario en poder del cliente, a su costo) y se descontará del siguiente despacho; al cerrar el contrato, el jefe contable lo bonificará con motivo. La equivalencia de un producto no podrá cambiar una vez que tenga pedidos.")
PAGE()
IMG("OQ-ERP-EQ-002_01_pedido_2000_det_vista_previa_3_kits.png", "Pedido de 2.000 determinaciones: se despachan 3 kits y quedan 400 det a favor del cliente.", width=13)
IMG("OQ-ERP-EQ-003_01_siguiente_pedido_usa_el_saldo.png", "El siguiente pedido usa el saldo: solo salen 2 kits.", width=13)
PAGE()

doc.add_heading("4.6 Inventario por lote y controles ARCSA", 2)
P("Diseñado según la Res. ARCSA-DE-2026-003-DASP y el instructivo de buenas prácticas de almacenamiento, distribución y transporte (BPADT):")
B(["Todo lote entrará en cuarentena; solo Calidad lo liberará o bloqueará, con motivo.",
   "Sin registro sanitario vigente o sin la autorización del titular para distribuir (Art. 71), no se recibirá ni se despachará el producto.",
   "Todo despacho identificará al cliente destinatario de cada lote.",
   "Las devoluciones entrarán a un área separada desde la que no se despacha; Calidad investigará y decidirá reintegrar o dar de baja, y quien recibe la devolución no la decide.",
   "La trazabilidad del lote mostrará a qué clientes se despachó y qué devolvieron, con una lista exportable para el retiro de mercado."])
IMG("OQ-ERP-ARCSA-001_01_productos_con_estado_sanitario.png", "Productos con su registro sanitario, titular y presentación en determinaciones.", width=13)
PAGE()
IMG("OQ-ERP-ARCSA-001_02_despacho_bloqueado_registro_suspendido.png", "Despacho rechazado: el registro sanitario del producto está suspendido.", width=13)
IMG("OQ-ERP-ARCSA-002_01_trazabilidad_del_lote_para_retiro.png", "Trazabilidad del lote para el retiro de mercado.", width=13)
PAGE()
IMG("OQ-ERP-ARCSA-003_01_devolucion_decision_de_calidad.png", "Devolución: Calidad registra la investigación y decide.", width=13)
IMG("OQ-ERP-INV-005_02_toma_fisica_aprobada_con_ajuste.png", "Toma física: Bodega cuenta, el jefe contable aprueba y la diferencia genera el ajuste.", width=13)
PAGE()

doc.add_heading("4.7 Compras obtenidas del SRI", 2)
P("Las facturas de proveedores no se digitarán: se obtendrán del SRI. El comprobante se identificará por su clave de acceso, que llega en el TXT de comprobantes recibidos o en el código de barras del RIDE, y el sistema consultará el servicio oficial para guardar el XML autorizado, con reintentos automáticos. "
  "Antes de registrar se verificará que el comprador sea Famproject y que el total y el IVA coincidan; con orden de compra se hará la conciliación de tres vías.")
IMG("OQ-ERP-SRI-R-001_02_txt_importado_y_consultado_en_el_sri.png", "Importación del TXT de comprobantes recibidos y consulta al SRI.", width=13)
IMG("OQ-ERP-SRI-AP-003_01_contador_genera_la_retencion.png", "Desde la factura del proveedor, el contador genera el comprobante de retención.", width=13)
PAGE()

doc.add_heading("4.8 Comprobantes al SRI con aprobación", 2)
P("Todo comprobante que Famproject emita al SRI pasará por aprobación y lo emitirá el sistema:")
T(["Paso", "Quién", "Qué pasa"], [
    ["Preparar", "Factura: ventas o contador. Retención: contador. Guía de remisión: Bodega. Nota de crédito: contador", "Queda en borrador; la retención y la guía se arman solas con los datos de origen"],
    ["Enviar a aprobación", "Quien lo preparó", "Ya no se puede editar; el jefe contable recibe un aviso"],
    ["Aprobar", "Jefe contable, nunca quien lo preparó", "El sistema asigna el secuencial y la clave de acceso, genera el XML, lo firma y lo envía al SRI, y crea el asiento en borrador"],
    ["Rechazar", "Jefe contable, con motivo", "Vuelve a borrador para corregirse"],
], [3, 5.5, 8])
T(["Comprobante", "Origen", "Asiento"], [
    ["Factura (01) y nota de crédito (04)", "Pedido despachado o registro del contador", "Cliente contra ventas e IVA"],
    ["Comprobante de retención (07)", "Factura del proveedor registrada; catálogo de códigos validado por el asesor tributario", "Proveedor contra retenciones por pagar"],
    ["Guía de remisión (06)", "Despacho, con transportista, placa, ruta y lote de cada producto", "Sin asiento"],
    ["Nota de débito (05) y liquidación de compra (03)", "Mismo flujo", "Según el caso"],
], [4.5, 7.5, 4.5])
IMG("OQ-ERP-SRI-AP-002_01_bodega_genera_la_guia_desde_el_despacho.png", "Bodega genera la guía de remisión desde el despacho.", width=13)
PAGE()
IMG("OQ-ERP-SRI-AP-001_01_ventas_solicita_la_factura.png", "Ventas solicita la factura del pedido; queda por aprobar del jefe contable.", width=13)

doc.add_heading("4.9 Automatizaciones", 2)
P("Los procesos correrán solos con un usuario técnico que no puede iniciar sesión; lo contable que creen nacerá en borrador y lo contabilizará una persona.")
T(["Automatización", "Cuándo", "Qué hace"], [
    ["Verificación de integridad", "Diario", "Cuadre del libro, auxiliares completos, kardex igual al mayor y controles activos"],
    ["Cobranza a clientes", "Diario", "Estado de cuenta al cliente y aviso de clientes bloqueados"],
    ["Comprobantes recibidos del SRI", "Cada 15 minutos", "Consulta y reintenta las claves pendientes"],
    ["Estado de nuestros comprobantes", "Diario", "Consulta la autorización en el SRI"],
    ["Vencimiento de lotes", "Diario", "Marca vencidos y avisa de los que vencen en 60 días"],
    ["Cruce y conciliación automáticos", "Diario", "Aplica cobros y pagos; concilia el banco"],
    ["Depreciación, cierre y ejercicio", "Mensual y anual", "Borrador de depreciación, recordatorio de cierre, períodos del año siguiente"],
], [4.5, 3, 9])
PAGE()

# ---------------------------------------------------------------- 5 cumplimiento
doc.add_heading("5. Cumplimiento regulatorio", 1)
T(["Entidad", "Requisito", "Cómo lo cumplirá FAM ERP"], [
    ["ARCSA", "Registro sanitario vigente y autorización del titular (Res. ARCSA-DE-2026-003-DASP)", "Bloqueo de recepción y despacho sin ellos"],
    ["ARCSA", "Trazabilidad por lote y destinatario; retiro de mercado (BPADT)", "Destinatario obligatorio; trazabilidad del lote exportable"],
    ["ARCSA", "Devoluciones en área separada con investigación (BPADT)", "Área de devoluciones y decisión de Calidad"],
    ["ARCSA", "Responsable técnico; tecnovigilancia; conservación de registros", "Rol de responsable técnico, registro por lote y política de retención (por definir con Calidad)"],
    ["SRI", "Comprobantes electrónicos, retenciones, guías de remisión, ATS", "Flujo de aprobación y emisión por el sistema; firma con el certificado de la empresa"],
    ["LOPDP", "Mínimo privilegio, autenticación fuerte, registro de accesos", "Roles con segregación, doble factor, auditoría inalterable, revisión periódica de accesos"],
    ["Supercias / NIIF", "Plan de cuentas y estados financieros", "Plan de cuentas firmado por el FBOH; estados financieros con la ecuación verificada"],
], [2.5, 6.5, 7.5])

# ---------------------------------------------------------------- 6 controles
doc.add_heading("6. Controles que garantizará la base de datos", 1)
T(["Control", "Qué impedirá"], [
    ["Partida doble e inmutabilidad", "Asientos descuadrados; editar o borrar lo contabilizado"],
    ["Períodos y numeración", "Contabilizar en un período cerrado; huecos o duplicados"],
    ["Segregación de funciones", "Que quien registra contabilice o apruebe; que TI registre"],
    ["Comprobantes al SRI", "Emitir sin aprobación de otra persona; modificar un comprobante emitido"],
    ["Crédito", "Confirmar pedidos o facturar a clientes bloqueados sin aprobación; facturar cartera castigada"],
    ["Inventario GxP y ARCSA", "Despachar lotes no liberados o vencidos, sin registro sanitario o sin destinatario; sacar devoluciones sin decisión de Calidad"],
    ["Reservas", "Vender dos veces la misma existencia"],
    ["Equivalencias", "Usar dos veces el saldo del cliente o cambiar la equivalencia de un producto con pedidos"],
    ["Auditoría", "Editar o borrar el registro de cambios"],
], [5, 11.5])

# ---------------------------------------------------------------- 7 validación
doc.add_heading("7. Validación", 1)
P("El expediente de validación (VAL-ERP) seguirá GAMP 5, WHO TRS 1019 Anexo 3 Apéndice 5 y WHO TRS 1033 Anexo 4, y se construirá fase por fase:")
T(["Etapa", "Contenido"], [
    ["Requisitos (URS)", "Cada requisito con su criterio de aceptación, criticidad y relación con la integridad de datos"],
    ["Análisis de riesgos", "FMEA con severidad, probabilidad y detectabilidad, y el control que mitiga cada riesgo"],
    ["DQ", "Revisión del diseño por TI y por el dueño del proceso (FBOH, Calidad)"],
    ["IQ", "Instalación en staging: disparadores activos, permisos, respaldo y restauración"],
    ["OQ", "Pruebas automáticas (también en orden aleatorio), recorrido en pantalla con capturas y verificación en la base"],
    ["PQ", "Operación real: cierre igual a Oracle firmado por el FBOH; toma física igual al sistema"],
], [4, 12.5])

# ---------------------------------------------------------------- 8 pendientes
doc.add_heading("8. Decisiones pendientes y responsables", 1)
T(["Decisión", "Responsable"], [
    ["Firma de la propuesta (D1 a D10) y ritmo del proyecto", "General Manager, FBOH"],
    ["Plan de cuentas, políticas contables, inventario en poder de clientes y castigo de cartera", "Finance Business Operations Head"],
    ["¿Todo pedido pasa por aprobación o solo los de clientes en mora?", "General Manager, Jefe Comercial, FBOH"],
    ["¿Quién prepara la factura: ventas o facturación (contador)?", "FBOH"],
    ["Catálogo de retenciones y certificado de firma electrónica", "Asesor tributario, TI"],
    ["Responsable técnico, responsable del retiro de mercado y tecnovigilancia", "Calidad"],
    ["Días de gracia y cupos de crédito por cliente", "FBOH y Jefe Comercial"],
    ["Integración con el SPI y LabControl", "TI"],
], [11, 5.5])
P("Hasta el corte de Oracle (Fase 6), Oracle seguirá siendo el libro oficial.", bold_prefix="Regla: ")

doc.save(OUT)
print(OUT)
