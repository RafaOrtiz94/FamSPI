/************* CONFIGURACION CENTRAL *************/
const CONFIG = {
  filaInicio: 9,
  filaHeaders: 7,

  colId: 1,
  colNombre: 2,
  colCorreoAsesorFijo: 9,

  colSolicitudInicio: 6,

  hojaHistorial: "Historial_Envios",
  hojaTraza: "TRAZA_OPERACIONES",
  hojaLogsSistema: "LOGS_SISTEMA",
  hojaAlcances: "ALCANCES",
  hojaCatalogoPrecios: "CATALOGO_PRECIOS",
  hojaControlPrecios: "CONTROL_PRECIOS",
  hojaResumenComercial: "RESUMEN_COMERCIAL",
  hojaPlantillaBase: "PLANTILLA_BASE",

  colores: {
    alcancePendiente: "#f11906",
    alcanceSolicitado: "#9042c7",
    completo: "#00d56e",
    neutro: "#ffffff"
  },
  estados: {
    pendiente: "PENDIENTE",
    completo: "COMPLETO"
  },
  tipos: {
    normal: "NORMAL",
    alcance: "ALCANCE"
  },

  correosLogistica: [
    "flavio.acosta@fam-project.com",
    "administrador@fam-project.com"
  ],
  correosOperaciones: [
    "lidia.viracocha@fam-project.com"
  ],
  correosComercial: [
    "alex.farino@fam-project.com"
  ],
  correosAdministracion: [
    "administrador@fam-project.com"
  ],
  correoDuplicacionArchivoCompleto: "administrador@fam-project.com"
};


/************* MENU *************/
function onOpen() {
  const ui = SpreadsheetApp.getUi();

  ui
    .createMenu("Logistica")
    .addItem("Registrar / Ajustar envio", "abrirModalEnvio")
    .addSeparator()
    .addItem("Solicitar alcance (Operaciones)", "abrirModalAlcanceOperaciones")
    .addToUi();

  ui
    .createMenu("Comercial")
    .addItem("Actualizar resumen de valores", "actualizarResumenComercial")
    .addToUi();

  ui
    .createMenu("Administracion")
    .addItem("Guardar hoja activa como PLANTILLA_BASE", "guardarHojaActivaComoPlantillaBase")
    .addItem("Crear hoja operativa nueva", "crearHojaOperativaNueva")
    .addItem("Duplicar archivo completo", "duplicarArchivoCompleto")
    .addItem("Reiniciar hoja activa", "reiniciarHojaActiva")
    .addToUi();

  try {
    const ss = SpreadsheetApp.getActive();
    asegurarHojaAlcances_(ss);
    asegurarHojaCatalogoPrecios_(ss);
    asegurarHojaControlPrecios_(ss);
  } catch (e) {}
}

function onEdit(e) {
  manejarEdicionBloqueo_(e);
}

function crearHojaOperativaNueva() {
  const ss = SpreadsheetApp.getActive();
  const template = obtenerHojaPlantillaBase_(ss);
  const nombre = generarNombreHojaOperativa_(ss);
  const nueva = template.copyTo(ss).setName(nombre);

  try { nueva.showSheet(); } catch (e) {}
  try {
    const templateIndex = template.getIndex();
    ss.setActiveSheet(nueva);
    ss.moveActiveSheet(Math.min(templateIndex + 1, ss.getSheets().length));
  } catch (e) {}

  eliminarProteccionesHoja_(nueva);
  sanitizarHojaOperativaParaPlantilla_(nueva);
  try { nueva.setTabColor(null); } catch (e) {}

  SpreadsheetApp.getActive().toast(
    `Hoja operativa creada: ${nombre}`,
    "Administracion",
    5
  );

  registrarLogCliente({
    modulo: "Administracion",
    accion: "HOJA_NUEVA",
    mensaje: `Hoja creada desde plantilla: ${nombre}`,
    datos: {
      plantilla: template.getName(),
      nuevaHoja: nombre
    }
  });
}

function duplicarArchivoCompleto() {
  validarDuplicacionArchivoCompleto_();

  const ss = SpreadsheetApp.getActive();
  const file = DriveApp.getFileById(ss.getId());
  const stamp = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd HH.mm.ss"
  );
  const nombre = `${file.getName()} - COPIA ${stamp}`;

  let copia = null;
  try {
    const parents = file.getParents();
    if (parents.hasNext()) {
      copia = file.makeCopy(nombre, parents.next());
    } else {
      copia = file.makeCopy(nombre);
    }
  } catch (err) {
    copia = file.makeCopy(nombre);
  }

  SpreadsheetApp.getActive().toast(
    `Archivo duplicado: ${nombre}`,
    "Administracion",
    5
  );

  registrarLogCliente({
    modulo: "Administracion",
    accion: "ARCHIVO_DUPLICADO",
    mensaje: `Archivo duplicado: ${nombre}`,
    datos: {
      archivoOrigen: ss.getId(),
      archivoNuevo: copia ? copia.getId() : ""
    }
  });

  return {
    ok: true,
    nombre,
    fileId: copia ? copia.getId() : "",
    url: copia ? copia.getUrl() : ""
  };
}

function guardarHojaActivaComoPlantillaBase() {
  validarAdministrador_();

  const ss = SpreadsheetApp.getActive();
  const ui = SpreadsheetApp.getUi();
  const source = ss.getActiveSheet();
  const sourceName = source.getName();

  if (esHojaSistema_(source) || sourceName === CONFIG.hojaPlantillaBase) {
    throw new Error("Seleccione una hoja operativa limpia para guardarla como PLANTILLA_BASE.");
  }

  let target = ss.getSheetByName(CONFIG.hojaPlantillaBase);
  if (target) {
    const response = ui.alert(
      "Actualizar PLANTILLA_BASE",
      `Se reemplazara el contenido actual de "${CONFIG.hojaPlantillaBase}" con la estructura y datos de "${sourceName}".\n\nDesea continuar?`,
      ui.ButtonSet.YES_NO
    );
    if (response !== ui.Button.YES) return;
  } else {
    target = ss.insertSheet(CONFIG.hojaPlantillaBase);
  }

  eliminarProteccionesHoja_(target);
  restaurarHojaDesdePlantilla_(target, source);
  sanitizarHojaOperativaParaPlantilla_(target);
  try { target.hideSheet(); } catch (e) {}
  try { target.setTabColor("#9aa0a6"); } catch (e) {}

  SpreadsheetApp.getActive().toast(
    `PLANTILLA_BASE actualizada desde ${sourceName}`,
    "Administracion",
    5
  );

  registrarLogCliente({
    modulo: "Administracion",
    accion: "PLANTILLA_GUARDADA",
    mensaje: `PLANTILLA_BASE actualizada desde ${sourceName}`,
    datos: {
      origen: sourceName
    }
  });
}

function reiniciarHojaActiva() {
  validarAdministrador_();

  const ss = SpreadsheetApp.getActive();
  const ui = SpreadsheetApp.getUi();
  const target = ss.getActiveSheet();
  const targetName = target.getName();

  if (esHojaSistema_(target) || targetName === CONFIG.hojaPlantillaBase) {
    throw new Error("Seleccione una hoja operativa para reiniciar.");
  }

  const response = ui.alert(
    "Reiniciar hoja activa",
    `Se limpiaran restricciones, pedidos, envios, notas, colores y registros vinculados de la hoja "${targetName}".\n\nEsta accion no se puede deshacer.\n\nDesea continuar?`,
    ui.ButtonSet.YES_NO
  );
  if (response !== ui.Button.YES) return;

  const template = obtenerHojaPlantillaBase_(ss);
  const targetSheetId = target.getSheetId();
  const targetNombre = target.getName();

  limpiarRegistrosRelacionadosHoja_(ss, targetSheetId);
  eliminarProteccionesHoja_(target);
  restaurarHojaDesdePlantilla_(target, template);
  sanitizarHojaOperativaParaPlantilla_(target);

  try {
    sincronizarControlEconomicoLibro_();
  } catch (e) {}

  SpreadsheetApp.setActiveSheet(target);
  SpreadsheetApp.getActive().toast(
    `Hoja reiniciada: ${targetNombre}`,
    "Administracion",
    5
  );

  registrarLogCliente({
    modulo: "Administracion",
    accion: "HOJA_REINICIADA",
    mensaje: `Hoja reiniciada desde plantilla: ${targetNombre}`,
    datos: {
      sheetId: targetSheetId,
      plantilla: template.getName()
    }
  });
}

// Compatibilidad con trigger instalable legacy.
// Evita error "Script function not found: onEditInstalable".
function onEditInstalable(e) {
  manejarEdicionBloqueo_(e);
  procesarNotificacionSinRestantePorEdicion_(e);
}

function manejarEdicionBloqueo_(e) {
  try {
    if (!e || !e.range) return;
    if (e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) return;

    const range = e.range;
    const sheet = range.getSheet();
    const sheetName = sheet.getName();

    if (sheetName === CONFIG.hojaCatalogoPrecios) {
      sincronizarControlEconomicoLibro_();
      SpreadsheetApp.getActive().toast(
        "Control economico actualizado por cambio de precios.",
        "Precios",
        4
      );
      return;
    }

    if (esHojaSistema_(sheetName)) return;

    const nota = String(range.getNote() || "");
    if (!nota) return;

    const lockState = extraerTextoNota_(nota, "Meta lock").toUpperCase();
    if (lockState !== "LOCKED") return;

    const owner = String(obtenerCorreoPropietario_() || "").toLowerCase();
    const actor = obtenerActorEvento_(e);
    const actorConocido = !!actor;
    const esOwner = actorConocido && owner && actor === owner;
    if (esOwner) return;

    const valorBloqueado = extraerValorNotaFlexible_(nota, "Meta valor bloqueado");
    if (isFinite(valorBloqueado)) {
      range.setValue(valorBloqueado);
    }

    const tipo = extraerTextoNota_(nota, "Meta tipo").toUpperCase();
    const estado = extraerTextoNota_(nota, "Meta estado").toUpperCase();
    if (estado === CONFIG.estados.completo) {
      range.setBackground(CONFIG.colores.completo);
    } else if (tipo === CONFIG.tipos.alcance) {
      range.setBackground(CONFIG.colores.alcancePendiente);
    }

    asegurarProteccionCelda_(range, owner);

    const actorMsg = actorConocido ? actor : "usuario_no_identificado";
    const msg = owner
      ? `Celda bloqueada: solo el propietario (${owner}) puede editarla.`
      : "Celda bloqueada: edicion revertida.";

    SpreadsheetApp.getActive().toast(msg, "Bloqueo activo", 5);

    registrarLogCliente({
      modulo: "Trigger",
      accion: "BLOQUEO_REVERSION",
      mensaje: `Edicion revertida en ${sheet.getName()}!${range.getA1Notation()}`,
      datos: {
        actor: actorMsg,
        owner,
        valorBloqueado
      }
    });
  } catch (err) {
    try {
      registrarLogCliente({
        modulo: "Trigger",
        accion: "BLOQUEO_ERROR",
        mensaje: String(err && err.message ? err.message : err),
        datos: {}
      });
    } catch (inner) {}
  }
}

function procesarNotificacionSinRestantePorEdicion_(e) {
  try {
    if (!e || !e.range) return;
    if (e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) return;

    const range = e.range;
    const sheet = range.getSheet();
    if (!sheet || esHojaSistema_(sheet)) return;

    const fila = range.getRow();
    if (fila < CONFIG.filaInicio) return;

    notificarSinRestante_(sheet, [fila]);
  } catch (err) {
    try {
      registrarLogCliente({
        modulo: "Trigger",
        accion: "SIN_RESTANTE_TRIGGER_ERROR",
        mensaje: String(err && err.message ? err.message : err),
        datos: {}
      });
    } catch (inner) {}
  }
}

function obtenerActorEvento_(e) {
  try {
    if (e && e.user && typeof e.user.getEmail === "function") {
      const email = String(e.user.getEmail() || "").toLowerCase();
      if (email) return email;
    }
  } catch (err) {}

  try {
    const active = String(Session.getActiveUser().getEmail() || "").toLowerCase();
    if (active) return active;
  } catch (err) {}

  return "";
}

function obtenerHojaDesdePayloadOActiva_(payload) {
  const ss = SpreadsheetApp.getActive();
  const data = payload && typeof payload === "object" ? payload : {};

  if (data.sheetId) {
    const targetId = Number(data.sheetId);
    const byId = ss.getSheets().filter(sheet => Number(sheet.getSheetId()) === targetId)[0];
    if (byId) return byId;
  }

  if (data.sheetName) {
    const byName = ss.getSheetByName(String(data.sheetName));
    if (byName) return byName;
  }

  return ss.getActiveSheet();
}

