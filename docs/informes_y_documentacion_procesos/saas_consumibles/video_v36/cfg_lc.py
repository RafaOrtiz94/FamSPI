NAME = "FAM LabControl"
TAG = "Prototipo · datos ficticios"
THEME = {"accent": "#5eead4", "deep": "#0d9488", "bg": ["#062723", "#0b3b35"]}
C = "saas_consumibles/propuesta_v2/capturas/"
V = "saas_consumibles/validacion/evidencias/"
v0, v1, v2, v3 = (V + f"fase{i}/" for i in range(4))

WALL = [C + "08_escritorio_laboratorio.png", C + "13_panel_asesor.png", v0 + "DQ-LC-UI-001_05_escritorio_mi_laboratorio.png", C + "09_escritorio_pedido.png",
        v2 + "OQ-LC-CONS-001_escritorio_mi_laboratorio_cobertura_corregido.png", C + "14_equipo_contratos.png", v0 + "DQ-LC-UI-001_08_escritorio_inventario_oscuro_corregido.png",
        V + "credito/OQ-LC-CRE-001_02_labcontrol_pedido_enviado_con_excepcion.png", v1 + "OQ-LC-CFG-001_03_escritorio_mi_laboratorio.png", v0 + "DQ-LC-UI-001_06_escritorio_asistente_paso1.png",
        C + "21_tablet_horizontal_avisos.png", C + "11_hoja_escaneo.png"] * 3

