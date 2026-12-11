"""Documento del proyecto FAM ERP v0.8 · propuesta de desarrollo desde cero, con 12 etapas mensuales y bonificación por etapa y firmas de aprobación.
Uso: python gen_proyecto_v08.py   → ../FAM-ERP_Proyecto_v0.8.docx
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
OUT = HERE.parent / "FAM-ERP_Proyecto_v0.8.docx"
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


def SIGN(rows, label_w=3.2):
    """Tabla de firmas: rol, nombre, cargo, firma (espacio alto) y fecha."""
    widths = [label_w, 4.3, 3.8, 3.4, 2.3]
    t = doc.add_table(rows=1 + len(rows), cols=5); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER; t.autofit = False
    for i, row in enumerate([["", "Nombre", "Cargo", "Firma", "Fecha"]] + rows):
        tr = t.rows[i]
        if i: tr.height = Cm(2.2)
        for j, v in enumerate(row):
            c = t.cell(i, j); c.width = Cm(widths[j]); c.text = ""
            r = c.paragraphs[0].add_run(v); r.font.size = Pt(9)
            if i == 0: bg(c, "1E40AF"); r.bold = True; r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            elif j == 0: r.bold = True; bg(c, "EEF2FB")
    doc.add_paragraph()


def PAGE():
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)


STAGES = [  # (mes, fase, etapa que se acepta, quién firma el acta)
    (1, "0 · Diseño contable", "Plan de cuentas, políticas contables y reglas de asiento aprobados", "FBOH"),
    (2, "1 · Contabilidad general", "Asientos con revisión, numeración sin huecos, períodos y auditoría", "FBOH"),
    (3, "1 · Contabilidad general", "Libro diario, mayor y balance; saldos iniciales e interfaz con Oracle", "FBOH"),
    (4, "2 · Auxiliares", "Cuentas por cobrar y por pagar con cruces y antigüedad", "FBOH"),
    (5, "2 · Auxiliares y tesorería", "Crédito y cobranza; tesorería, bancos y conciliación", "FBOH"),
    (6, "2 · Activos y cierre", "Activos fijos, cierre guiado y estados financieros; inicio de los cierres en paralelo con Oracle", "FBOH"),
    (7, "3 · Facturación electrónica", "Factura y nota de crédito con aprobación; envío al SRI con verificación previa, reintentos y corrección", "FBOH y asesor tributario"),
    (8, "3 · Facturación electrónica", "Retenciones, guías de remisión y ATS; compras obtenidas del SRI (TXT y RIDE)", "FBOH y asesor tributario"),
    (9, "4 · Inventario por lote (GxP)", "Productos con registro sanitario; recepción, cuarentena y liberación por Calidad", "Calidad"),
    (10, "4 · Inventario por lote (GxP)", "Despacho FEFO, devoluciones, trazabilidad para el retiro de mercado y toma física", "Calidad y FBOH"),
    (11, "5 · Compras, ventas y despacho", "Órdenes de compra; pedidos con reserva, crédito, equivalencias y listas de precios; integración con el SPI y LabControl", "FBOH y Jefe Comercial"),
    (12, "6 · Corte de Oracle", "Dos cierres en paralelo sin diferencias (puerta contable) y FAM ERP como libro oficial", "General Manager y FBOH"),
]
BONO, BONO_CORTE = 625, 1375
# Costos referenciales (USD). Suscripción Claude Max 100 + ISD 5 % = 105.
SUB, N_SUB, INFRA, MESES = 105, 2, 30, 12
AGENTES = SUB * N_SUB * MESES                    # 2.520
BONOS = BONO * 11 + BONO_CORTE                   # 8.250
INFRA_P = INFRA * MESES                          # 360
INV = AGENTES + BONOS + INFRA_P                  # 11.130
ANUAL_2 = (SUB + INFRA) * 12                     # 1.620: 1 suscripción de soporte + infraestructura
CINCO = INV + 4 * ANUAL_2                        # 17.610
usd = lambda v: f"{v:,.0f}".replace(",", ".")


# ---------------------------------------------------------------- portada
for _ in range(6): doc.add_paragraph()
p = doc.add_paragraph(); r = p.add_run("FAM ERP"); r.bold = True; r.font.size = Pt(34); r.font.color.rgb = BLUE
p = doc.add_paragraph(); r = p.add_run("Proyecto de desarrollo del sistema de gestión empresarial de Famproject"); r.font.size = Pt(16)
p = doc.add_paragraph(); r = p.add_run("Aplicación propia, separada del SPI, en modo SaaS de una sola empresa"); r.font.size = Pt(11)
doc.add_paragraph()
T(["Dato", "Valor"], [
    ["Versión", "0.8 · 23 de noviembre de 2026"],
    ["Estado", "Propuesta para aprobación (decisiones D1 a D10). El desarrollo empieza desde cero después de la firma"],
    ["Novedades de esta versión", "Listas de precios diferenciadas por cliente; envío al SRI con verificación previa, reintentos automáticos y corrección con la misma clave de acceso; venta por kits completos o por determinaciones; bonificación mensual por etapa aceptada (12 etapas, USD 625 por mes y USD 1.375 el corte de Oracle; total USD 8.250); firmas de aprobación y acta de aceptación"],
    ["Condiciones", "Desarrollo 100 % fuera del horario laboral (noches, fines de semana y feriados); alcance cerrado a este documento (lo nuevo será un desarrollo diferenciado); la bonificación no afecta el salario, los KPI ni otros bonos (sección 8.1)"],
    ["Versiones anteriores", "0.7: crédito y cobranza, equivalencias, controles ARCSA, reservas, aprobación de comprobantes al SRI, compras obtenidas del SRI"],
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
   ("Cuándo se desarrolla: ", "100 % fuera del horario laboral (noches, fines de semana y feriados); la jornada de TI sigue dedicada solo a la operación."),
   ("Qué depende de otras áreas: ", "el plan de cuentas y las políticas contables (FBOH), el certificado de firma electrónica y el catálogo de retenciones (asesor tributario), el responsable técnico (Calidad).")])
doc.add_heading("Cifras clave", 2)
T(["Concepto", "Propuesta"], [
    ["Plazo", "12 meses desde la firma, desarrollado desde cero, con una etapa entregada y aceptada cada mes (sección 3). Oracle sigue siendo el libro oficial hasta el corte del mes 12"],
    ["Equipo", f"Enterprise IT Operations Head con agentes de IA de desarrollo (Claude Code): {N_SUB} suscripciones de USD 100 al mes + ISD = USD {SUB * N_SUB} al mes durante los 12 meses; después, 1 suscripción para soporte (USD {SUB} al mes) (sección 3.1)"],
    ["Inversión de desarrollo", f"≈ USD {usd(INV)} en 12 meses: agentes USD {usd(AGENTES)}, bonificación por etapas USD {usd(BONOS)} e infraestructura ≈ USD {usd(INFRA_P)} (sección 3.2)"],
    ["Costo del primer año", f"≈ USD {usd(INV)} (≈ USD {usd(INV / 12)} al mes)"],
    ["Desde el segundo año", f"≈ USD {usd(ANUAL_2 / 12)} al mes en total (USD {usd(ANUAL_2)} al año): suscripción de soporte e infraestructura, sin bonos ni licencias por usuario"],
    ["Costo total a 5 años", f"≈ USD {usd(CINCO)} (promedio ≈ USD {usd(CINCO / 60)} al mes), frente a USD 11.200–22.000 al año solo en licencias de un ERP comercial, más su implementación"],
    ["Frente al equipo tradicional", "Un equipo de 3 desarrolladores costaría ≈ USD 8.100 al mes (≈ USD 129.600 en 16 meses)"],
    ["Seguimiento", "Demostración quincenal al dueño del proceso, presentación mensual y acta de aceptación firmada cada mes; el Finance Business Operations Head es el dueño del producto"],
    ["Horario", "100 % fuera del horario laboral (noches, fines de semana y feriados). Ninguna hora de la jornada se usa para el proyecto; en horario de oficina el Área de TI sigue solo con sus actividades habituales (sección 8.1)"],
    ["Operación en paralelo", "Desde el mes 6, cierres en paralelo con Oracle; el corte solo con dos cierres sin diferencias firmados por el Finance Business Operations Head"],
], [4, 12.5])
P("Valores referenciales en USD: el precio de la suscripción y el ISD (5 %) se confirman con la factura real; la infraestructura (Cloud Run, Neon y Secret Manager) se estima en ≈ USD 30 al mes y se ajusta con el consumo real.", italic=True)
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
doc.add_heading("3. Fases y etapas mensuales", 1)
P("El orden es obligatorio: primero la contabilidad. El plan base dura 12 meses desde la firma y se divide en 12 etapas, una por mes; cada etapa entrega algo que el área dueña puede probar y aceptar. Con un ritmo acelerado (decisión D10) las etapas se adelantan.")
T(["Mes", "Fase", "Etapa que se entrega y se acepta"], [[str(m), f, e] for m, f, e, _ in STAGES], [1.3, 4.2, 11])
P("Cada etapa cerrará con pruebas automáticas, un recorrido en pantalla con capturas, el registro en el expediente de validación y un acta de aceptación firmada por el dueño del proceso (Anexo A). Cada etapa aceptada se bonifica con esa acta (sección 8).")
PAGE()

doc.add_heading("3.1 Equipo de desarrollo", 2)
P("El Área de TI es una sola persona, el Enterprise IT Operations Head, sin desarrolladores full-stack. En lugar de contratar desarrolladores, el Enterprise IT Operations Head trabajará con agentes de IA de desarrollo (Claude Code) que él orquesta, revisa y aprueba, 100 % fuera del horario laboral.")
T(["Rol", "Equipo tradicional", "Equipo propuesto"], [
    ["Líder técnico", "1 persona, dedicación completa", "Enterprise IT Operations Head: arquitectura, orquestación de los agentes, revisión y aprobación de todo cambio, despliegues"],
    ["Desarrolladores full-stack", "2 a 3 personas, dedicación completa", "Agentes de IA que construyen módulos, pantallas, migraciones y pruebas bajo sus instrucciones"],
    ["Pruebas y control de calidad", "Repartido en el equipo o 1 analista de QA", "Agentes de prueba y de revisión de código, pruebas automáticas y recorrido en el ambiente local con cuentas por rol"],
    ["Documentación técnica, de usuario y de validación", "Repartida en el equipo", "Agentes de documentación: contexto por módulo, guías de usuario y expediente de validación"],
    ["Dueños de proceso (FBOH, Calidad, Comercial) y patrocinador (General Manager)", "Igual", "Igual: no se reemplazan con agentes; prueban, aceptan y firman cada etapa"],
], [4.2, 4.3, 8])
B([("Suscripción 1, construcción: ", "el Enterprise IT Operations Head planifica cada etapa, la divide en tareas y dirige a los agentes que escriben el código y las migraciones."),
   ("Suscripción 2, trabajo en paralelo y continuidad: ", "agentes de pruebas, revisión de código y documentación trabajan al mismo tiempo que la construcción; también cubre el soporte del SPI para que no quede desatendido."),
   ("Controles: ", "ningún cambio llega a producción sin la revisión y aprobación del Enterprise IT Operations Head, pruebas automáticas en verde y prueba en el ambiente local. El código es estándar (TypeScript y PostgreSQL), queda en el repositorio de Famproject y no depende de la herramienta para funcionar."),
   ("Precedente: ", "el SPI (67 módulos y 377 migraciones) lo construyó una sola persona del Área de TI en unos 12 meses, y reemplazó herramientas por ≈ USD 40.700 al año.")])

doc.add_heading("3.2 Inversión y costo", 2)
T(["Concepto", "Proyecto (12 meses)", "Desde el segundo año (por año)"], [
    ["Agentes de IA de desarrollo", f"{N_SUB} × USD {SUB} × 12 = USD {usd(AGENTES)}", f"1 × USD {SUB} × 12 = USD {usd(SUB * 12)}"],
    ["Bonificación por etapas (sección 8)", f"USD {usd(BONOS)}", "No aplica"],
    ["Infraestructura (Cloud Run, Neon, Secret Manager)", f"≈ USD {INFRA} × 12 = USD {usd(INFRA_P)}", f"≈ USD {usd(INFRA * 12)}"],
    ["Licencias por usuario", "No aplica (sistema propio)", "No aplica"],
    ["Total", f"≈ USD {usd(INV)} (≈ USD {usd(INV / 12)} al mes)", f"≈ USD {usd(ANUAL_2)} (≈ USD {usd(ANUAL_2 / 12)} al mes)"],
], [5.5, 5.5, 5.5])
T(["Comparación referencial", "Costo"], [
    ["FAM ERP a 5 años (desarrollo + 4 años de operación)", f"≈ USD {usd(CINCO)}"],
    ["ERP comercial a 5 años, solo licencias (USD 11.200–22.000 al año)", "≈ USD 56.000–110.000, más implementación y complementos para alquiler y comodato"],
    ["Equipo tradicional de 3 desarrolladores (≈ USD 8.100 al mes con cargas sociales, 16 meses)", "≈ USD 129.600"],
], [10, 6.5])
P("El Enterprise IT Operations Head y los dueños de proceso ya son personal de la empresa y aparecen en todos los escenarios, por eso no se suman. Los valores se actualizan con la nómina, la facturación y el consumo reales.", italic=True)

doc.add_heading("3.3 Forma de trabajo y seguimiento", 2)
B(["Todo el trabajo de desarrollo se hace 100 % fuera del horario laboral; en la jornada no se programa ni se despliega el ERP.",
   "Todo cambio se prueba primero en el ambiente de pruebas local con cuentas de prueba por rol y después pasa a producción.",
   "Las migraciones de base de datos se verifican en Neon antes de cada despliegue.",
   "Pruebas automáticas obligatorias en reglas de inventario, impuestos, crédito y asientos.",
   "Demostración quincenal al dueño del proceso y presentación mensual al General Manager y al Finance Business Operations Head con el avance, los riesgos y la etapa a aceptar.",
   "Acta de aceptación firmada cada mes (Anexo A); con ella se paga el bono de la etapa.",
   "Expediente de validación (GAMP 5, WHO) actualizado en cada etapa (sección 7)."])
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
P("El mismo reactivo también podrá venderse por kits completos a los clientes que lo prefieran: en cada línea del pedido se elegirá «Facturar por determinaciones» o «Facturar por kits completos»; por kits no se genera saldo.")

doc.add_heading("Listas de precios diferenciadas por cliente", 3)
P("Como en Oracle, cada cliente tendrá asignada una lista de precios y sus pedidos tomarán el precio de esa lista. Si se le cambia la lista, los mismos productos saldrán con los precios de la nueva lista en los pedidos nuevos; los pedidos ya registrados conservan sus precios.")
T(["Regla", "Cómo funcionará"], [
    ["Lista del cliente", "Cada cliente tiene una lista (por ejemplo, Sector público o Privado); el cliente sin lista usa la lista por omisión"],
    ["Precio en el pedido", "Sale de la lista vigente a la fecha del pedido y queda bloqueado en la línea; ventas no puede escribir otro precio"],
    ["Kit y determinación", "Cada producto tiene precio por kit y, si se vende por determinaciones, precio por determinación (si falta, se calcula del kit)"],
    ["Vigencias e historial", "Un precio nuevo cierra el anterior el día previo; ningún precio se edita ni se borra"],
    ["Producto sin precio", "Si el producto no tiene precio vigente en la lista del cliente, el pedido no se registra"],
    ["Quién mantiene", "Solo el jefe contable crea listas, registra precios y las asigna a clientes; ventas las consulta"],
], [4, 12.5])
IMG("02_pedido_cliente_lista_publico.png", "Cliente con la lista Sector público: el reactivo de glucosa sale a 88,00 y la determinación de GLUC3 a 0,55.", width=13)
PAGE()
IMG("03_pedido_otro_cliente_lista_privado.png", "Mismo pedido para un cliente con la lista Privado: los mismos productos salen a 102,00 y 0,62.", width=13)
IMG("01_lista_publico_ventas.png", "Lista de precios con su vigencia y los clientes que la tienen asignada.", width=13)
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
doc.add_heading("Envío al SRI: prevenir, reintentar y corregir", 3)
P("El SRI recibe el comprobante y luego lo autoriza (tiene hasta 24 horas). El sistema seguirá la ficha técnica de comprobantes electrónicos del SRI (esquema offline):")
T(["Situación", "Qué hará el sistema"], [
    ["Antes de enviar a aprobación", "Verificación previa de lo que el SRI rechazaría: totales que no cuadran (código 52), guía con inicio de traslado anterior a la emisión (82), fecha extemporánea (65), estructura del XML y datos del emisor. Con errores, no se puede enviar a aprobación"],
    ["Sin conexión o error interno del SRI", "Reintenta solo con espera creciente (1, 5, 15, 60 minutos… hasta 12 horas)"],
    ["En procesamiento", "No reenvía; vuelve a consultar la autorización"],
    ["Devuelto o no autorizado por estructura o incoherencias", "Avisa a quien lo preparó y al jefe contable con los mensajes del SRI. Quien lo preparó pulsa «Corregir»: se mantiene la misma clave de acceso y el mismo secuencial, y la versión anterior queda archivada sin poder alterarse. Al aprobar la corrección, el sistema lo reenvía solo"],
    ["Impedimento del contribuyente (RUC, establecimiento, autorización suspendida)", "No se corrige el comprobante: se resuelve con el SRI y el jefe contable pulsa «Reintentar envío»"],
    ["Sin respuesta en 24 horas", "Alerta al jefe contable"],
], [5, 11.5])
IMG("01_rechazada_sri_52_contador.png", "Factura devuelta por el SRI (código 52): quien la preparó ve el mensaje y el botón Corregir.", width=13)
PAGE()
IMG("03_correccion_reenviada_autorizada_v2.png", "Al aprobar la corrección, el sistema la reenvía y queda autorizada: versión 2, misma clave de acceso.", width=13)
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
    ["Envío de nuestros comprobantes al SRI", "Cada 5 minutos", "Envía, consulta la autorización, reintenta y avisa lo que hay que corregir"],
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
    ["Listas de precios", "Vender a un precio distinto al de la lista del cliente; editar o borrar un precio registrado; solapar vigencias"],
    ["Corrección ante el SRI", "Cambiar la clave de acceso, el secuencial o la fecha de un comprobante devuelto; alterar sus versiones anteriores"],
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
doc.add_heading("8. Bonificación mensual por etapa aceptada", 1)
P("Cómo funciona: cada mes del plan tiene su etapa y su bono. Cuando la etapa se entrega, funciona y el área dueña la acepta, el Enterprise IT Operations Head recibe el bono de esa etapa. Se premian entregas que ya funcionan, no horas ni líneas de código. "
  f"Los montos están en USD, sobre un sueldo referencial de USD 1.500: cada etapa mensual aceptada paga USD {BONO} y el corte de Oracle, que prueba el sistema con datos reales, paga USD {BONO_CORTE // 1000}.{BONO_CORTE % 1000:03d}. "
  "El bono se paga en el rol del mes en que el área firma el acta de aceptación (Anexo A). El Wellbeing & Culture Partner, el Finance Business Operations Head y el General Manager fijan el valor final.")
rows = [[str(m), e, a, f"USD {BONO_CORTE:,}".replace(",", ".") if m == 12 else f"USD {BONO}"] for m, _, e, a in STAGES]
total = BONO * 11 + BONO_CORTE
rows.append(["Total", "12 etapas", "", f"USD {total:,}".replace(",", ".") + f" (≈ USD {total / 12:.0f} por mes)"])
T(["Mes", "Etapa que se acepta", "Firma el acta", "Bono"], rows, [1.3, 9, 3.4, 2.8])
P("Así el bono llega todos los meses y por un valor menor que el de un esquema por módulo: el incentivo es constante y el riesgo para la empresa se reduce, porque nunca paga más de un mes de trabajo sin una entrega aceptada. "
  "Si una etapa no se acepta en su mes, su bono se paga en el rol del mes en que se acepte; los meses son referenciales (ritmo base).")
doc.add_heading("Condiciones para pagar un bono", 3)
B([("Acta de aceptación ", "firmada por el dueño del proceso del área (Anexo A). El bono se paga en el rol del mes en que se firma el acta."),
   ("Garantía de 30 días: ", "si en los 30 días siguientes al acta aparece un incidente crítico atribuible a la etapa, su corrección es prioritaria y el bono de la siguiente etapa no se paga hasta que quede resuelto."),
   ("Validación especializada: ", "del Finance Business Operations Head o del Quality and Process Analyst / Regulatory Specialist cuando la etapa es fiscal, contable o regulada."),
   ("Retrasos: ", "si la entrega se retrasa más de un 25 % sobre el plan por causas internas, el bono se reduce como máximo un 20 % (se paga al menos el 80 %). Los retrasos por decisiones pendientes del General Manager o por terceros (SRI, asesor tributario, auditor) no penalizan."),
   ("Criterios de aceptación objetivos: ", "pruebas automáticas al 100 % (también en orden aleatorio), recorrido en pantalla con capturas y expediente de validación de la etapa.")])
P("Financiamiento: el total de 5,5 sueldos referenciales (USD 8.250) es una fracción pequeña de lo que costaría un equipo de desarrollo dedicado (≈ USD 129.600) o las licencias de un ERP comercial (sección 3.2). "
  "El Wellbeing & Culture Partner debe validar el tratamiento de estos bonos ante el IESS y el impuesto a la renta (en general son ingresos gravados y aportables), formalizarlos en una política escrita y, si corresponde, en una adenda al contrato.")

PAGE()
doc.add_heading("8.1 Condiciones del desarrollo y de la bonificación", 2)
T(["Condición", "Alcance"], [
    ["Horario 100 % fuera de la jornada", "El 100 % del desarrollo de FAM ERP (programación, pruebas, documentación, validación y despliegues) se realiza fuera del horario laboral: noches, fines de semana y feriados. Ninguna hora de la jornada se destina al proyecto; durante la jornada el Área de TI atiende solo sus actividades habituales (soporte, SPI, infraestructura), para no afectar la operación. Las funciones y responsabilidades del puesto de Enterprise IT Operations Head se cumplen completas durante la jornada de trabajo. Las reuniones con los dueños de proceso (demostraciones y actas) se agendan para no restar tiempo a la operación."],
    ["Alcance cerrado", "La bonificación cubre únicamente las 12 etapas descritas en este documento. Cualquier funcionalidad, módulo, integración o cambio que no esté en este documento será un desarrollo diferenciado, con su propio alcance, plazo y bonificación acordados por escrito antes de empezar."],
    ["Salario", "La bonificación es adicional y no forma parte del salario. Por realizarse fuera del horario laboral, el desarrollo no reducirá, reemplazará ni condicionará el salario."],
    ["KPI y otros bonos", "La bonificación no reemplaza ni se descuenta de los KPI, evaluaciones de desempeño u otros bonos o beneficios del puesto, que se siguen midiendo y pagando con sus propias reglas."],
], [3.5, 13])

doc.add_heading("9. Decisiones pendientes y responsables", 1)
T(["Decisión", "Responsable"], [
    ["Firma de la propuesta (D1 a D10) y ritmo del proyecto", "General Manager, FBOH"],
    ["Valor final de la bonificación por etapa y su tratamiento ante el IESS y el impuesto a la renta (sección 8)", "Wellbeing & Culture Partner, FBOH, General Manager"],
    ["Plan de cuentas, políticas contables, inventario en poder de clientes y castigo de cartera", "Finance Business Operations Head"],
    ["¿Todo pedido pasa por aprobación o solo los de clientes en mora?", "General Manager, Jefe Comercial, FBOH"],
    ["¿Quién prepara la factura: ventas o facturación (contador)?", "FBOH"],
    ["Catálogo de retenciones y certificado de firma electrónica", "Asesor tributario, TI"],
    ["Responsable técnico, responsable del retiro de mercado y tecnovigilancia", "Calidad"],
    ["Días de gracia y cupos de crédito por cliente", "FBOH y Jefe Comercial"],
    ["Integración con el SPI y LabControl", "TI"],
], [11, 5.5])
P("Hasta el corte de Oracle (Fase 6), Oracle seguirá siendo el libro oficial.", bold_prefix="Regla: ")
PAGE()

# ---------------------------------------------------------------- 10 aprobación
doc.add_heading("10. Aprobación del documento", 1)
P("Con su firma, los responsables aprueban el alcance, las fases, las decisiones D1 a D10, la bonificación mensual por etapa aceptada (sección 8) y sus condiciones (sección 8.1): desarrollo 100 % fuera del horario laboral, alcance cerrado (lo nuevo será un desarrollo diferenciado) y sin afectar el salario, los KPI ni otros bonos. El desarrollo empieza después de la última firma.")
SIGN([["Elaboró", "Rafael Ortiz", "Enterprise IT Operations Head", "", ""],
      ["Revisó", "", "Finance Business Operations Head", "", ""],
      ["Validó la bonificación", "", "Wellbeing & Culture Partner", "", ""],
      ["Aprobó", "", "General Manager", "", ""]])
P("Observaciones de la aprobación:")
for _ in range(3): P("_" * 82)
PAGE()

# ---------------------------------------------------------------- anexo A
doc.add_heading("Anexo A · Acta de aceptación de etapa", 1)
P("Una por cada etapa mensual. Con esta acta firmada, la etapa se da por aceptada y su bono se paga en el rol del mes de la firma, en las condiciones de las secciones 8 y 8.1.", italic=True)
T(["Dato", "Valor"], [
    ["Mes del plan y etapa", ""], ["Fecha de entrega", ""], ["Fin de la garantía de 30 días", ""], ["Versión del expediente de validación", ""],
    ["Pruebas automáticas", "______ de ______ aprobadas (orden aleatorio: sí / no)"],
    ["Recorrido en pantalla con capturas", "Sí / No · referencia: ______"],
    ["Observaciones críticas abiertas", "Ninguna / detalle: ______"],
    ["Resultado", "Aceptada / Aceptada con observaciones menores / No aceptada"],
    ["Retraso sobre el plan por causas internas", "No / Sí: ______ % (reducción máxima del bono: 20 %)"],
    ["Bono autorizado (USD)", "USD 625 (USD 1.375 en el corte de Oracle), menos la reducción por retraso si corresponde: ______"],
], [5.5, 11])
P("Observaciones:")
for _ in range(3): P("_" * 82)
SIGN([["Entregó", "Rafael Ortiz", "Enterprise IT Operations Head", "", ""],
      ["Dueño del proceso", "", "", "", ""],
      ["Aceptó", "", "Finance Business Operations Head", "", ""]])

doc.save(OUT)
print(OUT)
