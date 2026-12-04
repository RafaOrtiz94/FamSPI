/**
 * Definiciones de los procedimientos de Calidad que usan la tabla comun calidad_registros.
 * Fuente: docs/Procedimientos/Calidad/<codigo>.pdf. El frontend lee estas definiciones
 * (GET /calidad/registros/:module/definicion) para armar formularios, estados y acciones.
 *
 * Campo:  { name, label, type: text|textarea|number|date|time|select|url|checkbox|parent, required, options, hint, placeholder, max, min (number) }
 * Accion: { to, label, primary?, confirm?, noteRequired?, noteLabel? }
 */

const opt = (pairs) => pairs.map(([value, label]) => ({ value, label }));

const CA0106 = {
  code: "CA0106",
  title: "Retiro del producto del mercado",
  procedure: "CA-01-06 V06",
  kinds: {
    retiro: {
      label: "Retiros",
      singular: "Retiro",
      initial: "abierto",
      statuses: {
        abierto: { label: "Abierto", tone: "sky" },
        notificando: { label: "Notificando clientes", tone: "amber" },
        retirando: { label: "Retirando producto", tone: "amber" },
        en_bodega: { label: "En bodega, área restringida", tone: "amber" },
        informe: { label: "Informe en revisión", tone: "indigo" },
        cerrado: { label: "Cerrado", tone: "emerald" },
      },
      actions: {
        abierto: [{ to: "notificando", label: "Notificar a clientes", primary: true }],
        notificando: [{ to: "retirando", label: "Iniciar retiro", primary: true }],
        retirando: [{ to: "en_bodega", label: "Producto en bodega", primary: true }],
        en_bodega: [{ to: "informe", label: "Enviar informe", primary: true }],
        informe: [
          { to: "cerrado", label: "Cerrar retiro", primary: true, noteRequired: true, noteLabel: "Disposición final indicada por el proveedor" },
          { to: "en_bodega", label: "Devolver", noteRequired: true, noteLabel: "Qué falta en el informe" },
        ],
        cerrado: [],
      },
      fields: [
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["real", "Retiro real"], ["simulacro", "Simulacro anual"]]) },
        { name: "clase", label: "Clase de retiro", type: "select", required: true,
          options: opt([["I", "Clase I · urgente"], ["II", "Clase II · no urgente"], ["III", "Clase III · sin riesgo"]]),
          hint: "La indica el comunicado del titular del registro sanitario" },
        { name: "origen", label: "Quién lo comunica", type: "select", required: true,
          options: opt([["proveedor", "Proveedor / titular del registro"], ["arcsa", "ARCSA"], ["msp", "Ministerio de Salud Pública"], ["denuncia", "Denuncia de consumidor"], ["interno", "Simulacro interno"]]) },
        { name: "fecha_notificacion", label: "Fecha del comunicado", type: "date", required: true },
        { name: "producto", label: "Producto", type: "text", required: true, max: 255 },
        { name: "lotes", label: "Lote o lotes", type: "text", required: true, max: 500 },
        { name: "proveedor", label: "Proveedor / titular", type: "text", max: 255 },
        { name: "motivo", label: "Motivo del retiro", type: "textarea", required: true, max: 4000 },
        { name: "cantidad_distribuida", label: "Cantidad distribuida", type: "number", hint: "Según la lista de distribución de SILVER" },
        { name: "responsable", label: "Responsable del retiro", type: "text", required: true, max: 255 },
        { name: "comunicado_url", label: "Enlace al comunicado", type: "url", placeholder: "https://drive.google.com/…" },
      ],
    },
    cliente: {
      label: "Clientes (F.CA-10)",
      singular: "Cliente",
      parentKind: "retiro",
      initial: "notificado",
      statuses: {
        notificado: { label: "Notificado", tone: "amber" },
        confirmado: { label: "Confirmó recepción", tone: "sky" },
        retirado: { label: "Producto retirado", tone: "emerald" },
      },
      actions: {
        notificado: [
          { to: "confirmado", label: "Confirmó recepción", primary: true },
          { to: "retirado", label: "Producto retirado" },
        ],
        confirmado: [{ to: "retirado", label: "Producto retirado", primary: true }],
        retirado: [],
      },
      fields: [
        { name: "parent_id", label: "Retiro", type: "parent", required: true },
        { name: "cliente", label: "Cliente", type: "text", required: true, max: 255 },
        { name: "contacto", label: "Contacto (teléfono o correo)", type: "text", max: 255 },
        { name: "medio", label: "Cómo se notificó", type: "select", options: opt([["telefono", "Teléfono"], ["email", "Correo"], ["ambos", "Teléfono y correo"]]) },
        { name: "factura", label: "N.º de factura", type: "text", max: 100 },
        { name: "cantidad_facturada", label: "Cantidad facturada", type: "number" },
        { name: "cantidad_recolectada", label: "Cantidad recolectada", type: "number" },
        { name: "fecha_retiro", label: "Fecha del retiro", type: "date" },
        { name: "lugar_retiro", label: "Lugar del retiro", type: "text", max: 255 },
        { name: "responsable_retiro", label: "Quién retiró", type: "text", max: 255 },
      ],
    },
  },
};


const CA0107 = {
  code: "CA0107",
  title: "Quejas y reclamos",
  procedure: "CA-01-07 V07",
  kinds: {
    queja: {
      label: "Quejas (F.CA-11)",
      singular: "Queja",
      initial: "recibida",
      statuses: {
        recibida: { label: "Recibida", tone: "sky" },
        evaluada: { label: "Evaluada", tone: "sky" },
        investigacion: { label: "En investigación", tone: "amber" },
        acciones: { label: "Acciones en curso", tone: "amber" },
        verificacion: { label: "Por verificar", tone: "indigo" },
        cerrada: { label: "Cerrada", tone: "emerald" },
      },
      actions: {
        recibida: [{ to: "evaluada", label: "Evaluación hecha", primary: true }],
        evaluada: [{ to: "investigacion", label: "Iniciar investigación", primary: true }],
        investigacion: [{ to: "acciones", label: "Definir acciones", primary: true }],
        acciones: [{ to: "verificacion", label: "Enviar a verificación", primary: true }],
        verificacion: [
          { to: "cerrada", label: "Cerrar queja", primary: true, noteRequired: true, noteLabel: "Verificación del responsable técnico" },
          { to: "acciones", label: "El cliente rechaza", noteRequired: true, noteLabel: "Qué rechaza el cliente y qué alternativa se le ofrece" },
        ],
        cerrada: [],
      },
      fields: [
        { name: "fecha_recepcion", label: "Fecha de recepción", type: "date", required: true },
        { name: "canal", label: "Cómo llegó", type: "select", required: true, options: opt([["correo", "Correo electrónico"], ["telefono", "Teléfono"], ["otro", "Otro"]]) },
        { name: "cliente", label: "Cliente o reclamante", type: "text", required: true, max: 255 },
        { name: "contacto", label: "Contacto", type: "text", max: 255 },
        { name: "producto_servicio", label: "Producto o servicio", type: "text", required: true, max: 255 },
        { name: "descripcion", label: "Descripción de la queja", type: "textarea", required: true, max: 4000 },
        { name: "proceso", label: "Proceso al que corresponde", type: "select", required: true,
          options: opt([["comercial", "Comercial"], ["servicio", "Servicio técnico"], ["bodega", "Bodega y logística"], ["operaciones", "Operaciones"], ["calidad", "Calidad"], ["administracion", "Administración"], ["otro", "Otro"]]) },
        { name: "responsable", label: "Responsable asignado", type: "text", required: true, max: 255 },
        { name: "desviacion", label: "Tipo de desviación", type: "select", required: true, options: opt([["critica", "Crítica"], ["mayor", "Mayor"], ["menor", "Menor"]]) },
        { name: "herramienta", label: "Herramienta de análisis", type: "select", options: opt([["lluvia_ideas", "Lluvia de ideas"], ["cinco_porques", "Los 5 por qué"], ["otra", "Otra"]]) },
        { name: "causa_raiz", label: "Causa raíz", type: "textarea", max: 4000 },
        { name: "acciones_inmediatas", label: "Acciones inmediatas", type: "textarea", max: 4000 },
        { name: "acciones_correctivas", label: "Acciones correctivas o preventivas", type: "textarea", max: 4000 },
        { name: "fecha_limite", label: "Fecha límite de las acciones", type: "date", hint: "Si pasa de 72 horas, pide la ampliación y avisa al cliente" },
        { name: "ampliacion_plazo", label: "Se pidió ampliar el plazo (más de 72 horas)", type: "checkbox" },
        { name: "notificar_arcsa", label: "Requiere evaluar notificación a ARCSA", type: "checkbox" },
      ],
    },
  },
};


