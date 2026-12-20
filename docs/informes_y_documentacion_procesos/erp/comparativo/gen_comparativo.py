"""Comparativo FAM ERP frente a ERP comerciales para distribuidoras de reactivos (kits, determinaciones, comodato, alquiler).
Uso: python gen_comparativo.py → ../FAM-ERP_Comparativo_ERP_comerciales_v1.0.docx"""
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
OUT = HERE.parent / "FAM-ERP_Comparativo_ERP_comerciales_v1.0.docx"
BLUE = RGBColor(0x1E, 0x40, 0xAF)
doc = Document()
st = doc.styles["Normal"]; st.font.name = "Arial"; st.font.size = Pt(10.5)
for lvl, size in ((1, 16), (2, 12.5), (3, 11)):
    h = doc.styles[f"Heading {lvl}"]; h.font.name = "Arial"; h.font.size = Pt(size); h.font.color.rgb = BLUE
    rf = h.element.get_or_add_rPr().get_or_add_rFonts()
    for k in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"): rf.set(qn(k), "Arial")
    for k in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"): rf.attrib.pop(qn(k), None)
sec = doc.sections[0]; sec.page_width, sec.page_height = Cm(21), Cm(29.7)
for s in ("left_margin", "right_margin"): setattr(sec, s, Cm(2))
hp = sec.header.paragraphs[0]; hp.text = "FAM ERP · Comparativo con ERP comerciales · Uso interno"; hp.runs[0].font.size = Pt(8)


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


def T(header, rows, widths, size=8.5):
    t = doc.add_table(rows=1 + len(rows), cols=len(header)); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER; t.autofit = False
    for j, w in enumerate(widths): t.columns[j].width = Cm(w)
    for i, row in enumerate([header] + rows):
        for j, v in enumerate(row):
            c = t.cell(i, j); c.width = Cm(widths[j]); c.text = ""
            r = c.paragraphs[0].add_run(str(v)); r.font.size = Pt(size)
            if i == 0: bg(c, "1E40AF"); r.bold = True; r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            elif i % 2 == 0: bg(c, "EEF2FB")
    doc.add_paragraph()


def IMG(name, caption, width=15):
    src = next(EVD.rglob(name)); im = Image.open(src).convert("RGB"); w, h = im.size
    if im.getpixel((w - 300, 2)) == (253, 243, 227):   # sin la franja superior de ambiente
        bottom = next((y for y in range(2, 80) if im.getpixel((w - 300, y)) == (245, 247, 251)), 34)
        left = next((x for x in range(w) if im.getpixel((x, 5)) == (253, 243, 227)), 0)
        im.paste((245, 247, 251), (left, 0, w, bottom))
    dst = HERE / f"_{name}"; im.save(dst)
    doc.add_picture(str(dst), width=Cm(width))
    p = doc.add_paragraph(); r = p.add_run(caption); r.italic = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor(0x47, 0x55, 0x69)


def PAGE():
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)


# ---------------------------------------------------------------- portada
for _ in range(5): doc.add_paragraph()
p = doc.add_paragraph(); r = p.add_run("FAM ERP"); r.bold = True; r.font.size = Pt(30); r.font.color.rgb = BLUE
p = doc.add_paragraph(); r = p.add_run("Comparativo con ERP comerciales para distribuidoras de reactivos de diagnóstico"); r.font.size = Pt(15)
p = doc.add_paragraph(); r = p.add_run("Venta por kits y por determinaciones, comodato, alquiler y otras modalidades"); r.font.size = Pt(11)
doc.add_paragraph()
T(["Dato", "Valor"], [["Versión", "1.0 · 22 de noviembre de 2026"], ["Alcance", "Diseño de FAM ERP (prototipo de referencia) frente a Microsoft Dynamics 365, Oracle NetSuite y Odoo, y frente a la práctica del sector"],
    ["Método", "Revisión de documentación pública de los fabricantes, de sus socios y de fuentes del sector (lista al final). Las afirmaciones de socios o competidores se señalan como tales"],
    ["Clasificación", "Uso interno"]], [4, 12.5], size=9.5)