function validarAdministrador_() {
  const admins = obtenerCorreosAdministracionPermitidos_();
  const actor = obtenerCorreoActorActual_();

  if (!admins.length) {
    throw new Error(
      "No se pudo identificar un administrador autorizado. Si el archivo esta en unidad compartida, agregue correos en CONFIG.correosAdministracion."
    );
  }

  if (!actor || admins.indexOf(actor) < 0) {
    throw new Error(`Solo Administracion puede usar esta opcion. Permitidos: ${admins.join(", ")}`);
  }
}

function validarDuplicacionArchivoCompleto_() {
  const actor = obtenerCorreoActorActual_();
  const permitido = String(CONFIG.correoDuplicacionArchivoCompleto || "").trim().toLowerCase();

  if (!permitido) {
    throw new Error("No existe un correo autorizado para duplicar archivos en CONFIG.correoDuplicacionArchivoCompleto.");
  }

  if (!actor || actor !== permitido) {
    throw new Error(`Solo ${permitido} puede duplicar el archivo completo.`);
  }
}

function obtenerCorreoActorActual_() {
  try {
    const active = String(Session.getActiveUser().getEmail() || "").toLowerCase();
    if (active) return active;
  } catch (e) {}

  try {
    const effective = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
    if (effective) return effective;
  } catch (e) {}

  return "";
}

function obtenerCorreosAdministracionPermitidos_() {
  const out = [];
  const seen = {};

  function add_(mail) {
    const email = String(mail || "").trim().toLowerCase();
    if (!email) return;
    if (seen[email]) return;
    seen[email] = true;
    out.push(email);
  }

  add_(obtenerCorreoPropietario_());

  try {
    add_(Session.getEffectiveUser().getEmail());
  } catch (e) {}

  (CONFIG.correosAdministracion || []).forEach(add_);

  return out;
}

function obtenerHojaPlantillaBase_(ss) {
  const template = ss.getSheetByName(CONFIG.hojaPlantillaBase);
  if (!template) {
    throw new Error(
      `No existe la hoja plantilla "${CONFIG.hojaPlantillaBase}". Use Administracion > Guardar hoja activa como PLANTILLA_BASE sobre una hoja operativa limpia.`
    );
  }
  return template;
}

function generarNombreHojaOperativa_(ss) {
  const base = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd HH.mm.ss"
  );
  const root = `OPERATIVA ${base}`;
  let nombre = root;
  let idx = 2;

  while (ss.getSheetByName(nombre)) {
    nombre = `${root} (${idx})`;
    idx++;
  }

  return nombre;
}

function eliminarProteccionesHoja_(sheet) {
  if (!sheet) return;

  const rangeProtections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  rangeProtections.forEach(prot => {
    try { prot.remove(); } catch (e) {}
  });

  const sheetProtections = sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET);
  sheetProtections.forEach(prot => {
    try { prot.remove(); } catch (e) {}
  });
}

function restaurarHojaDesdePlantilla_(target, template) {
  if (!target || !template) return;

  const templateRows = template.getMaxRows();
  const templateCols = template.getMaxColumns();
  const targetRows = target.getMaxRows();
  const targetCols = target.getMaxColumns();

  if (targetRows < templateRows) {
    target.insertRowsAfter(targetRows, templateRows - targetRows);
  }
  if (targetCols < templateCols) {
    target.insertColumnsAfter(targetCols, templateCols - targetCols);
  }

  try { target.clear(); } catch (e) {}
  try { target.clearConditionalFormatRules(); } catch (e) {}
  try {
    target.getBandings().forEach(b => b.remove());
  } catch (e) {}

  const sourceRange = template.getRange(1, 1, template.getMaxRows(), template.getMaxColumns());
  const destRange = target.getRange(1, 1, template.getMaxRows(), template.getMaxColumns());
  sourceRange.copyTo(destRange, SpreadsheetApp.CopyPasteType.PASTE_NORMAL, false);
  try {
    destRange.setDataValidations(sourceRange.getDataValidations());
  } catch (e) {}

  if (target.getMaxRows() > templateRows) {
    try { target.deleteRows(templateRows + 1, target.getMaxRows() - templateRows); } catch (e) {}
  }
  if (target.getMaxColumns() > templateCols) {
    try { target.deleteColumns(templateCols + 1, target.getMaxColumns() - templateCols); } catch (e) {}
  }

  try { target.setFrozenRows(template.getFrozenRows()); } catch (e) {}
  try { target.setFrozenColumns(template.getFrozenColumns()); } catch (e) {}
  try { target.setHiddenGridlines(template.hasHiddenGridlines()); } catch (e) {}
  try { target.setConditionalFormatRules(template.getConditionalFormatRules()); } catch (e) {}

  for (let col = 1; col <= template.getMaxColumns(); col++) {
    try { target.setColumnWidth(col, template.getColumnWidth(col)); } catch (e) {}
  }

  for (let row = 1; row <= template.getMaxRows(); row++) {
    try { target.setRowHeight(row, template.getRowHeight(row)); } catch (e) {}
  }

  try { target.setTabColor(template.getTabColor()); } catch (e) {}
}

function sanitizarHojaOperativaParaPlantilla_(sheet) {
  if (!sheet) return;

  eliminarProteccionesHoja_(sheet);

  const lastRow = Math.max(sheet.getLastRow(), CONFIG.filaInicio);
  const lastCol = Math.max(sheet.getLastColumn(), CONFIG.colSolicitudInicio);
  if (lastRow < CONFIG.filaInicio) return;

  const totalRows = lastRow - CONFIG.filaInicio + 1;
  const colEstado = obtenerColEstado_(sheet);
  const endColPedidos = colEstado > CONFIG.colSolicitudInicio
    ? colEstado - 1
    : lastCol;

  if (endColPedidos >= CONFIG.colSolicitudInicio) {
    const rangePedidos = sheet.getRange(
      CONFIG.filaInicio,
      CONFIG.colSolicitudInicio,
      totalRows,
      endColPedidos - CONFIG.colSolicitudInicio + 1
    );

    try { rangePedidos.clearContent(); } catch (e) {}
    try { rangePedidos.clearNote(); } catch (e) {}
    try { rangePedidos.setBackground(CONFIG.colores.neutro); } catch (e) {}
  }

  const fullDataRange = sheet.getRange(CONFIG.filaInicio, 1, totalRows, lastCol);
  try { fullDataRange.clearNote(); } catch (e) {}
}

function limpiarRegistrosRelacionadosHoja_(ss, sheetId) {
  limpiarRegistrosHojaSistema_(ss.getSheetByName(CONFIG.hojaAlcances), row => Number(row[3]) === Number(sheetId), 20);
  limpiarRegistrosHojaSistema_(ss.getSheetByName(CONFIG.hojaControlPrecios), row => Number(row[3]) === Number(sheetId), 13);
  limpiarNotificacionesSinRestante_(ss, sheetId);
}

function limpiarRegistrosHojaSistema_(sheet, shouldDelete, totalCols) {
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const total = totalCols || sheet.getLastColumn();
  const rows = sheet.getRange(2, 1, lastRow - 1, total).getValues();
  const keep = rows.filter(row => !shouldDelete(row));

  sheet.getRange(2, 1, lastRow - 1, total).clearContent();
  if (keep.length) {
    sheet.getRange(2, 1, keep.length, total).setValues(keep);
  }
}

function limpiarNotificacionesSinRestante_(ss, sheetId) {
  const prefix = `SIN_RESTANTE|${ss.getId()}|${sheetId}|`;
  const props = PropertiesService.getDocumentProperties();
  const all = props.getProperties();
  Object.keys(all).forEach(key => {
    if (key.indexOf(prefix) === 0) {
      props.deleteProperty(key);
    }
  });
}


/************* MODAL *************/
function abrirModalEnvio() {
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutputFromFile("EnvioModal")
      .setWidth(1100)
      .setHeight(760),
    "Registrar / Ajustar envio"
  );
}

function abrirModalAlcanceOperaciones() {
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutputFromFile("AlcanceModal")
      .setWidth(980)
      .setHeight(720),
    "Solicitar alcance"
  );
}


/************* OBTENER PEDIDOS *************/
function obtenerEnviosColumna(tipoCarga, sheetContext) {
  validarRol();

  const sh = obtenerHojaDesdePayloadOActiva_(sheetContext);
  if (esHojaSistema_(sh)) {
    throw new Error("Seleccione una hoja operativa, no una hoja del sistema.");
  }
  const colContext = sheetContext && sheetContext.columna ? Number(sheetContext.columna) : 0;
  const range = colContext > 0 ? sh.getRange(1, colContext) : sh.getActiveRange();

  if (!range) throw new Error("Seleccione una columna");

  const col = range.getColumn();
  const lastRow = sh.getLastRow();
  const totalFilas = lastRow - CONFIG.filaInicio + 1;
  const modo = String(tipoCarga || CONFIG.tipos.normal).toUpperCase();
  if (totalFilas <= 0) {
    return { columna: col, tipoDetectado: modo, productos: [] };
  }

  if (col < CONFIG.colSolicitudInicio) {
    throw new Error(`Seleccione una columna de solicitud (desde la ${columnToLetter_(CONFIG.colSolicitudInicio)})`);
  }

  const ids = sh.getRange(CONFIG.filaInicio, CONFIG.colId, totalFilas, 1).getValues();
  const nombres = sh.getRange(CONFIG.filaInicio, CONFIG.colNombre, totalFilas, 1).getValues();
  const valoresColumna = sh.getRange(CONFIG.filaInicio, col, totalFilas, 1).getValues();

  const notasColumna = sh.getRange(
    CONFIG.filaInicio,
    col,
    totalFilas,
    1
  ).getNotes();

  const productos = [];

  if (modo === CONFIG.tipos.alcance) {
    const alcanceData = obtenerRegistrosAlcanceColumna_(sh, col);
    // Un alcance puede enviarse directamente desde un faltante de la solicitud
    // inicial. Antes solo se mostraban filas que ya tuvieran una solicitud en la
    // hoja ALCANCES, por eso el modal quedaba en cero aunque la nota indicara un
    // pendiente. Al guardar el envío se crea el registro de alcance que falte.
    for (let i = 0; i < totalFilas; i++) {
      const fila = CONFIG.filaInicio + i;
      const id = ids[i][0];
      const nombre = nombres[i][0];
      if (!id || !nombre) continue;

      const nota = notasColumna[i][0];
      const notaData = parseNotaEnvio_(nota);
      const pendienteBase = nota && String(nota).trim()
        ? Math.max(0, Number(notaData.pendiente || 0))
        : Math.max(0, Number(valoresColumna[i][0]) || 0);
      if (pendienteBase <= 0) continue;

      const grupo = alcanceData.porFila[fila];
      productos.push({
        fila,
        id,
        nombre,
        valor: pendienteBase,
        solicitado: pendienteBase,
        pendienteActual: pendienteBase,
        solicitadoInicial: Number(notaData.solicitadoTotal || pendienteBase),
        enviadoAcumulado: Number(notaData.enviadoAcumulado || 0),
        alcanceSolicitado: Number(grupo ? grupo.pendienteAbierto : 0),
        tipo: CONFIG.tipos.alcance
      });
    }

    productos.sort((a, b) => a.fila - b.fila);
    return {
      columna: col,
      hojaId: sh.getSheetId(),
      hojaNombre: sh.getName(),
      tipoDetectado: modo,
      productos
    };
  }

  for (let i = 0; i < totalFilas; i++) {
    const fila = CONFIG.filaInicio + i;
    const id = ids[i][0];
    const nombre = nombres[i][0];
    const valorCelda = Number(valoresColumna[i][0]) || 0;

    if (!id) continue;
    if (!nombre) continue;

    const nota = notasColumna[i][0];
    const notaData = parseNotaEnvio_(nota);
    const tieneNota = !!(nota && String(nota).trim());
    let valor = 0;
    let tipo = CONFIG.tipos.normal;
    let solicitado = 0;
    let pendienteActual = 0;

    solicitado = tieneNota && notaData.solicitadoTotal > 0
      ? notaData.solicitadoTotal
      : valorCelda;
    pendienteActual = tieneNota
      ? Math.max(0, notaData.pendiente)
      : valorCelda;
    valor = valorCelda;
    tipo = notaData.esAlcance ? CONFIG.tipos.alcance : CONFIG.tipos.normal;
    if (solicitado <= 0) continue;

    productos.push({
      fila,
      id,
      nombre,
      valor,
      solicitado,
      pendienteActual,
      tipo
    });
  }

  return {
    columna: col,
    hojaId: sh.getSheetId(),
    hojaNombre: sh.getName(),
    tipoDetectado: modo,
    productos
  };
}


