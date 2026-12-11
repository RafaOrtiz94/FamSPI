"""Genera el documento del proyecto FAM ERP con las capturas del prototipo.
Uso: python gen_proyecto.py   → ../FAM-ERP_Proyecto_Prototipo_v0.6.docx
Las capturas se toman de ../validacion/evidencias/fase1 (las mismas de la OQ preliminar; no se editan)."""
from pathlib import Path
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

HERE = Path(__file__).resolve().parent
EV = HERE.parent / "validacion" / "evidencias" / "fase1"
EV2 = HERE.parent / "validacion" / "evidencias" / "fase2"
EV3 = HERE.parent / "validacion" / "evidencias" / "fase3"
EV4 = HERE.parent / "validacion" / "evidencias" / "fase4"
EV5 = HERE.parent / "validacion" / "evidencias" / "fase5"
EVA = HERE.parent / "validacion" / "evidencias" / "automatizaciones"
OUT = HERE.parent / "FAM-ERP_Proyecto_Prototipo_v0.6.docx"
BLUE = RGBColor(0x1E, 0x40, 0xAF)

doc = Document()
st = doc.styles["Normal"]; st.font.name = "Arial"; st.font.size = Pt(10.5)
for lvl, size in ((1, 17), (2, 13), (3, 11)):
    h = doc.styles[f"Heading {lvl}"]; h.font.name = "Arial"; h.font.size = Pt(size); h.font.color.rgb = BLUE
    rf = h.element.get_or_add_rPr().get_or_add_rFonts()
    for k in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"): rf.set(qn(k), "Arial")
    for k in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"): rf.attrib.pop(qn(k), None)
sec = doc.sections[0]; sec.page_width, sec.page_height = Cm(21), Cm(29.7)
for s in ("left_margin", "right_margin"): setattr(sec, s, Cm(2))
hp = sec.header.paragraphs[0]; hp.text = "FAM ERP · Proyecto y prototipo · Uso interno"; hp.runs[0].font.size = Pt(8)


def bg(cell, hex_):
    tcPr = cell._tc.get_or_add_tcPr(); shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hex_); tcPr.append(shd)


def P(text, bold_prefix=None, italic=False, size=None):
    p = doc.add_paragraph()
    if bold_prefix: r = p.add_run(bold_prefix); r.bold = True
    r = p.add_run(text); r.italic = italic
    if size: r.font.size = Pt(size)
    return p


def B(items):
    for it in items:
        p = doc.add_paragraph(style="List Bullet")
        if isinstance(it, tuple): r = p.add_run(it[0]); r.bold = True; p.add_run(it[1])
        else: p.add_run(it)


def T(header, rows, widths):
    t = doc.add_table(rows=1 + len(rows), cols=len(header)); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER; t.autofit = False
    for j, w in enumerate(widths):
        t.columns[j].width = Cm(w)
    for i, row in enumerate([header] + rows):
        for j, v in enumerate(row):
            c = t.cell(i, j); c.width = Cm(widths[j]); c.text = ""
            r = c.paragraphs[0].add_run(str(v)); r.font.size = Pt(9)
            if i == 0: bg(c, "1E40AF"); r.bold = True; r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)
            elif i % 2 == 0: bg(c, "EEF2FB")
    doc.add_paragraph()


def IMG(name, caption, width=15.5):
    doc.add_picture(str(next(d for d in (EV5, EV4, EVA, EV3, EV2, EV) if (d / name).exists()) / name), width=Cm(width))
    p = doc.add_paragraph(); r = p.add_run(caption); r.italic = True; r.font.size = Pt(9); r.font.color.rgb = RGBColor(0x47, 0x55, 0x69)


def PAGE():
    # El salto va al final del último párrafo: si la página ya está llena, no se genera una página en blanco
    doc.paragraphs[-1].add_run().add_break(WD_BREAK.PAGE)


# ---------------------------------------------------------------- portada
for _ in range(6): doc.add_paragraph()
p = doc.add_paragraph(); r = p.add_run("FAM ERP"); r.bold = True; r.font.size = Pt(34); r.font.color.rgb = BLUE
p = doc.add_paragraph(); r = p.add_run("Proyecto y prototipo funcional"); r.font.size = Pt(16)
p = doc.add_paragraph(); r = p.add_run("Aplicación propia de Famproject, separada del SPI, en modo SaaS de una sola empresa"); r.font.size = Pt(11)
doc.add_paragraph()
T(["Dato", "Valor"], [
    ["Versión", "0.6 · 22 de noviembre de 2026 (agrega la Fase 5: compras obtenidas del SRI, órdenes de compra y ventas)"],
    ["Estado", "Prototipo previo a la aprobación de la propuesta FAM-ERP v1.5 (D1 a D10 sin firmar)"],
    ["Datos", "Ficticios, solo en el ambiente local. Oracle sigue siendo el libro oficial"],
    ["Expediente de validación", "VAL-ERP Paquete v0.6 (ejecución preliminar)"],
    ["Clasificación", "Uso interno"],
], [4.5, 12])
PAGE()