const PROCESOS = opt([["comercial", "Comercial"], ["servicio", "Servicio técnico"], ["bodega", "Bodega y logística"], ["operaciones", "Operaciones"], ["calidad", "Calidad"], ["administracion", "Administración"], ["finanzas", "Finanzas"], ["ti", "Tecnología"], ["otro", "Otro"]]);

const CA0109 = {
  code: "CA0109",
  title: "Acciones correctivas y preventivas",
  procedure: "CA-01-09 V05",
  kinds: {
    capa: {
      label: "CAPA (F.CA-15)",
      singular: "Acción",
      initial: "abierta",
      // AC2026001 · AP2026001 · PM2026001 (tipo + año en curso + secuencial)
      sequence: { prefix: (data, today) => `${data.tipo}${today.slice(0, 4)}`, digits: 3 },
      statuses: {
        abierta: { label: "Abierta", tone: "sky" },
        investigacion: { label: "En investigación", tone: "amber" },
        ejecucion: { label: "Plan en ejecución", tone: "amber" },
        verificacion: { label: "Por verificar eficacia", tone: "indigo" },
        cerrada: { label: "Cerrada · eficaz", tone: "emerald" },
        no_eficaz: { label: "No eficaz", tone: "rose" },
      },
      actions: {
        abierta: [{ to: "investigacion", label: "Iniciar investigación", primary: true }],
        investigacion: [{ to: "ejecucion", label: "Aprobar plan de acción", primary: true }],
        ejecucion: [{ to: "verificacion", label: "Plan cumplido", primary: true }],
        verificacion: [
          { to: "cerrada", label: "Cerrar: fue eficaz", primary: true, noteRequired: true, noteLabel: "Cómo se verificó que el problema no se repite" },
          { to: "no_eficaz", label: "No fue eficaz", noteRequired: true, noteLabel: "Por qué no fue eficaz (se abrirá un nuevo desvío)" },
        ],
        cerrada: [],
        no_eficaz: [],
      },
      fields: [
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["AC", "Acción correctiva"], ["AP", "Acción preventiva"], ["PM", "Propuesta de mejora"]]),
          hint: "El código (AC2026001…) se asigna al guardar" },
        { name: "criticidad", label: "Criticidad", type: "select", required: true, options: opt([["critica", "Crítica"], ["mayor", "Mayor"]]),
          hint: "Las menores se registran como incidencia (F.CA-25)" },
        { name: "origen", label: "Dónde se detectó", type: "select", required: true,
          options: opt([["auditoria_interna", "Auditoría interna"], ["auditoria_externa", "Auditoría externa"], ["autoinspeccion", "Autoinspección (F.CA-02)"], ["inspeccion", "Inspección de ente regulador"], ["proceso", "Operación del proceso"], ["incidencia_recurrente", "Incidencia repetida más de 3 veces"], ["otro", "Otro"]]) },
        { name: "fecha_deteccion", label: "Fecha de detección", type: "date", required: true },
        { name: "proceso", label: "Proceso", type: "select", required: true, options: PROCESOS },
        { name: "responsable", label: "Responsable del proceso", type: "text", required: true, max: 255 },
        { name: "hallazgo", label: "Desviación o hallazgo", type: "textarea", required: true, max: 4000 },
        { name: "accion_inmediata", label: "Acción correctiva inmediata", type: "textarea", max: 4000 },
        { name: "herramienta", label: "Herramienta de análisis", type: "select", options: opt([["cinco_porques", "Los 5 por qué"], ["ishikawa", "Diagrama de Ishikawa (6 M)"], ["otra", "Otra"]]) },
        { name: "causa_raiz", label: "Causa raíz", type: "textarea", max: 4000 },
        { name: "plan_accion", label: "Plan de acción", type: "textarea", max: 4000 },
        { name: "fecha_compromiso", label: "Fecha comprometida", type: "date" },
        { name: "evidencia_url", label: "Enlace a la evidencia", type: "url", placeholder: "https://drive.google.com/…" },
      ],
    },
    incidencia: {
      label: "Incidencias (F.CA-25)",
      singular: "Incidencia",
      initial: "registrada",
      // AAAAMM + secuencial del mes (20261201)
      sequence: { prefix: (data, today) => today.slice(0, 7).replace("-", ""), digits: 2 },
      statuses: {
        registrada: { label: "Registrada", tone: "amber" },
        cerrada: { label: "Cerrada", tone: "emerald" },
        escalada: { label: "Escalada a CAPA", tone: "indigo" },
      },
      actions: {
        registrada: [
          { to: "cerrada", label: "Cerrar incidencia", primary: true },
          { to: "escalada", label: "Escalar a CAPA", noteRequired: true, noteLabel: "Por qué se escala (p. ej. se repitió más de 3 veces)" },
        ],
        cerrada: [],
        escalada: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "proceso", label: "Proceso", type: "select", required: true, options: PROCESOS },
        { name: "descripcion", label: "Qué pasó", type: "textarea", required: true, max: 4000 },
        { name: "accion_tomada", label: "Acción tomada", type: "textarea", max: 4000 },
        { name: "responsable", label: "Responsable", type: "text", required: true, max: 255 },
        { name: "recurrente", label: "Ya ocurrió antes (autoinspección F.CA-02)", type: "checkbox" },
      ],
    },
  },
};