/************* REGISTRAR ENVIO *************/
function registrarEnvioLote(payload) {
  validarRol();
  payload = validarPayloadEnvio_(payload);

  const sh = obtenerHojaDesdePayloadOActiva_(payload);
  if (esHojaSistema_(sh)) {
    throw new Error("Seleccione una hoja operativa para registrar envios.");
  }
  const usuario = Session.getActiveUser().getEmail();
  const modoCarga = String(payload.tipoCarga || CONFIG.tipos.normal).toUpperCase();

  if (!payload.fechaEnvio) {
    throw new Error("Debe registrar la fecha de envio");
  }

  if (!payload.numeroEgreso) {
    throw new Error("Debe registrar el numero de egreso");
  }

  const fechaEnvio = new Date(payload.fechaEnvio);
  if (isNaN(fechaEnvio.getTime())) {
    throw new Error("Fecha de envio invalida");
  }

  const numeroEgreso = String(payload.numeroEgreso).trim();
  const fechaEnvioTexto = Utilities.formatDate(
    fechaEnvio,
    Session.getScriptTimeZone(),
    "yyyy-MM-dd"
  );

  const filas = payload.envios.map(p => Number(p.fila)).filter(Boolean);
  const avisoProteccion = prepararCeldasEditables_(sh, payload.columna, filas);
  if (avisoProteccion) {
    throw new Error(avisoProteccion);
  }

  const filaMin = Math.min.apply(null, filas);
  const filaMax = Math.max.apply(null, filas);
  const totalFilas = filaMax - filaMin + 1;

  const rangoColumna = sh.getRange(filaMin, payload.columna, totalFilas, 1);
  const valores = rangoColumna.getValues();
  const notas = rangoColumna.getNotes();
  const fondos = rangoColumna.getBackgrounds();

  const enviosPorFila = {};
  payload.envios.forEach(p => {
    enviosPorFila[Number(p.fila)] = p;
  });
  let alcanceData = modoCarga === CONFIG.tipos.alcance
    ? obtenerRegistrosAlcanceColumna_(sh, payload.columna)
    : null;

  const historialLote = [];
  const trazaLote = [];
  const filasCompletas = [];
  const cierresCompletos = [];
  const filasProcesadas = [];
  const filasColorEsperado = [];
  const alcancesAutomaticos = [];
  const idsRango = modoCarga === CONFIG.tipos.alcance
    ? sh.getRange(filaMin, CONFIG.colId, totalFilas, 1).getValues()
    : [];
  let totalSolicitado = 0;
  let totalEnviado = 0;
  let totalPendiente = 0;
  let totalCompletos = 0;
  let totalParciales = 0;

  for (let i = 0; i < totalFilas; i++) {
    const filaActual = filaMin + i;
    const item = enviosPorFila[filaActual];
    if (!item) continue;
    filasProcesadas.push(filaActual);

    const notaActual = notas[i][0];
    const notaData = parseNotaEnvio_(notaActual);
    const esAlcance = notaData.esAlcance;
    const origenAlcance = notaData.origenAlcance;
    const raizPedido = notaData.raizPedido || obtenerRaizPedidoCelda_(sh, filaActual, payload.columna);
    const estadoAnterior = notaData.estadoAlcance || (notaData.pendiente > 0 ? CONFIG.estados.pendiente : CONFIG.estados.completo);
    const alcanceAbierto = alcanceData && alcanceData.porFila ? alcanceData.porFila[filaActual] : null;
    const solicitadoLote = modoCarga === CONFIG.tipos.alcance
      // La cantidad máxima de un alcance es el faltante real de la solicitud
      // base, incluso si aún no se creó la fila auxiliar en ALCANCES.
      ? (notaActual && String(notaActual).trim()
        ? Math.max(0, Number(notaData.pendiente || 0))
        : Math.max(0, Number(valores[i][0]) || 0))
      : (notaData.pendiente > 0 ? notaData.pendiente : (Number(valores[i][0]) || 0));

    const enviadoLote = Number(item.enviado) || 0;

    if (enviadoLote > solicitadoLote) {
      throw new Error(`Enviado mayor que solicitado en ${item.nombre}`);
    }

    if (modoCarga === CONFIG.tipos.alcance) {
      const pendienteSolicitado = Number(alcanceAbierto ? alcanceAbierto.pendienteAbierto : 0);
      const cantidadSinSolicitud = Math.max(0, enviadoLote - pendienteSolicitado);
      if (cantidadSinSolicitud > 0) {
        alcancesAutomaticos.push({
          fila: filaActual,
          id: idsRango[i][0],
          nombre: item.nombre,
          solicitadoInicial: Number(notaData.solicitadoTotal || solicitadoLote),
          enviadoAcumulado: Number(notaData.enviadoAcumulado || 0),
          pendienteBase: Number(notaData.pendiente || solicitadoLote),
          cantidadSolicitar: cantidadSinSolicitud
        });
      }
    }

    const solicitadoTotal = notaData.solicitadoTotal > 0
      ? notaData.solicitadoTotal
      : solicitadoLote;
    const solicitadoResumen = modoCarga === CONFIG.tipos.alcance
      ? solicitadoLote
      : solicitadoTotal;

    const enviadoAcumulado = notaData.enviadoAcumulado + enviadoLote;
    const pendiente = Math.max(0, solicitadoTotal - enviadoAcumulado);
    const estadoCompleto = pendiente === 0;
    totalSolicitado += solicitadoResumen;
    totalEnviado += enviadoLote;
    totalPendiente += pendiente;
    if (estadoCompleto) totalCompletos++;
    if (!estadoCompleto) totalParciales++;

    // La celda siempre refleja el acumulado real de la cadena.
    valores[i][0] = enviadoAcumulado;
    fondos[i][0] = estadoCompleto ? CONFIG.colores.completo : CONFIG.colores.alcancePendiente;

    const estadoNuevo = estadoCompleto ? CONFIG.estados.completo : CONFIG.estados.pendiente;
    const valorCeldaGuardado = enviadoAcumulado;
    const tipoNota = esAlcance ? CONFIG.tipos.alcance : CONFIG.tipos.normal;
    notas[i][0] = construirNotaEnvio_({
      producto: item.nombre,
      solicitadoTotal,
      enviadoLote,
      enviadoAcumulado,
      pendiente,
      tipo: tipoNota,
      estadoAlcance: estadoNuevo,
      origenAlcance,
      raizPedido,
      lock: estadoCompleto ? "LOCKED" : "UNLOCKED",
      valorBloqueado: valorCeldaGuardado,
      fechaEnvioTexto,
      numeroEgreso,
      usuario
    });

    if (estadoCompleto) {
      filasCompletas.push(filaActual);
      cierresCompletos.push({
        fila: filaActual,
        columna: payload.columna,
        solicitadoTotal
      });
    }
    filasColorEsperado.push({
      fila: filaActual,
      color: estadoCompleto ? CONFIG.colores.completo : CONFIG.colores.alcancePendiente
    });

    historialLote.push({
      accion: "ENVIO",
      hoja: sh.getName(),
      fila: filaActual,
      columna: payload.columna,
      nombreProducto: item.nombre
    });

    trazaLote.push({
      evento: "ENVIO",
      hoja: sh.getName(),
      columna: payload.columna,
      fila: filaActual,
      producto: item.nombre,
      usuario,
      tipo: modoCarga === CONFIG.tipos.alcance ? CONFIG.tipos.alcance : tipoNota,
      estadoAnterior,
      estadoNuevo,
      solicitado: solicitadoResumen,
      enviado: enviadoLote,
      pendiente,
      origenAlcance
    });
  }

  rangoColumna.setValues(valores);
  rangoColumna.setNotes(notas);
  rangoColumna.setBackgrounds(fondos);

  if (modoCarga === CONFIG.tipos.alcance && alcanceData) {
    if (alcancesAutomaticos.length) {
      registrarFilasAlcance_(sh, payload.columna, alcancesAutomaticos, usuario);
      // Se recarga para incluir tanto las solicitudes previas como las creadas
      // automáticamente por este envío de alcance.
      alcanceData = obtenerRegistrosAlcanceColumna_(sh, payload.columna);
    }
    payload.envios.forEach(item => {
      aplicarEnvioSobreRegistrosAlcance_(
        alcanceData,
        item.fila,
        item.enviado,
        fechaEnvioTexto,
        numeroEgreso,
        usuario
      );
    });
    guardarCambiosAlcance_(alcanceData);
  }

  const coloresFinales = aplicarColorBaseFilasSegunAlcance_(
    sh,
    payload.columna,
    filasProcesadas,
    modoCarga === CONFIG.tipos.alcance ? alcanceData : obtenerRegistrosAlcanceColumna_(sh, payload.columna)
  );
  aplicarColorFilas_(sh, payload.columna, coloresFinales);
  const avisoColor = diagnosticarColorFilas_(sh, payload.columna, coloresFinales);
  registrarHistorialLote_(historialLote);
  registrarTrazaLote_(trazaLote);
  const avisoCierreCadena = sincronizarCierresCompletos_(sh, cierresCompletos, usuario);

  const avisoBloqueo = bloquearCeldasCompletas_(sh, payload.columna, filasCompletas, filasProcesadas);
  notificarSinRestante_(sh, filas);
  try {
    actualizarControlEconomicoHoja_(sh, filas);
  } catch (err) {
    registrarLogCliente({
      modulo: "Economico",
      accion: "CONTROL_OMITIDO",
      mensaje: String(err && err.message ? err.message : err),
      datos: {
        hoja: sh.getName(),
        columna: payload.columna
      }
    });
  }

  return {
    ok: true,
    columna: payload.columna,
    procesados: payload.envios.length,
    completos: totalCompletos,
    parciales: totalParciales,
    avisoColor,
    avisoCierreCadena,
    avisoBloqueo,
    totalSolicitado,
    totalEnviado,
    totalPendiente
  };
}


function obtenerPendientesAlcanceColumna(sheetContext) {
  validarRolOperaciones_();

  const sh = obtenerHojaDesdePayloadOActiva_(sheetContext);
  if (esHojaSistema_(sh)) {
    throw new Error("Seleccione una hoja operativa, no una hoja del sistema.");
  }
  const colContext = sheetContext && sheetContext.columnaBase ? Number(sheetContext.columnaBase) : 0;
  const range = colContext > 0 ? sh.getRange(1, colContext) : sh.getActiveRange();
  const debug = [];
  debug.push(`Hoja activa: ${sh.getName()}`);

  if (!range) throw new Error("Seleccione una columna base para alcance");

  const colBase = range.getColumn();
  debug.push(`Columna base seleccionada: ${columnToLetter_(colBase)} (${colBase})`);
  if (colBase < CONFIG.colSolicitudInicio) {
    throw new Error(`Seleccione una columna de solicitud (desde la ${columnToLetter_(CONFIG.colSolicitudInicio)})`);
  }
  const lastRow = sh.getLastRow();
  const totalFilas = lastRow - CONFIG.filaInicio + 1;
  debug.push(`Total filas evaluadas: ${Math.max(0, totalFilas)}`);

  if (totalFilas <= 0) {
    return {
      columnaBase: colBase,
      columnaBaseLetra: columnToLetter_(colBase),
      productos: [],
      debug
    };
  }

  const ids = sh.getRange(CONFIG.filaInicio, CONFIG.colId, totalFilas, 1).getValues();
  const nombres = sh.getRange(CONFIG.filaInicio, CONFIG.colNombre, totalFilas, 1).getValues();
  const notasBase = sh.getRange(CONFIG.filaInicio, colBase, totalFilas, 1).getNotes();
  const alcanceData = obtenerRegistrosAlcanceColumna_(sh, colBase);

  const productos = [];
  for (let i = 0; i < totalFilas; i++) {
    const fila = CONFIG.filaInicio + i;
    const id = ids[i][0];
    const nombre = nombres[i][0];
    if (!id || !nombre) continue;

    const nota = notasBase[i][0];
    if (!nota) continue;

    const notaData = parseNotaEnvio_(nota);
    if (notaData.pendiente <= 0) continue;
    const abiertos = alcanceData.porFila[fila];
    const yaSolicitado = abiertos ? Number(abiertos.pendienteAbierto || 0) : 0;
    const disponible = Math.max(0, Number(notaData.pendiente || 0) - yaSolicitado);
    if (disponible <= 0) continue;

    productos.push({
      fila,
      id,
      nombre,
      solicitadoInicial: notaData.solicitadoTotal,
      enviadoAcumulado: notaData.enviadoAcumulado,
      pendienteBase: notaData.pendiente,
      yaSolicitado,
      pendienteActual: disponible,
      alcanceSugerido: disponible
    });
  }
  debug.push(`Pendientes encontrados: ${productos.length}`);

  return {
    columnaBase: colBase,
    columnaBaseLetra: columnToLetter_(colBase),
    hojaId: sh.getSheetId(),
    hojaNombre: sh.getName(),
    productos,
    debug
  };
}