# ---------------------------------------------------------------- 1
doc.add_heading("1. Resumen", 1)
P("Este documento presenta el proyecto FAM ERP y el prototipo funcional de su primer módulo, la contabilidad general. "
  "El prototipo existe para que los aprobadores vean cómo funcionaría el sistema antes de firmar la propuesta: no está en producción, "
  "no se conecta a Oracle ni al SPI y usa datos inventados.")
B([("Qué es: ", "un ERP propio para Famproject, que empieza por la contabilidad y luego suma auxiliares, tesorería, activos fijos, SRI, inventario por lote, compras y ventas."),
   ("Dónde vive: ", "en un repositorio y un despliegue propios (fam-erp), separados del SPI. Un fallo o un despliegue de uno no afecta al otro."),
   ("Cómo se entra: ", "una pantalla de inicio con todos los módulos del ERP como iconos grandes. Cada módulo indica si está disponible, si el rol no tiene acceso o en qué fase llega."),
   ("Qué ya funciona en el prototipo: ", "las compras obtenidas del SRI por el TXT y la clave del RIDE, las órdenes de compra con conciliación de tres vías y el ciclo de ventas hasta la factura (Fase 5), el inventario por lote (Fase 4) y 13 automatizaciones con avisos, un avance parcial de la Fase 3 (factura y nota de crédito electrónicas hasta el XML sin firma, con su asiento automático), la contabilidad general (asientos con revisión, reversa, períodos, libros y balance) y la Fase 2 completa en su núcleo: cuentas por cobrar y por pagar con antigüedad y cruces, auxiliar de empleados, tesorería con conciliación bancaria y flujo de caja, activos fijos con depreciación, cierre mensual guiado y estados financieros."),
   ("Qué lo hace confiable: ", "las reglas contables (partida doble, inmutabilidad, períodos cerrados, numeración, segregación de funciones) las impone la base de datos, no solo el programa."),
   ("Qué falta y no depende de TI: ", "el plan de cuentas oficial, las políticas y las reglas de asiento, que define y firma el Finance Business Operations Head en la Fase 0.")])
doc.add_heading("Cifras del prototipo", 2)
T(["Indicador", "Valor"], [
    ["Pruebas automáticas", "79 de 79 pasan, también en 6 órdenes aleatorios"],
    ["Pantallas capturadas en los recorridos", "106 (Fases 1 a 5 y automatizaciones)"],
    ["Módulos del ERP en la pantalla de inicio", "16 en 4 áreas (15 disponibles en el prototipo)"],
    ["Automatizaciones programadas", "13, más 2 inmediatas, con avisos por rol"],
    ["Requisitos con criterio de aceptación", "87 (53 críticos)"],
    ["Defectos encontrados y corregidos", "10 (4 mayores, 6 menores), registrados como DEV-ERP-001 a 010"],
    ["Asientos contabilizados por quien los registró", "0 (lo impide la base)"],
], [10, 6.5])
PAGE()

# ---------------------------------------------------------------- 2
doc.add_heading("2. Arquitectura: aparte del SPI", 1)
P("FAM ERP usa el mismo stack que FAM LabControl y la misma infraestructura que ya opera el SPI. Se integra con el SPI solo por API, por ejemplo para generar los asientos de los viáticos aprobados.")
T(["Capa", "Tecnología", "Notas"], [
    ["Web", "React 19 + Vite + Tailwind 4", "Pensada para escritorio y adaptable; en español"],
    ["API", "Express 5 + TypeScript (Node 24)", "Servicio propio en Cloud Run"],
    ["Base de datos", "PostgreSQL (Neon)", "Base propia, separada de la del SPI; controles contables en disparadores"],
    ["Secretos", "Google Secret Manager", "Nunca en el repositorio"],
    ["Integración", "API entre servicios", "Ningún sistema lee la base del otro"],
    ["Oracle", "Puente desde AuditERP, solo lectura", "Durante la convivencia, con conciliación diaria (Fase 1)"],
], [3.2, 5.3, 8])

# ---------------------------------------------------------------- 3
doc.add_heading("3. Fases", 1)
P("Las fases son las de la propuesta v1.5. El orden es obligatorio: primero la contabilidad. Las duraciones cuentan desde la firma y dependen del ritmo elegido en la decisión D10.")
T(["Fase", "Contenido", "Duración (base / acelerado)", "Estado del prototipo"], [
    ["0 · Diseño contable", "Plan de cuentas, políticas, reglas de asiento, acceso a Oracle", "4 sem. / 2 sem.", "Parte técnica lista; parte contable pendiente (FBOH)"],
    ["1 · Contabilidad general", "Asientos, períodos, libros, saldos iniciales, interfaz con Oracle, viáticos", "2 meses / 1 mes", "Núcleo construido y probado; interfaz y saldos pendientes"],
    ["2 · Auxiliares, tesorería, activos", "Partidas abiertas, bancos, depreciación, cierre y estados financieros", "2 meses / 1 mes", "Núcleo construido y probado; saldos abiertos desde Oracle y bajas de activos pendientes"],
    ["Puerta contable", "Cierres en paralelo con Oracle sin diferencias", "2 meses", "–"],
    ["3 · Fiscal SRI", "Comprobantes electrónicos, retenciones, ATS", "1,5 meses / en paralelo", "Prototipo parcial: factura y nota de crédito hasta el XML sin firma"],
    ["4 · Inventario por lote (GxP)", "Lotes, vencimientos, toma física", "2,5 meses / en paralelo", "Núcleo construido y probado; validación GxP con Calidad diferida"],
    ["5 · Compras, ventas y despacho", "Órdenes, facturación, despacho por lote", "2 meses / meses 5,5 a 6", "Núcleo construido y probado contra un SRI simulado; SRI real, NC y retenciones recibidas e importaciones diferidas"],
    ["6 · Corte de Oracle", "El ERP pasa a ser el libro oficial", "1 mes", "Requiere Oracle real: se hace en producción"],
], [3.6, 5.6, 3.3, 4])
P("Cada fase cierra con pruebas automáticas, un recorrido en pantalla con capturas, el registro de la fase en el expediente de validación y un acta firmada por el dueño del proceso.")
PAGE()