const CA0108 = {
  code: "CA0108",
  title: "Contingencia de productos refrigerados",
  procedure: "CA-01-08 V08",
  kinds: {
    evento: {
      label: "Contingencias",
      singular: "Contingencia",
      initial: "detectada",
      statuses: {
        detectada: { label: "Detectada", tone: "rose" },
        atendiendo: { label: "Atendiendo", tone: "amber" },
        evacuado: { label: "Producto evacuado", tone: "amber" },
        recuperada: { label: "Temperatura recuperada", tone: "indigo" },
        cerrada: { label: "Cerrada", tone: "emerald" },
      },
      actions: {
        detectada: [{ to: "atendiendo", label: "Personal en bodega", primary: true }],
        atendiendo: [
          { to: "recuperada", label: "Temperatura recuperada", primary: true },
          { to: "evacuado", label: "Evacuar producto", noteRequired: true, noteLabel: "A dónde se trasladó y qué inventario se hizo" },
        ],
        evacuado: [{ to: "recuperada", label: "Producto de vuelta", primary: true, noteRequired: true, noteLabel: "Hora de retorno (la cámara debe llevar 30 min en rango)" }],
        recuperada: [{ to: "cerrada", label: "Cerrar contingencia", primary: true, noteRequired: true, noteLabel: "Estado del producto y si se abre una CAPA" }],
        cerrada: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "hora", label: "Hora de la alarma", type: "time", required: true },
        { name: "tipo", label: "Qué pasó", type: "select", required: true,
          options: opt([["descenso", "Temperatura bajo 2,5 °C"], ["aumento", "Temperatura sobre 7,5 °C"], ["corte_energia", "Corte de energía"], ["falla_sitrad", "Falla de comunicación de Sitrad"]]) },
        { name: "equipo", label: "Equipo", type: "select", required: true, options: opt([["camara", "Cámara de frío"], ["refrigerador_r3", "Refrigerador R3"], ["otro", "Otro"]]) },
        { name: "temperatura", label: "Temperatura registrada (°C)", type: "number", min: -40 },
        { name: "horario", label: "Horario", type: "select", required: true, options: opt([["laborable", "Horas laborables"], ["fuera", "Fuera de oficina"]]) },
        { name: "causa", label: "Causa", type: "select",
          options: opt([["control", "Falla del sistema de control o refrigeración"], ["energia", "Falta de energía eléctrica"], ["electrico", "Daño en el sistema eléctrico"], ["otra", "Otra"]]) },
        { name: "minutos_respuesta", label: "Minutos hasta actuar", type: "number", hint: "No debe pasar de 19 min (calificación de la cámara)" },
        { name: "destino", label: "Producto evacuado a", type: "select", options: opt([["no", "No se evacuó"], ["refrigerador_r3", "Refrigerador R3"], ["coolers", "Coolers con geles (máximo 24 h)"]]) },
        { name: "generador", label: "Se encendió el generador", type: "checkbox" },
        { name: "proveedor_contactado", label: "Se llamó al proveedor de mantenimiento", type: "checkbox" },
        { name: "responsable", label: "Quién atendió", type: "text", required: true, max: 255 },
        { name: "descripcion", label: "Descripción y acciones", type: "textarea", max: 4000 },
        { name: "evidencia_url", label: "Enlace al reporte de Sitrad o inventario", type: "url", placeholder: "https://drive.google.com/…" },
      ],
    },
    generador: {
      label: "Generador (F.BO-11)",
      singular: "Prueba del generador",
      initial: "registrada",
      statuses: {
        registrada: { label: "Por revisar", tone: "amber" },
        revisada: { label: "Revisada", tone: "emerald" },
      },
      actions: {
        registrada: [{ to: "revisada", label: "Marcar revisada", primary: true }],
        revisada: [],
      },
      fields: [
        { name: "fecha", label: "Fecha de la prueba", type: "date", required: true },
        { name: "arranco", label: "¿Arrancó?", type: "select", required: true, options: opt([["si", "Sí, arrancó"], ["no", "No arrancó"]]) },
        { name: "minutos", label: "Minutos encendido", type: "number" },
        { name: "combustible", label: "Combustible", type: "select", options: opt([["lleno", "Lleno"], ["medio", "Medio"], ["bajo", "Bajo, hay que cargar"]]) },
        { name: "responsable", label: "Quién la hizo", type: "text", required: true, max: 255 },
        { name: "observaciones", label: "Observaciones", type: "textarea", max: 2000 },
      ],
    },
    preventiva: {
      label: "Preventivas",
      singular: "Actividad preventiva",
      initial: "programada",
      statuses: {
        programada: { label: "Programada", tone: "sky" },
        realizada: { label: "Realizada", tone: "emerald" },
      },
      actions: {
        programada: [{ to: "realizada", label: "Marcar realizada", primary: true, noteRequired: true, noteLabel: "Resultado y fecha real" }],
        realizada: [],
      },
      fields: [
        { name: "actividad", label: "Actividad", type: "select", required: true,
          options: opt([["mantenimiento", "Mantenimiento preventivo"], ["calibracion", "Calibración de registradores"], ["pq", "Calificación de desempeño (PQ, cada 3 años)"]]) },
        { name: "equipo", label: "Equipo", type: "select", required: true, options: opt([["camara", "Cámara de frío"], ["refrigerador_r3", "Refrigerador R3"], ["registradores", "Registradores de temperatura"], ["generador", "Generador"]]) },
        { name: "fecha_programada", label: "Fecha programada", type: "date", required: true },
        { name: "proveedor", label: "Proveedor", type: "text", max: 255 },
        { name: "certificado_url", label: "Enlace al informe o certificado", type: "url", placeholder: "https://drive.google.com/…" },
      ],
    },
  },
};