PAGE()

# ---------------------------------------------------------------- 1
doc.add_heading("1. Conclusión", 1)
B([("Los ERP comerciales venden por kit o por prueba con unidades de medida alternativas: ", "1.200 pruebas de un kit de 500 se facturan y se descuentan del inventario como 2,4 kits. En la documentación revisada no aparece el caso real del sector: despachar kits completos, facturar las determinaciones pedidas y llevar el sobrante como saldo del cliente. FAM ERP lo resuelve por diseño."),
   ("El comodato y el alquiler no vienen en el estándar: ", "Dynamics 365 los resuelve con un complemento (DynaRent); Odoo con sus aplicaciones Rental y Subscriptions, con límites que la comunidad suple con complementos; NetSuite con SuiteBilling (suscripciones y facturación por uso). FAM ERP todavía no los tiene: es la principal brecha."),
   ("Lo regulatorio local no viene en ninguno: ", "registro sanitario ARCSA, comprobantes electrónicos del SRI con aprobación, y crédito compartido con el SPI y LabControl exigen localización o desarrollo en cualquier ERP comercial; en FAM ERP son parte del diseño."),
   ("Mejora aplicada a raíz de este comparativo: ", "cada línea del pedido elige si se factura por determinaciones o por kits completos; antes, un reactivo con determinaciones solo se podía vender por determinaciones.")])

# ---------------------------------------------------------------- 2
doc.add_heading("2. Cómo vende el sector", 1)
T(["Modalidad", "Cómo funciona", "Qué exige al ERP"], [
    ["Venta directa por kit", "El cliente compra kits completos al precio del kit", "Precio por unidad física; lote y vencimiento"],
    ["Venta por determinaciones", "Contratos (en especial públicos) fijan un precio por determinación; el kit no se divide", "Facturar determinaciones, despachar kits completos y controlar el sobrante"],
    ["Comodato", "El equipo se cede en uso, ligado al suministro de reactivos; al renovar se piden estadísticas de determinaciones", "Equipo serializado en poder del cliente, vínculo con el contrato de reactivos, renovación"],
    ["Alquiler", "Cuota periódica por el equipo", "Facturación recurrente automática"],
    ["Reagent rental", "El costo del equipo y el servicio se cargan en el precio de cada reactivo", "Precio de reactivo por contrato y rentabilidad del equipo cedido"],
    ["Costo por resultado reportable (CPR)", "Se cobra un precio fijo por resultado de paciente obtenido con el equipo", "Facturación por uso con datos del laboratorio"],
    ["Compromiso mínimo", "El cliente se compromete a un volumen mínimo mensual de pruebas", "Medir el consumo contra el mínimo y facturar o alertar la diferencia"],
], [3.3, 7, 6.2])
P("Las fuentes del sector coinciden en que el equipo \"gratuito\" se paga con un sobreprecio en cada reactivo, y en comparar el costo por resultado durante todo el contrato, incluidos controles, calibradores, consumibles y repeticiones.", italic=True)