# ---------------------------------------------------------------- 4
doc.add_heading("4. El prototipo en pantallas", 1)
P("Capturas del recorrido del 22/11/2026 sobre la compilación de producción, con los usuarios de prueba. La franja amarilla superior recuerda en todas las pantallas que se trata de un prototipo con datos ficticios y un plan de cuentas en borrador.", italic=True)

doc.add_heading("4.1 Todos los módulos en una sola pantalla", 2)
P("Al ingresar, cada persona ve los 16 módulos del ERP como iconos grandes, agrupados en cuatro áreas, con un buscador por módulo o función. "
  "Los módulos disponibles se abren directamente; los demás muestran en qué fase llegan. Los módulos que tocan dispositivos médicos llevan la marca GxP.")
IMG("OQ-ERP-UI-002_01_modulos_con_iconos_grandes.png", "Pantalla de inicio del jefe contable: módulos de finanzas y contabilidad.")
PAGE()
IMG("OQ-ERP-UI-002_01b_modulos_pagina_completa.png", "Los 16 módulos: finanzas y contabilidad, inventario y operaciones, compras y ventas, control y administración.", width=12.5)
PAGE()
P("Un módulo que aún no está construido abre una ficha con lo que hará, de qué depende y cómo se valida. A propósito no muestra datos de ejemplo, para no dar la impresión de que ya funciona.")
IMG("OQ-ERP-UI-002_04_ficha_modulo_por_construir_inventario.png", "Ficha del módulo Inventario por lote (Fase 4, GxP).")
IMG("OQ-ERP-UI-002_05_buscar_funcion.png", "El buscador encuentra el módulo por su función: “retenciones” lleva a Facturación electrónica y SRI.")
PAGE()
IMG("OQ-ERP-UI-002_03_modulos_vista_ti_contabilidad_sin_acceso.png", "Vista del administrador de TI: Contabilidad aparece sin acceso para su rol; Usuarios y seguridad sí está disponible.", width=12.5)
PAGE()
IMG("OQ-ERP-UI-002_06_tablet_modulos.png", "La misma pantalla en una tablet.", width=11)
IMG("OQ-ERP-UI-002_02_contabilidad_con_acceso_a_todos_los_modulos.png", "Dentro de Contabilidad, el menú lateral vuelve a todos los módulos.")
PAGE()

doc.add_heading("Mapa de módulos", 3)
T(["Área", "Módulo", "Fase", "Estado en el prototipo"], [
    ["Finanzas", "Contabilidad general", "1", "Disponible"],
    ["Finanzas", "Cuentas por cobrar", "2", "Disponible"],
    ["Finanzas", "Cuentas por pagar", "2", "Disponible"],
    ["Finanzas", "Tesorería y bancos", "2", "Disponible"],
    ["Finanzas", "Activos fijos", "2", "Disponible"],
    ["Finanzas", "Cierre y estados financieros", "2", "Disponible"],
    ["Finanzas", "Auxiliar de empleados", "2", "Disponible"],
    ["Finanzas", "Facturación electrónica y SRI", "3", "Prototipo parcial"],
    ["Inventario y operaciones", "Productos y maestros", "4", "Disponible"],
    ["Inventario y operaciones", "Inventario por lote (GxP)", "4", "Disponible"],
    ["Compras y ventas", "Compras e importaciones", "5", "Por construir"],
    ["Compras y ventas", "Ventas y pedidos", "5", "Por construir"],
    ["Compras y ventas", "Despacho y logística (GxP)", "5", "Por construir"],
    ["Control y administración", "Integraciones (Oracle y SPI)", "1", "Por construir"],
    ["Control y administración", "Auditoría", "1", "Disponible"],
    ["Control y administración", "Usuarios y seguridad", "1", "Disponible"],
], [4.2, 6, 1.5, 4.8])
P("Nómina y talento humano no forman parte de la propuesta v1.5. Si se quieren dentro del ERP, se agregan como un cambio de alcance aprobado.", italic=True)
PAGE()

doc.add_heading("4.2 Ingreso seguro", 2)
P("Cada persona entra con su usuario. El jefe contable y el administrador de TI usan doble factor con una app de autenticación; tras cinco intentos fallidos la cuenta se bloquea quince minutos.")
IMG("OQ-ERP-SEC-001_01_ingreso.png", "Pantalla de ingreso.")
IMG("OQ-ERP-SEC-002_01_jefe_configura_doble_factor.png", "Primer ingreso del jefe contable: configura el doble factor (cuenta de demostración local).")
PAGE()