function registrarSolicitudAlcanceLote(payload) {
  validarRolOperaciones_();
  payload = validarPayloadAlcance_(payload);
  const debug = [];

  const colBase = payload.columnaBase;
  debug.push(`Solicitud alcance desde columna base: ${columnToLetter_(colBase)} (${colBase})`);
  if (colBase < CONFIG.colSolicitudInicio) {
    throw new Error(`Seleccione una columna de solicitud (desde la ${columnToLetter_(CONFIG.colSolicitudInicio)})`);
  }

  const sh = obtenerHojaDesdePayloadOActiva_(payload);
  if (esHojaSistema_(sh)) {
    throw new Error("Seleccione una hoja operativa para solicitar alcance.");
  }
  const lastRow = sh.getLastRow();
  const totalFilas = lastRow - CONFIG.filaInicio + 1;
  if (totalFilas <= 0) throw new Error("No hay filas con datos");

  const ids = sh.getRange(CONFIG.filaInicio, CONFIG.colId, totalFilas, 1).getValues();
  const nombres = sh.getRange(CONFIG.filaInicio, CONFIG.colNombre, totalFilas, 1).getValues();
  const notasBase = sh.getRange(CONFIG.filaInicio, colBase, totalFilas, 1).getNotes();

  const itemPorFila = {};
  payload.items.forEach(item => { itemPorFila[item.fila] = item; });
  const alcanceData = obtenerRegistrosAlcanceColumna_(sh, colBase);

  const historial = [];
  const traza = [];
  const filasSolicitadas = [];
  const usuario = Session.getActiveUser().getEmail();
  let totalSolicitudes = 0;
  let totalCantidad = 0;
  const rowsAlcance = [];

  for (let i = 0; i < totalFilas; i++) {
    const fila = CONFIG.filaInicio + i;
    const id = ids[i][0];
    const nombre = nombres[i][0];
    if (!id || !nombre) continue;

    const item = itemPorFila[fila];
    if (!item) continue;
    const notaData = parseNotaEnvio_(notasBase[i][0]);

    const abiertos = alcanceData.porFila[fila];
    const yaSolicitado = abiertos ? Number(abiertos.pendienteAbierto || 0) : 0;
    const disponible = Math.max(0, Number(item.pendienteActual || 0));
    const cantidadFinal = Math.min(item.cantidadSolicitar, disponible);
    if (cantidadFinal <= 0) continue;

    rowsAlcance.push({
      fila,
      id,
      nombre,
      solicitadoInicial: Number(notaData.solicitadoTotal || item.solicitadoInicial || 0),
      enviadoAcumulado: Number(notaData.enviadoAcumulado || 0),
      pendienteBase: Number(notaData.pendiente || 0),
      cantidadSolicitar: cantidadFinal
    });
    filasSolicitadas.push(fila);

    historial.push({
      accion: "SOLICITUD_ALCANCE",
      hoja: sh.getName(),
      fila,
      columna: colBase,
      nombreProducto: nombre
    });
    traza.push({
      evento: "SOLICITUD_ALCANCE",
      hoja: sh.getName(),
      columna: colBase,
      fila,
      producto: nombre,
      usuario,
      tipo: CONFIG.tipos.alcance,
      estadoAnterior: "",
      estadoNuevo: CONFIG.estados.pendiente,
      solicitado: cantidadFinal,
      enviado: 0,
      pendiente: cantidadFinal,
      origenAlcance: columnToLetter_(colBase)
    });
    totalSolicitudes++;
    totalCantidad += cantidadFinal;
    if (totalSolicitudes <= 8) {
      debug.push(`Fila ${fila}: solicitado alcance=${cantidadFinal}, producto=${nombre}, pendiente base=${notaData.pendiente || 0}`);
    }
  }

  if (!totalSolicitudes) {
    throw new Error("No hay cantidades validas para solicitar alcance");
  }

  registrarFilasAlcance_(sh, colBase, rowsAlcance, usuario);
  aplicarColorAlcanceSolicitado_(sh, colBase, filasSolicitadas);
  const avisoColor = diagnosticarAplicacionColor_(sh, colBase, filasSolicitadas, CONFIG.colores.alcanceSolicitado);
  if (avisoColor) {
    debug.push(`Aviso color: ${avisoColor}`);
  } else {
    debug.push(`Color aplicado OK en ${filasSolicitadas.length} celda(s) base: ${CONFIG.colores.alcanceSolicitado}`);
  }
  debug.push(`Solicitud registrada en hoja ${CONFIG.hojaAlcances}. La hoja principal no crea columnas nuevas.`);

  registrarHistorialLote_(historial);
  registrarTrazaLote_(traza);
  try {
    actualizarControlEconomicoHoja_(sh, Object.keys(itemPorFila).map(Number));
  } catch (err) {
    registrarLogCliente({
      modulo: "Economico",
      accion: "CONTROL_OMITIDO",
      mensaje: String(err && err.message ? err.message : err),
      datos: {
        hoja: sh.getName(),
        columnaBase: colBase
      }
    });
  }

  return {
    ok: true,
    hojaAlcances: CONFIG.hojaAlcances,
    columnaBase: colBase,
    columnaBaseLetra: columnToLetter_(colBase),
    hojaId: sh.getSheetId(),
    hojaNombre: sh.getName(),
    colorAlcance: CONFIG.colores.alcanceSolicitado,
    avisoColor,
    debug,
    solicitudes: totalSolicitudes,
    cantidadTotal: totalCantidad
  };
}

function aplicarColorAlcanceSolicitado_(sheet, col, filas) {
  if (!filas || !filas.length) return;

  SpreadsheetApp.flush();

  filas.forEach(fila => {
    const celda = sheet.getRange(fila, col, 1, 1);
    celda.setBackground(CONFIG.colores.alcanceSolicitado);
  });
}

function aplicarColorFilas_(sheet, col, filasColor) {
  if (!filasColor || !filasColor.length) return;
  SpreadsheetApp.flush();
  filasColor.forEach(item => {
    if (!item || !item.fila || !item.color) return;
    sheet.getRange(item.fila, col, 1, 1).setBackground(item.color);
  });
}

function diagnosticarAplicacionColor_(sheet, col, filas, colorEsperado) {
  if (!filas || !filas.length) return "";

  SpreadsheetApp.flush();
  const esperado = String(colorEsperado || "").toLowerCase();
  const mismatches = [];

  filas.forEach(fila => {
    const actual = String(sheet.getRange(fila, col, 1, 1).getBackground() || "").toLowerCase();
    if (actual !== esperado) {
      mismatches.push(`${columnToLetter_(col)}${fila} (actual: ${actual || "sin color"})`);
    }
  });

  if (!mismatches.length) return "";

  let causas = [];
  const detallesReglas = [];
  const detallesBanding = [];
  const reglas = sheet.getConditionalFormatRules() || [];
  if (reglas.length) {
    reglas.forEach((rule, idx) => {
      const rangos = rule.getRanges() || [];
      const impactados = rangos.filter(r => rangoIntersectaFilasCol_(r, filas, col));
      if (!impactados.length) return;
      causas.push("Formato condicional sobre la columna/celdas");
      impactados.forEach(r => {
        detallesReglas.push(`Regla #${idx + 1} en rango ${r.getA1Notation()}`);
      });
    });
  }

  const bandings = sheet.getBandings() || [];
  if (bandings.length) {
    bandings.forEach((b, idx) => {
      const r = b.getRange();
      if (!rangoIntersectaFilasCol_(r, filas, col)) return;
      causas.push("Colores alternos (banding) en la zona");
      detallesBanding.push(`Banding #${idx + 1} en rango ${r.getA1Notation()}`);
    });
  }

  if (!causas.length) causas.push("Edicion simultanea o regla externa de formato");

  const extras = [];
  if (detallesReglas.length) extras.push(`Detalle reglas: ${detallesReglas.slice(0, 6).join("; ")}`);
  if (detallesBanding.length) extras.push(`Detalle banding: ${detallesBanding.slice(0, 6).join("; ")}`);

  return (
    `No se pudo fijar el color en ${mismatches.length} celda(s): ${mismatches.slice(0, 8).join(", ")}. ` +
    `Posibles causas: ${causas.join("; ")}.` +
    `${extras.length ? " " + extras.join(" | ") : ""}`
  );
}

function diagnosticarColorFilas_(sheet, col, filasColor) {
  if (!filasColor || !filasColor.length) return "";
  SpreadsheetApp.flush();

  const mismatches = [];
  const filas = [];
  filasColor.forEach(item => {
    if (!item || !item.fila || !item.color) return;
    const actual = String(sheet.getRange(item.fila, col, 1, 1).getBackground() || "").toLowerCase();
    const esperado = String(item.color || "").toLowerCase();
    filas.push(item.fila);
    if (actual !== esperado) {
      mismatches.push(`${columnToLetter_(col)}${item.fila} (actual: ${actual || "sin color"}, esperado: ${esperado})`);
    }
  });

  if (!mismatches.length) return "";

  let causas = [];
  const reglas = sheet.getConditionalFormatRules() || [];
  const detalleReglas = [];
  reglas.forEach((rule, idx) => {
    const rangos = rule.getRanges() || [];
    const impactados = rangos.filter(r => rangoIntersectaFilasCol_(r, filas, col));
    if (!impactados.length) return;
    causas.push("Formato condicional");
    impactados.forEach(r => detalleReglas.push(`Regla #${idx + 1} en ${r.getA1Notation()}`));
  });

  const bandings = sheet.getBandings() || [];
  const detalleBandings = [];
  bandings.forEach((b, idx) => {
    const r = b.getRange();
    if (!rangoIntersectaFilasCol_(r, filas, col)) return;
    causas.push("Colores alternos");
    detalleBandings.push(`Banding #${idx + 1} en ${r.getA1Notation()}`);
  });

  if (!causas.length) causas.push("Regla externa/edicion simultanea");

  const extras = [];
  if (detalleReglas.length) extras.push(`Reglas: ${detalleReglas.slice(0, 6).join("; ")}`);
  if (detalleBandings.length) extras.push(`Banding: ${detalleBandings.slice(0, 6).join("; ")}`);

  return `No se aplico color en ${mismatches.length} celda(s): ${mismatches.slice(0, 6).join(", ")}. Posibles causas: ${causas.join("; ")}.${extras.length ? " " + extras.join(" | ") : ""}`;
}

function rangoIntersectaFilasCol_(range, filas, col) {
  const r1 = range.getRow();
  const r2 = r1 + range.getNumRows() - 1;
  const c1 = range.getColumn();
  const c2 = c1 + range.getNumColumns() - 1;
  if (col < c1 || col > c2) return false;

  for (let i = 0; i < filas.length; i++) {
    const f = Number(filas[i]);
    if (f >= r1 && f <= r2) return true;
  }
  return false;
}


function registrarHistorialLote_(items) {
  if (!items || !items.length) return;

  const ss = SpreadsheetApp.getActive();
  const h = asegurarHojaHistorial_(ss);

  const rows = items.map(item => [
    new Date(),
    item.accion,
    item.hoja,
    item.columna,
    item.fila,
    item.nombreProducto
  ]);

  const startRow = h.getLastRow() + 1;
  h.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);
}

function registrarTrazaLote_(items) {
  if (!items || !items.length) return;

  const ss = SpreadsheetApp.getActive();
  const hoja = asegurarHojaTraza_(ss);
  const now = new Date();

  const rows = items.map(item => [
    now,
    item.evento || "",
    item.hoja || "",
    item.columna || "",
    item.fila || "",
    item.producto || "",
    item.usuario || "",
    item.tipo || "",
    item.estadoAnterior || "",
    item.estadoNuevo || "",
    item.solicitado || 0,
    item.enviado || 0,
    item.pendiente || 0,
    item.origenAlcance || ""
  ]);

  hoja.getRange(hoja.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

function registrarLogCliente(payload) {
  try {
    const ss = SpreadsheetApp.getActive();
    const hoja = asegurarHojaLogsSistema_(ss);
    const modulo = String((payload && payload.modulo) || "UI").trim();
    const accion = String((payload && payload.accion) || "INFO").trim();
    const mensaje = String((payload && payload.mensaje) || "").trim();
    const datos = payload && payload.datos ? JSON.stringify(payload.datos) : "";
    const hojaActivaNombre = String((payload && payload.hojaActiva) || "").trim();
    const hojaActiva = hojaActivaNombre || (SpreadsheetApp.getActiveSheet() ? SpreadsheetApp.getActiveSheet().getName() : "");

    hoja.appendRow([
      new Date(),
      Session.getActiveUser().getEmail(),
      hojaActiva,
      modulo,
      accion,
      mensaje,
      datos
    ]);
  } catch (e) {
    // No romper el flujo principal por fallas de logging.
  }
}

function asegurarHojaHistorial_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaHistorial);
  if (h) return h;

  h = ss.insertSheet(CONFIG.hojaHistorial);
  h.getRange(1, 1, 1, 6).setValues([[
    "Fecha",
    "Accion",
    "Hoja",
    "Columna",
    "Fila",
    "Producto"
  ]]);

  return h;
}

