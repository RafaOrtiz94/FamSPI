import api from "./index";

export const listProductInventory = async () => {
  const { data } = await api.get("/product-inventory");
  return data.data || [];
};

// Vigencia de la carga actual: { has_import, stale, age_days, uploaded_at, uploaded_by_name }
export const getProductInventoryStatus = async () => {
  const { data } = await api.get("/product-inventory/status");
  return data.data;
};

export const listProductInventoryImports = async () => {
  const { data } = await api.get("/product-inventory/imports");
  return data.data || [];
};

export const previewProductInventoryImport = async ({ fileBase64 }) => {
  const { data } = await api.post("/product-inventory/imports/preview", { file_base64: fileBase64 });
  return data.data;
};

export const confirmProductInventoryImport = async ({ fileBase64, fileName, acknowledgeWarnings = false }) => {
  const { data } = await api.post("/product-inventory/imports", { file_base64: fileBase64, file_name: fileName, acknowledge_warnings: acknowledgeWarnings });
  return data.data;
};

export const getProductInventoryAlerts = async ({ days } = {}) => {
  const { data } = await api.get("/product-inventory/alerts", { params: { days } });
  return data.data;
};

// Solo se envian los campos a cambiar: { min_stock } y/o { ignore_alerts }.
export const setProductSettings = async (code, changes) => {
  const { data } = await api.patch(`/product-inventory/settings/${encodeURIComponent(code)}`, changes);
  return data.data;
};

// catalogId null vuelve al enlace automatico por codigo de proveedor.
export const setProductCatalogLink = async (code, catalogId) => {
  const { data } = await api.patch(`/product-inventory/links/${encodeURIComponent(code)}`, { catalog_consumable_id: catalogId });
  return data.data;
};

export const pairProductUnitCode = async (code, payload) => {
  const { data } = await api.post(`/product-inventory/presentations/${encodeURIComponent(code)}/pair-unit`, payload);
  return data.data;
};

export const setProductPresentationEquivalence = async (code, payload) => {
  const { data } = await api.patch(`/product-inventory/presentations/${encodeURIComponent(code)}`, payload);
  return data.data;
};

export const listProductInventoryGroups = async () => {
  const { data } = await api.get("/product-inventory/groups");
  return data.data || [];
};

export const setProductGroupExcluded = async (group, excluded) => {
  const { data } = await api.patch(`/product-inventory/groups/${encodeURIComponent(group)}`, { excluded });
  return data.data;
};

export const listKitOpenings = async () => {
  const { data } = await api.get("/product-inventory/kit-openings");
  return data.data || [];
};

export const getStockByCatalog = async (catalogIds = []) => {
  if (!catalogIds.length) return {};
  const { data } = await api.get("/product-inventory/by-catalog", { params: { ids: catalogIds.join(",") } });
  return data.data || {};
};

export const getProductInventoryPlanning = async () => {
  const { data } = await api.get("/product-inventory/planning");
  return data.data;
};

// Reporte Excel de la pestana: report = stock | planning | alerts (days solo para alertas).
export const downloadProductInventoryReport = async ({ report, days } = {}) => {
  const response = await api.get("/product-inventory/export", { params: { report, days }, responseType: "blob" });
  const disposition = response.headers?.["content-disposition"] || "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || `inventario_${report}.xlsx`;
  const url = URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};
