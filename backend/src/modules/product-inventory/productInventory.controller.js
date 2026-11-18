const service = require("./productInventory.service");

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (error) {
    next(error);
  }
};

exports.previewImport = handle(async (req, res) => {
  res.json({ ok: true, data: await service.previewImport({ fileBase64: req.body?.file_base64 }) });
});

exports.confirmImport = handle(async (req, res) => {
  const data = await service.confirmImport({
    fileBase64: req.body?.file_base64,
    fileName: req.body?.file_name,
    acknowledgeWarnings: req.body?.acknowledge_warnings === true,
    user: req.user,
  });
  res.status(201).json({ ok: true, data });
});

exports.listCurrent = handle(async (req, res) => {
  res.json({ ok: true, data: await service.listCurrent({ search: req.query?.search, group: req.query?.group }) });
});

exports.getStatus = handle(async (req, res) => {
  res.json({ ok: true, data: await service.getStatus() });
});

exports.listImports = handle(async (req, res) => {
  res.json({ ok: true, data: await service.listImports() });
});

exports.getAlerts = handle(async (req, res) => {
  res.json({ ok: true, data: await service.getAlerts({ days: req.query?.days }) });
});

exports.setProductSettings = handle(async (req, res) => {
  const body = req.body || {};
  res.json({
    ok: true,
    data: await service.setProductSettings({
      code: req.params.code,
      minStock: "min_stock" in body ? body.min_stock : undefined,
      ignoreAlerts: "ignore_alerts" in body ? body.ignore_alerts === true : undefined,
      user: req.user,
    }),
  });
});

exports.getStockByCatalog = handle(async (req, res) => {
  res.json({ ok: true, data: await service.getStockByCatalog(req.query?.ids) });
});

exports.setCatalogLink = handle(async (req, res) => {
  res.json({ ok: true, data: await service.setCatalogLink({ code: req.params.code, catalogId: req.body?.catalog_consumable_id, user: req.user }) });
});

exports.listGroups = handle(async (req, res) => {
  res.json({ ok: true, data: await service.listGroups() });
});

exports.setGroupExcluded = handle(async (req, res) => {
  res.json({ ok: true, data: await service.setGroupExcluded({ group: req.params.group, excluded: req.body?.excluded === true, user: req.user }) });
});

// Cobertura, lotes en riesgo y conciliacion SPI vs ERP (productInventoryPlanning.service).
exports.getPlanning = handle(async (req, res) => {
  res.json({ ok: true, data: await require("./productInventoryPlanning.service").getPlanning() });
});

// Reportes Excel: ?report=stock|planning|alerts (+ search/group para stock, days para alertas).
exports.exportReport = handle(async (req, res) => {
  const { buffer, filename } = await require("./productInventoryExport.service").exportReport({
    report: req.query?.report, search: req.query?.search, group: req.query?.group, days: req.query?.days,
  });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
});
