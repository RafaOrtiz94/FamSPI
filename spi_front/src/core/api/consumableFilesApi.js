import api from "./index";

export const getConsumableFileByPurchase = async ({ purchaseType, purchaseRequestId }) => {
  const { data } = await api.get("/consumable-files/by-purchase", {
    params: {
      purchase_type: purchaseType,
      purchase_request_id: purchaseRequestId,
    },
  });
  return data.data ?? null;
};

export const listConsumableFilesOverview = async () => {
  const { data } = await api.get("/consumable-files/overview");
  return data.data || { items: [], summary: {} };
};

export const createConsumableFileFromPurchase = async ({ purchaseType, purchaseRequestId, processName }) => {
  const { data } = await api.post("/consumable-files/from-purchase", {
    purchase_type: purchaseType,
    purchase_request_id: purchaseRequestId,
    process_name: processName,
  });
  return data.data;
};

export const createStandaloneConsumableFile = async ({
  processName,
  processCode,
  clientId = null,
  contractingEntity = null,
  sameEntityAsClient = false,
  contractObject = null,
  equipmentIds = [],
}) => {
  const { data } = await api.post("/consumable-files/standalone", {
    process_name: processName,
    process_code: processCode,
    client_id: clientId,
    contracting_entity: contractingEntity,
    same_entity_as_client: sameEntityAsClient,
    contract_object: contractObject,
    equipment_ids: equipmentIds,
  });
  return data.data;
};

export const uploadStandaloneConsumableDocument = async (fileId, { docType, fileBase64, fileName, mimeType }) => {
  const { data } = await api.post(`/consumable-files/${fileId}/standalone-documents`, {
    doc_type: docType,
    file_base64: fileBase64,
    file_name: fileName,
    mime_type: mimeType,
  });
  return data.data;
};

export const importStandaloneBusinessCaseFile = async (fileId, { sectionId = null, fileBase64, fileName, mimeType }) => {
  const { data } = await api.post(`/consumable-files/${fileId}/standalone-business-case`, {
    section_id: sectionId,
    file_base64: fileBase64,
    file_name: fileName,
    mime_type: mimeType,
  });
  return data.data;
};

export const previewStandaloneBusinessCaseFile = async ({ fileBase64, fileName }) => {
  const { data } = await api.post("/consumable-files/standalone/parse-preview", {
    file_base64: fileBase64,
    file_name: fileName,
  });
  return data.data;
};

export const requestClientAssignment = async ({ clientId, clientLabel }) => {
  const { data } = await api.post("/consumable-files/standalone/request-client-assignment", {
    client_id: clientId,
    client_label: clientLabel,
  });
  return data.data;
};

export const getConsumableFile = async (id) => {
  const { data } = await api.get(`/consumable-files/${id}`);
  return data.data;
};

export const updateConsumableFile = async (id, payload) => {
  const { data } = await api.patch(`/consumable-files/${id}`, payload);
  return data.data;
};

export const createConsumableFileSection = async (id, payload) => {
  const { data } = await api.post(`/consumable-files/${id}/sections`, payload);
  return data.data;
};

export const importConsumableFileBusinessCase = async (sectionId) => {
  const { data } = await api.post(`/consumable-files/sections/${sectionId}/import-business-case`);
  return data.data;
};

export const addConsumableFileLine = async (sectionId, payload) => {
  const { data } = await api.post(`/consumable-files/sections/${sectionId}/lines`, payload);
  return data.data;
};

export const updateConsumableFileLine = async (lineId, payload) => {
  const { data } = await api.patch(`/consumable-files/lines/${lineId}`, payload);
  return data.data;
};

export const deleteConsumableFileLine = async (lineId) => {
  const { data } = await api.delete(`/consumable-files/lines/${lineId}`);
  return data.data;
};

export const importConsumableFileEquipment = async (sectionId, payload) => {
  const { data } = await api.post(`/consumable-files/sections/${sectionId}/import-equipment`, payload);
  return data.data;
};

export const registerConsumableFile = async (id) => {
  const { data } = await api.post(`/consumable-files/${id}/register`);
  return data.data;
};

export const cancelConsumableFile = async (id, payload = {}) => {
  const { data } = await api.post(`/consumable-files/${id}/cancel`, payload);
  return data.data;
};

export const linkConsumableLineToCatalog = async (lineId, catalogId) => {
  const { data } = await api.patch(`/consumable-files/lines/${lineId}/catalog-link`, { catalog_consumable_id: catalogId });
  return data.data;
};

export const searchConsumableCatalog = async ({ q = "", type = null, limit = 20 } = {}) => {
  const { data } = await api.get("/consumable-files/catalog/search", {
    params: { q, type, limit },
  });
  return data.data || [];
};

export const previewStandaloneConsumableCatalog = async ({ equipmentIds = [] } = {}) => {
  const { data } = await api.post("/consumable-files/catalog/standalone-preview", {
    equipment_ids: equipmentIds,
  });
  return data.data || { equipment: [], sections: [], summary: {} };
};