doc.add_heading("4.3 Inicio de contabilidad por rol", 2)
P("El jefe contable ve primero lo que tiene que revisar; el contador ve sus borradores. Los dos ven si el libro cuadra.")
IMG("OQ-ERP-UI-001_01_inicio_jefe_contable.png", "Inicio del jefe contable: 2 borradores por contabilizar, 10 asientos contabilizados, el libro cuadra.")
IMG("OQ-ERP-UI-001_02_inicio_contador.png", "Inicio del contador.")
PAGE()

doc.add_heading("4.4 Registrar un asiento", 2)
P("El formulario suma el debe y el haber mientras se escribe, acepta coma o punto decimal y avisa si falta un centro de costo. Un asiento descuadrado se puede guardar como borrador, pero nunca contabilizar.")
IMG("OQ-ERP-GL-001_02_nuevo_asiento_descuadrado.png", "Asiento con una diferencia de 36,00: el sistema la muestra antes de guardar.")
IMG("OQ-ERP-GL-001_03_nuevo_asiento_cuadrado.png", "Corregido: debe = haber.")
PAGE()

doc.add_heading("4.5 Revisión y contabilización", 2)
P("Quien registra no contabiliza. El jefe contable revisa el borrador de otra persona y lo contabiliza; recién entonces recibe su número consecutivo y queda inmutable. El historial muestra quién hizo cada paso.")
IMG("OQ-ERP-GL-002_01_borrador_listo_para_contabilizar.png", "Borrador registrado por el asistente contable, listo para que el jefe lo contabilice.")
IMG("OQ-ERP-GL-002_02_contabilizado_con_numero_y_auditoria.png", "Contabilizado: número DIARIO-2026-000004, inmutable, con historial de auditoría.")
PAGE()
IMG("OQ-ERP-SEC-003_01_jefe_no_contabiliza_lo_propio.png", "Si el jefe contable registra un asiento, otra persona con su rol debe contabilizarlo: no aparece el botón y la base lo rechazaría.")

doc.add_heading("4.6 Corregir con reversa", 2)
P("Un asiento contabilizado no se edita ni se borra. Se corrige con una reversa que invierte exactamente sus líneas, exige un motivo y queda enlazada al original.")
IMG("OQ-ERP-GL-003_02_reversa_con_motivo_en_auditoria.png", "Reversa de BANCOS-2026-000002 con su motivo en la auditoría.")
PAGE()

doc.add_heading("4.7 Períodos", 2)
P("En un período cerrado no se contabiliza nada. Para cerrarlo no deben quedar borradores; reabrirlo exige un motivo.")
IMG("OQ-ERP-PER-001_01_periodos_2026.png", "Ejercicio 2026: enero a octubre cerrados, noviembre y diciembre abiertos, período 13 de cierre anual.")
IMG("OQ-ERP-PER-001_02_rechazo_periodo_cerrado.png", "Intento de contabilizar en octubre (cerrado): la base lo rechaza.")
PAGE()

doc.add_heading("4.8 Libros y reportes", 2)
P("Libro diario, libro mayor con saldo corrido y balance de comprobación con subtotales y control de cuadre. Todos se exportan a CSV y se imprimen.")
IMG("OQ-ERP-RPT-001_01_libro_diario.png", "Libro diario de noviembre de 2026.")
IMG("OQ-ERP-RPT-002_01_libro_mayor_bancos.png", "Libro mayor de la cuenta bancaria con saldo inicial y saldo corrido.")
PAGE()
IMG("OQ-ERP-RPT-003_01_balance_de_comprobacion.png", "Balance de comprobación: cuadra en el período y en el acumulado.", width=13.5)
PAGE()

doc.add_heading("4.9 Plan de cuentas, auditoría y usuarios", 2)
IMG("OQ-ERP-COA-001_01_plan_de_cuentas_borrador.png", "Plan de cuentas jerárquico (borrador del prototipo): naturaleza, cuentas de control, centro de costo y cuentas con movimientos protegidas.")
IMG("OQ-ERP-AUD-001_01_bitacora_de_auditoria.png", "Bitácora de auditoría: la base registra cada cambio y nadie puede editarla ni borrarla.")
PAGE()
IMG("OQ-ERP-SEC-004_01_usuarios_y_roles.png", "Usuarios y roles (administrador de TI): cambiar el rol o desactivar cierra las sesiones al instante.")
IMG("OQ-ERP-SEC-003_02_ti_sin_acceso_contable.png", "El administrador de TI no ve la contabilidad: segregación de funciones.")
PAGE()