const CA0103 = {
  code: "CA0103",
  title: "Buenas prácticas de almacenamiento",
  procedure: "CA-01-03 V09",
  kinds: {
    inspeccion: {
      label: "Inspecciones",
      singular: "Inspección",
      initial: "abierta",
      statuses: {
        abierta: { label: "Con acciones pendientes", tone: "amber" },
        cerrada: { label: "Cerrada", tone: "emerald" },
        capa: { label: "Pasó a CAPA", tone: "indigo" },
      },
      actions: {
        abierta: [
          { to: "cerrada", label: "Cerrar inspección", primary: true, noteRequired: true, noteLabel: "Qué se corrigió" },
          { to: "capa", label: "Pasar a CAPA", noteRequired: true, noteLabel: "Por qué necesita una CAPA (p. ej. se repite más de 3 veces)" },
        ],
        cerrada: [],
        capa: [],
      },
      fields: [
        { name: "tipo", label: "Tipo", type: "select", required: true,
          options: opt([["autoinspeccion", "Autoinspección BPADT (F.CA-02)"], ["instalaciones", "Estado de instalaciones (bodega y oficina)"]]) },
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "inspector", label: "Quién inspeccionó", type: "text", required: true, max: 255 },
        { name: "area", label: "Área", type: "select",
          options: opt([["todas", "Todas las áreas"], ["recepcion", "Recepción"], ["cuarentena", "Cuarentena"], ["aprobado", "Aprobado"], ["rechazado", "Rechazado"], ["devoluciones", "Devoluciones y retiro"], ["despacho", "Despacho"], ["cadena_frio", "Cadena de frío"], ["oficina", "Oficina"]]) },
        { name: "hallazgos", label: "Hallazgos", type: "textarea", max: 4000, hint: "Déjalo vacío si todo estuvo conforme" },
        { name: "no_conformidades", label: "N.º de no conformidades", type: "number" },
        { name: "acciones", label: "Acciones pedidas al responsable", type: "textarea", max: 4000 },
        { name: "checklist_url", label: "Enlace al check list firmado", type: "url", placeholder: "https://drive.google.com/…" },
      ],
      // Sin hallazgos no hay nada que seguir: nace cerrada.
      initialFrom: (data) => (data.hallazgos || Number(data.no_conformidades) > 0 ? "abierta" : "cerrada"),
    },
    control: {
      label: "Controles de seguridad",
      singular: "Control",
      initial: "registrado",
      statuses: {
        registrado: { label: "Por corregir", tone: "amber" },
        conforme: { label: "Conforme", tone: "emerald" },
      },
      actions: {
        registrado: [{ to: "conforme", label: "Marcar conforme", primary: true, noteRequired: true, noteLabel: "Qué se corrigió o repuso" }],
        conforme: [],
      },
      fields: [
        { name: "control", label: "Control", type: "select", required: true,
          options: opt([["extintores", "Extintores (mensual)"], ["botiquines", "Botiquines (mensual)"], ["detectores", "Detectores de humo (mensual)"], ["evacuacion", "Vías de evacuación (mensual)"], ["iluminacion", "Iluminación de emergencia (mensual)"], ["hidratacion", "Punto de hidratación (quincenal)"]]) },
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "ubicacion", label: "Ubicación", type: "text", max: 255, placeholder: "Primer piso, planta alta, vehículo…" },
        { name: "resultado", label: "Resultado", type: "select", required: true, options: opt([["conforme", "Todo conforme"], ["no_conforme", "Hay algo que corregir"]]),
          hint: "Si todo está conforme, el control se cierra solo" },
        { name: "observaciones", label: "Observaciones", type: "textarea", max: 2000, placeholder: "Caducados, recargas, pruebas que fallaron…" },
        { name: "responsable", label: "Quién lo hizo", type: "text", required: true, max: 255 },
      ],
      // Un control conforme no necesita seguimiento: nace cerrado.
      initialFrom: (data) => (data.resultado === "conforme" ? "conforme" : "registrado"),
    },
    entrega: {
      label: "Uniformes y EPP",
      singular: "Entrega",
      initial: "entregada",
      statuses: {
        entregada: { label: "Falta el acta firmada", tone: "amber" },
        firmada: { label: "Acta firmada", tone: "emerald" },
      },
      actions: {
        entregada: [{ to: "firmada", label: "Acta firmada", primary: true }],
        firmada: [],
      },
      fields: [
        { name: "persona", label: "Persona", type: "text", required: true, max: 255 },
        { name: "cargo", label: "Cargo", type: "text", max: 255 },
        { name: "fecha", label: "Fecha de entrega", type: "date", required: true },
        { name: "prendas", label: "Prendas y equipos entregados", type: "textarea", required: true, max: 2000, placeholder: "Mandil, zapatos punta de acero, faja lumbar, chompa térmica…" },
        { name: "acta_url", label: "Enlace al acta (Anexo 2)", type: "url", placeholder: "https://drive.google.com/…" },
      ],
    },
  },
};

const LINK = (name, label) => ({ name, label, type: "url", placeholder: "https://drive.google.com/…" });
const ESCALA = (labels) => opt(labels.map((l, i) => [String(i + 1), `${i + 1} · ${l}`]));

// CA-01-10 (7.2.4): valor = probabilidad × impacto (1–16). Hasta 4 aceptable, 6–8 tolerable, 9 o más alto.
const riskValue = (d) => Number(d.probabilidad || 0) * Number(d.impacto || 0);

const CA0110 = {
  code: "CA0110",
  title: "Gestión de riesgos",
  procedure: "CA-01-10 V04",
  kinds: {
    riesgo: {
      label: "Matriz de riesgos (F.CA-14)",
      singular: "Riesgo",
      initial: "vigente",
      statuses: {
        tratamiento: { label: "Riesgo alto: requiere acciones", tone: "rose" },
        vigente: { label: "Controlado y en seguimiento", tone: "emerald" },
        capa: { label: "En CAPA", tone: "indigo" },
        retirado: { label: "Retirado de la matriz", tone: "slate" },
      },
      actions: {
        tratamiento: [
          { to: "vigente", label: "Acciones implementadas", primary: true, noteRequired: true, noteLabel: "Qué se hizo para bajar el riesgo" },
          { to: "capa", label: "Pasar a CAPA", noteRequired: true, noteLabel: "Por qué necesita una CAPA" },
        ],
        vigente: [{ to: "retirado", label: "Retirar de la matriz", noteRequired: true, noteLabel: "Por qué ya no aplica" }],
        capa: [{ to: "vigente", label: "CAPA cerrada", primary: true, noteRequired: true, noteLabel: "Código de la CAPA y resultado" }],
        retirado: [],
      },
      fields: [
        { name: "area", label: "Área", type: "select", required: true, options: opt([["gerencia", "Gerencia general"], ["administrativa", "Administrativa y financiera"], ["calidad", "Calidad"], ["bodega", "Bodega y logística"], ["comercial", "Comercial"], ["servicio", "Servicio técnico y aplicaciones"], ["ti", "Tecnología"]]) },
        { name: "proceso", label: "Proceso o puesto", type: "text", required: true, max: 255, placeholder: "Adquisición de insumos, descarga de data…" },
        { name: "responsable", label: "Responsable del área", type: "text", required: true, max: 255 },
        { name: "tipo", label: "Tipo de riesgo", type: "select", required: true, options: opt([["estrategico", "Estratégico"], ["financiero", "Financiero"], ["operacional", "Operacional"], ["cumplimiento", "Cumplimiento"]]) },
        { name: "riesgo", label: "Riesgo identificado", type: "textarea", required: true, max: 2000 },
        { name: "probabilidad", label: "Probabilidad", type: "select", required: true, options: ESCALA(["Muy baja", "Baja", "Media", "Alta"]) },
        { name: "impacto", label: "Impacto", type: "select", required: true, options: ESCALA(["Muy bajo", "Bajo", "Medio", "Alto"]),
          hint: "Valor = probabilidad × impacto. Desde 9 es riesgo alto y pide acciones." },
        { name: "control", label: "Control detallado", type: "textarea", max: 2000, placeholder: "Procedimiento, revisión o verificación que lo controla" },
        { name: "documento", label: "Documento de referencia", type: "text", max: 100, placeholder: "CA-01-05, F.BO-04…" },
        { name: "revisor", label: "Responsable de revisar el control", type: "text", max: 255 },
        { name: "frecuencia", label: "Frecuencia de revisión", type: "select", options: opt([["mensual", "Mensual"], ["trimestral", "Trimestral"], ["semestral", "Semestral"], ["anual", "Anual"]]) },
        { name: "acciones", label: "Acciones implementadas", type: "textarea", max: 2000 },
      ],
      initialFrom: (d) => (riskValue(d) >= 9 ? "tratamiento" : "vigente"),
    },
    revision: {
      label: "Revisión anual",
      singular: "Revisión",
      initial: "realizada",
      statuses: { realizada: { label: "Realizada", tone: "emerald" } },
      actions: { realizada: [] },
      fields: [
        { name: "fecha", label: "Fecha de la reunión", type: "date", required: true },
        { name: "participantes", label: "Participantes", type: "textarea", required: true, max: 2000 },
        { name: "conclusiones", label: "Conclusiones y cambios a la matriz", type: "textarea", required: true, max: 4000 },
        LINK("acta_url", "Enlace al acta"),
      ],
    },
  },
};