export const createConsumableOrder = async (id, payload) => {
  const { data } = await api.post(`/consumable-files/${id}/orders`, payload);
  return data.data;
};

export const reviewConsumableOrderExtra = async (orderId, payload) => {
  const { data } = await api.post(`/consumable-files/orders/${orderId}/review-extra`, payload);
  return data.data;
};

// Inventario del ERP para el egreso: { ready, uploaded_at, required_after }.
export const getConsumableEgresoCheck = async (orderId) => {
  const { data } = await api.get(`/consumable-files/orders/${orderId}/egreso-check`);
  return data?.data || null;
};

// Despacho fisico de un egreso (jefe_logistica) o devolucion a backoffice con motivo.
export const shipConsumableDispatch = async (batchId, { shipDate, notes }) => {
  const { data } = await api.post(`/consumable-files/dispatches/${batchId}/ship`, { ship_date: shipDate, notes });
  return data?.data || null;
};
export const returnConsumableDispatch = async (batchId, { reason }) => {
  const { data } = await api.post(`/consumable-files/dispatches/${batchId}/return`, { reason });
  return data?.data || null;
};

// Egreso + factura (backoffice_comercial): { egreso_number, invoice_number, invoice_date, notes, lines }.
export const dispatchConsumableOrder = async (orderId, payload) => {
  const { data } = await api.post(`/consumable-files/orders/${orderId}/dispatch`, payload);
  return data.data;
};

export const cancelConsumableOrder = async (orderId, payload = {}) => {
  const { data } = await api.post(`/consumable-files/orders/${orderId}/cancel`, payload);
  return data.data;
};

export const requestConsumableOrderCancellation = async (orderId, payload) => {
  const { data } = await api.post(`/consumable-files/orders/${orderId}/cancel-request`, payload);
  return data.data;
};

export const reviewConsumableOrderCancellation = async (orderId, payload) => {
  const { data } = await api.post(`/consumable-files/orders/${orderId}/review-cancellation`, payload);
  return data.data;
};