# ---------------------------------------------------------------- 5 (Fase 2)
doc.add_heading("5. Fase 2 en pantallas: auxiliares, tesorería, activos y cierre", 1)
P("Recorrido del 22/11/2026 con la contadora y el jefe contable sobre datos ficticios. Clientes, proveedores y empleados son inventados; sus cédulas y RUC se generaron con el dígito verificador correcto, pero no corresponden a nadie.", italic=True)
IMG("OQ-ERP-UI-002_07_modulos_fase2_disponibles.png", "Pantalla de módulos: 9 disponibles después de la Fase 2.", width=12.5)
PAGE()
doc.add_heading("5.1 Cuentas por cobrar y por pagar", 2)
P("Cada cliente y proveedor tiene sus partidas abiertas con antigüedad por fecha de vencimiento. Arriba, el control que exige el plan: el auxiliar debe ser igual a la cuenta de control del mayor.")
IMG("OQ-ERP-AR-001_01_cartera_por_antiguedad.png", "Cartera por antigüedad; el auxiliar cuadra con la cuenta de clientes (42.300,00).")
IMG("OQ-ERP-AP-001_01_proveedores_por_antiguedad.png", "Cuentas por pagar por antigüedad.")
PAGE()
P("El cobro se registra desde la ficha del cliente y nace como borrador: lo contabiliza el jefe contable. Después se cruza con la factura, de forma manual o automática (las más antiguas primero), también en forma parcial.")
IMG("OQ-ERP-AR-002_01_registrar_cobro.png", "Registrar un cobro de 10.000,00.")
IMG("OQ-ERP-AR-003_03_cruce_parcial_automatico.png", "Cruce parcial automático: la factura de 15.600,00 queda con 5.600,00 pendientes.")
PAGE()
IMG("OQ-ERP-AR-003_04_deshacer_cruce_exige_motivo.png", "Solo el jefe contable deshace un cruce, y con un motivo que queda en la auditoría.")
IMG("OQ-ERP-PAR-001_01_cedula_invalida_rechazada.png", "Una cédula con el dígito verificador incorrecto se rechaza (también lo haría la base de datos).")
PAGE()
doc.add_heading("5.2 Tesorería y conciliación bancaria", 2)
P("El extracto del banco se importa en CSV solo si sus saldos cuadran, y no se puede importar dos veces ni modificar. La conciliación automática enlaza cada movimiento con su asiento, y la pantalla explica la diferencia entre el banco y el libro.")
IMG("OQ-ERP-TRE-002_02_conciliado_falta_registrar_comision.png", "4 de 5 movimientos conciliados; la comisión de 12,00 que cobró el banco aún no está en el libro y queda señalada.")
IMG("OQ-ERP-TRE-003_01_flujo_de_caja_proyectado.png", "Flujo de caja proyectado por semana según los vencimientos.")
PAGE()
doc.add_heading("5.3 Activos fijos", 2)
P("Los equipos en comodato se registran con su depreciación acumulada migrada desde Oracle. La depreciación del mes se genera como borrador, una cuota por activo, sin duplicados y exacta al centavo.")
IMG("OQ-ERP-FA-001_01_activos_con_saldo_migrado.png", "Registro de activos: costo, cuota mensual, acumulada y valor en libros.")
IMG("OQ-ERP-FA-001_02_tabla_de_depreciacion.png", "Tabla de depreciación: meses migrados, contabilizados y proyectados.")
PAGE()
doc.add_heading("5.4 Cierre mensual y estados financieros", 2)
P("La lista de cierre verifica que todo esté en orden antes de habilitar el cierre: período anterior cerrado, sin borradores, depreciación contabilizada, banco conciliado, auxiliares cuadrados y libro cuadrado.")
IMG("OQ-ERP-CL-001_01_cierre_guiado_noviembre.png", "Noviembre: 4 de 6 controles; falta un borrador y conciliar la comisión, y el cierre queda bloqueado.")
PAGE()
IMG("OQ-ERP-FS-001_01_estados_financieros.png", "Estado de situación y estado de resultados con la ecuación contable verificada (presentación preliminar).", width=14)
PAGE()

# ---------------------------------------------------------------- 6 (Fase 3)
doc.add_heading("6. Fase 3 en pantallas: facturación electrónica (prototipo parcial)", 1)
P("El plan pone la Fase 3 en producción después del acta de estabilización contable. Lo que sigue es solo un prototipo en ambiente de pruebas: genera la factura y la nota de crédito con su secuencial, su clave de acceso y su XML, y el asiento contable automático. "
  "Todavía no firma ni envía al SRI: eso requiere el certificado de firma electrónica de la empresa, los esquemas oficiales vigentes y la validación del asesor tributario.")
IMG("OQ-ERP-SRI-001_01_nueva_factura.png", "Nueva factura: líneas con IVA 15 %, descuento y totales calculados al centavo.")
IMG("OQ-ERP-SRI-002_01_factura_emitida_clave_y_xml.png", "Factura emitida: número 001-001-000000001, clave de acceso de 49 dígitos y XML generado (sin firma).", width=13)
PAGE()
IMG("OQ-ERP-SRI-003_01_ride_prototipo.png", "Representación impresa (RIDE) con la marca “sin validez tributaria”; la autorización del SRI figura como pendiente.")
IMG("OQ-ERP-SRI-004_01_nota_de_credito.png", "Nota de crédito desde la factura: mismo cliente y motivo obligatorio; no puede superar lo facturado.")
PAGE()
IMG("OQ-ERP-SRI-007_01_asiento_automatico_de_la_factura_contabilizado.png", "Asiento automático de la factura: cliente con vencimiento, ingresos e IVA; lo registró la contadora y lo contabilizó la jefa contable.")
IMG("OQ-ERP-SRI-007_02_factura_y_nota_de_credito_en_cartera.png", "La factura y la nota de crédito aparecen en la cartera del cliente, listas para cruzarse.")
PAGE()
T(["Parte de la Fase 3", "Estado en el prototipo"], [
    ["Secuencial por punto de emisión, sin huecos", "Hecho y probado con emisiones simultáneas"],
    ["Clave de acceso de 49 dígitos (módulo 11)", "Hecho y probado"],
    ["XML de factura y nota de crédito", "Hecho, con validación interna; falta validarlo contra el XSD oficial vigente"],
    ["Firma XAdES-BES y envío al SRI", "Pendiente: requiere el certificado de la empresa y el ambiente de pruebas del SRI"],
    ["RIDE", "Hecho sin código de barras y con la marca de prototipo"],
    ["Retenciones, guías, liquidaciones, notas de débito y ATS", "Pendiente"],
    ["Asiento automático y cartera", "Hecho y probado"],
], [7, 9.5])
PAGE()