const CA0111 = {
  code: "CA0111",
  title: "Derrames e incidentes",
  procedure: "CA-01-11 V05",
  kinds: {
    incidente: {
      label: "Incidentes (F.CA-13)",
      singular: "Incidente",
      initial: "registrado",
      statuses: {
        registrado: { label: "Por verificar (Responsable Técnico)", tone: "amber" },
        verificado: { label: "Verificado: falta el informe", tone: "sky" },
        cerrado: { label: "Cerrado", tone: "emerald" },
        capa: { label: "Pasó a CAPA", tone: "indigo" },
      },
      actions: {
        registrado: [{ to: "verificado", label: "Verificado", primary: true }],
        verificado: [
          { to: "cerrado", label: "Cerrar incidente", primary: true, noteRequired: true, noteLabel: "Informe y destino (devolución, baja, nota de crédito o incineración)" },
          { to: "capa", label: "Pasar a CAPA", noteRequired: true, noteLabel: "Por qué (más de 1 m², mala manipulación o mal transporte)" },
        ],
        cerrado: [],
        capa: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "etapa", label: "Dónde ocurrió", type: "select", required: true, options: opt([["recepcion", "Recepción del producto"], ["almacenamiento", "Almacenamiento"], ["despacho", "Despacho"], ["transporte", "Distribución y transporte"]]) },
        { name: "producto", label: "Producto", type: "text", required: true, max: 255 },
        { name: "presentacion", label: "Presentación", type: "text", max: 255 },
        { name: "lote", label: "Lote", type: "text", required: true, max: 100 },
        { name: "cantidad", label: "Cantidad afectada", type: "number", required: true },
        { name: "proveedor", label: "Proveedor", type: "text", max: 255, hint: "En recepción: se le notifica para la reposición" },
        { name: "cliente", label: "Cliente", type: "text", max: 255, hint: "Si pasó en la entrega" },
        { name: "factura", label: "N.º de factura", type: "text", max: 100 },
        { name: "descripcion", label: "Qué pasó y cómo se limpió", type: "textarea", required: true, max: 4000 },
        { name: "grave", label: "Cubre más de 1 m² o fue por mala manipulación", type: "checkbox", hint: "Requiere una CAPA (F.CA-15)" },
        { name: "responsable", label: "Quién lo registró", type: "text", required: true, max: 255 },
        LINK("evidencia_url", "Enlace a fotos o informe"),
      ],
    },
    kit: {
      label: "Kit de derrames",
      singular: "Revisión del kit",
      initial: "por_reponer",
      statuses: {
        por_reponer: { label: "Falta reponer (máx. 24 h)", tone: "amber" },
        completo: { label: "Completo", tone: "emerald" },
      },
      actions: {
        por_reponer: [{ to: "completo", label: "Kit repuesto", primary: true, noteRequired: true, noteLabel: "Qué se repuso" }],
        completo: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "ubicacion", label: "Kit", type: "select", required: true, options: opt([["bodega", "Bodega"], ["vehiculo", "Vehículo de transporte"]]) },
        { name: "motivo", label: "Motivo", type: "select", required: true, options: opt([["semestral", "Revisión semestral (Anexo 2)"], ["uso", "Se usó en un incidente"]]) },
        { name: "estado", label: "Resultado", type: "select", required: true, options: opt([["completo", "Está completo"], ["faltantes", "Faltan elementos"]]) },
        { name: "faltantes", label: "Qué falta", type: "textarea", max: 2000, placeholder: "Guantes de nitrilo, aserrín, bolsas rojas…" },
        { name: "responsable", label: "Quién revisó", type: "text", required: true, max: 255 },
      ],
      initialFrom: (d) => (d.estado === "completo" ? "completo" : "por_reponer"),
    },
  },
};

const CA0112 = {
  code: "CA0112",
  title: "Higiene personal",
  procedure: "CA-01-12 V04",
  kinds: {
    verificacion: {
      label: "Verificaciones",
      singular: "Verificación",
      initial: "por_corregir",
      statuses: {
        por_corregir: { label: "Por corregir", tone: "amber" },
        conforme: { label: "Conforme", tone: "emerald" },
      },
      actions: {
        por_corregir: [{ to: "conforme", label: "Marcar corregido", primary: true, noteRequired: true, noteLabel: "Qué se corrigió" }],
        conforme: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "area", label: "Área", type: "select", required: true, options: opt([["bodega", "Bodega"], ["camara", "Cámara de frío"], ["oficina", "Oficina"], ["banos", "Servicios higiénicos"]]) },
        { name: "persona", label: "Persona verificada", type: "text", max: 255, hint: "Déjalo vacío si fue una verificación general" },
        { name: "resultado", label: "Resultado", type: "select", required: true, options: opt([["conforme", "Cumple las prácticas"], ["no_conforme", "Hay incumplimientos"]]) },
        { name: "incumplimientos", label: "Incumplimientos", type: "textarea", max: 2000, placeholder: "Mandil en mal estado, joyas, comer en bodega, cabello suelto…" },
        { name: "responsable", label: "Quién verificó", type: "text", required: true, max: 255 },
      ],
      initialFrom: (d) => (d.resultado === "conforme" ? "conforme" : "por_corregir"),
    },
    examen: {
      label: "Exámenes ocupacionales",
      singular: "Examen",
      initial: "registrado",
      statuses: { registrado: { label: "Registrado", tone: "emerald" } },
      actions: { registrado: [] },
      fields: [
        { name: "persona", label: "Persona", type: "text", required: true, max: 255 },
        { name: "cargo", label: "Cargo", type: "text", max: 255 },
        { name: "fecha", label: "Fecha del examen", type: "date", required: true },
        { name: "resultado", label: "Resultado", type: "select", required: true, options: opt([["apto", "Apto"], ["apto_restricciones", "Apto con restricciones"], ["no_apto", "No apto"]]) },
        { name: "vacunas", label: "Vacunas al día", type: "text", max: 255 },
        LINK("certificado_url", "Enlace al certificado"),
      ],
    },
    novedad: {
      label: "Lesiones y enfermedades",
      singular: "Novedad",
      initial: "activa",
      statuses: {
        activa: { label: "Con medida vigente", tone: "amber" },
        cerrada: { label: "Cerrada", tone: "emerald" },
      },
      actions: {
        activa: [{ to: "cerrada", label: "Cerrar novedad", primary: true, noteRequired: true, noteLabel: "Cómo terminó (regresó a sus funciones, alta médica…)" }],
        cerrada: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "persona", label: "Persona", type: "text", required: true, max: 255 },
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["respiratoria", "Síntomas respiratorios"], ["herida", "Herida o lesión"], ["cutanea", "Infección cutánea"], ["otra", "Otra"]]) },
        { name: "medida", label: "Medida que decidió el Responsable Técnico", type: "select", required: true, options: opt([["mascarilla", "Uso de mascarilla"], ["guantes", "Uso de guantes"], ["aposito", "Cubrir con apósito impermeable"], ["separacion", "Separación temporal del trabajo"], ["otra", "Otra"]]) },
        { name: "hasta", label: "Hasta", type: "date" },
        { name: "observaciones", label: "Observaciones", type: "textarea", max: 2000 },
      ],
    },
  },
};