SCENES = [
 {"type": "title", "logo": "LC", "kicker": "Famproject · Propuesta para aprobación", "title": "FAM LabControl", "bg": WALL[:24],
  "sub": "Cada cliente controla sus consumibles.<br>Famproject se adelanta a su pedido.",
  "say": "FAM LabControl. Una solución digital para que cada cliente de Famproject controle sus consumibles, y para que Famproject se adelante a su pedido."},
 {"type": "html", "html": """<div class="k">El punto de partida</div><h2>Sabemos qué despachamos,<br>no cuánto consume el cliente</h2><div class="grid">
   <div class="card"><b>El cliente</b>Controla sus reactivos con hojas de cálculo o de memoria</div><div class="card"><b>El faltante</b>Se descubre cuando ya ocurrió</div>
   <div class="card"><b>Las alertas</b>Avisan a Famproject, no al laboratorio</div><div class="card"><b>La predicción</b>Solo 38 a 44 % de los productos dentro de ±10 %</div></div>""",
  "say": "Hoy sabemos qué despachamos, pero no cuánto consume realmente el cliente. El laboratorio controla sus reactivos con hojas de cálculo o de memoria, y descubre el faltante cuando ya ocurrió."},
 {"type": "screens", "kicker": "Imagine", "title": "Su laboratorio, en la palma de la mano", "bullets": ["Tareas del día al entrar", "Días de cobertura por producto", "Para todas las marcas"],
  "shots": [C + "01_inicio.png", C + "02_laboratorio.png", C + "03_inventario.png", C + "06_avisos.png"],
  "say": "Imagine que cada laboratorio tiene su inventario en la palma de la mano: sus tareas del día, los días de cobertura de cada producto y sus avisos, para todas las marcas."},
 {"type": "screens", "kicker": "Primer día", "title": "Listo en minutos, con los datos del SPI", "bullets": ["Áreas y equipos sugeridos", "Contratos y techos importados", "Sin digitar desde cero"],
  "shots": [v1 + "OQ-LC-INT-001_01_movil_asistente_paso1_precarga_spi.png", v1 + "OQ-LC-INT-001_02_movil_asistente_paso2_areas_sugeridas.png", v1 + "OQ-LC-INT-001_03_movil_asistente_paso3_equipos.png", v1 + "OQ-LC-INT-001_04_movil_asistente_paso5_condiciones_y_techos_importados.png"],
  "say": "El primer día, el laboratorio queda listo en minutos: sus áreas, equipos, contratos y techos llegan precargados desde el SPI."},
 {"type": "screens", "kicker": "Recepción", "title": "Cada despacho llega solo", "bullets": ["El despacho aparece con su lote", "Se confirma en tres toques", "Famproject recibe el aviso"],
  "shots": [v2 + "OQ-LC-REC-001_01_movil_inicio_despachos_por_recibir.png", v2 + "OQ-LC-REC-001_02_movil_detalle_despacho_corregido.png", v2 + "OQ-LC-REC-002_movil_recibido_aviso_famproject.png"],
  "say": "Cada despacho de Famproject aparece solo, con su lote y vencimiento. El laboratorio lo confirma en tres toques, y Famproject recibe el aviso."},
 {"type": "screens", "kicker": "Control diario", "title": "Escanear y usar primero lo que vence", "bullets": ["Escaneo del código del envase", "Sugerencia FEFO antes de abrir", "Estabilidad del kit abierto"],
  "shots": [v2 + "OQ-LC-INV-002_01_movil_escaneo_gs1_codigo_nuevo.png", v2 + "OQ-LC-INV-005_movil_sugerencia_fefo.png", v2 + "OQ-LC-INV-005_movil_lote_fefo_elegido.png", v2 + "OQ-LC-INV-003_movil_kit_abierto_estabilidad.png"],
  "say": "Al abrir cada kit, se escanea el envase. Si hay un lote que vence antes, la aplicación lo sugiere, y controla la estabilidad del kit abierto."},
 {"type": "screens", "kicker": "Inventario", "title": "Todo el inventario, siempre exacto", "bullets": ["Por lote, vencimiento y ubicación", "Conteos rápidos con diferencias", "En el teléfono y en la computadora"],
  "shots": [v0 + "DQ-LC-UI-001_08_escritorio_inventario_oscuro_corregido.png", v2 + "OQ-LC-INV-005_movil_inventario_corregido.png", v2 + "OQ-LC-INV-006_01_movil_conteo_diferencias.png"],
  "say": "El inventario está siempre exacto: por lote, vencimiento y ubicación, con conteos rápidos, en el teléfono y en la computadora."},
 {"type": "screens", "kicker": "Avisos", "title": "Las alertas llegan antes del problema", "bullets": ["Cobertura, vencimiento y saldo", "Notificaciones en el teléfono", "Cada laboratorio decide qué avisar"],
  "shots": [C + "15_push_iphone.png", v3 + "OQ-LC-ALR-001_01_centro_avisos_movil.png", v3 + "OQ-LC-ALR-002_01_reglas_movil.png", C + "16_push_android.png"],
  "say": "Las alertas llegan antes del problema: cobertura baja, lotes por vencer o saldo de contrato, como notificación en el teléfono, aunque la aplicación esté cerrada."},
 {"type": "screens", "kicker": "Pedido sugerido", "title": "El pedido se arma solo y explica por qué", "bullets": ["Con el consumo real", "Nunca supera el saldo del contrato", "Descuenta lo que ya viene en camino"],
  "shots": [v3 + "OQ-LC-ORD-001_02_sugerido_con_explicacion.png", v3 + "OQ-LC-ORD-001_04_recalculo_descuenta_en_camino.png", v3 + "OQ-LC-ORD-002_01_confirmar_envio.png", v3 + "OQ-LC-ORD-002_02_pedido_enviado.png"],
  "say": "El pedido se arma solo, con el consumo real, sin superar el saldo del contrato, y explica cada cantidad. Lo aprueba el administrador del contrato y llega directo a Famproject."},
 {"type": "screens", "kicker": "En la computadora", "title": "La misma experiencia en el escritorio", "bullets": ["Mi laboratorio con su cobertura", "Pedido sugerido en detalle", "Crédito revisado al enviar"],
  "shots": [v2 + "OQ-LC-CONS-001_escritorio_mi_laboratorio_cobertura_corregido.png", C + "09_escritorio_pedido.png", V + "credito/OQ-LC-CRE-001_02_labcontrol_pedido_enviado_con_excepcion.png"],
  "say": "En la computadora, la misma experiencia: la cobertura de todo el laboratorio, el pedido en detalle, y el crédito del cliente revisado al enviarlo."},
 {"type": "screens", "kicker": "Junto al refrigerador", "title": "Una tablet en el laboratorio", "bullets": ["Cobertura de un vistazo", "Inventario y kits abiertos", "Pedidos aprobados desde ahí"],
  "shots": [C + "18_tablet_laboratorio.png", C + "19_tablet_inventario.png", C + "20_tablet_pedido.png"],
  "say": "Y una tablet junto al refrigerador muestra la cobertura, los kits abiertos y el pedido pendiente de aprobar."},
 {"type": "screens", "kicker": "Para el asesor comercial", "title": "Toda su cartera, en tiempo real", "bullets": ["Pedido del mes y cobertura", "Saldo de cada contrato", "Pedido asistido con un toque"],
  "shots": [C + "13_panel_asesor.png", C + "14_equipo_contratos.png"],
  "say": "El asesor comercial ve toda su cartera en tiempo real: el pedido del mes, la cobertura más baja y el saldo de cada contrato, y puede hacer un pedido asistido con un toque."},
 {"type": "screens", "kicker": "Seguro por diseño", "title": "Se instala como una app, protegido", "bullets": ["Instalable en iPhone y Android", "Doble factor en cada ingreso", "Nunca datos de pacientes"],
  "shots": [v1 + "OQ-LC-PWA-001_movil_guia_instalacion_iphone.png", v1 + "OQ-LC-SEC-002_02_movil_configurar_doble_factor.png", v1 + "OQ-LC-SEC-002_03_movil_pide_codigo_en_cada_ingreso.png"],
  "say": "Se instala como una aplicación en iPhone y Android, sin pasar por una tienda, con doble factor en cada ingreso, y nunca recibe datos de pacientes."},
 {"type": "html", "html": """<div class="k">Lo que hacen los fabricantes</div><h2>Los grandes ya lo ofrecen.<br>Nosotros, para todas las marcas.</h2>
   <div class="brands"><span>Roche navify Inventory</span><span>Abbott AlinIQ</span><span>Siemens Atellica Inventory Manager</span><span>Beckman Coulter DxONE</span></div>
   <p class="l" style="margin-top:46px">FAM LabControl es multimarca, está conectado a los contratos de Famproject y convierte el pedido del cliente en un pedido directo.</p>""",
  "say": "Roche, Abbott, Siemens y Beckman Coulter ya entregan herramientas así a sus clientes. FAM LabControl lo hace para todas las marcas que distribuimos, conectado a nuestros contratos."},
 {"type": "html", "html": """<div class="k">El motor de predicción</div><h2>Con consumo real, la predicción mejora</h2><div class="meter">
   <div class="mt"><div class="v">38–44 %</div><div class="c now" style="height:170px"></div><div class="d">Hoy</div></div>
   <div class="mt"><div class="v">≥ 60 %</div><div class="c" style="height:240px"></div><div class="d">3 meses de datos</div></div>
   <div class="mt"><div class="v">≥ 75 %</div><div class="c" style="height:300px"></div><div class="d">6 meses</div></div>
   <div class="mt"><div class="v">≥ 85 %</div><div class="c" style="height:340px"></div><div class="d">12 meses</div></div></div>
   <p class="l" style="margin-top:34px">Productos dentro de ±10 %. Meta: cero quiebres evitables.</p>""",
  "say": "Con consumo real, la predicción mejora: la meta es pasar a más del sesenta por ciento de los productos a los tres meses, setenta y cinco a los seis, y ochenta y cinco al año. Y cero quiebres evitables."},
 {"type": "html", "html": """<div class="k">El plan</div><h2>3 fases para tenerlo en manos del primer cliente</h2>
   <div class="months" style="grid-template-columns:repeat(4,1fr)">
   <div class="m"><div class="n">Fase 1</div><div class="t">Base y recepción de despachos</div></div><div class="m"><div class="n">Fase 2</div><div class="t">Escaneo, alertas y pedidos</div></div>
   <div class="m"><div class="n">Fase 3</div><div class="t">Piloto con un cliente privado</div></div><div class="m acc"><div class="n">Fase 4</div><div class="t">Validación y más clientes</div></div></div>
   <p class="l" style="margin-top:40px">Una entrega en uso en cada fase, presentada y aceptada por el Sales Manager.</p>""",
  "say": "El plan tiene tres fases para tenerlo en manos del primer cliente, con una entrega en uso en cada fase, y una cuarta fase de validación antes de llegar a más clientes."},
 {"type": "html", "html": """<div class="k">La decisión</div><h2>Con su firma, FAM LabControl empieza el próximo mes</h2>
   <div class="sig" style="grid-template-columns:repeat(5,1fr)"><div>Elaboró<small>Enterprise IT Operations Head</small></div><div>Aprobó<small>General Manager</small></div>
   <div>Aprobó<small>Sales Manager</small></div><div>Aprobó<small>Finance Business Operations Head</small></div><div>Aprobó<small>Wellbeing &amp; Culture Partner</small></div></div>
   <p class="l big" style="margin-top:70px">FAM LabControl · el servicio digital que fideliza a nuestros clientes.</p>""",
  "say": "Con su firma, FAM LabControl empieza el próximo mes. El servicio digital que fideliza a nuestros clientes."},
]