function asegurarHojaTraza_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaTraza);
  if (h) return h;

  h = ss.insertSheet(CONFIG.hojaTraza);
  h.getRange(1, 1, 1, 14).setValues([[
    "Fecha",
    "Evento",
    "Hoja",
    "Columna",
    "Fila",
    "Producto",
    "Usuario",
    "Tipo",
    "Estado anterior",
    "Estado nuevo",
    "Solicitado",
    "Enviado",
    "Pendiente",
    "Desde columna"
  ]]);
  return h;
}

function asegurarHojaLogsSistema_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaLogsSistema);
  if (h) return h;

  h = ss.insertSheet(CONFIG.hojaLogsSistema);
  h.getRange(1, 1, 1, 7).setValues([[
    "Fecha",
    "Usuario",
    "Hoja activa",
    "Modulo",
    "Accion",
    "Mensaje",
    "Datos"
  ]]);
  return h;
}

function asegurarHojaAlcances_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaAlcances);
  if (!h) {
    h = ss.insertSheet(CONFIG.hojaAlcances);
  }

  h.getRange(1, 1, 1, 20).setValues([[
    "FECHA_SOLICITUD",
    "REQUEST_ID",
    "HOJA_ORIGEN",
    "SHEET_ID",
    "FILA_ORIGEN",
    "COLUMNA_BASE",
    "COLUMNA_LETRA",
    "ID",
    "PRODUCTO",
    "SOLICITADO_TOTAL",
    "ENVIADO_ACUMULADO_BASE",
    "PENDIENTE_BASE",
    "CANTIDAD_SOLICITADA",
    "CANTIDAD_ENVIADA",
    "PENDIENTE_ALCANCE",
    "ESTADO",
    "USUARIO_SOLICITA",
    "FECHA_ULTIMO_ENVIO",
    "NRO_EGRESO",
    "USUARIO_ULTIMO_ENVIO"
  ]]);
  h.setFrozenRows(1);
  return h;
}

function asegurarHojaCatalogoPrecios_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaCatalogoPrecios);
  if (!h) {
    h = ss.insertSheet(CONFIG.hojaCatalogoPrecios);
    h.getRange(1, 1, 1, 2).setValues([[
      "ID",
      "PRECIO_UNITARIO"
    ]]);
  } else {
    try {
      h.getRange(1, 1, 1, 2).setValues([[
        "ID",
        "PRECIO_UNITARIO"
      ]]);
      const lastRow = Math.max(1, h.getLastRow());
      const lastCol = h.getLastColumn();
      if (lastCol > 2) {
        h.getRange(1, 3, lastRow, lastCol - 2).clearContent();
      }
    } catch (e) {
      // Modo solo lectura para usuarios que no pueden editar la hoja protegida.
    }
  }

  try { h.setFrozenRows(1); } catch (e) {}

  try { h.hideSheet(); } catch (e) {}
  protegerHojaSoloOwner_(h, "Catalogo oculto de precios por ID");
  return h;
}

function asegurarHojaControlPrecios_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaControlPrecios);
  if (!h) {
    h = ss.insertSheet(CONFIG.hojaControlPrecios);
    h.getRange(1, 1, 1, 13).setValues([[
      "KEY",
      "FECHA_ACTUALIZACION",
      "HOJA",
      "SHEET_ID",
      "FILA",
      "ID",
      "PRODUCTO",
      "TOTAL_ENVIADO",
      "PRECIO_UNITARIO",
      "TOTAL_ECONOMICO",
      "ESTADO_PRECIO",
      "ESTADO_LOGISTICA",
      "RAICES"
    ]]);
  }

  try { h.hideSheet(); } catch (e) {}
  protegerHojaSoloOwner_(h, "Control economico oculto");
  return h;
}

function asegurarHojaResumenComercial_(ss) {
  let h = ss.getSheetByName(CONFIG.hojaResumenComercial);
  if (!h) {
    h = ss.insertSheet(CONFIG.hojaResumenComercial);
  }

  h.clearContents();
  h.getRange(1, 1, 1, 10).setValues([[
    "HOJA",
    "FILA",
    "ID",
    "PRODUCTO",
    "TOTAL_ENVIADO",
    "PRECIO_UNITARIO",
    "TOTAL_ECONOMICO",
    "ESTADO_PRECIO",
    "ESTADO_LOGISTICA",
    "ULTIMA_ACTUALIZACION"
  ]]);
  h.setFrozenRows(1);
  return h;
}

function protegerHojaSoloOwner_(sheet, descripcion) {
  const ownerEmail = obtenerCorreoPropietario_();
  const protections = sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET);
  let prot = null;

  for (let i = 0; i < protections.length; i++) {
    try {
      if (protections[i].getDescription() === descripcion) {
        prot = protections[i];
        break;
      }
    } catch (e) {}
  }

  if (!prot) {
    try {
      prot = sheet.protect().setDescription(descripcion);
    } catch (e) {
      return;
    }
  }

  try { prot.setWarningOnly(false); } catch (e) {}
  try { if (prot.canDomainEdit()) prot.setDomainEdit(false); } catch (e) {}
  try { prot.setDomainEdit(false); } catch (e) {}
  try { prot.removeEditors(prot.getEditors()); } catch (e) {}
  if (ownerEmail) {
    try { prot.addEditor(ownerEmail); } catch (e) {}
  }
}

function obtenerRegistrosAlcanceColumna_(sheet, colBase) {
  const ss = SpreadsheetApp.getActive();
  const hoja = asegurarHojaAlcances_(ss);
  const lastRow = hoja.getLastRow();
  const out = {
    hoja,
    rows: [],
    porFila: {}
  };

  if (lastRow < 2) return out;

  const values = hoja.getRange(2, 1, lastRow - 1, 20).getValues();
  const sheetId = sheet.getSheetId();

  values.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const sameSheet = Number(row[3]) === Number(sheetId);
    const sameCol = Number(row[5]) === Number(colBase);
    if (!sameSheet || !sameCol) return;

    const fila = Number(row[4]) || 0;
    const pendiente = Math.max(0, Number(row[14]) || 0);
    const record = {
      rowNumber,
      values: row,
      fila,
      pendiente,
      solicitado: Number(row[12]) || 0,
      enviado: Number(row[13]) || 0,
      id: row[7],
      producto: row[8]
    };
    out.rows.push(record);

    if (!out.porFila[fila]) {
      out.porFila[fila] = {
        fila,
        id: row[7],
        producto: row[8],
        solicitadoTotal: Number(row[9]) || 0,
        enviadoAcumuladoBase: Number(row[10]) || 0,
        pendienteBase: Number(row[11]) || 0,
        solicitadoAbierto: 0,
        enviadoAlcance: 0,
        pendienteAbierto: 0,
        registros: []
      };
    }

    const grupo = out.porFila[fila];
    grupo.solicitadoTotal = Math.max(grupo.solicitadoTotal, Number(row[9]) || 0);
    grupo.enviadoAcumuladoBase = Math.max(grupo.enviadoAcumuladoBase, Number(row[10]) || 0);
    grupo.pendienteBase = Math.max(grupo.pendienteBase, Number(row[11]) || 0);
    grupo.solicitadoAbierto += Number(row[12]) || 0;
    grupo.enviadoAlcance += Number(row[13]) || 0;
    grupo.pendienteAbierto += pendiente;
    grupo.registros.push(record);
  });

  Object.keys(out.porFila).forEach(fila => {
    out.porFila[fila].registros.sort((a, b) => a.rowNumber - b.rowNumber);
  });

  return out;
}

function existeAlcanceAbiertoFila_(sheet, colBase, fila) {
  const data = obtenerRegistrosAlcanceColumna_(sheet, colBase);
  const grupo = data.porFila[Number(fila)];
  return !!(grupo && Number(grupo.pendienteAbierto || 0) > 0);
}

function colorBaseSegunEstado_(sheet, colBase, fila, pendienteBase, alcanceData) {
  if (Number(pendienteBase || 0) <= 0) return CONFIG.colores.completo;

  const filaNum = Number(fila);
  const grupo = alcanceData && alcanceData.porFila ? alcanceData.porFila[filaNum] : null;
  if (grupo && Number(grupo.pendienteAbierto || 0) > 0) {
    return CONFIG.colores.alcanceSolicitado;
  }
  return CONFIG.colores.alcancePendiente;
}

function aplicarColorBaseFilasSegunAlcance_(sheet, colBase, filas, alcanceData) {
  if (!filas || !filas.length) return [];

  const colors = [];
  filas.forEach(fila => {
    const note = String(sheet.getRange(fila, colBase).getNote() || "");
    const data = parseNotaEnvio_(note);
    const color = colorBaseSegunEstado_(sheet, colBase, fila, data.pendiente, alcanceData);
    sheet.getRange(fila, colBase).setBackground(color);
    colors.push({
      fila,
      color
    });
  });

  return colors;
}

function registrarFilasAlcance_(sheet, colBase, items, usuario) {
  const ss = SpreadsheetApp.getActive();
  const hoja = asegurarHojaAlcances_(ss);
  const letraCol = columnToLetter_(colBase);
  const now = new Date();
  const rows = items.map(item => [
    now,
    `${sheet.getSheetId()}-${colBase}-${item.fila}-${now.getTime()}-${Math.floor(Math.random() * 1000)}`,
    sheet.getName(),
    sheet.getSheetId(),
    item.fila,
    colBase,
    letraCol,
    item.id,
    item.nombre,
    item.solicitadoInicial,
    item.enviadoAcumulado,
    item.pendienteBase,
    item.cantidadSolicitar,
    0,
    item.cantidadSolicitar,
    CONFIG.estados.pendiente,
    usuario,
    "",
    "",
    ""
  ]);

  hoja.getRange(hoja.getLastRow() + 1, 1, rows.length, 20).setValues(rows);
}

function aplicarEnvioSobreRegistrosAlcance_(alcanceData, fila, cantidadEnviar, fechaEnvioTexto, numeroEgreso, usuario) {
  const filaNum = Number(fila);
  let restante = Number(cantidadEnviar) || 0;
  if (restante <= 0) {
    return;
  }

  const grupo = alcanceData && alcanceData.porFila ? alcanceData.porFila[filaNum] : null;
  if (!grupo || !grupo.registros.length) {
    throw new Error(`No existen solicitudes de alcance abiertas en fila ${filaNum}`);
  }

  if (restante > Number(grupo.pendienteAbierto || 0)) {
    throw new Error(`Envio de alcance mayor que pendiente solicitado en fila ${filaNum}`);
  }

  grupo.registros.forEach(record => {
    if (restante <= 0) return;

    const pendiente = Math.max(0, Number(record.values[14]) || 0);
    if (pendiente <= 0) return;

    const aplicar = Math.min(restante, pendiente);
    const enviadoNuevo = (Number(record.values[13]) || 0) + aplicar;
    const pendienteNuevo = pendiente - aplicar;
    const estadoNuevo = pendienteNuevo <= 0
      ? CONFIG.estados.completo
      : "PARCIAL";

    record.values[13] = enviadoNuevo;
    record.values[14] = pendienteNuevo;
    record.values[15] = estadoNuevo;
    record.values[17] = fechaEnvioTexto;
    record.values[18] = numeroEgreso;
    record.values[19] = usuario;
    record.pendiente = pendienteNuevo;
    restante -= aplicar;
  });

  grupo.pendienteAbierto = grupo.registros.reduce((acc, record) => acc + (Math.max(0, Number(record.values[14]) || 0)), 0);
}

function guardarCambiosAlcance_(alcanceData) {
  if (!alcanceData || !alcanceData.rows || !alcanceData.rows.length) return;
  const hoja = alcanceData.hoja;
  alcanceData.rows.forEach(record => {
    hoja.getRange(record.rowNumber, 1, 1, 20).setValues([record.values]);
  });
}

function esHojaSistema_(sheet) {
  const nombre = typeof sheet === "string"
    ? sheet
    : (sheet && typeof sheet.getName === "function" ? sheet.getName() : "");

  return [
    CONFIG.hojaHistorial,
    CONFIG.hojaTraza,
    CONFIG.hojaLogsSistema,
    CONFIG.hojaAlcances,
    CONFIG.hojaCatalogoPrecios,
    CONFIG.hojaControlPrecios,
    CONFIG.hojaResumenComercial,
    CONFIG.hojaPlantillaBase
  ].indexOf(String(nombre || "").trim()) >= 0;
}

function cargarMapaPrecios_(ss) {
  const hoja = asegurarHojaCatalogoPrecios_(ss);
  const lastRow = hoja.getLastRow();
  const mapa = {};

  if (lastRow < 2) return mapa;

  const ids = hoja.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
  const precios = hoja.getRange(2, 2, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    const idKey = normalizarId_(ids[i][0]);
    const precio = convertirANumero_(precios[i][0]);
    if (!idKey) continue;
    if (!isFinite(precio) || precio < 0) continue;

    mapa[idKey] = {
      precio
    };
  }

  return mapa;
}