export const downloadConsumableFileExport = async (fileId, fallbackName = "") => {
  const response = await api.get(`/consumable-files/${fileId}/export`, { responseType: "blob" });
  const disposition = response.headers?.["content-disposition"] || "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || `control-consumibles-${String(fallbackName || fileId).replace(/[^\w-]+/g, "_").slice(0, 60)}.xlsx`;
  const url = URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

export const listConsumableEconomics = async () => {
  const { data } = await api.get("/consumable-files/economics");
  return data.data;
};

export const setConsumableLinePrice = async (lineId, unitPrice) => {
  const { data } = await api.patch(`/consumable-files/lines/${lineId}/price`, { unit_price: unitPrice });
  return data.data;
};

export const applyConsumableBusinessCasePrices = async (fileId) => {
  const { data } = await api.post(`/consumable-files/${fileId}/prices/from-business-case`);
  return data.data;
};

export const importConsumablePriceList = async (fileId, fileBase64) => {
  const { data } = await api.post(`/consumable-files/${fileId}/prices/from-file`, { fileBase64 });
  return data.data;
};

// Canjes de saldo entre lineas del expediente.
export const listConsumableSwaps = async (fileId) => {
  const { data } = await api.get(`/consumable-files/${fileId}/swaps`);
  return data.data || [];
};

export const suggestConsumableSwap = async (fileId, { targetLineId, targetUnits }) => {
  const { data } = await api.get(`/consumable-files/${fileId}/swaps/suggest`, {
    params: { target_line_id: targetLineId, target_units: targetUnits },
  });
  return data.data;
};

export const createConsumableSwap = async (fileId, { targetLineId, targetUnits, sources, reason }) => {
  const { data } = await api.post(`/consumable-files/${fileId}/swaps`, {
    target_line_id: targetLineId, target_units: targetUnits, sources, reason,
  });
  return data.data;
};

export const reviewConsumableSwap = async (swapId, { decision, notes }) => {
  const { data } = await api.post(`/consumable-files/swaps/${swapId}/review`, { decision, notes });
  return data.data;
};

export const searchConsumableDispatchesByLot = async (lot) => {
  const { data } = await api.get("/consumable-files/dispatches/by-lot", { params: { lot } });
  return data.data || [];
};

export const getConsumableFileTimeline = async (fileId) => {
  const { data } = await api.get(`/consumable-files/${fileId}/timeline`);
  return data.data || [];
};

export const setConsumableContractTerm = async (fileId, { contractStart, contractEnd }) => {
  const { data } = await api.put(`/consumable-files/${fileId}/contract-term`, {
    contract_start: contractStart || null, contract_end: contractEnd || null,
  });
  return data.data;
};

export const ensureConsumableDispatchReceipt = async (batchId) => {
  const { data } = await api.post(`/consumable-files/dispatches/${batchId}/receipt`);
  return data.data;
};

export const getConsumableKpis = async () => {
  const { data } = await api.get("/consumable-files/kpis");
  return data.data || {};
};

// Versiones de producto (mismo producto, otro codigo / DET-KIT).
export const getCatalogFamilies = async (catalogIds = []) => {
  if (!catalogIds.length) return {};
  const { data } = await api.get("/consumable-files/catalog/families", { params: { ids: catalogIds.join(",") } });
  return data.data || {};
};

export const listCatalogVersions = async (catalogId) => {
  const { data } = await api.get(`/consumable-files/catalog/${catalogId}/versions`);
  return data.data || [];
};

export const createCatalogVersion = async (catalogId, payload) => {
  const { data } = await api.post(`/consumable-files/catalog/${catalogId}/versions`, payload);
  return data.data || [];
};

export const retireCatalogVersion = async (catalogId, versionId) => {
  const { data } = await api.patch(`/consumable-files/catalog/${catalogId}/versions/${versionId}/retire`);
  return data.data || [];
};

// Mejoras de flujo (migracion 363).
// Factura de un egreso despachado (backoffice_comercial).
export const invoiceConsumableDispatch = async (batchId, { invoiceNumber, invoiceDate, notes }) => {
  const { data } = await api.post(`/consumable-files/dispatches/${batchId}/invoice`, { invoice_number: invoiceNumber, invoice_date: invoiceDate, notes });
  return data?.data || null;
};

// Resolucion de una diferencia reportada por el cliente (jefe_logistica): replenish | closed.
export const resolveConsumableReceipt = async (batchId, { resolution, notes, lines = [] }) => {
  const { data } = await api.post(`/consumable-files/dispatches/${batchId}/receipt/resolve`, { resolution, notes, lines });
  return data?.data || null;
};

// Semaforo de stock por linea (ok | low | none | unknown), sin cantidades.
export const getConsumableStockStatus = async (fileId) => {
  const { data } = await api.get(`/consumable-files/${fileId}/stock-status`);
  return data?.data || [];
};

// Cobertura del canje en % (sin montos).
export const previewConsumableSwap = async (fileId, { targetLineId, targetUnits, sources }) => {
  const { data } = await api.post(`/consumable-files/${fileId}/swaps/preview`, { target_line_id: targetLineId, target_units: targetUnits, sources });
  return data?.data || { coverage_pct: 0 };
};

// Egresos de Oracle Silver y su cotejo con los pedidos (ADR-005, fase 1: solo consulta).
export const listErpDispatches = async (status = null, orderId = null) => {
  const params = {};
  if (status) params.status = status;
  if (orderId) params.order_id = orderId;
  const { data } = await api.get("/consumable-files/erp-dispatches", { params });
  return data.data || { items: [] };
};
// Fase 2: vincular un egreso de Silver a un pedido (registra el egreso con los datos de Silver), desvincular o ignorar.
// orderId: un pedido; arreglo de ids: reparte el egreso entre esos pedidos del mismo expediente.
export const linkErpDispatch = async (docId, orderId) => {
  const body = Array.isArray(orderId) ? { order_ids: orderId } : { order_id: orderId };
  const { data } = await api.post(`/consumable-files/erp-dispatches/${docId}/link`, body);
  return data.data;
};
export const unlinkErpDispatch = async (docId, reason) => {
  const { data } = await api.post(`/consumable-files/erp-dispatches/${docId}/unlink`, { reason });
  return data.data;
};
export const ignoreErpDispatch = async (docId, reason) => {
  const { data } = await api.post(`/consumable-files/erp-dispatches/${docId}/ignore`, { reason });
  return data.data;
};
// Fase 3: alerta de egreso anulado en Silver despues del despacho, y conciliacion mensual Silver vs SPI.
export const resolveErpAnnulment = async (docId, resolution) => {
  const { data } = await api.post(`/consumable-files/erp-dispatches/${docId}/resolve-annulment`, { resolution });
  return data.data;
};
export const getErpReconciliation = async (month) => {
  const { data } = await api.get("/consumable-files/erp-dispatches/reconciliation", { params: month ? { month } : {} });
  return data.data || { items: [] };
};
// Informe de tiempos a medida: hito de inicio/fin (created, submitted, approved, egreso, dispatched, received), fechas y agrupacion.
export const getConsumableLeadTimes = async (params) => {
  const { data } = await api.get("/consumable-files/reports/lead-times", { params });
  return data.data;
};

// Productos sin stock para pedidos abiertos y fecha estimada de llegada (jefe_operaciones).
export const getSupplyShortages = async () => {
  const { data } = await api.get("/consumable-files/supply/shortages");
  return data.data;
};

export const setSupplyEta = async (rootId, payload) => {
  const { data } = await api.put(`/consumable-files/supply/eta/${rootId}`, payload);
  return data.data;
};
