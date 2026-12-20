const service = require("./consumableFiles.service");

exports.getByPurchase = async (req, res, next) => {
  try {
    const { purchase_type, purchase_request_id } = req.query || {};
    const { file } = await service.getFileHeaderByPurchase({
      purchaseType: purchase_type,
      purchaseRequestId: purchase_request_id,
    });
    if (!file) return res.json({ ok: true, data: null });
    const detail = await service.getFileDetail(file.id);
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.getOverview = async (req, res, next) => {
  try {
    const data = await service.listFilesOverview({ user: req.user });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
};

exports.createFromPurchase = async (req, res, next) => {
  try {
    const detail = await service.createFileFromPurchase({
      purchaseType: req.body?.purchase_type,
      purchaseRequestId: req.body?.purchase_request_id,
      processName: req.body?.process_name,
      user: req.user,
    });
    res.status(201).json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.createStandalone = async (req, res, next) => {
  try {
    const detail = await service.createStandaloneFile({
      processName: req.body?.process_name,
      processCode: req.body?.process_code,
      clientId: req.body?.client_id,
      contractingEntity: req.body?.contracting_entity,
      sameEntityAsClient: req.body?.same_entity_as_client,
      contractObject: req.body?.contract_object,
      equipmentIds: req.body?.equipment_ids,
      user: req.user,
    });
    res.status(201).json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.getOne = async (req, res, next) => {
  try {
    const detail = await service.getFileDetail(req.params.id);
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.updateHeader = async (req, res, next) => {
  try {
    const detail = await service.updateFileHeader({
      fileId: req.params.id,
      processName: req.body?.process_name,
      processCode: req.body?.process_code,
      clientId: req.body?.client_id,
      contractingEntity: req.body?.contracting_entity,
      sameEntityAsClient: req.body?.same_entity_as_client,
      contractObject: req.body?.contract_object,
      advisorUserId: req.body?.advisor_user_id,
      equipmentIds: req.body?.equipment_ids,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.uploadStandaloneDocument = async (req, res, next) => {
  try {
    const detail = await service.uploadStandaloneDocument({
      fileId: req.params.id,
      docType: req.body?.doc_type,
      fileBase64: req.body?.file_base64,
      fileName: req.body?.file_name,
      mimeType: req.body?.mime_type,
      user: req.user,
    });
    res.status(201).json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.previewStandaloneBusinessCase = async (req, res, next) => {
  try {
    const data = await service.previewStandaloneBusinessCaseFile({
      fileBase64: req.body?.file_base64,
      fileName: req.body?.file_name,
      user: req.user,
    });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
};

exports.importStandaloneBusinessCase = async (req, res, next) => {
  try {
    const detail = await service.importStandaloneBusinessCaseFile({
      fileId: req.params.id,
      sectionId: Number(req.body?.section_id),
      fileBase64: req.body?.file_base64,
      fileName: req.body?.file_name,
      mimeType: req.body?.mime_type,
      user: req.user,
    });
    res.status(201).json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.requestClientAssignment = async (req, res, next) => {
  try {
    const data = await service.requestClientAssignment({
      clientId: req.body?.client_id,
      clientLabel: req.body?.client_label,
      user: req.user,
    });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
};

exports.previewStandaloneCatalog = async (req, res, next) => {
  try {
    const data = await service.previewStandaloneCatalog({
      equipmentIds: req.body?.equipment_ids || [],
    });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
};

exports.createSection = async (req, res, next) => {
  try {
    const section = await service.createSection({
      fileId: req.params.id,
      areaCode: req.body?.area_code,
      label: req.body?.label,
      sortOrder: req.body?.sort_order,
      user: req.user,
    });
    res.status(201).json({ ok: true, data: section });
  } catch (error) {
    next(error);
  }
};

exports.importBusinessCase = async (req, res, next) => {
  try {
    const detail = await service.importBusinessCaseLines({
      sectionId: req.params.sectionId,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.addLine = async (req, res, next) => {
  try {
    const line = await service.addLine({
      sectionId: req.params.sectionId,
      payload: req.body || {},
      user: req.user,
    });
    res.status(201).json({ ok: true, data: line });
  } catch (error) {
    next(error);
  }
};

exports.updateLine = async (req, res, next) => {
  try {
    const line = await service.updateLine({
      lineId: req.params.lineId,
      payload: req.body || {},
      user: req.user,
    });
    res.json({ ok: true, data: line });
  } catch (error) {
    next(error);
  }
};

exports.deleteLine = async (req, res, next) => {
  try {
    const result = await service.deleteLine({
      lineId: req.params.lineId,
      user: req.user,
    });
    res.json({ ok: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.importEquipment = async (req, res, next) => {
  try {
    const detail = await service.importEquipmentLines({
      sectionId: req.params.sectionId,
      equipmentId: req.body?.equipment_id,
      boxQty: req.body?.box_qty,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.registerFile = async (req, res, next) => {
  try {
    const detail = await service.registerFile({
      fileId: req.params.id,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.cancelFile = async (req, res, next) => {
  try {
    const detail = await service.cancelFile({
      fileId: req.params.id,
      user: req.user,
      reason: req.body?.reason,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.searchCatalog = async (req, res, next) => {
  try {
    const rows = await service.searchCatalog({
      q: req.query?.q,
      type: req.query?.type,
      limit: req.query?.limit,
    });
    res.json({ ok: true, data: rows });
  } catch (error) {
    next(error);
  }
};

exports.createOrder = async (req, res, next) => {
  try {
    const detail = await service.createOrder({
      fileId: req.params.id,
      period: req.body?.period,
      notes: req.body?.notes,
      extraReason: req.body?.extra_reason,
      lines: req.body?.lines || [],
      user: req.user,
    });
    res.status(201).json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.reviewExtra = async (req, res, next) => {
  try {
    const detail = await service.reviewExtra({
      orderId: req.params.orderId,
      decision: req.body?.decision,
      lines: req.body?.lines || [],
      notes: req.body?.notes,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.dispatchOrder = async (req, res, next) => {
  try {
    const detail = await service.dispatchOrder({
      orderId: req.params.orderId,
      lines: req.body?.lines || [],
      notes: req.body?.notes,
      egresoNumber: req.body?.egreso_number,
      egresoDate: req.body?.egreso_date,
      invoiceNumber: req.body?.invoice_number,
      invoiceDate: req.body?.invoice_date,
      egresoPdfBase64: req.body?.egreso_pdf_base64,
      egresoPdfName: req.body?.egreso_pdf_name,
      egresoPdfMimeType: req.body?.egreso_pdf_mime_type,
      manualReason: req.body?.manual_reason,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.cancelOrder = async (req, res, next) => {
  try {
    const detail = await service.cancelOrder({
      orderId: req.params.orderId,
      user: req.user,
      reason: req.body?.reason,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.requestOrderCancellation = async (req, res, next) => {
  try {
    const detail = await service.requestOrderCancellation({
      orderId: req.params.orderId,
      user: req.user,
      reason: req.body?.reason,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.reviewOrderCancellation = async (req, res, next) => {
  try {
    const detail = await service.reviewOrderCancellation({
      orderId: req.params.orderId,
      user: req.user,
      decision: req.body?.decision,
      notes: req.body?.notes,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.exportXlsx = async (req, res, next) => {
  try {
    const { buffer, filename } = await service.exportFileXlsx(req.params.id, req.user);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    next(error);
  }
};

exports.getEconomics = async (req, res, next) => {
  try {
    res.json({ ok: true, data: await service.listEconomics() });
  } catch (error) {
    next(error);
  }
};

exports.setLinePrice = async (req, res, next) => {
  try {
    const detail = await service.setLinePrice({
      lineId: req.params.lineId,
      unitPrice: req.body?.unit_price,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.linkLineToCatalog = async (req, res, next) => {
  try {
    const detail = await service.linkLineToCatalog({
      lineId: req.params.lineId,
      catalogId: req.body?.catalog_consumable_id,
      user: req.user,
    });
    res.json({ ok: true, data: detail });
  } catch (error) {
    next(error);
  }
};

exports.applyBusinessCasePrices = async (req, res, next) => {
  try {
    res.json({ ok: true, data: await service.applyBusinessCasePricesToFile({ fileId: req.params.id, user: req.user }) });
  } catch (error) {
    next(error);
  }
};

exports.importPriceList = async (req, res, next) => {
  try {
    res.json({ ok: true, data: await service.importPriceListToFile({ fileId: req.params.id, user: req.user, fileBase64: req.body?.fileBase64 }) });
  } catch (error) {
    next(error);
  }
};

// Canjes de saldo entre lineas (consumableSwaps.service).
const swaps = require("./consumableSwaps.service");
const wrap = (fn) => async (req, res, next) => {
  try {
    res.json({ ok: true, data: await fn(req) });
  } catch (error) {
    next(error);
  }
};
exports.listSwaps = wrap((req) => swaps.listSwaps(req.params.id));
exports.suggestSwap = wrap((req) => swaps.suggestSwap({
  fileId: req.params.id,
  targetLineId: req.query?.target_line_id,
  targetUnits: req.query?.target_units,
}));
exports.createSwap = wrap((req) => swaps.createSwap({
  fileId: req.params.id,
  targetLineId: req.body?.target_line_id,
  targetUnits: req.body?.target_units,
  sources: req.body?.sources,
  reason: req.body?.reason,
  user: req.user,
}));
exports.reviewSwap = wrap((req) => swaps.reviewSwap({
  swapId: req.params.swapId,
  decision: req.body?.decision,
  notes: req.body?.notes,
  user: req.user,
}));

// Trazabilidad: lote, historial y plazo del contrato (consumableTrace.service).
const trace = require("./consumableTrace.service");
// Mejoras de flujo (migracion 363): facturacion por egreso, diferencias, semaforo de stock, cobertura de canje.
const flow = require("./consumableFlow.service");
exports.invoiceDispatch = wrap(async (req) => {
  const { file_id: fileId } = await flow.invoiceDispatch({
    batchId: req.params.batchId, invoiceNumber: req.body?.invoice_number, invoiceDate: req.body?.invoice_date, notes: req.body?.notes, user: req.user,
  });
  return service.getFileDetail(fileId);
});
exports.resolveReceipt = wrap(async (req) => {
  const { file_id: fileId } = await flow.resolveReceipt({
    batchId: req.params.batchId, resolution: req.body?.resolution, notes: req.body?.notes, lines: req.body?.lines, user: req.user,
  });
  return service.getFileDetail(fileId);
});
exports.getEgresoInventoryCheck = wrap((req) => service.getEgresoInventoryCheck(req.params.orderId));
exports.shipDispatch = wrap((req) => service.shipDispatch({ batchId: req.params.batchId, shipDate: req.body?.ship_date, notes: req.body?.notes, user: req.user }));
exports.returnDispatch = wrap((req) => service.returnDispatch({ batchId: req.params.batchId, reason: req.body?.reason, user: req.user }));
exports.getStockStatus = wrap(async (req) => flow.getStockStatus((await service.getFileDetail(req.params.id)).control));
exports.previewSwap = wrap((req) => flow.previewSwap({
  fileId: req.params.id, targetLineId: req.body?.target_line_id, targetUnits: req.body?.target_units, sources: req.body?.sources,
}));
exports.searchByLot = wrap((req) => trace.searchDispatchesByLot({ lot: req.query?.lot }));
exports.getTimeline = wrap((req) => trace.getFileTimeline(req.params.id, { showMoney: flow.canSeeMoney(req.user) }));
exports.setContractTerm = wrap((req) => trace.setContractTerm({
  fileId: req.params.id,
  contractStart: req.body?.contract_start,
  contractEnd: req.body?.contract_end,
  user: req.user,
}));

// Recepcion por el cliente (consumableReceipts.service).
exports.ensureReceipt = wrap((req) => require("./consumableReceipts.service").ensureReceipt({ batchId: req.params.batchId, user: req.user }));
exports.getKpis = wrap((req) => require("./consumableKpis.service").getKpis({ user: req.user }));
const versions = () => require("./consumableVersions.service");
exports.listVersions = wrap((req) => versions().listVersions(req.params.catalogId));
exports.createVersion = wrap((req) => versions().createVersion({
  catalogId: req.params.catalogId, supplierCode: req.body?.supplier_code, unitsPerKit: req.body?.units_per_kit,
  version: req.body?.version, validFrom: req.body?.valid_from, user: req.user,
}));
exports.retireVersion = wrap((req) => versions().retireVersion({ catalogId: req.params.catalogId, versionId: req.params.versionId, user: req.user }));
exports.listFamilies = wrap((req) => versions().listFamilies(req.query?.ids));

exports.listErpDispatches = async (req, res, next) => {
  try {
    const { listErpDispatches } = require("./erpDispatches.service");
    const orderId = req.query.order_id ? Number(req.query.order_id) : null;
    const data = await listErpDispatches({ status: req.query.status ? String(req.query.status) : null, orderId: Number.isInteger(orderId) ? orderId : null, user: req.user });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
};

const erpDispatchAction = (fn) => async (req, res, next) => {
  try {
    const erp = require("./erpDispatches.service");
    const docId = Number(req.params.docId);
    if (!Number.isInteger(docId)) return res.status(400).json({ ok: false, message: "Egreso invalido" });
    res.json({ ok: true, data: await fn(erp, docId, req) });
  } catch (error) {
    next(error);
  }
};
exports.linkErpDispatch = erpDispatchAction((erp, docId, req) => erp.linkDoc({ docId, orderId: Number(req.body?.order_id), orderIds: Array.isArray(req.body?.order_ids) ? req.body.order_ids : null, user: req.user }));
exports.unlinkErpDispatch = erpDispatchAction((erp, docId, req) => erp.unlinkDoc({ docId, reason: req.body?.reason, user: req.user }));
exports.ignoreErpDispatch = erpDispatchAction((erp, docId, req) => erp.ignoreDoc({ docId, reason: req.body?.reason, user: req.user }));
exports.resolveErpAnnulment = erpDispatchAction((erp, docId, req) => erp.resolveAnnulAlert({ docId, resolution: req.body?.resolution, user: req.user }));
exports.getErpReconciliation = async (req, res, next) => {
  try {
    const { getReconciliation } = require("./erpDispatches.service");
    res.json({ ok: true, data: await getReconciliation({ month: req.query.month ? String(req.query.month) : null, user: req.user }) });
  } catch (error) {
    next(error);
  }
};

// Informe de tiempos a medida: hito de inicio/fin, rango de fechas y agrupacion (jefe_operaciones y gerencia).
exports.getLeadTimes = async (req, res, next) => {
  try {
    const { getConsumableLeadTimes } = require("../dashboard/gerenciaControl.service");
    const q = req.query || {};
    res.json({ ok: true, data: await getConsumableLeadTimes({
      from: q.from, to: q.to, dateFrom: q.date_from, dateTo: q.date_to, groupBy: q.group_by, fileId: q.file_id || null, user: req.user,
    }) });
  } catch (error) {
    next(error);
  }
};

// Productos sin stock para pedidos abiertos y fecha estimada de llegada (jefe_operaciones).
exports.listShortages = async (req, res, next) => {
  try {
    res.json({ ok: true, data: await require("./consumableStock.service").listShortages() });
  } catch (error) {
    next(error);
  }
};

exports.setSupplyEta = async (req, res, next) => {
  try {
    const data = await require("./consumableStock.service").setSupplyEta({
      rootId: req.params.rootId, eta: req.body?.eta, note: req.body?.note, user: req.user,
    });
    res.json({ ok: true, data });
  } catch (error) {
    next(error);
  }
};