function calcularResumenEconomicoNotasFila_(notesRow, startCol) {
  const parseCache = {};
  const rootCache = {};
  const grupos = {};

  (notesRow || []).forEach((nota, idx) => {
    if (!esNotaOperativa_(nota)) return;

    const data = parseCache[idx] || parseNotaEnvio_(nota);
    parseCache[idx] = data;
    const raiz = resolverRaizPedidoIndice_(notesRow, idx, startCol, parseCache, rootCache) || columnToLetter_(startCol + idx);

    if (!grupos[raiz]) {
      grupos[raiz] = {
        enviadoAcumulado: 0,
        solicitadoTotal: 0
      };
    }

    grupos[raiz].enviadoAcumulado = Math.max(grupos[raiz].enviadoAcumulado, Number(data.enviadoAcumulado) || 0);
    grupos[raiz].solicitadoTotal = Math.max(grupos[raiz].solicitadoTotal, Number(data.solicitadoTotal) || 0);
  });

  const raices = Object.keys(grupos).sort();
  let totalEnviado = 0;
  let totalSolicitado = 0;
  raices.forEach(raiz => {
    totalEnviado += grupos[raiz].enviadoAcumulado;
    totalSolicitado += grupos[raiz].solicitadoTotal;
  });

  return {
    totalEnviado,
    totalSolicitado,
    raices
  };
}

function redondearMoneda_(valor) {
  const num = Number(valor) || 0;
  return Math.round(num * 100) / 100;
}

function convertirANumero_(valor) {
  if (typeof valor === "number") {
    return valor;
  }

  let texto = String(valor == null ? "" : valor).trim();
  if (!texto) return NaN;

  texto = texto.replace(/\s/g, "");

  if (/^\d{1,3}(\.\d{3})*,\d+$/.test(texto)) {
    texto = texto.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})*\.\d+$/.test(texto)) {
    texto = texto.replace(/,/g, "");
  } else if (/^\d+,\d+$/.test(texto)) {
    texto = texto.replace(",", ".");
  } else {
    texto = texto.replace(/,/g, "");
  }

  const numero = Number(texto);
  return isNaN(numero) ? NaN : numero;
}

function construirRowsControlEconomicoHoja_(sheet, filasObjetivo, mapaPrecios, options) {
  const incluirPlantillaBase = !!(options && options.incluirPlantillaBase);
  const esPlantillaBase = !!sheet && sheet.getName() === CONFIG.hojaPlantillaBase;
  if (!sheet || (esHojaSistema_(sheet) && !(incluirPlantillaBase && esPlantillaBase))) return [];

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < CONFIG.filaInicio) return [];

  const totalFilas = lastRow - CONFIG.filaInicio + 1;
  const ids = sheet.getRange(CONFIG.filaInicio, CONFIG.colId, totalFilas, 1).getDisplayValues();
  const nombres = sheet.getRange(CONFIG.filaInicio, CONFIG.colNombre, totalFilas, 1).getDisplayValues();
  const notas = lastCol >= CONFIG.colSolicitudInicio
    ? sheet.getRange(CONFIG.filaInicio, CONFIG.colSolicitudInicio, totalFilas, lastCol - CONFIG.colSolicitudInicio + 1).getNotes()
    : [];
  const colEstado = obtenerColEstado_(sheet);
  const estados = colEstado > 0
    ? sheet.getRange(CONFIG.filaInicio, colEstado, totalFilas, 1).getDisplayValues()
    : [];

  const filtro = {};
  const usarFiltro = Array.isArray(filasObjetivo) && filasObjetivo.length > 0;
  (filasObjetivo || []).forEach(f => { filtro[Number(f)] = true; });

  const now = new Date();
  const rows = [];
  for (let i = 0; i < totalFilas; i++) {
    const fila = CONFIG.filaInicio + i;
    if (usarFiltro && !filtro[fila]) continue;

    const id = ids[i][0];
    const nombre = nombres[i][0];
    if (!id && !nombre) continue;

    const idKey = normalizarId_(id);
    const resumen = calcularResumenEconomicoNotasFila_(notas[i] || [], CONFIG.colSolicitudInicio);
    const precioData = mapaPrecios[idKey];
    const precioUnitario = precioData ? precioData.precio : "";
    const totalEconomico = precioData ? redondearMoneda_(resumen.totalEnviado * precioUnitario) : "";
    const estadoPrecio = precioData ? "CON PRECIO" : "SIN PRECIO";
    const estadoLogistica = estados[i] ? estados[i][0] : "";

    rows.push([
      `${sheet.getSheetId()}|${fila}`,
      now,
      sheet.getName(),
      sheet.getSheetId(),
      fila,
      id,
      nombre,
      resumen.totalEnviado,
      precioUnitario,
      totalEconomico,
      estadoPrecio,
      estadoLogistica,
      resumen.raices.join(", ")
    ]);
  }

  return rows;
}

function actualizarControlEconomicoHoja_(sheet, filasObjetivo) {
  if (!sheet || esHojaSistema_(sheet)) return;

  const ss = SpreadsheetApp.getActive();
  const control = asegurarHojaControlPrecios_(ss);
  const mapaPrecios = cargarMapaPrecios_(ss);
  const rows = construirRowsControlEconomicoHoja_(sheet, filasObjetivo, mapaPrecios);
  if (!rows.length) return;

  const lastRow = control.getLastRow();
  const totalCols = 13;
  const existentes = lastRow > 1
    ? control.getRange(2, 1, lastRow - 1, totalCols).getValues()
    : [];
  const rowIndexByKey = {};
  existentes.forEach((row, idx) => {
    rowIndexByKey[String(row[0] || "")] = idx + 2;
  });

  const updates = [];
  const appends = [];
  rows.forEach(row => {
    const key = row[0];
    if (rowIndexByKey[key]) {
      updates.push({
        row: rowIndexByKey[key],
        values: row
      });
    } else {
      appends.push(row);
    }
  });

  updates.forEach(item => {
    control.getRange(item.row, 1, 1, totalCols).setValues([item.values]);
  });

  if (appends.length) {
    control.getRange(control.getLastRow() + 1, 1, appends.length, totalCols).setValues(appends);
  }

  protegerHojaSoloOwner_(control, "Control economico oculto");
}

function sincronizarControlEconomicoLibro_() {
  const ss = SpreadsheetApp.getActive();
  const control = asegurarHojaControlPrecios_(ss);
  const mapaPrecios = cargarMapaPrecios_(ss);
  const sheets = ss.getSheets().filter(sheet => {
    const name = sheet.getName();
    return !esHojaSistema_(sheet) || name === CONFIG.hojaPlantillaBase;
  });

  let rows = [];
  sheets.forEach(sheet => {
    rows = rows.concat(construirRowsControlEconomicoHoja_(sheet, null, mapaPrecios, {
      incluirPlantillaBase: true
    }));
  });

  control.clearContents();
  control.getRange(1, 1, 1, 13).setValues([[
    "KEY",
    "FECHA_ACTUALIZACION",
    "HOJA",
    "SHEET_ID",
    "FILA",
    "ID",
    "PRODUCTO",
    "TOTAL_ENVIADO",
    "PRECIO_UNITARIO",
    "TOTAL_ECONOMICO",
    "ESTADO_PRECIO",
    "ESTADO_LOGISTICA",
    "RAICES"
  ]]);

  if (rows.length) {
    control.getRange(2, 1, rows.length, 13).setValues(rows);
  }

  try { control.hideSheet(); } catch (e) {}
  protegerHojaSoloOwner_(control, "Control economico oculto");
}

function sincronizarControlEconomicoManual() {
  try {
    sincronizarControlEconomicoLibro_();
    SpreadsheetApp.getActive().toast(
      "Control economico sincronizado.",
      "Precios",
      4
    );
  } catch (err) {
    SpreadsheetApp.getActive().toast(
      "No se pudo actualizar CONTROL_PRECIOS. Ejecute esta accion con la cuenta propietaria.",
      "Precios",
      6
    );
    throw err;
  }
}

function actualizarResumenComercial() {
  const ss = SpreadsheetApp.getActive();
  const resumen = asegurarHojaResumenComercial_(ss);
  const mapaPrecios = cargarMapaPrecios_(ss);
  const sheets = ss.getSheets().filter(sheet => {
    const name = sheet.getName();
    return !esHojaSistema_(sheet) || name === CONFIG.hojaPlantillaBase;
  });
  let rows = [];
  sheets.forEach(sheet => {
    rows = rows.concat(construirRowsControlEconomicoHoja_(sheet, null, mapaPrecios, {
      incluirPlantillaBase: true
    }));
  });

  if (!rows.length) {
    SpreadsheetApp.setActiveSheet(resumen);
    SpreadsheetApp.getActive().toast(
      "No hay datos economicos para resumir.",
      "Comercial",
      4
    );
    return {
      ok: true,
      productos: 0
    };
  }

  const salida = rows
    .map(row => [
      row[2] || "",
      row[4] || "",
      row[5] || "",
      row[6] || "",
      Number(row[7]) || 0,
      row[8] === "" ? "" : (Number(row[8]) || 0),
      row[9] === "" ? "" : redondearMoneda_(row[9]),
      row[10] || "",
      row[11] || "",
      row[1] || ""
    ])
    .sort((a, b) => {
      const hojaA = String(a[0] || "");
      const hojaB = String(b[0] || "");
      if (hojaA < hojaB) return -1;
      if (hojaA > hojaB) return 1;
      return (Number(a[1]) || 0) - (Number(b[1]) || 0);
    });

  if (salida.length) {
    resumen.getRange(2, 1, salida.length, 10).setValues(salida);
    resumen.getRange(2, 5, salida.length, 1).setNumberFormat("#,##0.00");
    resumen.getRange(2, 6, salida.length, 1).setNumberFormat("#,##0.00");
    resumen.getRange(2, 7, salida.length, 1).setNumberFormat("#,##0.00");
    resumen.getRange(2, 10, salida.length, 1).setNumberFormat("yyyy-mm-dd hh:mm:ss");
  }

  try {
    resumen.autoResizeColumns(1, 10);
  } catch (e) {}

  SpreadsheetApp.setActiveSheet(resumen);
  SpreadsheetApp.getActive().toast(
    `Resumen comercial actualizado: ${salida.length} registro(s).`,
    "Comercial",
    5
  );

  registrarLogCliente({
    modulo: "Comercial",
    accion: "RESUMEN_ACTUALIZADO",
    mensaje: `Resumen comercial generado con ${salida.length} registro(s).`,
    datos: {}
  });

  return {
    ok: true,
    productos: salida.length
  };
}


/************* BLOQUEO *************/
function bloquearCeldasCompletas_(sheet, col, filasCompletas, filasProcesadas) {
  const completas = {};
  (filasCompletas || []).forEach(f => { completas[Number(f)] = true; });
  const procesadas = {};
  (filasProcesadas || []).forEach(f => { procesadas[Number(f)] = true; });
  const ownerEmail = obtenerCorreoPropietario_();
  const actorEmail = String(Session.getActiveUser().getEmail() || "").toLowerCase();
  const ownerLower = String(ownerEmail || "").toLowerCase();

  const prots = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  const existentes = {};

  // Si una fila se proceso y quedo parcial, debe quedar editable (sin proteccion).
  prots.forEach(prot => {
    const r = prot.getRange();
    if (r.getColumn() !== col || r.getNumColumns() !== 1 || r.getNumRows() !== 1) return;
    const fila = r.getRow();
    existentes[fila] = prot;
    if (procesadas[fila] && !completas[fila]) {
      try { prot.remove(); } catch (e) {}
      delete existentes[fila];
    }
  });

  if (!filasCompletas || !filasCompletas.length) return;
  filasCompletas.forEach(fila => {
    // Recrea proteccion para asegurar reglas consistentes.
    if (existentes[fila]) {
      try { existentes[fila].remove(); } catch (e) {}
    }
    const r = sheet.getRange(fila, col, 1, 1);
    asegurarProteccionCelda_(r, ownerEmail);
  });

  if (ownerLower && actorEmail && ownerLower !== actorEmail) {
    return `Aviso: cierre ejecutado por ${actorEmail}. Para bloqueo estricto solo-propietario, cierre con ${ownerEmail}.`;
  }
  return "";
}