const CA0113 = {
  code: "CA0113",
  title: "Comunicación interna y externa",
  procedure: "CA-01-13 V05",
  kinds: {
    comunicado: {
      label: "Comunicados (F.CA-16)",
      singular: "Comunicado",
      initial: "recibido",
      statuses: {
        recibido: { label: "Por revisar", tone: "amber" },
        distribucion: { label: "En distribución", tone: "sky" },
        distribuido: { label: "Distribuido", tone: "emerald" },
      },
      actions: {
        recibido: [{ to: "distribucion", label: "Empezar la distribución", primary: true }],
        distribucion: [{ to: "distribuido", label: "Distribución completa", primary: true, noteRequired: true, noteLabel: "Evidencia (acuses firmados o correos archivados)" }],
        distribuido: [],
      },
      fields: [
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["externa", "Externa: llega a Famproject"], ["interna", "Interna: para el personal"]]) },
        { name: "clase", label: "Clase de comunicado", type: "select", options: opt([["qn", "QN · Calidad"], ["mkt", "MKT · Comercial"], ["sbn", "SBN · Servicio técnico"], ["arcsa", "ARCSA u otra autoridad"], ["otro", "Otro"]]) },
        { name: "origen", label: "Quién lo emite", type: "text", required: true, max: 255, placeholder: "Roche, ARCSA, Gerencia General…" },
        { name: "fecha_recepcion", label: "Fecha de recepción", type: "date", required: true, hint: "Se ejecuta en máximo 10 días hábiles" },
        { name: "asunto", label: "Asunto", type: "text", required: true, max: 255 },
        { name: "productos", label: "Producto, lote o equipo", type: "text", max: 255 },
        { name: "area", label: "Área que lo imparte", type: "select", required: true, options: PROCESOS },
        { name: "medio", label: "Medio", type: "select", options: opt([["fisico", "Documento físico (2 copias)"], ["email", "Correo"], ["memorando", "Memorando"], ["cartelera", "Cartelera"], ["telefono", "Teléfono o mensaje"], ["quipux", "Quipux"]]) },
        { name: "destinatarios", label: "Destinatarios", type: "textarea", max: 4000, placeholder: "Clientes a los que se distribuyó el producto, áreas o todo el personal" },
        LINK("evidencia_url", "Enlace a la evidencia"),
      ],
    },
  },
};

const AREAS_FRIO = opt([["bodega", "Bodega (ambiente)"], ["camara", "Cámara de frío"], ["refrigerador_r3", "Refrigerador R3"], ["oficina", "Oficina"]]);

const CA0114 = {
  code: "CA0114",
  title: "Calificación de áreas de ambiente controlado",
  procedure: "CA-01-14 V04",
  kinds: {
    mapeo: {
      label: "Mapeos (F.CA-24)",
      singular: "Mapeo",
      initial: "programado",
      statuses: {
        programado: { label: "Programado", tone: "sky" },
        prueba: { label: "En prueba (7 días)", tone: "amber" },
        aprobado: { label: "Calificado", tone: "emerald" },
        no_conforme: { label: "No conforme", tone: "rose" },
      },
      actions: {
        programado: [{ to: "prueba", label: "Iniciar la prueba", primary: true }],
        prueba: [
          { to: "aprobado", label: "Área calificada", primary: true, noteRequired: true, noteLabel: "Resultado del reporte (F.CA-20)" },
          { to: "no_conforme", label: "No cumple", noteRequired: true, noteLabel: "Qué falló y qué se hará" },
        ],
        aprobado: [],
        no_conforme: [],
      },
      fields: [
        { name: "area", label: "Área", type: "select", required: true, options: AREAS_FRIO },
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["calificacion", "Calificación inicial"], ["recalificacion", "Recalificación (cada 3 años)"], ["modificacion", "Por modificación del área"]]) },
        { name: "fecha_programada", label: "Fecha programada", type: "date", required: true },
        { name: "fecha_fin", label: "Fecha de fin de la prueba", type: "date" },
        { name: "sensores", label: "N.º de sensores", type: "number", hint: "Mínimo 9: esquinas arriba y abajo y uno al centro" },
        { name: "rango", label: "Criterio de aceptación", type: "text", max: 255, placeholder: "15–25 °C, HR ≤ 65 %, excursiones ≤ 30 min" },
        { name: "punto_frio", label: "Punto más frío", type: "text", max: 255 },
        { name: "punto_caliente", label: "Punto más caliente", type: "text", max: 255 },
        { name: "proveedor", label: "Quién lo hace", type: "text", max: 255 },
        LINK("reporte_url", "Enlace al protocolo y reporte"),
      ],
    },
    revision: {
      label: "Descarga mensual",
      singular: "Descarga",
      initial: "descargada",
      statuses: {
        descargada: { label: "Falta la verificación", tone: "amber" },
        verificada: { label: "Verificada", tone: "emerald" },
      },
      actions: {
        descargada: [{ to: "verificada", label: "Verificar (Responsable Técnico)", primary: true }],
        verificada: [],
      },
      fields: [
        { name: "fecha", label: "Fecha de descarga", type: "date", required: true, hint: "En los 5 primeros días hábiles del mes" },
        { name: "area", label: "Área", type: "select", required: true, options: AREAS_FRIO },
        { name: "temp_promedio", label: "Temperatura promedio (°C)", type: "number", min: -40 },
        { name: "hr_promedio", label: "Humedad promedio (%)", type: "number" },
        { name: "excursiones", label: "N.º de excursiones", type: "number", required: true },
        { name: "observaciones", label: "Observaciones", type: "textarea", max: 2000 },
        { name: "responsable", label: "Quién descargó", type: "text", required: true, max: 255 },
        LINK("archivo_url", "Enlace al reporte firmado"),
      ],
    },
    desviacion: {
      label: "Desviaciones (F.CA-21)",
      singular: "Desviación",
      initial: "abierta",
      statuses: {
        abierta: { label: "En análisis", tone: "amber" },
        cerrada: { label: "Cerrada", tone: "emerald" },
        capa: { label: "Pasó a CAPA", tone: "indigo" },
      },
      actions: {
        abierta: [
          { to: "cerrada", label: "Cerrar desviación", primary: true, noteRequired: true, noteLabel: "Conclusión del análisis" },
          { to: "capa", label: "Pasar a CAPA", noteRequired: true, noteLabel: "Por qué necesita una CAPA" },
        ],
        cerrada: [],
        capa: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "hora", label: "Hora de la alarma", type: "time", required: true },
        { name: "area", label: "Área", type: "select", required: true, options: AREAS_FRIO },
        { name: "tipo", label: "Desviación", type: "select", required: true, options: opt([["temp_alta", "Temperatura alta"], ["temp_baja", "Temperatura baja"], ["hr_alta", "Humedad alta"], ["hr_baja", "Humedad baja"]]) },
        { name: "duracion", label: "Duración (minutos)", type: "number", required: true, hint: "Más de 30 min es una falla" },
        { name: "regreso", label: "¿Regresó al rango?", type: "select", required: true, options: opt([["si", "Sí"], ["no", "No"]]) },
        { name: "acciones", label: "Acciones tomadas", type: "textarea", required: true, max: 2000, placeholder: "Producto en cuarentena, cierre de puertas…" },
        { name: "responsable", label: "Responsable", type: "text", required: true, max: 255 },
      ],
    },
  },
};

