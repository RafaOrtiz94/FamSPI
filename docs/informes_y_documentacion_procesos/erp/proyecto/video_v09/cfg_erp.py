NAME = "FAM ERP"
TAG = "Prototipo · datos de ejemplo"
THEME = {"accent": "#7dd3fc", "deep": "#2563eb", "bg": ["#0b1530", "#10204a"]}
E = "erp/validacion/evidencias/"
f1, f2, f3, f4, f5 = (E + f"fase{i}/" for i in range(1, 6))

WALL = [f1 + "OQ-ERP-UI-002_01_modulos_con_iconos_grandes.png", f2 + "OQ-ERP-FS-001_01_estados_financieros.png", f4 + "OQ-ERP-INV-002_01_recepcion.png",
        f3 + "OQ-ERP-SRI-002_01_factura_emitida_clave_y_xml.png", f2 + "OQ-ERP-AR-001_01_cartera_por_antiguedad.png", f5 + "OQ-ERP-VEN-001_03_pedido_confirmado.png",
        f1 + "OQ-ERP-RPT-003_01_balance_de_comprobacion.png", E + "credito/OQ-ERP-CRE-001_01_credito_y_cobranza_lista.png", f4 + "OQ-ERP-INV-007_01_kardex_glucosa.png",
        f2 + "OQ-ERP-TRE-003_01_flujo_de_caja_proyectado.png", E + "equivalencias/OQ-ERP-ARCSA-002_01_trazabilidad_del_lote_para_retiro.png", f5 + "OQ-ERP-SRI-R-004_02_registrada_con_tres_vias.png",
        f2 + "OQ-ERP-CL-001_01_cierre_guiado_noviembre.png", E + "listas_precios/01_lista_publico_ventas.png", f1 + "OQ-ERP-AUD-001_01_bitacora_de_auditoria.png",
        f2 + "OQ-ERP-FA-001_02_tabla_de_depreciacion.png", E + "reservas/OQ-ERP-RES-001_02_vendedor_2_ve_lo_separado_por_otro.png", E + "envio_sri/04_lista_estado_sri.png",
        f4 + "OQ-ERP-INV-003_01_despacho_fefo_sugerencia.png", f2 + "OQ-ERP-TRE-002_02_conciliado_falta_registrar_comision.png", E + "etiqueta_lote/03_lotes_estado_etiqueta.png",
        f1 + "OQ-ERP-RPT-002_01_libro_mayor_bancos.png", E + "automatizaciones/OQ-ERP-JOB-001_02_automatizaciones_ejecutadas.png", f3 + "OQ-ERP-SRI-005_01_lista_de_comprobantes.png",
        f5 + "OQ-ERP-VEN-004_02_factura_electronica_emitida.png", E + "equivalencias/OQ-ERP-EQ-002_01_pedido_2000_det_vista_previa_3_kits.png", f2 + "OQ-ERP-AP-001_01_proveedores_por_antiguedad.png",
        f4 + "OQ-ERP-INV-005_01_toma_fisica_con_diferencia.png", E + "aprobacion_sri/OQ-ERP-SRI-AP-004_01_bandeja_por_aprobar_del_jefe_contable.png", f1 + "OQ-ERP-COA-001_01_plan_de_cuentas_borrador.png"]