# ---------------------------------------------------------------- 7 automatizaciones
doc.add_heading("7. Automatizaciones", 1)
P("Trece procesos corren solos con un usuario técnico llamado “Automatización”, que no puede iniciar sesión. Lo contable que crean (por ejemplo, la depreciación del mes) nace en borrador y lo contabiliza una persona. "
  "Cada ejecución queda registrada y no puede borrarse. En la nube se disparan con Cloud Scheduler; también pueden ejecutarse a mano o desactivarse.")
T(["Automatización", "Cuándo", "Qué hace"], [
    ["Verificación de integridad", "06:00 diario", "Cuadre del libro, auxiliares completos, kardex igual al mayor y controles de la base activos; aviso en rojo si algo falla"],
    ["Cartera vencida", "07:00 diario", "Aviso por cliente con facturas vencidas a más de 30 días; se cierra solo cuando paga"],
    ["Pagos por vencer", "07:05 diario", "Facturas de proveedores que vencen en 7 días"],
    ["Borradores sin contabilizar", "08:00 diario", "Asientos en borrador con más de 3 días"],
    ["Cruce automático", "02:00 diario", "Aplica cobros, pagos y notas de crédito a las facturas más antiguas"],
    ["Conciliación bancaria", "02:30 diario y al importar", "Concilia los movimientos del banco con un único candidato"],
    ["Depreciación mensual", "Día 1", "Borrador de la depreciación del mes anterior"],
    ["Recordatorio de cierre", "Desde el día 5", "Avisa si el mes anterior sigue abierto"],
    ["Siguiente ejercicio", "1 de diciembre", "Crea los períodos del año siguiente"],
    ["Comprobantes sin emitir", "08:30 diario", "Facturas o notas de crédito en borrador con más de 1 día"],
    ["Vencimiento de lotes", "05:00 diario", "Marca vencidos los lotes cuya fecha pasó y avisa de los que vencen en 60 días"],
    ["Comprobantes recibidos del SRI", "Cada 15 minutos", "Consulta por clave lo que llegó por el TXT o el RIDE sin XML; reintenta con espera creciente y avisa de lo listo para registrar"],
    ["Estado de nuestros comprobantes", "09:00 diario", "Consulta por clave el estado ante el SRI de las facturas y notas de crédito emitidas"],
], [4, 3.5, 9])
IMG("OQ-ERP-JOB-002_01_avisos_del_jefe_contable.png", "Avisos del jefe contable generados por las automatizaciones.")
PAGE()
IMG("OQ-ERP-JOB-001_02_automatizaciones_ejecutadas.png", "Pantalla de automatizaciones: horario, última ejecución y resultado.", width=12)
PAGE()

# ---------------------------------------------------------------- 8 Fase 4
doc.add_heading("8. Fase 4 en pantallas: inventario por lote (GxP)", 1)
P("Inventario de reactivos y dispositivos médicos por lote, con las reglas de buenas prácticas de almacenamiento en la base de datos: todo lote nace en cuarentena, solo Calidad lo libera, "
  "solo se despachan lotes liberados y vigentes, el despacho sigue FEFO (vence primero, sale primero) y las existencias nunca quedan negativas. Bodega registra; el jefe contable aprueba la toma física.")
IMG("OQ-ERP-INV-006_02_kardex_igual_al_mayor.png", "Existencias por lote, ubicación y estado; arriba, el control de que el kardex valorado es igual a la cuenta de inventario del mayor.")
IMG("OQ-ERP-INV-003_01_despacho_fefo_sugerencia.png", "Despacho: el sistema sugiere los lotes que vencen primero (FEFO).", width=13)
PAGE()
IMG("OQ-ERP-INV-004_02_liberar_lote_con_motivo.png", "Calidad libera un lote en cuarentena con un motivo que queda en la auditoría.")
IMG("OQ-ERP-INV-005_02_toma_fisica_aprobada_con_ajuste.png", "Toma física: Bodega cuenta, el jefe contable aprueba y la diferencia genera el ajuste con su asiento.")
PAGE()
IMG("OQ-ERP-INV-007_01_kardex_glucosa.png", "Kardex valorado a costo promedio ponderado, con saldo en unidades y en dinero después de cada movimiento.")
P("Caso de la demostración: saldo inicial de 113.800,00 (igual al mayor) + recepción de 7.560,00 − despacho FEFO de 9.360,00 − diferencia de conteo de 200,00 = 111.800,00 en el kardex y en el mayor.", italic=True)
PAGE()

