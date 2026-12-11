"""Documento del proyecto FAM ERP v0.9 · desarrollo desde cero en 6 meses (12 etapas, 2 por mes) + Fase 7 (centros de costo y soporte con IA); cifras y costos al final; firmas de aprobación.
Uso: python gen_proyecto_v09.py   → ../FAM-ERP_Proyecto_v0.9.docx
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
OUT = HERE.parent / "FAM-ERP_Proyecto_v0.9.docx"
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
    doc.add_picture(str(path), width=Cm(width * 0.88)); doc.paragraphs[-1].paragraph_format.keep_with_next = True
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


STAGES = [  # (n.º de etapa, fase, etapa que se acepta, quién firma el acta); mes del plan = (n + 1) // 2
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
MES = lambda n: (n + 1) // 2                      # 2 etapas por mes
# Horas fuera del horario laboral: lunes a viernes después de la jornada (22 días al mes); fines de semana y feriados para FAM LabControl.
TOTAL, DIAS_MES, MESES = 11500, 22, 6            # bonificación total de las 14 etapas: único costo del proyecto
H_DIA, H_DIA_BASE = 8, 4                         # 6 meses con 8 h diarias; 12 meses con 4 h diarias
H_MES = H_DIA * DIAS_MES                         # 176
N_ETAPAS = 14
BONO_ETAPA = round(TOTAL / N_ETAPAS, 2)          # 821,43 por etapa aceptada
BONO_ULT = round(TOTAL - BONO_ETAPA * (N_ETAPAS - 1), 2)   # 821,41: la etapa 14 ajusta el redondeo
BONOS = round(BONO_ETAPA * 12, 2)                # 9.857,16: las 12 etapas
H_TOTAL = H_MES * MESES                          # 1.056
TARIFA = BONOS / H_TOTAL                         # ≈ 6,85 por hora
tar = lambda: f"{TARIFA:.2f}".replace(".", ",")
usd2 = lambda v: f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
SUELDO = 1000                                    # sueldo referencial de un desarrollador a 8 h diarias
N_SUB = 5                                        # 5 agentes simultáneos
SUBS = 2 * 100 + 3 * 20                          # 260 al mes: 2 suscripciones de USD 100 y 3 de USD 20, a cargo de Famproject
INV = BONOS                                      # único costo hasta la puesta en producción
INFRA = 30                                       # infraestructura de producción, a cargo de Famproject desde el corte
INFRA_Y1 = INFRA * (12 - MESES)                  # 180
ANUAL_1 = INV + INFRA_Y1                         # 14.580
ANUAL_2 = INFRA * 12                             # 360
CINCO = ANUAL_1 + 4 * ANUAL_2                    # 16.020
SAP, ODOO = 24000, 28000                         # cotizaciones de implementación
USUARIOS, SAP_MES, ODOO_MES = 18, 1860, 560      # licenciamiento mensual cotizado para 18 usuarios
ORACLE_MES = 500                                 # soporte y actualización actual de Oracle (Silver)
SAP5, ODOO5 = SAP + SAP_MES * 60, ODOO + ODOO_MES * 60   # 135.600 y 61.600
ORACLE5 = ORACLE_MES * 60                        # 30.000
STAGES_F7 = [  # Fase 7, mes 7: no cambia las 12 etapas
    (13, "7 · Centros de costo", "Centros de costo por área, sede, contrato (CT-<id>) y equipo en comodato; prorrateo de gastos comunes; estado de resultados, presupuesto frente a real y rentabilidad por centro", "FBOH"),
    (14, "7 · Soporte con asistente de IA", "Mesa de soporte del Área de TI y asistente de IA con permisos altos que propone acciones y solo ejecuta con aprobación humana; catálogo cerrado, auditoría y apagado inmediato", "General Manager y FBOH"),
]
MES_F7 = MESES + 1                               # 7
assert N_ETAPAS == len(STAGES) + len(STAGES_F7)
BONO_F7 = round(BONO_ETAPA + BONO_ULT, 2)        # 1.642,84
IA = 30                                          # consumo del asistente de IA (API) desde el mes 7, a cargo de Famproject
OPER = INFRA + IA                                # 60 al mes en operación
OPER_Y1 = OPER * (12 - MES_F7 + 1)               # 360 (meses 7 a 12)
SUBS_P = SUBS * MES_F7                           # 1.820 durante los 7 meses del proyecto
PROY = TOTAL + SUBS_P                            # 13.320: bonificación + suscripciones
ANUAL_1 = PROY + OPER_Y1                         # 13.680
ANUAL_2 = OPER * 12                              # 720
CINCO = ANUAL_1 + 4 * ANUAL_2                    # 17.240
SBU = 482                                        # salario básico unificado 2026 (décimo cuarto)
EMPLEADO = round(SUELDO * 12 * 1.1215 + SUELDO + SBU)   # 14.940: sueldo + aporte patronal 12,15 % + décimos
pct = lambda a, b: f"{a / b:.0%}".replace("%", " %")
usd = lambda v: f"{v:,.0f}".replace(",", ".")


# ---------------------------------------------------------------- portada
for _ in range(6): doc.add_paragraph()
p = doc.add_paragraph(); r = p.add_run("FAM ERP"); r.bold = True; r.font.size = Pt(34); r.font.color.rgb = BLUE
p = doc.add_paragraph(); r = p.add_run("Proyecto de desarrollo del sistema de gestión empresarial de Famproject"); r.font.size = Pt(16)
p = doc.add_paragraph(); r = p.add_run("Aplicación propia, separada del SPI, en modo SaaS de una sola empresa"); r.font.size = Pt(11)
doc.add_paragraph()
T(["Dato", "Valor"], [
    ["Versión", "0.9 · 25 de noviembre de 2026"],
    ["Estado", "Propuesta para aprobación (decisiones D1 a D10 y Fase 7). El desarrollo empieza desde cero después de la firma"],
    ["Novedades de esta versión", "Plazo reducido a la mitad: las mismas 12 etapas en 6 meses; metodología de agentes de IA en paralelo; nueva Fase 7 con centros de costo y soporte con un asistente de IA que siempre pide aprobación; comparativa con SAP Business One y Odoo; inversión, costos y bonificación reunidos al final (sección 11)"],
    ["Condiciones", "Desarrollo 100 % fuera del horario laboral (noches de lunes a viernes; los fines de semana y feriados se dedican a FAM LabControl, en paralelo); alcance cerrado a este documento (lo nuevo será un desarrollo diferenciado); la bonificación no afecta el salario, los KPI ni otros bonos (sección 9)"],
    ["Versiones anteriores", "0.8: 12 meses y bonificación mensual. 0.7: crédito y cobranza, equivalencias, controles ARCSA, reservas, aprobación de comprobantes al SRI, compras obtenidas del SRI"],
    ["Pantallas", "Diseño funcional propuesto (maquetas de referencia con datos de ejemplo)"],
    ["Clasificación", "Uso interno"],
], [4.5, 12])
PAGE()

# ---------------------------------------------------------------- 1
doc.add_heading("1. Resumen", 1)
P("FAM ERP será el sistema de gestión propio de Famproject: contabilidad, centros de costo, cuentas por cobrar y por pagar, tesorería, activos fijos, facturación electrónica, inventario por lote, compras, ventas, crédito y cobranza. "
  "Reemplazará a Oracle como libro oficial y trabajará junto al SPI y a FAM LabControl, sin duplicar lo que ellos hacen. Será un software propio: queda como activo de Famproject, sin licencias por usuario.")
B([("Por qué: ", "unir en un solo sistema la contabilidad, el inventario regulado por ARCSA y la facturación electrónica, con controles que no dependan de la disciplina de cada usuario."),
   ("Cómo se entra: ", "una pantalla de inicio con todos los módulos como iconos grandes; cada persona ve los que su rol permite."),
   ("Qué lo hará confiable: ", "las reglas críticas (partida doble, inmutabilidad, períodos cerrados, segregación de funciones, lotes no liberados, crédito, aprobación de comprobantes) vivirán en la base de datos, no solo en las pantallas."),
   ("Cómo se sostiene: ", "soporte del Área de TI y un asistente de IA disponible a toda hora que diagnostica y propone soluciones, pero nunca ejecuta un cambio sin aprobación humana (sección 8)."),
   ("Cómo se valida: ", "cada fase se valida con GAMP 5 y WHO TRS 1019/1033 (requisitos, riesgos, diseño, IQ, OQ, PQ) antes de usarse con datos reales."),
   ("Cuándo se desarrolla: ", "100 % fuera del horario laboral, 8 horas cada noche de lunes a viernes; los fines de semana y feriados se dedican a FAM LabControl, que avanza en paralelo. La jornada de TI sigue dedicada solo a la operación."),
   ("Qué depende de otras áreas: ", "el plan de cuentas, los centros de costo y las políticas contables (FBOH), el certificado de firma electrónica y el catálogo de retenciones (asesor tributario), el responsable técnico (Calidad).")])
doc.add_heading("Datos clave", 2)
T(["Concepto", "Propuesta"], [
    ["Plazo", f"{MESES} meses para las 12 etapas, desde cero, con 2 etapas entregadas y aceptadas cada mes, y el mes {MES_F7} para la Fase 7 (sección 3). Oracle sigue siendo el libro oficial hasta el corte del mes {MESES}"],
    ["Equipo", "Enterprise IT Operations Head con agentes de IA trabajando vivos y en paralelo: él programa y los agentes refactorizan, verifican y corrigen bajo su dirección (sección 3.1)"],
    ["Eficiencia", f"Hasta un 400 % frente a trabajar sin agentes, con {N_SUB} agentes simultáneos (sección 3.1)"],
    ["Software como activo", "El código, la base de datos y la documentación son de Famproject; no hay licencias por usuario ni dependencia de un proveedor"],
    ["Soporte", "Área de TI en horario laboral y asistente de IA a toda hora, con aprobación humana para cualquier cambio (sección 8)"],
    ["Seguimiento", "Demostración quincenal al dueño del proceso, presentación mensual y acta de aceptación firmada por cada etapa; el Finance Business Operations Head es el dueño del producto"],
    ["Horario", "100 % fuera del horario laboral: 8 horas cada noche de lunes a viernes; los fines de semana y feriados (16 horas) son para FAM LabControl, que se desarrolla en paralelo. Ninguna hora de la jornada se usa para el proyecto; en horario de oficina el Área de TI sigue solo con sus actividades habituales (sección 9)"],
    ["Operación en paralelo", "Desde el mes 3, cierres en paralelo con Oracle; el corte solo con dos cierres sin diferencias firmados por el Finance Business Operations Head"],
    ["Inversión", "Reunida en la sección 11, con la comparativa frente a SAP Business One, Odoo y la contratación de desarrolladores"],
], [4, 12.5])
doc.add_heading("Alcance por áreas", 2)
T(["Área", "Módulos"], [
    ["Finanzas y contabilidad", "Contabilidad general, centros de costo, cuentas por cobrar y por pagar, crédito y cobranza, tesorería y bancos, activos fijos, cierre y estados financieros, facturación electrónica y SRI"],
    ["Inventario y operaciones", "Productos y maestros, inventario por lote (GxP), despacho y logística, devoluciones y retiro de mercado"],
    ["Compras y ventas", "Comprobantes recibidos del SRI, órdenes de compra, pedidos de venta con reserva y equivalencias"],
    ["Control y administración", "Automatizaciones y avisos, auditoría, usuarios y seguridad, soporte con asistente de IA, integraciones (Oracle, SPI y LabControl)"],
], [4.5, 12])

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
    ["Asistente de soporte", "Modelo de IA por API, con usuario técnico propio", "Lee y diagnostica; cada acción pasa por aprobación humana (sección 8)"],
], [3.2, 5.3, 8])
doc.add_heading("Quién es dueño de cada dato", 2)
T(["Responsabilidad", "Dueño", "Los demás sistemas"], [
    ["Contrato y expediente del cliente, saldo contractual, acta de entrega y recepción con QR", "SPI", "El ERP le envía cada despacho con lotes y cantidades"],
    ["Pedido del laboratorio con su consumo real", "LabControl", "Consulta el crédito al ERP antes de aprobar"],
    ["Existencias, lotes, reservas, registro sanitario, crédito del cliente", "FAM ERP", "El SPI y LabControl consultan por API"],
    ["Despacho físico, factura electrónica, retenciones, guías y contabilidad", "FAM ERP", "El SPI muestra el número de factura en el expediente"],
], [7, 2.5, 7])

# ---------------------------------------------------------------- 3
doc.add_heading("3. Fases y etapas mensuales", 1)
P(f"El orden es obligatorio: primero la contabilidad. Las fases 0 a 6 y sus 12 etapas no cambian; lo que cambia es el tiempo de entrega. Con {H_DIA_BASE} horas diarias fuera del horario laboral, de lunes a viernes, tomarían 12 meses; con {H_DIA} horas diarias se completan en {MESES} meses, con 2 etapas por mes. "
  f"Después del corte, la Fase 7 agrega en el mes {MES_F7} los centros de costo y el soporte con asistente de IA (sección 8). Cada etapa entrega algo que el área dueña puede probar y aceptar.")
T(["Mes", "Etapa", "Fase", "Etapa que se entrega y se acepta"], [[str(MES(n)), str(n), f, e] for n, f, e, _ in STAGES] + [[str(MES_F7), str(n), f, e] for n, f, e, _ in STAGES_F7], [1.3, 1.4, 4.2, 9.6])
P("Cada etapa cerrará con pruebas automáticas, un recorrido en pantalla con capturas, el registro en el expediente de validación y un acta de aceptación firmada por el dueño del proceso (Anexo A). Cada etapa aceptada se bonifica con su acta (sección 11).")

doc.add_heading("3.1 Equipo de desarrollo", 2)
P("El Área de TI es una sola persona, el Enterprise IT Operations Head, sin desarrolladores full-stack. En lugar de contratar desarrolladores, el Enterprise IT Operations Head trabajará con agentes de IA de desarrollo que él orquesta, revisa y aprueba, 100 % fuera del horario laboral. Famproject proporciona las suscripciones de los 5 agentes durante el proyecto; el equipo y las herramientas los provee él mismo (sección 11.4).")
T(["Rol", "Equipo tradicional", "Equipo propuesto"], [
    ["Líder técnico", "1 persona, dedicación completa", "Enterprise IT Operations Head: arquitectura, orquestación de los agentes, revisión y aprobación de todo cambio, despliegues"],
    ["Desarrolladores full-stack", "2 a 3 personas, dedicación completa", "El Enterprise IT Operations Head programa; agentes en paralelo refactorizan, verifican y corrigen bajo su dirección, sin programar solos"],
    ["Pruebas y control de calidad", "Repartido en el equipo o 1 analista de QA", "Agentes de prueba y de revisión de código, pruebas automáticas y recorrido en el ambiente local con cuentas por rol"],
    ["Documentación técnica, de usuario y de validación", "Repartida en el equipo", "Agentes de documentación: contexto por módulo, guías de usuario y expediente de validación"],
    ["Dueños de proceso (FBOH, Calidad, Comercial) y patrocinador (General Manager)", "Igual", "Igual: no se reemplazan con agentes; prueban, aceptan y firman cada etapa"],
], [4.2, 4.3, 8])
doc.add_heading("Metodología: agentes vivos en paralelo", 3)
P(f"Lo que se propone es posible por la forma de trabajo del Área de TI: mientras el Enterprise IT Operations Head programa, varios agentes de IA trabajan vivos y en paralelo sobre el mismo avance. Refactorizan, verifican y corrigen, siempre bajo su dirección. "
  f"Los agentes no cambian el código por su cuenta ni programan solos: así se evitan alucinaciones y desvíos del diseño. Con {N_SUB} suscripciones simultáneas, la eficiencia sube hasta un 400 % frente a trabajar sin agentes (estimación del Área de TI con la experiencia del SPI).")
B([("Programación: ", "el Enterprise IT Operations Head planifica cada etapa, escribe el código y las migraciones y decide cada cambio."),
   ("Refactorización y verificación en paralelo: ", "mientras él programa, los agentes revisan, refactorizan, prueban y proponen correcciones; ninguna se aplica sin su aprobación."),
   ("Suscripciones: ", f"{N_SUB} suscripciones de Anthropic para tener los agentes trabajando a la vez: 2 del plan de mayor capacidad para construcción y refactorización y 3 del plan básico para verificación y documentación. Las proporciona Famproject durante el proyecto (sección 11.4)."),
   ("A cargo del desarrollador hasta la puesta en producción: ", "equipo de cómputo, herramientas y agentes de IA, pruebas de seguridad y servidores en la nube de desarrollo y pruebas. Desde el corte, la producción corre en las cuentas de Famproject."),
   ("Controles: ", "ningún cambio llega a producción sin la revisión y aprobación del Enterprise IT Operations Head, pruebas automáticas en verde y prueba en el ambiente local. El código es estándar (TypeScript y PostgreSQL), queda en el repositorio de Famproject y no depende de la herramienta para funcionar."),
   ("Precedente: ", "el SPI (67 módulos y 377 migraciones) lo construyó una sola persona del Área de TI en unos 12 meses y hoy reemplaza herramientas comerciales (sección 11.3).")])

doc.add_heading("3.2 Forma de trabajo y seguimiento", 2)
B(["Todo el trabajo de desarrollo se hace 100 % fuera del horario laboral; en la jornada no se programa ni se despliega el ERP.",
   "Todo cambio se prueba primero en el ambiente de pruebas local con cuentas de prueba por rol y después pasa a producción.",
   "Las migraciones de base de datos se verifican en Neon antes de cada despliegue.",
   "Pruebas automáticas obligatorias en reglas de inventario, impuestos, crédito y asientos.",
   "Demostración quincenal al dueño del proceso y presentación mensual al General Manager y al Finance Business Operations Head con el avance, los riesgos y la etapa a aceptar.",
   "Acta de aceptación firmada por cada etapa (Anexo A); con ella se paga el bono de esa etapa.",
   "Expediente de validación (GAMP 5, WHO) actualizado en cada etapa (sección 7)."])

# ---------------------------------------------------------------- 4 pantallas
doc.add_heading("4. Diseño funcional en pantallas", 1)
P("Las pantallas de esta sección son el diseño propuesto, con datos de ejemplo. Muestran qué verá cada rol y cómo funcionará cada regla.", italic=True)

doc.add_heading("4.1 Todos los módulos en una sola pantalla", 2)
IMG("diseno_modulos_pagina_completa.png", "Pantalla de inicio: los módulos agrupados en cuatro áreas, con buscador por función; cada rol ve los que puede usar.", width=12.5)

doc.add_heading("4.2 Contabilidad general", 2)
B(["El asistente registra; el jefe contable contabiliza (nunca lo propio).", "Lo contabilizado no se edita ni se borra: se corrige con reversa y motivo.",
   "Numeración consecutiva sin huecos; períodos cerrados que nadie puede tocar.", "Libro diario, mayor y balance de comprobación que siempre cuadran."])
IMG("OQ-ERP-GL-001_02_nuevo_asiento_descuadrado.png", "Registrar un asiento: la diferencia entre debe y haber se ve antes de guardar.", width=13)
IMG("OQ-ERP-GL-002_02_contabilizado_con_numero_y_auditoria.png", "Asiento contabilizado con número e historial de auditoría.", width=13)
IMG("OQ-ERP-RPT-003_01_balance_de_comprobacion.png", "Balance de comprobación.", width=13)
IMG("OQ-ERP-SEC-003_01_jefe_no_contabiliza_lo_propio.png", "Segregación: quien registra no contabiliza.", width=13)

doc.add_heading("4.3 Auxiliares, tesorería, activos y cierre", 2)
IMG("OQ-ERP-AR-001_01_cartera_por_antiguedad.png", "Cartera por antigüedad que cuadra con la cuenta de clientes.", width=13)
IMG("OQ-ERP-TRE-002_02_conciliado_falta_registrar_comision.png", "Conciliación bancaria: el sistema muestra lo que falta registrar.", width=13)
IMG("OQ-ERP-FA-001_02_tabla_de_depreciacion.png", "Activos fijos: tabla de depreciación.", width=13)
IMG("OQ-ERP-CL-001_01_cierre_guiado_noviembre.png", "Cierre mensual guiado: el mes no se cierra mientras falte un control.", width=13)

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
IMG("diseno_ficha_credito.png", "Ficha del cliente: estado de cuenta enviado, excepción vigente y consultas de LabControl.", width=13)
IMG("OQ-LC-CRE-001_01_labcontrol_pedido_bloqueado_por_credito.png", "En LabControl, el laboratorio ve por qué no puede aprobar su pedido.", width=11)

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
IMG("OQ-ERP-RES-003_01_pedido_espera_aprobacion_de_credito.png", "Pedido de un cliente en mora: espera la aprobación del jefe contable con su reserva.", width=13)
doc.add_heading("Venta por equivalencias (determinaciones)", 3)
P("Muchos reactivos vienen en kits o cassettes de N determinaciones que no se pueden separar. Ejemplo: Roche GLUC3, cobas c pack de 800 determinaciones. El usuario escribirá solo las determinaciones que pide el cliente; el sistema calculará:")
T(["Pedido", "Saldo del cliente", "Se despachan", "La factura dice", "Nuevo saldo"], [
    ["2.000 det", "0", "3 kits (2.400 det)", "2.000 det", "400 det"],
    ["1.600 det", "400", "2 kits (1.600 det)", "1.600 det", "400 det"],
    ["300 det", "400", "ningún kit", "300 det", "100 det"],
], [3, 3, 3.5, 3.5, 3.5])
P("El sobrante quedará como saldo del cliente (inventario en poder del cliente, a su costo) y se descontará del siguiente despacho; al cerrar el contrato, el jefe contable lo bonificará con motivo. La equivalencia de un producto no podrá cambiar una vez que tenga pedidos.")
IMG("OQ-ERP-EQ-002_01_pedido_2000_det_vista_previa_3_kits.png", "Pedido de 2.000 determinaciones: se despachan 3 kits y quedan 400 det a favor del cliente.", width=13)
IMG("OQ-ERP-EQ-003_01_siguiente_pedido_usa_el_saldo.png", "El siguiente pedido usa el saldo: solo salen 2 kits.", width=13)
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
IMG("03_pedido_otro_cliente_lista_privado.png", "Mismo pedido para un cliente con la lista Privado: los mismos productos salen a 102,00 y 0,62.", width=13)
IMG("01_lista_publico_ventas.png", "Lista de precios con su vigencia y los clientes que la tienen asignada.", width=13)

doc.add_heading("4.6 Inventario por lote y controles ARCSA", 2)
P("Diseñado según la Res. ARCSA-DE-2026-003-DASP y el instructivo de buenas prácticas de almacenamiento, distribución y transporte (BPADT):")
B(["Todo lote entrará en cuarentena; solo Calidad lo liberará o bloqueará, con motivo.",
   "Sin registro sanitario vigente o sin la autorización del titular para distribuir (Art. 71), no se recibirá ni se despachará el producto.",
   "Todo despacho identificará al cliente destinatario de cada lote.",
   "Las devoluciones entrarán a un área separada desde la que no se despacha; Calidad investigará y decidirá reintegrar o dar de baja, y quien recibe la devolución no la decide.",
   "La trazabilidad del lote mostrará a qué clientes se despachó y qué devolvieron, con una lista exportable para el retiro de mercado."])
IMG("OQ-ERP-ARCSA-001_01_productos_con_estado_sanitario.png", "Productos con su registro sanitario, titular y presentación en determinaciones.", width=13)
IMG("OQ-ERP-ARCSA-001_02_despacho_bloqueado_registro_suspendido.png", "Despacho rechazado: el registro sanitario del producto está suspendido.", width=13)
IMG("OQ-ERP-ARCSA-002_01_trazabilidad_del_lote_para_retiro.png", "Trazabilidad del lote para el retiro de mercado.", width=13)
IMG("OQ-ERP-ARCSA-003_01_devolucion_decision_de_calidad.png", "Devolución: Calidad registra la investigación y decide.", width=13)
IMG("OQ-ERP-INV-005_02_toma_fisica_aprobada_con_ajuste.png", "Toma física: Bodega cuenta, el jefe contable aprueba y la diferencia genera el ajuste.", width=13)

doc.add_heading("4.7 Compras obtenidas del SRI", 2)
P("Las facturas de proveedores no se digitarán: se obtendrán del SRI. El comprobante se identificará por su clave de acceso, que llega en el TXT de comprobantes recibidos o en el código de barras del RIDE, y el sistema consultará el servicio oficial para guardar el XML autorizado, con reintentos automáticos. "
  "Antes de registrar se verificará que el comprador sea Famproject y que el total y el IVA coincidan; con orden de compra se hará la conciliación de tres vías.")
IMG("OQ-ERP-SRI-R-001_02_txt_importado_y_consultado_en_el_sri.png", "Importación del TXT de comprobantes recibidos y consulta al SRI.", width=13)
IMG("OQ-ERP-SRI-AP-003_01_contador_genera_la_retencion.png", "Desde la factura del proveedor, el contador genera el comprobante de retención.", width=13)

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
IMG("03_correccion_reenviada_autorizada_v2.png", "Al aprobar la corrección, el sistema la reenvía y queda autorizada: versión 2, misma clave de acceso.", width=13)
T(["Comprobante", "Origen", "Asiento"], [
    ["Factura (01) y nota de crédito (04)", "Pedido despachado o registro del contador", "Cliente contra ventas e IVA"],
    ["Comprobante de retención (07)", "Factura del proveedor registrada; catálogo de códigos validado por el asesor tributario", "Proveedor contra retenciones por pagar"],
    ["Guía de remisión (06)", "Despacho, con transportista, placa, ruta y lote de cada producto", "Sin asiento"],
    ["Nota de débito (05) y liquidación de compra (03)", "Mismo flujo", "Según el caso"],
], [4.5, 7.5, 4.5])
IMG("OQ-ERP-SRI-AP-002_01_bodega_genera_la_guia_desde_el_despacho.png", "Bodega genera la guía de remisión desde el despacho.", width=13)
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
    ["Centros de costo", "Registrar un gasto o ingreso sin centro de costo en las cuentas que lo exigen; usar un centro inactivo"],
    ["Asistente de soporte", "Que el asistente ejecute una acción sin aprobación humana, apruebe, contabilice, emita comprobantes, borre datos o cambie permisos"],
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

# ---------------------------------------------------------------- 8 fase 7
doc.add_heading("8. Fase 7 · Centros de costo y soporte con asistente de IA", 1)
P(f"La Fase 7 completa el sistema después del corte de Oracle, en el mes {MES_F7}, sin cambiar las 12 etapas. Cubre dos necesidades que el ERP debe tener desde su primer año de operación: saber cuánto cuesta y cuánto deja cada área, sede y contrato, y sostener el sistema en el tiempo sin depender de una sola persona a toda hora.")

doc.add_heading("8.1 Centros de costo", 2)
P("Necesidad: hoy no se ve con facilidad cuánto cuesta y cuánto deja cada área, sede, contrato o equipo en comodato. Sin centros de costo, la rentabilidad de un contrato de comodato o de una sede se arma a mano en hojas de cálculo, fuera del sistema contable.")
T(["Elemento", "Cómo funcionará"], [
    ["Estructura", "Centros por área (comercial, operaciones, logística, servicio técnico, administración), por sede, por contrato (CT-<id>, creado con el contrato) y por equipo en comodato"],
    ["Obligatoriedad", "Cada cuenta de gasto o ingreso define si exige centro de costo; la base de datos rechaza la línea sin él o con un centro inactivo"],
    ["Origen automático", "Facturas, despachos, compras y depreciación de activos heredan el centro del contrato, la sede o el activo, sin digitarlo"],
    ["Prorrateo", "Los gastos comunes (arriendo, servicios, administración) se reparten cada mes con una regla aprobada por el FBOH, en un asiento en borrador que se revisa antes de contabilizar"],
    ["Reportes", "Estado de resultados por centro, presupuesto frente a real y rentabilidad por contrato y por cliente, exportables"],
], [3.5, 13])
P("Desde la Fase 1, el diseño del libro mayor dejará previsto el centro de costo en cada línea de asiento, para que la Fase 7 lo active sin rehacer la contabilidad.", italic=True)

doc.add_heading("8.2 Soporte del sistema", 2)
P("Necesidad: un ERP contable, fiscal y regulado no puede quedar sin soporte después del corte. Un comprobante devuelto por el SRI, un usuario bloqueado o un cierre detenido deben resolverse rápido, con trazabilidad y sin que una sola persona tenga que estar disponible a toda hora.")
T(["Nivel", "Quién", "Qué resuelve", "Disponibilidad"], [
    ["0 · Autoservicio", "Asistente de IA", "Dudas de uso, diagnóstico de errores y propuesta de solución con su evidencia", "A toda hora"],
    ["1 · Área de TI", "Enterprise IT Operations Head", "Aprobación de las acciones propuestas, incidentes, usuarios y permisos, correcciones", "Horario laboral, como parte de sus funciones"],
    ["2 · Terceros", "SRI, proveedor de nube, asesor tributario", "Fallas externas que el Área de TI escala con el diagnóstico listo", "Según cada proveedor"],
], [3, 3.8, 6.4, 3.3])
T(["Prioridad", "Ejemplo", "Primera respuesta", "Solución o plan"], [
    ["Crítica", "No se puede facturar ni despachar", "1 hora laboral", "4 horas laborales"],
    ["Alta", "Un módulo falla para un área", "4 horas laborales", "1 día laboral"],
    ["Media o baja", "Duda de uso, reporte con un dato extraño", "Inmediata con el asistente", "3 días laborales"],
], [2.6, 5.4, 4, 4.5])
P("El soporte lo presta el Área de TI dentro de sus funciones, en horario laboral; no genera bonificación adicional. Fuera de horario, el asistente atiende el nivel 0 y deja los casos críticos listos para la primera hora laboral.", italic=True)

doc.add_heading("8.3 Asistente de soporte con IA: cómo se implementará", 2)
P("El asistente es un agente de IA con permisos altos de lectura y diagnóstico, pero sin poder de ejecución propio: todo lo que cambia datos pasa por una propuesta que una persona aprueba. Así se aprovecha la rapidez de la IA sin el riesgo de que un error, una alucinación o un desvío cambie el sistema.")
T(["Componente", "Diseño"], [
    ["Dónde se usa", "Botón «Ayuda» en cada pantalla del ERP; el asistente recibe la pantalla, el usuario y el error que se ve en ese momento"],
    ["Qué puede leer", "Guías de usuario y reglas del sistema, registro de auditoría, ejecuciones de las automatizaciones, respuestas del SRI y estado de documentos, siempre con los permisos de un usuario técnico propio («asistente_soporte») y con los datos personales enmascarados"],
    ["Qué puede hacer solo", "Explicar, diagnosticar, mostrar la evidencia (registro, error del SRI, regla que bloqueó) y abrir un caso con todo el contexto"],
    ["Qué puede proponer", "Solo acciones de un catálogo cerrado: reintentar un envío al SRI, volver a ejecutar una automatización, desbloquear un usuario, corregir un dato maestro no contable, preparar un asiento de corrección en borrador. Cada propuesta muestra qué cambia, por qué, el riesgo y cómo se revierte"],
    ["Aprobación", "Una persona con el rol correspondiente aprueba o rechaza cada propuesta; las de riesgo alto requieren dos aprobaciones (Área de TI y dueño del proceso). El asistente nunca aprueba ni ejecuta por su cuenta"],
    ["Lo que nunca hará", "Contabilizar, aprobar, emitir comprobantes, reabrir períodos, borrar datos, cambiar permisos, leer secretos o tocar la base de datos directamente. Cada acción aprobada pasa por la misma API y los mismos controles de la base que usa una persona"],
    ["Trazabilidad", "Cada consulta, propuesta, aprobación y ejecución queda en la auditoría con el asistente, quien aprobó, la hora y el resultado"],
    ["Seguridad", "Apagado inmediato por el Área de TI; límite de acciones por día; el texto de documentos y correos se trata como dato, nunca como instrucción; proveedor de IA con contrato de API que no use los datos para entrenar modelos (a confirmar)"],
], [3.5, 13])
doc.add_heading("Validación del asistente", 3)
B(["Se valida como herramienta de apoyo con decisión humana: requisitos, riesgos (FMEA) y pruebas OQ propias en el expediente VAL-ERP.",
   "Pruebas obligatorias: el asistente no ejecuta nada sin aprobación, no puede usar acciones fuera del catálogo, respeta el apagado y no ve datos personales sin enmascarar.",
   "Revisión mensual de las propuestas aprobadas y rechazadas para ajustar el catálogo y medir cuántos casos resuelve sin escalar."])

doc.add_heading("9. Condiciones del desarrollo y de la bonificación", 1)
T(["Condición", "Alcance"], [
    ["Horario 100 % fuera de la jornada", f"{H_DIA} horas diarias, de lunes a viernes, después de la jornada. Los fines de semana y feriados (16 horas) se dedican a FAM LabControl, que se desarrolla en paralelo con sus propias condiciones. El 100 % del desarrollo de FAM ERP (programación, pruebas, documentación, validación y despliegues) se realiza fuera del horario laboral. Ninguna hora de la jornada se destina al proyecto; durante la jornada el Área de TI atiende solo sus actividades habituales (soporte, SPI, infraestructura), para no afectar la operación. Las funciones y responsabilidades del puesto de Enterprise IT Operations Head se cumplen completas durante la jornada de trabajo. Las reuniones con los dueños de proceso (demostraciones y actas) se agendan para no restar tiempo a la operación."],
    ["Costos a cargo del desarrollador", "Hasta la puesta en producción, el Enterprise IT Operations Head cubre con la bonificación el equipo, las herramientas, las pruebas de seguridad y los servidores en la nube. Famproject proporciona las suscripciones de los 5 agentes durante el proyecto: 2 de USD 100 y 3 de USD 20 al mes. Desde el corte, la producción corre en las cuentas de Famproject."],
    ["Alcance cerrado", "La bonificación cubre únicamente las 12 etapas y la Fase 7 descritas en este documento. Cualquier funcionalidad, módulo, integración o cambio que no esté en este documento será un desarrollo diferenciado, con su propio alcance, plazo y bonificación acordados por escrito antes de empezar."],
    ["Salario", "La bonificación es adicional y no forma parte del salario. Por realizarse fuera del horario laboral, el desarrollo no reducirá, reemplazará ni condicionará el salario."],
    ["KPI y otros bonos", "La bonificación no reemplaza ni se descuenta de los KPI, evaluaciones de desempeño u otros bonos o beneficios del puesto, que se siguen midiendo y pagando con sus propias reglas."],
], [3.5, 13])
P("El Enterprise IT Operations Head acepta estas condiciones por escrito en el Anexo B.", bold_prefix="Aceptación: ")

doc.add_heading("10. Decisiones pendientes y responsables", 1)
T(["Decisión", "Responsable"], [
    ["Firma de la propuesta (D1 a D10) y ritmo del proyecto", "General Manager, FBOH"],
    ["Valor final de la bonificación y su tratamiento ante el IESS y el impuesto a la renta (sección 11)", "Wellbeing & Culture Partner, FBOH, General Manager"],
    ["Plan de cuentas, políticas contables, inventario en poder de clientes y castigo de cartera", "Finance Business Operations Head"],
    ["¿Todo pedido pasa por aprobación o solo los de clientes en mora?", "General Manager, Jefe Comercial, FBOH"],
    ["¿Quién prepara la factura: ventas o facturación (contador)?", "FBOH"],
    ["Catálogo de retenciones y certificado de firma electrónica", "Asesor tributario, TI"],
    ["Responsable técnico, responsable del retiro de mercado y tecnovigilancia", "Calidad"],
    ["Días de gracia y cupos de crédito por cliente", "FBOH y Jefe Comercial"],
    ["Integración con el SPI y LabControl", "TI"],
    ["Estructura de centros de costo y regla de prorrateo de gastos comunes", "Finance Business Operations Head"],
    ["Catálogo de acciones del asistente de IA y quién aprueba cada una", "TI, FBOH y General Manager"],
], [11, 5.5])
P("Hasta el corte de Oracle (Fase 6), Oracle seguirá siendo el libro oficial.", bold_prefix="Regla: ")

# ---------------------------------------------------------------- 11 inversión
doc.add_heading("11. Inversión, bonificación y comparativas", 1)
P(f"Famproject recibe un ERP propio, validado y con soporte, por USD {usd(PROY)}: menos de lo que cuesta un año de un solo desarrollador contratado y menos que la sola implementación de SAP Business One u Odoo, que además cobran licencias por usuario cada mes: para 18 usuarios, un solo año de licencias de SAP Business One (USD {usd(SAP_MES * 12)}) cuesta más que todo FAM ERP.")
doc.add_heading("11.1 Lo que Famproject recibe y lo que paga", 2)
T(["Famproject recibe", "Famproject paga"], [
    ["ERP propio con contabilidad, centros de costo, auxiliares, tesorería, activos, facturación electrónica, inventario GxP, compras y ventas (14 etapas)", f"USD {usd(TOTAL)} de bonificación en {MES_F7} meses, solo por etapas aceptadas"],
    ["Los 5 agentes de IA que trabajan en paralelo durante el proyecto", f"USD {SUBS} al mes × {MES_F7} meses = USD {usd(SUBS_P)}"],
    ["Software que queda como activo de la empresa, con usuarios ilimitados", "USD 0 en licencias por usuario"],
    ["Equipo, pruebas de seguridad y servidores hasta la puesta en producción", "USD 0: los cubre el desarrollador con la bonificación"],
    ["Soporte del Área de TI y asistente de IA a toda hora", f"≈ USD {OPER} al mes de operación (infraestructura y consumo del asistente)"],
    [f"Deja de pagar el soporte y la actualización de Oracle (Silver), hoy USD {ORACLE_MES} al mes", f"Ahorro neto ≈ USD {ORACLE_MES - OPER} al mes desde el corte (USD {usd((ORACLE_MES - OPER) * 12)} al año)"],
    ["Validación GAMP 5 y WHO con expediente por fase", "Incluida"],
], [10.5, 6])
doc.add_heading("11.2 Frente a SAP Business One y Odoo", 2)
T(["Opción", "Implementación", f"Licenciamiento mensual ({USUARIOS} usuarios)", "¿Queda como activo de Famproject?"], [
    ["FAM ERP", f"USD {usd(PROY)} (bonificación y suscripciones de los agentes; incluye equipo, pruebas de seguridad, nube hasta producción, centros de costo y asistente de IA)", f"No aplica: sin licencias por usuario; solo operación (≈ USD {OPER} al mes)", "Sí: código, base de datos y documentación propios, en el repositorio y las cuentas de Famproject"],
    ["SAP Business One", f"USD {usd(SAP)} (cotización)", f"USD {usd(SAP_MES)} al mes (USD {usd(SAP_MES * 12)} al año), mientras se use", "No: solución SaaS; al dejar de pagar no queda software"],
    ["Odoo", f"USD {usd(ODOO)} (cotización)", f"USD {usd(ODOO_MES)} al mes (USD {usd(ODOO_MES * 12)} al año), mientras se use", "No: solución SaaS; al dejar de pagar no queda software"],
], [3, 4.5, 4.5, 4.5])
P(f"Solo en implementación, y antes de pagar una sola suscripción, FAM ERP cuesta USD {usd(SAP - PROY)} menos que SAP Business One ({pct(SAP - PROY, SAP)} menos) y USD {usd(ODOO - PROY)} menos que Odoo ({pct(ODOO - PROY, ODOO)} menos). "
  f"Después vienen las licencias: USD {usd(SAP_MES * 12)} al año en SAP Business One y USD {usd(ODOO_MES * 12)} en Odoo para {USUARIOS} usuarios, que se repiten todos los años y crecen con cada usuario nuevo. En FAM ERP el gasto anual es solo la operación (≈ USD {usd(ANUAL_2)}), sin importar cuántos usuarios lo usen. "
  "Lo que se paga por SAP Business One u Odoo es un gasto de uso: no deja un software que Famproject posea. FAM ERP sí queda como un activo propio, que el Finance Business Operations Head puede registrar como activo intangible según la NIC 38.")
doc.add_heading("11.3 Frente a contratar desarrolladores", 2)
P(f"Famproject solo paga la bonificación y las suscripciones de los agentes. Todo el proyecto, con sus 14 etapas, cuesta USD {usd(PROY)}. Un solo desarrollador a 8 horas diarias (≈ USD {usd(SUELDO)} al mes) costaría ≈ USD {usd(EMPLEADO)} al año con aporte patronal y décimos: USD {usd(EMPLEADO - PROY)} más que todo el proyecto, y sin herramientas. "
  "Aun con dos desarrolladores contratados durante 12 meses no se garantizaría salir a producción con un ERP contable, fiscal y regulado como este. Lo que se propone es posible gracias a la metodología de agentes en paralelo (sección 3.1), la misma con la que una sola persona construyó el SPI, que hoy reemplaza herramientas por ≈ USD 40.700 al año.")
T(["Opción", "Costo para Famproject", "Plazo", "¿Garantiza la puesta en producción?"], [
    ["FAM ERP (propuesta)", f"USD {usd(PROY)}, con agentes, equipo, pruebas de seguridad, nube, centros de costo y asistente de IA", f"{MES_F7} meses", "Sí: cada etapa se paga solo cuando se acepta"],
    ["1 desarrollador contratado, 12 meses", f"≈ USD {usd(EMPLEADO)} (sueldo, aporte patronal y décimos), más herramientas", "12 meses", "No"],
    ["2 desarrolladores contratados, 12 meses", f"≈ USD {usd(EMPLEADO * 2)}, más herramientas", "12 meses", "No garantizada"],
    ["Equipo tradicional de 3 desarrolladores", "≈ USD 129.600 (≈ USD 8.100 al mes con cargas sociales, 16 meses)", "16 meses", "Con riesgo de plazo y costo"],
], [4.2, 5.5, 2, 4.8])
P(f"Referencia de cargas: aporte patronal de 12,15 %, décimo tercero y décimo cuarto (SBU USD {SBU}); el Wellbeing & Culture Partner confirma los valores.", italic=True)
doc.add_heading("11.4 Inversión y costo", 2)
T(["Concepto", f"Proyecto ({MES_F7} meses)", "Desde el segundo año (por año)"], [
    ["Bonificación de las 12 etapas", f"USD {usd2(BONOS)} ({len(STAGES)} × USD {usd2(BONO_ETAPA)})", "No aplica"],
    ["Bonificación de la Fase 7", f"USD {usd2(BONO_F7)} (2 etapas)", "No aplica"],
    ["Agentes de IA (2 suscripciones de USD 100 y 3 de USD 20)", f"USD {SUBS} al mes × {MES_F7} meses = USD {usd(SUBS_P)}, a cargo de Famproject", "No aplica"],
    ["Equipo, herramientas y pruebas de seguridad", "Incluidos en la bonificación (a cargo del desarrollador)", "No aplica"],
    ["Servidores en la nube hasta la puesta en producción", "Incluidos en la bonificación", "No aplica"],
    ["Infraestructura de producción (Cloud Run, Neon, Secret Manager)", f"Desde el corte: ≈ USD {INFRA} al mes", f"≈ USD {usd(INFRA * 12)}"],
    ["Consumo del asistente de IA (API)", f"Desde el mes {MES_F7}: ≈ USD {IA} al mes, con tope mensual", f"≈ USD {usd(IA * 12)}"],
    ["Licencias por usuario", "No aplica (sistema propio)", "No aplica"],
    ["Total", f"USD {usd(PROY)} de proyecto; ≈ USD {usd(ANUAL_1)} el primer año", f"≈ USD {usd(ANUAL_2)} (≈ USD {usd(ANUAL_2 / 12)} al mes)"],
], [5.5, 5.5, 5.5])
T(["Comparación a 5 años", "Cálculo", "Costo", "¿Queda como activo?"], [
    ["FAM ERP", f"USD {usd(PROY)} de proyecto + operación (≈ USD {OPER} al mes)", f"≈ USD {usd(CINCO)}", "Sí"],
    ["Odoo", f"USD {usd(ODOO)} + USD {ODOO_MES} × 60 meses", f"USD {usd(ODOO5)}", "No"],
    ["SAP Business One", f"USD {usd(SAP)} + USD {usd(SAP_MES)} × 60 meses", f"USD {usd(SAP5)}", "No"],
    ["Seguir con Oracle (Silver), sin las capacidades nuevas", f"USD {ORACLE_MES} × 60 meses de soporte y actualización", f"USD {usd(ORACLE5)}", "No"],
], [4.4, 6.3, 2.8, 3])
P(f"A 5 años, FAM ERP cuesta {pct(SAP5 - CINCO, SAP5)} menos que SAP Business One (USD {usd(SAP5 - CINCO)} de ahorro) y {pct(ODOO5 - CINCO, ODOO5)} menos que Odoo (USD {usd(ODOO5 - CINCO)}). "
  f"También cuesta menos que solo seguir pagando el soporte de Oracle: al reemplazarlo, el ahorro neto de ≈ USD {ORACLE_MES - OPER} al mes recupera la inversión en unos {round(PROY / (ORACLE_MES - OPER))} meses desde el corte. "
  "Conviene confirmar si las cotizaciones de SAP Business One y Odoo incluyen los complementos para alquiler y comodato y las adaptaciones a ARCSA, que FAM ERP trae de origen.")
P("Valores referenciales en USD; licencias cotizadas para 18 usuarios, sin aumentos anuales. Si se mantiene una consulta del histórico de Oracle después del corte, se descuenta de su ahorro. La infraestructura y el consumo del asistente se ajustan con el consumo real y se vigilan con alertas de presupuesto. El Enterprise IT Operations Head y los dueños de proceso ya son personal de la empresa y aparecen en todos los escenarios, por eso no se suman.", italic=True)

doc.add_heading("11.5 Bonificación", 2)
P(f"Criterio: la bonificación se paga por cumplimiento, no por tiempo: USD {usd(TOTAL)} divididos entre las {N_ETAPAS} etapas, es decir USD {usd2(BONO_ETAPA)} por cada etapa aceptada (la etapa 14, USD {usd2(BONO_ULT)}, ajusta el redondeo). El total es menor que el sueldo de un año de un solo desarrollador y no cambia con el plazo. Se reconocen las horas fuera del horario laboral de lunes a viernes, después de la jornada; los fines de semana y feriados quedan para FAM LabControl. En el ritmo propuesto equivale a ≈ USD {tar()} la hora, menos de un tercio de lo que cuesta una hora de desarrollo en el Ecuador. "
  f"Las 12 etapas suman USD {usd2(BONOS)} y las 2 de la Fase 7, USD {usd2(BONO_F7)}. Con la bonificación, el Enterprise IT Operations Head cubre el equipo, las pruebas de seguridad y los servidores en la nube hasta la puesta en producción. Las suscripciones de los agentes las paga Famproject, por eso el ritmo propuesto también le ahorra la mitad de ese costo.")
T(["Ritmo", "Horas diarias", "Etapas al mes (bono equivalente)", "Suscripciones (a cargo de Famproject)", "Plazo de las 12 etapas", "Total de las 12 etapas"], [
    ["Base", f"{H_DIA_BASE} h", f"1 (≈ USD {usd(BONO_ETAPA)})", f"USD {SUBS} al mes × 12 = USD {usd(SUBS * 12)}", "12 meses", f"USD {usd2(BONOS)}"],
    ["Propuesto (mitad del tiempo)", f"{H_DIA} h", f"2 (≈ USD {usd(BONO_ETAPA * 2)})", f"USD {SUBS} al mes × {MESES} = USD {usd(SUBS * MESES)}", f"{MESES} meses", f"USD {usd2(BONOS)}"],
], [3.4, 2, 2.4, 4, 2, 2.7])
rows = [[str(n), f.split(" · ")[0], e, a, str(MES(n)) if n <= len(STAGES) else str(MES_F7), f"USD {usd2(BONO_ULT if n == N_ETAPAS else BONO_ETAPA)}"] for n, f, e, a in STAGES + STAGES_F7]
rows.append(["Total", "", f"{N_ETAPAS} etapas", "", "", f"USD {usd2(TOTAL)}"])
T(["Etapa", "Fase", "Entregable que se acepta", "Firma el acta", "Mes previsto", "Bono"], rows, [1.2, 1.1, 8, 2.8, 1.5, 2])
P("El bono de cada etapa se paga en el rol del mes en que el área firma su acta de aceptación (Anexo A). Si una etapa se acepta antes, se paga antes; si se retrasa, se paga cuando se acepte. La empresa nunca paga una etapa que no esté aceptada. "
  "El Wellbeing & Culture Partner, el Finance Business Operations Head y el General Manager fijan el valor final.")
doc.add_heading("Condiciones para pagar un bono", 3)
B([("Acta de aceptación ", "firmada por el dueño del proceso del área (Anexo A). El bono se paga en el rol del mes en que se firma el acta."),
   ("Garantía de 30 días: ", "si en los 30 días siguientes al acta aparece un incidente crítico atribuible a una etapa, su corrección es prioritaria y el bono de la etapa siguiente no se paga hasta que quede resuelto."),
   ("Validación especializada: ", "del Finance Business Operations Head o del Quality and Process Analyst / Regulatory Specialist cuando la etapa es fiscal, contable o regulada."),
   ("Retrasos: ", "si la entrega se retrasa más de un 25 % sobre el plan por causas internas, el bono se reduce como máximo un 20 % (se paga al menos el 80 %). Los retrasos por decisiones pendientes del General Manager o por terceros (SRI, asesor tributario, auditor) no penalizan."),
   ("Criterios de aceptación objetivos: ", "pruebas automáticas al 100 % (también en orden aleatorio), recorrido en pantalla con capturas y expediente de validación de la etapa.")])
P("El Wellbeing & Culture Partner debe validar el tratamiento de estos bonos ante el IESS y el impuesto a la renta (en general son ingresos gravados y aportables), formalizarlos en una política escrita y, si corresponde, en una adenda al contrato.")
PAGE()

# ---------------------------------------------------------------- 12 aprobación
doc.add_heading("12. Aprobación del documento", 1)
P(f"Con su firma, los responsables aprueban el alcance, las fases 0 a 7, las decisiones D1 a D10, el plazo de {MESES} meses para las 12 etapas y el mes {MES_F7} para la Fase 7, la inversión y la bonificación (sección 11) y sus condiciones (sección 9): desarrollo 100 % fuera del horario laboral, suscripciones de los 5 agentes a cargo de la empresa durante el proyecto, alcance cerrado (lo nuevo será un desarrollo diferenciado) y sin afectar el salario, los KPI ni otros bonos, aceptadas por el Enterprise IT Operations Head en el Anexo B. El desarrollo empieza después de la última firma.")
SIGN([["Elaboró", "Rafael Ortiz", "Enterprise IT Operations Head", "", ""],
      ["Revisó", "Alexandra Molina", "Finance Business Operations Head", "", ""],
      ["Validó la bonificación", "Evelyn Revelo", "Wellbeing & Culture Partner", "", ""],
      ["Aprobó", "Pamela Altamirano", "General Manager", "", ""]])
P("Observaciones de la aprobación:")
for _ in range(3): P("_" * 82)
PAGE()

# ---------------------------------------------------------------- anexo A
doc.add_heading("Anexo A · Acta de aceptación de etapa", 1)
P("Una por cada etapa (14 en total). Con esta acta firmada, la etapa se da por aceptada y su bono se paga en el rol del mes de la firma, en las condiciones de las secciones 9 y 11.5.", italic=True)
T(["Dato", "Valor"], [
    ["Etapa y fase", ""], ["Fecha de entrega", ""], ["Fin de la garantía de 30 días", ""], ["Versión del expediente de validación", ""],
    ["Pruebas automáticas", "______ de ______ aprobadas (orden aleatorio: sí / no)"],
    ["Recorrido en pantalla con capturas", "Sí / No · referencia: ______"],
    ["Observaciones críticas abiertas", "Ninguna / detalle: ______"],
    ["Resultado", "Aceptada / Aceptada con observaciones menores / No aceptada"],
    ["Retraso sobre el plan por causas internas", "No / Sí: ______ % (reducción máxima del bono: 20 %)"],
    ["Bono autorizado (USD)", f"USD {usd2(BONO_ETAPA)} (etapa 14: USD {usd2(BONO_ULT)}), menos la reducción por retraso si corresponde: ______"],
], [5.5, 11])
P("Observaciones:")
for _ in range(3): P("_" * 82)
SIGN([["Entregó", "Rafael Ortiz", "Enterprise IT Operations Head", "", ""],
      ["Dueño del proceso", "", "", "", ""],
      ["Aceptó", "Alexandra Molina", "Finance Business Operations Head", "", ""]])

PAGE()
# ---------------------------------------------------------------- anexo B
doc.add_heading("Anexo B · Aceptación de las condiciones de trabajo", 1)
P("Yo, Rafael Ortiz, Enterprise IT Operations Head de Famproject, declaro que conozco y acepto de forma libre y voluntaria las siguientes condiciones de trabajo para el desarrollo de FAM ERP:")
T(["Condición", "Lo que acepto"], [
    ["Horario", f"{H_DIA} horas diarias de lunes a viernes, después de la jornada laboral, durante los {MESES} meses de las 12 etapas y el mes {MES_F7} de la Fase 7. Los fines de semana y feriados (16 horas) los dedico a FAM LabControl, que se desarrolla en paralelo con su propia propuesta"],
    ["Jornada laboral", "Cumplo todas las funciones y responsabilidades de mi cargo durante el horario de oficina. Ninguna hora de la jornada se usa para el proyecto, salvo las demostraciones y la firma de actas acordadas con los dueños de proceso"],
    ["Bonificación", "La bonificación por etapa aceptada de la sección 11.5 es el reconocimiento de este esfuerzo. Es adicional al salario y no reemplaza ni afecta los KPI, las evaluaciones ni otros bonos del cargo (sección 9)"],
    ["Costos a mi cargo", "Hasta la puesta en producción cubro con la bonificación el equipo de cómputo, las herramientas, las pruebas de seguridad y los servidores en la nube de desarrollo y pruebas. Famproject proporciona las suscripciones de los 5 agentes de IA durante el proyecto"],
    ["Alcance y propiedad", "La bonificación cubre solo las 14 etapas de este documento; lo nuevo será un desarrollo diferenciado. El código, la documentación y los datos son propiedad de Famproject"],
    ["Carga y prioridades", "La carga se revisa en cada presentación mensual; si excede lo previsto, se reprograma el alcance y no se alargan las horas. Ante una urgencia de la operación, la operación tiene prioridad"],
], [3.5, 13])
P("Esta aceptación no implica renuncia a ninguno de los derechos que reconocen la Constitución y el Código del Trabajo. El Wellbeing & Culture Partner valida que estas condiciones y el tratamiento de la bonificación cumplan la normativa laboral y tributaria vigente antes de la firma.", italic=True)
SIGN([["Acepta", "Rafael Ortiz", "Enterprise IT Operations Head", "", ""],
      ["Toma conocimiento", "Evelyn Revelo", "Wellbeing & Culture Partner", "", ""]])

doc.save(OUT)
print(OUT)