# ---------------------------------------------------------------- 3
doc.add_heading("3. Comparativo por capacidad", 1)
P("✔ estándar · ◐ con complemento, configuración o desarrollo · ✖ no disponible · ? no verificado en esta revisión")
T(["Capacidad", "Dynamics 365", "NetSuite", "Odoo", "FAM ERP"], [
    ["Vender por kit o por prueba (unidades de medida alternativas)", "✔ unidades por artículo con factor de conversión (Business Central)", "?", "?", "✔ por línea: kits completos o determinaciones"],
    ["Despachar kits completos, facturar determinaciones y llevar el sobrante como saldo del cliente", "✖ no hallado (la conversión fracciona el kit)", "✖ no hallado", "✖ no hallado", "✔ saldo inalterable, descuento automático y bonificación al cierre del contrato"],
    ["Inventario en poder del cliente con su costo", "?", "?", "?", "✔ el sobrante se registra a su costo y pasa a costo de ventas al usarse"],
    ["Comodato / alquiler de equipos con contrato", "◐ DynaRent (complemento); el estándar no factura alquileres según el fabricante del complemento", "◐ SuiteBilling (suscripciones)", "◐ Rental + Subscriptions; complementos para contratos de equipos", "✖ brecha (propuesta en §5)"],
    ["Facturación recurrente (cuota mensual)", "◐ DynaRent", "✔ SuiteBilling", "✔ Subscriptions (con límites en productos almacenables según la comunidad)", "✖ brecha"],
    ["Facturación por uso / costo por resultado", "◐ perfiles de facturación de DynaRent", "✔ registros de uso y precios por volumen", "◐ complemento de facturación medida", "✖ brecha; LabControl ya mide el consumo real"],
    ["Compromiso mínimo de consumo", "?", "◐ precios por tramos", "?", "✖ brecha"],
    ["Lote, vencimiento, FEFO y cuarentena", "✔ trazabilidad estándar", "✔", "✔", "✔ con liberación por Calidad en la base"],
    ["Registro sanitario ARCSA y autorización del titular", "◐ desarrollo local", "◐ desarrollo local", "◐ desarrollo local", "✔ bloquea recepción y despacho"],
    ["Comprobantes electrónicos SRI con aprobación", "◐ localización de un socio", "◐ localización", "◐ localización Ecuador", "✔ aprobación obligatoria y emisión por el sistema"],
    ["Crédito compartido con SPI y LabControl", "◐ integración a medida", "◐", "◐", "✔ una sola regla consultada por API"],
], [3.8, 3.2, 2.8, 3, 3.7], size=8)
P("Notas: las capacidades de DynaRent y de los complementos de Odoo provienen de material del fabricante o de socios; la limitación de Odoo con productos almacenables viene de un foro con respuestas posteriores que la matizan. SAP no se incluyó en la tabla porque esta revisión no encontró documentación pública específica del caso (comodato, determinaciones); se puede agregar con una consulta dirigida.", italic=True)
PAGE()

# ---------------------------------------------------------------- 4
doc.add_heading("4. Dónde FAM ERP ya es mejor", 1)
B([("Determinaciones con kits completos: ", "el usuario escribe las determinaciones; el sistema calcula los kits, factura lo pedido, deja el sobrante a favor del cliente y lo descuenta del siguiente despacho. Un ERP comercial con unidades de medida fracciona el kit en el inventario, lo que no refleja la realidad física ni la trazabilidad del lote."),
   ("Mismo reactivo, dos modalidades: ", "por kits completos para un cliente y por determinaciones para otro, en el mismo pedido si hace falta (mejora de este comparativo)."),
   ("Trazabilidad regulatoria: ", "lote por destinatario, registro sanitario y devoluciones con decisión de Calidad, en la base de datos."),
   ("Crédito y SRI integrados: ", "el crédito decide el pedido en el ERP, el SPI y LabControl; todo comprobante al SRI pasa por aprobación.")])
IMG("OQ-ERP-EQ-005_01_mismo_reactivo_por_kits_y_por_determinaciones.png", "El mismo reactivo (pack de 800 determinaciones): una línea por kits completos y otra por determinaciones, con el cálculo de kits y saldo.", width=14)
PAGE()