# ---------------------------------------------------------------- 9 Fase 5
doc.add_heading("9. Fase 5 en pantallas: compras del SRI, órdenes de compra y ventas", 1)
P("Las facturas de los proveedores ya no se digitan: se obtienen del SRI. Toda automatización con el SRI sigue un criterio único: el comprobante se identifica por su clave de acceso, "
  "que llega en el TXT de comprobantes recibidos del portal del SRI o en el código de barras del RIDE, y cada clave se consulta en el servicio oficial para guardar el XML autorizado. "
  "Lo que el SRI aún no publica se reintenta solo, con espera creciente. El mismo criterio consulta el estado de nuestros comprobantes emitidos.")
IMG("OQ-ERP-SRI-R-001_02_txt_importado_y_consultado_en_el_sri.png", "Compras importa el TXT de noviembre: 3 comprobantes autorizados con su XML y 1 que el SRI aún no publica, que se reintenta.")
IMG("OQ-ERP-SRI-R-003_01_consulta_por_clave_del_ride.png", "Ingreso por la clave del RIDE con el lector de código de barras: consulta inmediata.", width=13)
PAGE()
IMG("OQ-ERP-SRI-R-004_02_registrada_con_tres_vias.png", "Factura del proveedor con las comprobaciones del XML (comprador, proveedor, total e IVA) registrada contra la orden de compra.", width=13)
IMG("OQ-ERP-SRI-R-005_01_asiento_de_la_factura_del_proveedor.png", "Asiento en borrador de una factura sin orden: gasto con centro de costo, IVA en compras y proveedor.", width=13)
PAGE()
doc.add_heading("Reutilizar lo que ya existía en el SPI, y mejorarlo", 2)
P("El SPI ya importaba el TXT y consultaba el SRI para los viáticos. Se reutilizó lo que funciona y se mejoró lo demás; cada diferencia está verificada en el código del SPI y demostrada con una prueba.")
T(["Aspecto", "SPI (viáticos)", "FAM ERP"], [
    ["Reintentos", "1 h, 6 h, 1 día, 3 días", "El mismo calendario (se reutiliza)"],
    ["Importes", "Coma flotante: 1.250,10 + 187,52 + 0,10 + 0,20 + 368,07 + 92,03 = 1898,0199999999998", "Exactos: 1.898,02"],
    ["Tipo de comprobante", "Texto de la columna del TXT", "Tomado de la clave de acceso y validado por la base; facturas y notas de crédito"],
    ["Cruces", "Comprador según política", "Comprador obligatorio, total e IVA contra el TXT; una diferencia bloquea el registro"],
    ["Duplicados", "Por documento existente", "Clave única y huella del archivo: el mismo TXT no entra dos veces"],
    ["Resultado", "Gasto del viático", "Asiento con IVA, proveedor y conciliación de tres vías contra la orden de compra"],
], [3.5, 6.5, 6.5])
IMG("OQ-ERP-OC-003_01_orden_recibida_y_facturada.png", "Orden de compra aprobada por otra persona (C16), recibida en cuarentena por Bodega y conciliada con la factura del proveedor.", width=13)
PAGE()
P("En ventas, el pedido solo se confirma con existencias liberadas y vigentes; Bodega despacha por FEFO y la factura electrónica usa la misma lógica de la Fase 3.")
IMG("OQ-ERP-VEN-002_01_confirmacion_bloqueada_sin_existencias_liberadas.png", "Un pedido de 200 kits se bloquea: hay 170 liberados y el lote en cuarentena no cuenta.", width=13)
IMG("OQ-ERP-VEN-003_02_egreso_fefo_con_lotes.png", "Despacho FEFO del pedido PV-2: salen los lotes liberados que vencen primero, con su costo.", width=13)
PAGE()
IMG("OQ-ERP-VEN-004_01_pedido_facturado.png", "Pedido confirmado, despachado y facturado, con enlaces al despacho y a la factura electrónica.", width=13)
IMG("OQ-ERP-AUT-SRI-001_01_automatizaciones_sri_ejecutadas.png", "Automatizaciones del SRI: consulta de recibidos cada 15 minutos y estado diario de nuestros comprobantes.", width=13)
P("Simulación declarada: en el prototipo el SRI es un servidor local con el mismo formato del servicio oficial. La prueba contra el SRI real se hace al entrar a producción.", italic=True)
PAGE()