function asegurarProteccionCelda_(range, ownerEmail) {
  const sheet = range.getSheet();
  const fila = range.getRow();
  const col = range.getColumn();

  const existentes = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  existentes.forEach(prot => {
    try {
      const r = prot.getRange();
      if (
        r.getRow() === fila &&
        r.getColumn() === col &&
        r.getNumRows() === 1 &&
        r.getNumColumns() === 1
      ) {
        prot.remove();
      }
    } catch (e) {}
  });

  const prot = range.protect();
  prot.setDescription("Bloqueado: envio completo cotejado");
  prot.setWarningOnly(false);

  // En algunas cuentas canDomainEdit() no refleja el estado real; forzamos ambos caminos.
  try { if (prot.canDomainEdit()) prot.setDomainEdit(false); } catch (e) {}
  try { prot.setDomainEdit(false); } catch (e) {}

  try { prot.removeEditors(prot.getEditors()); } catch (e) {}
  if (ownerEmail) {
    try { prot.addEditor(ownerEmail); } catch (e) {}
  }
}

function obtenerCorreoPropietario_() {
  try {
    const ss = SpreadsheetApp.getActive();
    return DriveApp.getFileById(ss.getId()).getOwner().getEmail();
  } catch (e) {
    return "";
  }
}

function prepararCeldasEditables_(sheet, col, filas) {
  if (!filas || !filas.length) return "";

  const target = {};
  filas.forEach(f => { target[Number(f)] = true; });

  const prots = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);
  const bloqueadas = [];

  prots.forEach(prot => {
    const r = prot.getRange();
    const r1 = r.getRow();
    const r2 = r1 + r.getNumRows() - 1;
    const c1 = r.getColumn();
    const c2 = c1 + r.getNumColumns() - 1;
    if (col < c1 || col > c2) return;

    let intersecta = false;
    Object.keys(target).forEach(f => {
      const fila = Number(f);
      if (fila >= r1 && fila <= r2) intersecta = true;
    });
    if (!intersecta) return;

    try {
      prot.remove();
    } catch (e) {
      Object.keys(target).forEach(f => {
        const fila = Number(f);
        if (fila >= r1 && fila <= r2) {
          bloqueadas.push(`${columnToLetter_(col)}${fila}`);
        }
      });
    }
  });

  if (!bloqueadas.length) return "";
  return `No se puede actualizar por proteccion en: ${bloqueadas.slice(0, 10).join(", ")}. Quite la proteccion e intente de nuevo.`;
}


/************* SEGURIDAD *************/
function validarRol() {
  if (!CONFIG.correosLogistica.includes(
    Session.getActiveUser().getEmail()
  )) {
    throw new Error("Acceso denegado");
  }
}

function validarRolOperaciones_() {
  if (!CONFIG.correosOperaciones || !CONFIG.correosOperaciones.length) return;

  if (!CONFIG.correosOperaciones.includes(
    Session.getActiveUser().getEmail()
  )) {
    throw new Error("Acceso denegado para Operaciones");
  }
}


/************* HELPERS *************/
function normalizarHeader_(value) {
  return String(value == null ? "" : value)
    .trim()
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/[_-]+/g, " ");
}

function obtenerIndiceHeader_(sheet, aliases) {
  if (!sheet) return 0;

  const headers = sheet
    .getRange(CONFIG.filaHeaders, 1, 1, sheet.getLastColumn())
    .getDisplayValues()[0];
  const normalizedAliases = (aliases || []).map(normalizarHeader_);

  for (let idx = 0; idx < headers.length; idx++) {
    const header = normalizarHeader_(headers[idx]);
    if (!header) continue;
    if (normalizedAliases.indexOf(header) >= 0) return idx + 1;
  }

  return 0;
}

function obtenerColEstado_(sheet) {
  return obtenerIndiceHeader_(sheet, [
    "ESTADO",
    "ESTADO LOGISTICA",
    "ESTADO_LOGISTICA"
  ]);
}

function obtenerColRestante_(sheet) {
  return obtenerIndiceHeader_(sheet, [
    "RESTANTE",
    "PENDIENTE",
    "PENDIENTE POR ENVIAR"
  ]);
}

function esFilaSinRestante_(sheet, fila, colEstado, colRestante) {
  const estado = colEstado > 0
    ? String(sheet.getRange(fila, colEstado).getDisplayValue() || "").trim().toUpperCase()
    : "";

  if (estado === "SIN RESTANTE") {
    return {
      sinRestante: true,
      estado: estado
    };
  }

  if (colRestante > 0) {
    const raw = sheet.getRange(fila, colRestante).getDisplayValue();
    const restante = convertirANumero_(raw);
    if (isFinite(restante) && restante <= 0) {
      return {
        sinRestante: true,
        estado: estado || "SIN RESTANTE"
      };
    }
  }

  return {
    sinRestante: false,
    estado: estado
  };
}

function filaBaseVaciaParaNotificacion_(sheet, fila) {
  const valores = sheet.getRange(fila, 3, 1, 3).getDisplayValues()[0];
  return valores.every(valor => !String(valor || "").trim());
}

function columnToLetter_(column) {
  let letter = "";

  while (column > 0) {
    const temp = (column - 1) % 26;
    letter = String.fromCharCode(temp + 65) + letter;
    column = (column - temp - 1) / 26;
  }

  return letter;
}

function letterToColumn_(letters) {
  const clean = String(letters || "").trim().toUpperCase();
  if (!clean) return 0;

  let column = 0;
  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i);
    if (code < 65 || code > 90) return 0;
    column = column * 26 + (code - 64);
  }
  return column;
}

function normalizarId_(value) {
  return String(value == null ? "" : value)
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "");
}

function construirNotaEnvio_(data) {
  const esAlcance = String(data.tipo || "").toUpperCase() === CONFIG.tipos.alcance;
  const etiquetaEstado = esAlcance ? "Estado alcance" : "Estado envio";
  const estado = String(data.estadoAlcance || "").toUpperCase() || CONFIG.estados.pendiente;
  const lock = String(data.lock || "UNLOCKED").toUpperCase();
  const valorBloqueado = Number(data.valorBloqueado || 0);
  const raiz = String(data.raizPedido || data.origenAlcance || "").trim().toUpperCase();

  return (
    `ENVIO REGISTRADO\n\n` +
    `PENDIENTE POR ENVIAR: ${data.pendiente}\n\n` +
    `Producto: ${data.producto}\n\n` +
    `Total solicitado: ${data.solicitadoTotal}\n` +
    `Enviado en este lote: ${data.enviadoLote}\n` +
    `Enviado acumulado: ${data.enviadoAcumulado}\n` +
    `Pendiente: ${data.pendiente}\n\n` +
    `Tipo: ${data.tipo}\n` +
    `${data.origenAlcance ? `Desde columna: ${data.origenAlcance}\n` : ""}` +
    `${etiquetaEstado}: ${estado}\n` +
    `Meta tipo: ${data.tipo}\n` +
    `Meta estado: ${estado}\n` +
    `Meta origen: ${data.origenAlcance || ""}\n` +
    `Meta raiz: ${raiz}\n` +
    `Meta lock: ${lock}\n` +
    `Meta valor bloqueado: ${valorBloqueado}\n` +
    `Fecha envio: ${data.fechaEnvioTexto}\n` +
    `Nro Egreso: ${data.numeroEgreso}\n\n` +
    `${data.usuario}`
  );
}

function construirNotaAlcance_(data) {
  const raiz = String(data.raizPedido || data.origenAlcance || "").trim().toUpperCase();
  return (
    `ALCANCE SOLICITADO\n\n` +
    `Tipo: ${CONFIG.tipos.alcance}\n` +
    `Estado alcance: ${CONFIG.estados.pendiente}\n` +
    `Desde columna: ${data.origenAlcance}\n` +
    `Total solicitado: ${data.solicitadoTotal}\n` +
    `Enviado acumulado: ${data.enviadoAcumulado}\n` +
    `Pendiente: ${data.pendiente}\n` +
    `Solicitado inicial: ${data.solicitadoInicial}\n` +
    `Pendiente anterior: ${data.pendienteAnterior}\n` +
    `Cantidad solicitada alcance: ${data.cantidadSolicitada}\n` +
    `Producto: ${data.producto}\n` +
    `Meta tipo: ${CONFIG.tipos.alcance}\n` +
    `Meta estado: ${CONFIG.estados.pendiente}\n` +
    `Meta origen: ${data.origenAlcance}\n` +
    `Meta raiz: ${raiz}\n` +
    `Meta lock: UNLOCKED\n` +
    `Meta valor bloqueado: ${Number(data.enviadoAcumulado || 0)}`
  );
}

function parseNotaEnvio_(nota) {
  if (!nota) {
    return {
      solicitadoTotal: 0,
      enviadoAcumulado: 0,
      pendiente: 0,
      esAlcance: false,
      origenAlcance: "",
      estadoAlcance: ""
    };
  }

  const solicitadoTotal = extraerValorNotaMulti_(nota, [
    "Total solicitado",
    "Solicitado"
  ]);

  const enviadoAcumulado = extraerValorNotaMulti_(nota, [
    "Enviado acumulado",
    "Enviado"
  ]);

  let pendiente = extraerValorNotaMulti_(nota, ["Pendiente"]);

  const totalDerivado = solicitadoTotal || (enviadoAcumulado + pendiente);

  if (!pendiente && totalDerivado >= enviadoAcumulado) {
    pendiente = totalDerivado - enviadoAcumulado;
  }

  const tipoMeta = extraerTextoNota_(nota, "Meta tipo");
  const estadoMeta = extraerTextoNota_(nota, "Meta estado");
  const origenMeta = extraerTextoNota_(nota, "Meta origen");
  const raizMeta = extraerTextoNota_(nota, "Meta raiz");
  const tipoVisible = extraerTextoNota_(nota, "Tipo");
  const estadoVisible = extraerTextoNota_(nota, "Estado alcance");
  const origenVisible = extraerTextoNota_(nota, "Desde columna");

  const tipo = (tipoMeta || tipoVisible || CONFIG.tipos.normal).toUpperCase();
  const estado = (estadoMeta || estadoVisible || "").toUpperCase();
  const origen = origenMeta || origenVisible || "";
  const raiz = (raizMeta || origen || "").toUpperCase();

  return {
    solicitadoTotal: totalDerivado,
    enviadoAcumulado,
    pendiente,
    esAlcance: tipo === CONFIG.tipos.alcance,
    origenAlcance: origen,
    estadoAlcance: estado,
    raizPedido: raiz
  };
}

function extraerValorNotaMulti_(nota, campos) {
  for (let i = 0; i < campos.length; i++) {
    const valor = extraerValorNotaFlexible_(nota, campos[i]);
    if (valor > 0) return valor;
  }

  return 0;
}

function extraerValorNotaFlexible_(nota, campo) {
  const pattern = new RegExp(campo + "\\s*:\\s*([0-9]+(?:[\\.,][0-9]+)?)", "i");
  const match = nota.match(pattern);
  if (!match) return 0;

  const texto = String(match[1]).replace(",", ".");
  const numero = Number(texto);

  return isNaN(numero) ? 0 : numero;
}

function extraerTextoNota_(nota, campo) {
  const pattern = new RegExp(campo + "\\s*:\\s*([^\\n\\r]+)", "i");
  const match = nota.match(pattern);
  if (!match) return "";
  return String(match[1]).trim();
}