const CA0115 = {
  code: "CA0115",
  title: "Auditorías internas y externas",
  procedure: "CA-01-15 V02",
  kinds: {
    auditoria: {
      label: "Auditorías e inspecciones",
      singular: "Auditoría",
      initial: "programada",
      statuses: {
        programada: { label: "Programada", tone: "sky" },
        realizada: { label: "Falta el plan de acción", tone: "amber" },
        plan: { label: "Plan de acción en curso", tone: "indigo" },
        cerrada: { label: "Cerrada", tone: "emerald" },
      },
      actions: {
        programada: [{ to: "realizada", label: "Auditoría realizada", primary: true }],
        realizada: [
          { to: "plan", label: "Plan de acción aprobado", primary: true, noteRequired: true, noteLabel: "Fecha de la reunión y plazos acordados" },
          { to: "cerrada", label: "Satisfactoria, sin hallazgos", confirm: true },
        ],
        plan: [{ to: "cerrada", label: "Plan cumplido", primary: true, noteRequired: true, noteLabel: "Evidencias enviadas y cierre" }],
        cerrada: [],
      },
      fields: [
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["interna", "Interna"], ["cliente", "Externa de cliente"], ["proveedor", "Externa de proveedor"], ["acreditacion", "Acreditación"], ["arcsa", "Inspección ARCSA"], ["gubernamental", "Otra inspección gubernamental"]]) },
        { name: "sin_anuncio", label: "Llegó sin anuncio", type: "checkbox", hint: "Se registra ya realizada" },
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "auditor", label: "Auditor o entidad", type: "text", required: true, max: 255 },
        { name: "alcance", label: "Alcance", type: "textarea", max: 2000, placeholder: "Áreas, procesos y documentos que se revisan" },
        { name: "resultado", label: "Resumen de hallazgos", type: "textarea", max: 4000 },
        LINK("informe_url", "Enlace al informe (F.CA-22)"),
      ],
      initialFrom: (d) => (d.sin_anuncio ? "realizada" : "programada"),
    },
    hallazgo: {
      label: "Plan de acción (F.CA-23)",
      singular: "Hallazgo",
      parentKind: "auditoria",
      initial: "abierto",
      statuses: {
        abierto: { label: "Por cumplir", tone: "amber" },
        cumplido: { label: "Cumplido", tone: "emerald" },
        capa: { label: "Pasó a CAPA", tone: "indigo" },
      },
      actions: {
        abierto: [
          { to: "cumplido", label: "Hallazgo cumplido", primary: true, noteRequired: true, noteLabel: "Evidencia de la acción" },
          { to: "capa", label: "Pasar a CAPA", noteRequired: true, noteLabel: "Código o motivo" },
        ],
        cumplido: [],
        capa: [],
      },
      fields: [
        { name: "parent_id", label: "Auditoría", type: "parent", required: true },
        { name: "clase", label: "Clase", type: "select", required: true, options: opt([["observacion", "Observación"], ["menor", "No conformidad menor"], ["mayor", "No conformidad mayor"], ["critica", "No conformidad crítica"], ["recomendacion", "Recomendación"]]) },
        { name: "descripcion", label: "Hallazgo", type: "textarea", required: true, max: 4000 },
        { name: "proceso", label: "Proceso", type: "select", required: true, options: PROCESOS },
        { name: "responsable", label: "Jefe responsable", type: "text", required: true, max: 255 },
        { name: "accion", label: "Acción correctiva o preventiva", type: "textarea", required: true, max: 4000 },
        { name: "fecha_compromiso", label: "Fecha de cumplimiento", type: "date", required: true, hint: "Si no se cumple al 100 %, cámbiala con «Completar datos»" },
      ],
    },
  },
};

// CA-01-16: nivel de inspección especial S-4 (ISO 2859-1) y número de aceptación para defectos menores (AQL 4,0).
const S4 = [[15, "A", 2], [25, "B", 3], [90, "C", 5], [150, "D", 8], [500, "E", 13], [1200, "F", 20], [10000, "G", 32], [150000, "H", 50], [500000, "J", 80], [Infinity, "K", 125]];
const AC_MENORES = { 2: 0, 3: 0, 5: 0, 8: 0, 13: 1, 20: 2, 32: 3, 50: 5, 80: 7, 125: 10 };
const sampleFor = (lot) => {
  const [, letter, n] = S4.find(([max]) => Number(lot) <= max);
  return { letter, n, ac: AC_MENORES[n] };
};
// Rechazo con cualquier defecto crítico o mayor (6.1); menores hasta el número de aceptación.
const samplingVerdict = (d) =>
  Number(d.criticos || 0) > 0 || Number(d.mayores || 0) > 0 || Number(d.menores || 0) > sampleFor(d.tamano_lote || 1).ac ? "rechazado" : "aprobado";