# ---------------------------------------------------------------- 10
doc.add_heading("10. Controles contables garantizados por la base de datos", 1)
T(["Control", "Qué impide", "Probado en"], [
    ["C1 · Partida doble", "Contabilizar un asiento descuadrado o de una sola línea", "Pruebas automáticas y recorrido"],
    ["C2 · Inmutabilidad", "Editar, borrar o vaciar asientos contabilizados, incluso con SQL directo", "Pruebas automáticas (aplicación y dueño de la base)"],
    ["C3 · Reversa", "Reversas que no reflejan el original, dobles o de una reversa", "Pruebas automáticas y recorrido"],
    ["C4 · Períodos", "Contabilizar en un período cerrado; cerrar con borradores; reabrir sin motivo", "Pruebas automáticas y recorrido"],
    ["C5 · Numeración", "Huecos o duplicados, también con contabilizaciones simultáneas", "12 contabilizaciones simultáneas"],
    ["C8 / C12 · Cuentas", "Asientos en cuentas de agrupación o inactivas; falta de centro de costo", "Pruebas automáticas"],
    ["C10 / C11 · Fechas y origen", "Fecha contable fuera del período; fecha de registro manipulada", "Pruebas automáticas"],
    ["C16 · Segregación", "Que quien registra contabilice; que TI o el auditor registren", "Pruebas automáticas, recorrido y base"],
    ["C6 · Cuentas de control", "Líneas de clientes, proveedores o empleados sin su tercero o con un tercero de otro tipo", "Pruebas automáticas y base"],
    ["C7 · Cruces", "Aplicar más que el saldo, cruces descuadrados o entre terceros distintos; editar o borrar un cruce", "Pruebas automáticas (aplicación y dueño)"],
    ["Bancos", "Extractos que no cuadran, duplicados o alterados; conciliar importes distintos", "Pruebas automáticas y base"],
    ["Activos", "Depreciación duplicada; cambiar un activo ya depreciado", "Pruebas automáticas y base"],
    ["Comprobantes electrónicos", "Modificar o borrar un comprobante emitido; huecos en el secuencial; notas de crédito por más de lo facturado", "Pruebas automáticas (aplicación y dueño) y base"],
    ["Compras con el SRI", "Registrar una factura no autorizada, a otro nombre, con un total distinto del TXT o dos veces; alterar el XML autorizado; facturar más de lo recibido de la orden", "Pruebas automáticas y base"],
    ["Inventario (GxP)", "Despachar lotes en cuarentena, bloqueados o vencidos; existencias negativas; alterar movimientos o una toma física cerrada", "Pruebas automáticas y base"],
    ["Auditoría", "Editar o borrar el registro de cambios", "Pruebas automáticas y base"],
], [4, 7.5, 5])

# ---------------------------------------------------------------- 6
doc.add_heading("11. Validación", 1)
P("El expediente de validación (VAL-ERP) sigue GAMP 5, WHO TRS 1019 Anexo 3 Apéndice 5 y WHO TRS 1033 Anexo 4. Se construye fase por fase: requisitos, riesgos, diseño, IQ, OQ, PQ e informe. "
  "Hoy todas las ejecuciones son preliminares: el código no tiene versión etiquetada y no hay ambiente de staging.")
T(["Etapa", "Estado"], [
    ["Requisitos (URS)", "87 requisitos con criterio de aceptación; 72 con diseño revisado por TI"],
    ["Análisis de riesgos", "31 riesgos; abiertos: plan de cuentas, convivencia y acceso a Oracle, respaldo, XSD del SRI, certificado de firma, equivalencias con el SPI y prueba contra el SRI real"],
    ["DQ", "Revisada por TI; falta la revisión contable del FBOH"],
    ["IQ", "Pendiente (staging)"],
    ["OQ", "Preliminar: 79/79 pruebas (también en orden aleatorio), recorridos con 106 capturas, verificación en la base"],
    ["PQ", "Pendiente: cierre de prueba igual a Oracle, firmado por el FBOH"],
], [4, 12.5])

# ---------------------------------------------------------------- 7
doc.add_heading("12. Lo que falta y quién lo decide", 1)
T(["Pendiente", "Responsable"], [
    ["Firma de la propuesta FAM-ERP v1.5 (D1 a D10) y elección del ritmo (D10)", "General Manager, FBOH, Wellbeing & Culture Partner"],
    ["Plan de cuentas oficial, políticas contables y reglas de asiento", "Finance Business Operations Head"],
    ["Acceso de solo lectura a Oracle desde AuditERP y rotación de la clave SYSTEM", "TI con el General Manager"],
    ["Ambiente de staging, IQ y OQ formal sobre una versión etiquetada", "TI"],
    ["Saldos iniciales y saldos abiertos de clientes y proveedores desde Oracle, interfaz, conciliación y cierre de prueba (PQ)", "TI y FBOH"],
    ["Políticas en borrador del prototipo: depreciación, antigüedad, secciones de los estados financieros", "Finance Business Operations Head"],
    ["Bajas y ventas de activos, formato de extracto de cada banco, viáticos por liquidar desde el SPI", "TI"],
    ["Certificado de firma electrónica, esquemas XSD vigentes del SRI, ambiente de pruebas del SRI; validación del redondeo y del catálogo de IVA", "TI, FBOH y asesor tributario"],
    ["Prueba contra el servicio real del SRI; registro de NC y retenciones recibidas; liquidación de importación, guía de remisión y comodatos serializados", "TI, Compras, Logística y FBOH"],
    ["Validación GxP del inventario con Calidad, inventario real, equivalencia con los 6 catálogos del SPI y fin del CSV", "Calidad, Jefe de Logística y TI"],
], [11, 5.5])
P("Por instrucción de TI, cada pendiente se atiende en el mes de su fase o al entrar a producción. Hasta entonces, el prototipo no se usa con datos reales y Oracle sigue siendo el libro oficial.", bold_prefix="Regla: ")

OUT.parent.mkdir(exist_ok=True)
doc.save(OUT)
print(OUT)