# ---------------------------------------------------------------- 5
doc.add_heading("5. Mejoras propuestas para FAM ERP", 1)
T(["#", "Mejora", "Qué hará", "Prioridad"], [
    ["1", "Unidad de facturación por línea", "Determinaciones o kits completos en cada línea del pedido", "Aplicada"],
    ["2", "Contrato del cliente", "Modalidad (venta, comodato, alquiler, reagent rental, CPR), precios por determinación o por kit, unidad por omisión, vigencia y saldo contractual sincronizado con el expediente del SPI", "Alta"],
    ["3", "Comodato de equipos", "Equipo serializado como activo en poder del cliente, depreciación, acta de entrega y devolución, mantenimiento y vínculo con el contrato de reactivos; avisos de renovación con la estadística de determinaciones", "Alta"],
    ["4", "Rentabilidad por contrato", "Margen del reactivo menos la depreciación y el servicio del equipo cedido, por cliente y por contrato", "Alta"],
    ["5", "Alquiler con facturación recurrente", "Cuota periódica generada por una automatización y aprobada como cualquier comprobante al SRI", "Media"],
    ["6", "Costo por resultado reportable", "Factura mensual por resultados reportados, con el dato de LabControl o del LIS, conciliada con el reactivo despachado", "Media"],
    ["7", "Compromiso mínimo de consumo", "Comparar el consumo del mes con el mínimo del contrato; alertar y, según el contrato, facturar la diferencia", "Media"],
    ["8", "Precios por volumen", "Tramos de precio por cantidad de determinaciones", "Baja"],
], [0.8, 3.8, 9.6, 2.3])
P("Las mejoras 2 a 4 forman un bloque: el contrato define la modalidad y el precio, el comodato registra el equipo, y la rentabilidad los une. Se recomienda construirlas juntas y validarlas con Comercial, Operaciones y el FBOH.")

# ---------------------------------------------------------------- fuentes
doc.add_heading("Fuentes", 1)
for t, u in [
    ("Microsoft Learn · Set up units of measure (Business Central)", "https://learn.microsoft.com/en-us/dynamics365/business-central/inventory-how-setup-units-of-measure"),
    ("To-Increase / STAEDEAN · Rental invoicing in Dynamics 365 (DynaRent)", "https://www.to-increase.com/rental-and-lease/blog/equipment-rental-invoicing-rental-software-dynamics-365"),
    ("Oracle NetSuite · SuiteBilling", "https://www.netsuite.com/portal/products/erp/financial-management/billing.shtml"),
    ("Oracle NetSuite · Usage-based billing", "https://www.netsuite.com/portal/resource/articles/accounting/usage-based-billing.shtml"),
    ("Odoo · Rental", "https://odoo.com/app/rental"),
    ("Odoo · Subscriptions (documentación)", "https://www.odoo.com/documentation/19.0/applications/sales/subscriptions.html"),
    ("Foro de Odoo · Rental vs Subscription", "https://www.odoo.com/forum/help-1/odoo-rent-application-vs-odoo-subscription-application-219396"),
    ("Odoo Apps · Rental Equipment Management (complemento)", "https://apps.odoo.com/apps/modules/19.0/rental_equipment_management"),
    ("Becker's Hospital Review · Purchasing decisions in the clinical lab", "https://www.beckershospitalreview.com/supply-chain/to-buy-or-not-to-buy-purchasing-decisions-in-the-clinical-lab/"),
    ("PMC · Consumables in analyzer procurement on the reagent rental model (2024)", "https://pmc.ncbi.nlm.nih.gov/articles/PMC11536279/"),
    ("Mehmi Group · Clinical laboratory equipment leasing", "https://www.mehmigroup.com/blogs/clinical-laboratory-equipment-leasing"),
    ("Milap · Analyzer purchase vs reagent rental", "https://milapinternational.in/guides/analyzer-purchase-vs-reagent-rental/"),
    ("Ministerio de Salud de Córdoba · Instructivo de renovación de comodatos", "https://ministeriodesalud.cba.gov.ar/wp-content/uploads/2022/11/Instructivo-Renovacion-de-comodatos-DEP-BIOQ-02-01.pdf"),
    ("bioMérieux · Condiciones de cesión de equipos", "https://www.biomerieux.com/content/dam/biomerieux-com/under-construction/spain/terminos-y-condiciones-generales/CONDICIONES-DE-CESION-ES.pdf"),
]:
    p = doc.add_paragraph(style="List Bullet"); r = p.add_run(t + ": "); r.font.size = Pt(9); r2 = p.add_run(u); r2.font.size = Pt(8)

doc.save(OUT)
print(OUT)