function escapeRegex_(text) {
  return String(text || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function reemplazarOAgregarLineaNota_(texto, etiqueta, valor) {
  const base = String(texto || "").replace(/\r\n/g, "\n");
  const linea = `${etiqueta}: ${valor}`;
  const regex = new RegExp(`(^|\\n)${escapeRegex_(etiqueta)}\\s*:[^\\n\\r]*`, "i");
  if (regex.test(base)) {
    return base.replace(regex, (match, prefix) => `${prefix}${linea}`);
  }
  return base ? `${base}\n${linea}` : linea;
}

function esNotaOperativa_(nota) {
  return /ENVIO REGISTRADO|ALCANCE SOLICITADO|Meta tipo/i.test(String(nota || ""));
}

function resolverRaizPedidoIndice_(notesRow, idx, startCol, parseCache, rootCache) {
  if (rootCache[idx] && rootCache[idx] !== "__PENDIENTE__") return rootCache[idx];

  const colActual = startCol + idx;
  const letraActual = columnToLetter_(colActual);
  const nota = notesRow[idx];
  if (!esNotaOperativa_(nota)) {
    rootCache[idx] = letraActual;
    return letraActual;
  }

  const data = parseCache[idx] || parseNotaEnvio_(nota);
  parseCache[idx] = data;

  if (!data.esAlcance) {
    rootCache[idx] = data.raizPedido || letraActual;
    return rootCache[idx];
  }

  if (data.raizPedido) {
    rootCache[idx] = data.raizPedido;
    return rootCache[idx];
  }

  if (rootCache[idx] === "__PENDIENTE__") {
    return data.origenAlcance || letraActual;
  }

  rootCache[idx] = "__PENDIENTE__";

  const origenCol = letterToColumn_(data.origenAlcance);
  if (!origenCol || origenCol < startCol || origenCol > startCol + notesRow.length - 1 || origenCol === colActual) {
    rootCache[idx] = data.origenAlcance || letraActual;
    return rootCache[idx];
  }

  const origenIdx = origenCol - startCol;
  rootCache[idx] = resolverRaizPedidoIndice_(notesRow, origenIdx, startCol, parseCache, rootCache) || data.origenAlcance || letraActual;
  return rootCache[idx];
}

function obtenerRaizPedidoCelda_(sheet, fila, col) {
  const startCol = CONFIG.colSolicitudInicio;
  const lastCol = sheet.getLastColumn();
  if (col < startCol || lastCol < startCol) return columnToLetter_(col);

  const notesRow = sheet.getRange(fila, startCol, 1, lastCol - startCol + 1).getNotes()[0];
  const idx = col - startCol;
  if (idx < 0 || idx >= notesRow.length) return columnToLetter_(col);

  const parseCache = {};
  const rootCache = {};
  return resolverRaizPedidoIndice_(notesRow, idx, startCol, parseCache, rootCache) || columnToLetter_(col);
}

function obtenerResumenCadenaFila_(sheet, fila, colObjetivo) {
  const startCol = CONFIG.colSolicitudInicio;
  const lastCol = sheet.getLastColumn();
  if (colObjetivo < startCol || lastCol < startCol) return null;

  const notesRow = sheet.getRange(fila, startCol, 1, lastCol - startCol + 1).getNotes()[0];
  const idxObjetivo = colObjetivo - startCol;
  if (idxObjetivo < 0 || idxObjetivo >= notesRow.length) return null;

  const parseCache = {};
  const rootCache = {};
  const raizObjetivo = resolverRaizPedidoIndice_(notesRow, idxObjetivo, startCol, parseCache, rootCache) || columnToLetter_(colObjetivo);

  const columnas = [];
  let solicitadoTotal = 0;
  let enviadoAcumulado = 0;

  for (let idx = 0; idx < notesRow.length; idx++) {
    const nota = notesRow[idx];
    if (!esNotaOperativa_(nota)) continue;

    const raiz = resolverRaizPedidoIndice_(notesRow, idx, startCol, parseCache, rootCache);
    if (raiz !== raizObjetivo) continue;

    const data = parseCache[idx] || parseNotaEnvio_(nota);
    parseCache[idx] = data;
    columnas.push(startCol + idx);
    solicitadoTotal = Math.max(solicitadoTotal, Number(data.solicitadoTotal) || 0);
    enviadoAcumulado = Math.max(enviadoAcumulado, Number(data.enviadoAcumulado) || 0);
  }

  return {
    raizPedido: raizObjetivo,
    columnas,
    solicitadoTotal,
    enviadoAcumulado
  };
}

function actualizarNotaCierreCadena_(nota, solicitadoTotal, raizPedido) {
  let texto = String(nota || "");
  const data = parseNotaEnvio_(texto);
  const etiquetaEstado = data.esAlcance || /Estado alcance\s*:/i.test(texto)
    ? "Estado alcance"
    : "Estado envio";

  texto = reemplazarOAgregarLineaNota_(texto, "PENDIENTE POR ENVIAR", 0);
  texto = reemplazarOAgregarLineaNota_(texto, "Total solicitado", solicitadoTotal);
  texto = reemplazarOAgregarLineaNota_(texto, "Enviado acumulado", solicitadoTotal);
  texto = reemplazarOAgregarLineaNota_(texto, "Pendiente", 0);
  texto = reemplazarOAgregarLineaNota_(texto, etiquetaEstado, CONFIG.estados.completo);
  texto = reemplazarOAgregarLineaNota_(texto, "Meta estado", CONFIG.estados.completo);
  texto = reemplazarOAgregarLineaNota_(texto, "Meta raiz", String(raizPedido || "").toUpperCase());
  texto = reemplazarOAgregarLineaNota_(texto, "Meta lock", "LOCKED");
  texto = reemplazarOAgregarLineaNota_(texto, "Meta valor bloqueado", solicitadoTotal);
  return texto;
}

function sincronizarCierresCompletos_(sheet, cierres, usuario) {
  if (!cierres || !cierres.length) return "";

  const ownerEmail = obtenerCorreoPropietario_();
  let cadenasActualizadas = 0;
  let celdasActualizadas = 0;

  cierres.forEach(item => {
    const resumen = obtenerResumenCadenaFila_(sheet, item.fila, item.columna);
    if (!resumen || !resumen.columnas.length) return;

    const totalFinal = Math.max(
      Number(item.solicitadoTotal) || 0,
      Number(resumen.solicitadoTotal) || 0,
      Number(resumen.enviadoAcumulado) || 0
    );
    if (totalFinal <= 0) return;

    resumen.columnas.forEach(col => {
      const range = sheet.getRange(item.fila, col, 1, 1);
      const notaActual = String(range.getNote() || "");
      if (!esNotaOperativa_(notaActual)) return;

      range.setValue(totalFinal);
      range.setNote(actualizarNotaCierreCadena_(notaActual, totalFinal, resumen.raizPedido));
      range.setBackground(CONFIG.colores.completo);
      asegurarProteccionCelda_(range, ownerEmail);
      celdasActualizadas++;
    });

    registrarLogCliente({
      modulo: "Envio",
      accion: "CIERRE_CADENA",
      mensaje: `Cadena ${resumen.raizPedido} cerrada en fila ${item.fila}`,
      datos: {
        hoja: sheet.getName(),
        fila: item.fila,
        columnas: resumen.columnas.map(columnToLetter_),
        totalFinal,
        usuario
      }
    });

    cadenasActualizadas++;
  });

  if (!cadenasActualizadas) return "";
  return `Cierre final propagado en ${cadenasActualizadas} cadena(s), ${celdasActualizadas} celda(s) normalizadas.`;
}

function validarPayloadEnvio_(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de envio invalido");
  }

  if (!payload.columna || Number(payload.columna) <= 0) {
    throw new Error("Columna de envio invalida");
  }

  if (!Array.isArray(payload.envios) || !payload.envios.length) {
    throw new Error("No hay productos para registrar");
  }

  const normalizados = [];
  const filasVistas = {};

  payload.envios.forEach(item => {
    const fila = Number(item.fila);
    const nombre = String(item.nombre || "").trim();
    const enviado = Number(item.enviado);

    if (!fila || fila <= 0) return;
    if (!nombre) return;
    if (!isFinite(enviado) || enviado < 0 || !Number.isInteger(enviado)) return;
    if (filasVistas[fila]) {
      throw new Error(`Fila duplicada en envio: ${fila}`);
    }

    filasVistas[fila] = true;
    normalizados.push({
      fila,
      nombre,
      enviado
    });
  });

  if (!normalizados.length) {
    throw new Error("No hay cantidades validas para registrar");
  }

  payload.envios = normalizados;
  payload.columna = Number(payload.columna);
  payload.tipoCarga = String(payload.tipoCarga || CONFIG.tipos.normal).toUpperCase();

  return payload;
}

function validarPayloadAlcance_(payload) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Payload de alcance invalido");
  }

  const colBase = Number(payload.columnaBase);
  if (!colBase || colBase <= 0) {
    throw new Error("Columna base invalida");
  }
  if (!Array.isArray(payload.items) || !payload.items.length) {
    throw new Error("No hay productos para solicitar alcance");
  }

  const normalizados = [];
  const filas = {};
  payload.items.forEach(item => {
    const fila = Number(item.fila);
    const solicitadoInicial = Math.max(0, Number(item.solicitadoInicial) || 0);
    const pendienteActual = Math.max(0, Number(item.pendienteActual) || 0);
    const cantidadSolicitar = Number(item.cantidadSolicitar);

    if (!fila || fila <= 0) return;
    if (!isFinite(cantidadSolicitar) || !Number.isInteger(cantidadSolicitar)) return;
    if (cantidadSolicitar <= 0) return;
    if (cantidadSolicitar > pendienteActual) {
      throw new Error(`Alcance excede pendiente en fila ${fila}`);
    }
    if (filas[fila]) {
      throw new Error(`Fila duplicada en alcance: ${fila}`);
    }

    filas[fila] = true;
    normalizados.push({
      fila,
      solicitadoInicial,
      pendienteActual,
      cantidadSolicitar
    });
  });

  if (!normalizados.length) {
    throw new Error("No hay cantidades validas para solicitar alcance");
  }

  payload.columnaBase = colBase;
  payload.items = normalizados;
  return payload;
}

function notificarSinRestante_(sheet, filas) {
  if (!filas || !filas.length) return;

  const colEstado = obtenerColEstado_(sheet);
  const colRestante = obtenerColRestante_(sheet);
  if ((!colEstado || colEstado <= 0) && (!colRestante || colRestante <= 0)) {
    registrarLogCliente({
      modulo: "Notificacion",
      accion: "SIN_RESTANTE_OMITIDO",
      mensaje: "No se encontro columna de estado ni de restante para evaluar SIN RESTANTE.",
      datos: {
        hoja: sheet.getName()
      }
    });
    return;
  }

  SpreadsheetApp.flush();
  Utilities.sleep(1200);
  SpreadsheetApp.flush();

  const ss = SpreadsheetApp.getActive();
  const docProps = PropertiesService.getDocumentProperties();
  const tz = Session.getScriptTimeZone();
  const fecha = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm:ss");

  filas.forEach(fila => {
    if (filaBaseVaciaParaNotificacion_(sheet, fila)) {
      const keyVacio = `SIN_RESTANTE|${ss.getId()}|${sheet.getSheetId()}|${fila}`;
      docProps.deleteProperty(keyVacio);
      return;
    }

    const evaluacion = esFilaSinRestante_(sheet, fila, colEstado, colRestante);
    const estado = evaluacion.estado || "SIN RESTANTE";
    const key = `SIN_RESTANTE|${ss.getId()}|${sheet.getSheetId()}|${fila}`;

    if (!evaluacion.sinRestante) {
      docProps.deleteProperty(key);
      return;
    }

    const yaNotificado = docProps.getProperty(key);
    if (yaNotificado) return;

    const id = sheet.getRange(fila, CONFIG.colId).getDisplayValue();
    const nombre = sheet.getRange(fila, CONFIG.colNombre).getDisplayValue();
    const destinatarios = obtenerDestinatariosSinRestante_(sheet, fila);
    if (!destinatarios.length) {
      registrarLogCliente({
        modulo: "Notificacion",
        accion: "SIN_RESTANTE_SIN_DESTINATARIOS",
        mensaje: `Fila ${fila} sin destinatarios para correo SIN RESTANTE.`,
        datos: {
          hoja: sheet.getName(),
          fila
        }
      });
      return;
    }

    const asunto = `[SIN RESTANTE] ${nombre}`;
    const cuerpo =
      `Se notifica que el producto llego a estado SIN RESTANTE.\n\n` +
      `Fecha: ${fecha}\n` +
      `Hoja: ${sheet.getName()}\n` +
      `Fila: ${fila}\n` +
      `ID: ${id}\n` +
      `Producto: ${nombre}\n` +
      `Estado: ${estado}\n\n` +
      `Notificacion automatica del sistema de Logistica.`;

    try {
      MailApp.sendEmail({
        to: destinatarios.join(","),
        subject: asunto,
        body: cuerpo
      });
      docProps.setProperty(key, fecha);

      registrarLogCliente({
        modulo: "Notificacion",
        accion: "SIN_RESTANTE_MAIL",
        mensaje: `Mail enviado fila ${fila} (${nombre})`,
        datos: {
          hoja: sheet.getName(),
          fila,
          destinatarios,
          estado
        }
      });
    } catch (err) {
      registrarLogCliente({
        modulo: "Notificacion",
        accion: "SIN_RESTANTE_ERROR",
        mensaje: `Error enviando mail fila ${fila} (${nombre})`,
        datos: {
          hoja: sheet.getName(),
          fila,
          destinatarios,
          estado,
          error: String(err && err.message ? err.message : err)
        }
      });
      throw err;
    }
  });
}

function obtenerDestinatariosSinRestante_(sheet, fila) {
  const set = {};
  const out = [];

  function addEmail_(mail) {
    String(mail || "")
      .split(/[;,]/)
      .forEach(part => {
        const m = String(part || "").trim().toLowerCase();
        if (!m) return;
        if (!/@/.test(m)) return;
        if (set[m]) return;
        set[m] = true;
        out.push(m);
      });
  }

  (CONFIG.correosLogistica || []).forEach(addEmail_);
  (CONFIG.correosOperaciones || []).forEach(addEmail_);
  (CONFIG.correosComercial || []).forEach(addEmail_);

  if (CONFIG.colCorreoAsesorFijo && CONFIG.colCorreoAsesorFijo > 0) {
    const asesor = sheet.getRange(fila, CONFIG.colCorreoAsesorFijo).getDisplayValue();
    addEmail_(asesor);
  }

  return out;
}