const CA0116 = {
  code: "CA0116",
  title: "Muestreo y aprobación de la mercadería",
  procedure: "CA-01-16 V02",
  kinds: {
    muestreo: {
      label: "Muestreos",
      singular: "Muestreo",
      initial: "aprobado",
      statuses: {
        aprobado: { label: "Aprobado", tone: "emerald" },
        rechazado: { label: "Rechazado", tone: "rose" },
        devuelto: { label: "Rechazado y gestionado", tone: "slate" },
        capa: { label: "Pasó a CAPA", tone: "indigo" },
      },
      actions: {
        aprobado: [],
        rechazado: [
          { to: "devuelto", label: "Rechazo gestionado", primary: true, noteRequired: true, noteLabel: "Cómo se gestionó (F.BO-02, devolución o reposición)" },
          { to: "capa", label: "Pasar a CAPA", noteRequired: true, noteLabel: "Por qué necesita una CAPA" },
        ],
        devuelto: [],
        capa: [],
      },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "producto", label: "Producto", type: "text", required: true, max: 255 },
        { name: "lote", label: "Lote", type: "text", required: true, max: 100 },
        { name: "proveedor", label: "Proveedor", type: "text", max: 255 },
        { name: "factura", label: "Factura o guía de ingreso", type: "text", max: 100 },
        { name: "tamano_lote", label: "Unidades del lote", type: "number", required: true, min: 1,
          hint: "Nivel S-4: hasta 90 se revisan 5, hasta 1.200 son 20 y hasta 10.000 son 32" },
        { name: "criticos", label: "Defectos críticos", type: "number", required: true, hint: "Codificado ausente, registro sanitario, unidades, sellado…" },
        { name: "mayores", label: "Defectos mayores", type: "number", required: true, hint: "Codificación borrosa, bandas de seguridad" },
        { name: "menores", label: "Defectos menores", type: "number", required: true, hint: "Manchas de tinta, texto descentrado" },
        { name: "observaciones", label: "Observaciones", type: "textarea", max: 2000 },
        { name: "responsable", label: "Quién muestreó", type: "text", required: true, max: 255 },
      ],
      // El dictamen sale de los defectos encontrados: no se elige a mano.
      initialFrom: samplingVerdict,
    },
  },
};

const CA0117 = {
  code: "CA0117",
  title: "Tecnovigilancia",
  procedure: "CA-01-17 V05",
  kinds: {
    evento: {
      label: "Eventos adversos",
      singular: "Evento adverso",
      initial: "recibido",
      statuses: {
        recibido: { label: "Por analizar (comité)", tone: "amber" },
        notificado: { label: "Notificado al CNTV: falta el reporte final", tone: "indigo" },
        titular: { label: "Comunicado al titular", tone: "sky" },
        descartado: { label: "Descartado: mal uso", tone: "slate" },
        cerrado: { label: "Cerrado con reporte final", tone: "emerald" },
      },
      actions: {
        recibido: [
          { to: "notificado", label: "Notificado al CNTV", primary: true, noteRequired: true, noteLabel: "Fecha y medio (tecno.vigilancia@controlsanitario.gob.ec)" },
          { to: "titular", label: "Solo al titular del registro", noteRequired: true, noteLabel: "Por qué no se notifica al CNTV (5.3 / 5.4)" },
          { to: "descartado", label: "Descartar: mal uso", noteRequired: true, noteLabel: "Análisis del primer filtro" },
        ],
        notificado: [{ to: "cerrado", label: "Reporte final enviado", primary: true, noteRequired: true, noteLabel: "Conclusión del reporte final" }],
        titular: [],
        descartado: [],
        cerrado: [],
      },
      fields: [
        { name: "fecha_conocimiento", label: "Fecha en que se supo", type: "date", required: true },
        { name: "reportado_por", label: "Quién lo reporta", type: "text", required: true, max: 255, placeholder: "Laboratorio, profesional o paciente" },
        { name: "recibido_por", label: "Quién lo recibió en Famproject", type: "text", max: 255 },
        { name: "producto", label: "Dispositivo o reactivo", type: "text", required: true, max: 255 },
        { name: "lote", label: "Lote o serie", type: "text", max: 100 },
        { name: "registro_sanitario", label: "Registro sanitario", type: "text", max: 100 },
        { name: "descripcion", label: "Qué pasó", type: "textarea", required: true, max: 4000 },
        { name: "gravedad", label: "Consecuencia", type: "select", required: true,
          options: opt([["salud_publica", "Amenaza grave para la salud pública (48 h)"], ["grave", "Muerte o deterioro grave de la salud (10 días)"], ["reportable", "Otro evento reportable (30 días)"], ["no_reportable", "No reportable: solo al titular"]]) },
        { name: "fecha_confirmacion", label: "Fecha de confirmación", type: "date", hint: "El plazo para notificar corre desde aquí" },
        { name: "analisis", label: "Análisis del comité", type: "textarea", max: 4000 },
        LINK("reporte_url", "Enlace al reporte (Anexo 2 o formato ARCSA)"),
      ],
    },
    fsca: {
      label: "Acciones de campo (FSCA)",
      singular: "Acción de campo",
      initial: "recibida",
      statuses: {
        recibida: { label: "Por comunicar a clientes", tone: "amber" },
        comunicada: { label: "FSN enviada a clientes", tone: "sky" },
        cerrada: { label: "Cerrada", tone: "emerald" },
      },
      actions: {
        recibida: [{ to: "comunicada", label: "FSN enviada a clientes", primary: true, noteRequired: true, noteLabel: "A quiénes y cuándo" }],
        comunicada: [{ to: "cerrada", label: "Acción completada", primary: true, noteRequired: true, noteLabel: "Cómo terminó (actualización, cambio de etiquetado…)" }],
        cerrada: [],
      },
      fields: [
        { name: "fecha", label: "Fecha de recepción", type: "date", required: true },
        { name: "fabricante", label: "Fabricante", type: "text", required: true, max: 255 },
        { name: "referencia", label: "Referencia de la FSN", type: "text", max: 100 },
        { name: "producto", label: "Dispositivo afectado", type: "text", required: true, max: 255 },
        { name: "lotes", label: "Lotes o series", type: "text", max: 255 },
        { name: "medida", label: "Medida del fabricante", type: "select", options: opt([["modificacion", "Modificación del dispositivo"], ["etiquetado", "Cambio de etiquetado o instrucciones"], ["software", "Actualización de software"], ["retiro", "Retiro (ver CA-01-06)"], ["otra", "Otra"]]) },
        { name: "descripcion", label: "Peligro y acciones recomendadas", type: "textarea", required: true, max: 4000 },
        { name: "clientes", label: "Clientes a notificar", type: "textarea", max: 4000 },
        LINK("fsn_url", "Enlace a la FSN"),
      ],
    },
    reunion: {
      label: "Reuniones del comité",
      singular: "Reunión",
      initial: "realizada",
      statuses: { realizada: { label: "Realizada", tone: "emerald" } },
      actions: { realizada: [] },
      fields: [
        { name: "fecha", label: "Fecha", type: "date", required: true },
        { name: "tipo", label: "Tipo", type: "select", required: true, options: opt([["ordinaria", "Ordinaria (mensual)"], ["extraordinaria", "Extraordinaria"]]) },
        { name: "asistentes", label: "Asistentes", type: "textarea", required: true, max: 2000 },
        { name: "temas", label: "Temas y acuerdos", type: "textarea", required: true, max: 4000 },
        LINK("acta_url", "Enlace al acta"),
      ],
    },
  },
};

const DEFINITIONS = { CA0103, CA0106, CA0107, CA0108, CA0109, CA0110, CA0111, CA0112, CA0113, CA0114, CA0115, CA0116, CA0117 };

module.exports = { DEFINITIONS, sampleFor };