SCENES = [
 {"type": "title", "logo": "FE", "kicker": "Famproject · Propuesta para aprobación", "title": "FAM ERP", "bg": WALL[:24],
  "sub": "Contabilidad, inventario regulado y facturación electrónica,<br>en un solo sistema construido para Famproject.",
  "say": "FAM ERP. Contabilidad, inventario regulado y facturación electrónica, en un solo sistema, construido para Famproject."},
 {"type": "html", "html": """<div class="k">El punto de partida</div><h2>Hoy la información vive<br>en demasiados lugares</h2><div class="grid">
   <div class="card"><b>Contabilidad</b>Oracle, separado de la operación</div><div class="card"><b>Inventario</b>Archivos y hojas por lote</div>
   <div class="card"><b>Controles</b>Dependen de la disciplina de cada usuario</div><div class="card"><b>Riesgo</b>Reprocesos y exposición ante el SRI y ARCSA</div></div>""",
  "say": "Hoy la información vive en demasiados lugares: la contabilidad en Oracle, el inventario en archivos y hojas, y controles que dependen de la disciplina de cada persona."},
 {"type": "mosaic", "kicker": "Imagine", "title": "Un solo sistema,<br>pensado para nuestra forma de trabajar", "shots": WALL,
  "sub": "",
  "say": "Imagine un solo sistema, pensado para nuestra forma de trabajar."},
 {"type": "screens", "kicker": "Para cada persona", "title": "Cada rol ve lo que le toca", "bullets": ["Módulos con iconos grandes", "Inicio con las tareas del día", "En la computadora o en la tablet"],
  "shots": [f1 + "OQ-ERP-UI-002_01_modulos_con_iconos_grandes.png", f1 + "OQ-ERP-UI-001_01_inicio_jefe_contable.png", f5 + "OQ-ERP-VEN-001_01_inicio_ventas.png"],
  "say": "Cada persona entra y ve lo que le toca: sus módulos, sus tareas del día y sus pendientes, en la computadora o en la tablet."},
 {"type": "screens", "kicker": "Contabilidad", "title": "Libros y estados financieros al día", "bullets": ["Asientos con partida doble", "Libro diario, mayor y balance", "Estados financieros en un clic"],
  "shots": [f1 + "OQ-ERP-GL-001_03_nuevo_asiento_cuadrado.png", f1 + "OQ-ERP-RPT-002_01_libro_mayor_bancos.png", f1 + "OQ-ERP-RPT-003_01_balance_de_comprobacion.png", f2 + "OQ-ERP-FS-001_01_estados_financieros.png"],
  "say": "La contabilidad se lleva con partida doble, y el libro diario, el mayor, el balance y los estados financieros están siempre al día."},
 {"type": "screens", "kicker": "Tesorería", "title": "Cobrar, pagar y conciliar sin hojas sueltas", "bullets": ["Cartera por antigüedad", "Cruce de cobros automático", "Conciliación bancaria y flujo de caja"],
  "shots": [f2 + "OQ-ERP-AR-001_01_cartera_por_antiguedad.png", f2 + "OQ-ERP-AR-003_03_cruce_parcial_automatico.png", f2 + "OQ-ERP-TRE-002_02_conciliado_falta_registrar_comision.png", f2 + "OQ-ERP-TRE-003_01_flujo_de_caja_proyectado.png"],
  "say": "Cobrar, pagar y conciliar, sin hojas sueltas: cartera por antigüedad, cruce automático de cobros, conciliación bancaria y flujo de caja proyectado."},
 {"type": "screens", "kicker": "Crédito", "title": "El crédito se cuida solo", "bullets": ["Estado de cuenta de cada cliente", "Pedido detenido si supera el crédito", "Excepciones autorizadas y con fecha"],
  "shots": [E + "credito/OQ-ERP-CRE-001_01_credito_y_cobranza_lista.png", E + "credito/OQ-ERP-CRE-001_02_cliente_bloqueado_con_estado_de_cuenta.png", E + "credito/OQ-ERP-CRE-003_01_autorizar_excepcion_temporal.png"],
  "say": "El crédito se cuida solo. Si un cliente supera su límite, el pedido se detiene, y cualquier excepción queda autorizada y con fecha de vencimiento."},
 {"type": "screens", "kicker": "Cierre", "title": "Un cierre de mes guiado, paso a paso", "bullets": ["Lista de verificación del cierre", "Depreciación automática", "Períodos cerrados que nadie altera"],
  "shots": [f2 + "OQ-ERP-CL-001_01_cierre_guiado_noviembre.png", f2 + "OQ-ERP-FA-001_02_tabla_de_depreciacion.png", f1 + "OQ-ERP-PER-001_01_periodos_2026.png"],
  "say": "El cierre de mes es guiado, paso a paso: la depreciación se calcula sola, y un período cerrado ya no se puede alterar."},
 {"type": "screens", "kicker": "Facturación electrónica", "title": "Facturas al SRI en minutos", "bullets": ["Factura, nota de crédito, guía y retención", "Aprobación antes de emitir", "Clave de acceso y RIDE al instante"],
  "shots": [f3 + "OQ-ERP-SRI-001_01_nueva_factura.png", E + "aprobacion_sri/OQ-ERP-SRI-AP-004_01_bandeja_por_aprobar_del_jefe_contable.png", f3 + "OQ-ERP-SRI-002_01_factura_emitida_clave_y_xml.png", f3 + "OQ-ERP-SRI-003_01_ride_prototipo.png"],
  "say": "La facturación electrónica se emite en minutos: facturas, notas de crédito, guías y retenciones, con aprobación previa, y con la clave de acceso y el RIDE al instante."},
 {"type": "screens", "kicker": "SRI sin sobresaltos", "title": "Si el SRI devuelve, se corrige y se reenvía solo", "bullets": ["Verificación antes de enviar", "Reintentos automáticos", "Misma clave, nueva versión autorizada"],
  "shots": [E + "envio_sri/01_rechazada_sri_52_contador.png", E + "envio_sri/02_en_correccion_misma_clave.png", E + "envio_sri/03_correccion_reenviada_autorizada_v2.png"],
  "say": "Y si el SRI devuelve un comprobante, se corrige con la misma clave, y el sistema lo reenvía y lo autoriza automáticamente."},
 {"type": "screens", "kicker": "Compras", "title": "Las facturas de proveedores entran solas", "bullets": ["Importación desde el SRI", "Comprobación de tres vías", "Asiento contable automático"],
  "shots": [f5 + "OQ-ERP-SRI-R-001_02_txt_importado_y_consultado_en_el_sri.png", f5 + "OQ-ERP-SRI-R-004_02_registrada_con_tres_vias.png", f5 + "OQ-ERP-SRI-R-005_01_asiento_de_la_factura_del_proveedor.png"],
  "say": "Las facturas de los proveedores entran directamente desde el SRI, se comparan con la orden de compra y la recepción, y generan su asiento contable."},
 {"type": "screens", "kicker": "Inventario por lote", "title": "Cada lote, en su lugar y a su costo", "bullets": ["Existencias por lote y ubicación", "Despacho FEFO sugerido", "Kardex igual al mayor contable"],
  "shots": [f4 + "OQ-ERP-INV-001_02_existencias_y_conciliacion_con_el_mayor.png", f4 + "OQ-ERP-INV-003_01_despacho_fefo_sugerencia.png", f4 + "OQ-ERP-INV-007_01_kardex_glucosa.png", f4 + "OQ-ERP-INV-005_01_toma_fisica_con_diferencia.png"],
  "say": "El inventario se controla por lote y ubicación. El sistema sugiere despachar primero lo que vence antes, y el kardex coincide siempre con la contabilidad."},
 {"type": "screens", "kicker": "Calidad y ARCSA", "title": "Calidad tiene la última palabra", "bullets": ["Lectura del código GS1 de la caja", "Liberación solo con la etiqueta conforme", "Retiro de mercado en minutos"],
  "shots": [E + "etiqueta_lote/01_recepcion_lectura_gs1.png", E + "etiqueta_lote/02_liberacion_bloqueada_falta_rs.png", E + "equivalencias/OQ-ERP-ARCSA-002_01_trazabilidad_del_lote_para_retiro.png", E + "equivalencias/OQ-ERP-ARCSA-001_02_despacho_bloqueado_registro_suspendido.png"],
  "say": "Calidad tiene la última palabra. El código de la caja se lee con el lector; ningún lote se libera sin registro sanitario, fechas y temperatura conformes; y ante un retiro de mercado, sabemos en minutos a qué clientes llegó cada lote."},
 {"type": "screens", "kicker": "Ventas", "title": "Vender rápido, sin perder el control", "bullets": ["Existencias separadas en tiempo real", "Venta por determinaciones o kits", "Listas de precios por cliente"],
  "shots": [E + "reservas/OQ-ERP-RES-001_02_vendedor_2_ve_lo_separado_por_otro.png", E + "equivalencias/OQ-ERP-EQ-002_01_pedido_2000_det_vista_previa_3_kits.png", E + "listas_precios/03_pedido_otro_cliente_lista_privado.png", f5 + "OQ-ERP-VEN-004_02_factura_electronica_emitida.png"],
  "say": "En ventas, cada vendedor ve en tiempo real lo que otros ya separaron, se vende por determinaciones o por kits completos, y cada cliente tiene su propia lista de precios."},
 {"type": "screens", "kicker": "Confiable por diseño", "title": "Seguro y auditado de punta a punta", "bullets": ["Doble factor de autenticación", "Quien registra no aprueba", "Bitácora que nadie puede alterar", "Automatizaciones que avisan solas"],
  "shots": [f1 + "OQ-ERP-SEC-003_01_jefe_no_contabiliza_lo_propio.png", f1 + "OQ-ERP-SEC-002_02_jefe_pide_codigo_en_cada_ingreso.png", f1 + "OQ-ERP-AUD-001_01_bitacora_de_auditoria.png", E + "automatizaciones/OQ-ERP-JOB-002_02_campana_en_la_pantalla_de_modulos.png"],
  "say": "Y todo es confiable por diseño: doble factor, quien registra no aprueba, una bitácora que nadie puede alterar, y automatizaciones que avisan solas."},
 {"type": "html", "html": """<div class="k">El plan</div><h2>12 fases · una entrega en uso en cada fase</h2>
   <div class="months" style="grid-template-columns:repeat(6,1fr)">
   <div class="m"><div class="n">Fase 1</div><div class="t">Diseño contable</div></div><div class="m"><div class="n">Fase 2</div><div class="t">Asientos y auditoría</div></div>
   <div class="m"><div class="n">Fase 3</div><div class="t">Libros y saldos</div></div><div class="m"><div class="n">Fase 4</div><div class="t">Cobrar y pagar</div></div>
   <div class="m"><div class="n">Fase 5</div><div class="t">Crédito y bancos</div></div><div class="m"><div class="n">Fase 6</div><div class="t">Activos y cierre</div></div>
   <div class="m"><div class="n">Fase 7</div><div class="t">Factura SRI</div></div><div class="m"><div class="n">Fase 8</div><div class="t">Retenciones y guías</div></div>
   <div class="m"><div class="n">Fase 9</div><div class="t">Lotes y Calidad</div></div><div class="m"><div class="n">Fase 10</div><div class="t">Despacho y trazas</div></div>
   <div class="m"><div class="n">Fase 11</div><div class="t">Compras y ventas</div></div><div class="m acc"><div class="n">Fase 12</div><div class="t">Sistema oficial</div></div></div>
   <p class="l" style="margin-top:40px">Oracle sigue siendo el libro oficial hasta dos cierres en paralelo sin diferencias.</p>""",
  "say": "El plan tiene doce fases, con una entrega en uso en cada fase, probada y aceptada por el área dueña. Oracle sigue siendo el libro oficial hasta lograr dos cierres en paralelo sin diferencias."},
 {"type": "html", "html": """<div class="k">No es una promesa</div><h2>El SPI ya se construyó así</h2><div class="big3">
   <div class="num"><div class="v">67</div><div class="d">módulos en producción</div></div><div class="num"><div class="v">12</div><div class="d">meses de construcción</div></div>
   <div class="num ok"><div class="v">40.700</div><div class="d">USD al año en herramientas que ya no se compran</div></div></div>""",
  "say": "Y no es una promesa. El SPI, con sesenta y siete módulos en producción, se construyó así, en doce meses, y hoy ahorra más de cuarenta mil dólares al año en herramientas."},
 {"type": "html", "html": """<div class="k">La decisión</div><h2>Con su firma, FAM ERP empieza el próximo mes</h2>
   <div class="sig" style="grid-template-columns:repeat(4,1fr)"><div>Elaboró<small>Enterprise IT Operations Head</small></div><div>Revisó<small>Finance Business Operations Head</small></div>
   <div>Validó<small>Wellbeing &amp; Culture Partner</small></div><div>Aprobó<small>General Manager</small></div></div>
   <p class="l big" style="margin-top:70px">FAM ERP · el sistema que Famproject necesita, construido en casa.</p>""",
  "say": "Con su firma, FAM ERP empieza el próximo mes. El sistema que Famproject necesita, construido en casa."},
]
