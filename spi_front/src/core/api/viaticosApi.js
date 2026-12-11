import api from "./index";

export const listViaticosCandidates = async (params = {}) => {
 const { data } = await api.get("/viaticos/candidates", { params });
 return data?.data || [];
};

export const listViaticos = async (params = {}) => {
 const { data } = await api.get("/viaticos", { params });
 return data?.data || [];
};

export const upsertViatico = async (payload) => {
 const { data } = await api.post("/viaticos", payload);
 return data?.data || data;
};

export const updateViaticoStatus = async (viaticoId, payload) => {
 const { data } = await api.patch(`/viaticos/${viaticoId}/status`, payload);
 return data?.data || data;
};

export const approveViaticoSegment = async (viaticoId) => {
 const { data } = await api.patch(`/viaticos/${viaticoId}/approve-segment`);
 return data?.data || data;
};

export const batchPayViaticos = async (payload) => {
 const normalizedPayload = Array.isArray(payload)
  ? { allowance_ids: payload }
  : {
      allowance_ids: Array.isArray(payload?.allowance_ids)
        ? payload.allowance_ids
        : Array.isArray(payload?.ids)
          ? payload.ids
          : [],
      payment_reference: payload?.payment_reference || "",
    };
 const { data } = await api.post("/viaticos/batch-pay", normalizedPayload);
 return data?.data || data;
};

export const exportViaticoMonthPdf = async (allowanceIds) => {
 const { data, headers } = await api.post(
  "/viaticos/month-report/pdf",
  { allowance_ids: allowanceIds },
  { responseType: "blob" }
 );
 const disposition = headers?.["content-disposition"] || "";
 const match = disposition.match(/filename="?([^"]+)"?/);
 return { blob: data, fileName: match?.[1] || "expediente-viaticos.pdf" };
};

export const listViaticoDocuments = async (viaticoId) => {
 const { data } = await api.get(`/viaticos/${viaticoId}/documents`);
 return data?.data || [];
};

export const addViaticoDocument = async (viaticoId, payload) => {
 const { data } = await api.post(`/viaticos/${viaticoId}/documents`, payload);
 return data?.data || data;
};

export const getViaticoReport = async (viaticoId) => {
 const { data } = await api.get(`/viaticos/${viaticoId}/report`);
 return data?.data || data;
};

export const uploadViaticoInvoicesXml = async (viaticoId, payload) => {
  const { data } = await api.post(`/viaticos/${viaticoId}/invoices/xml`, payload);
  return data?.data || [];
};

export const uploadViaticoInvoicesZip = async (viaticoId, payload) => {
  const { data } = await api.post(`/viaticos/${viaticoId}/invoices/zip`, payload);
  return data?.data || data;
};

export const patchViaticoInvoice = async (invoiceId, payload) => {
 const { data } = await api.patch(`/viaticos/invoices/${invoiceId}`, payload);
 return data?.data || data;
};

export const upsertViaticoFixedProfile = async (payload) => {
 const { data } = await api.post("/viaticos/config/fixed-profiles", payload);
 return data?.data || data;
};

export const listViaticoFixedProfiles = async (params = {}) => {
 const { data } = await api.get("/viaticos/config/fixed-profiles", { params });
 return data?.data || [];
};

export const updateViaticoPolicy = async (payload) => {
 const { data } = await api.patch("/viaticos/config/policy", payload);
 return data?.data || data;
};

export const getViaticoSummaryReport = async (params = {}) => {
 const { data } = await api.get("/viaticos/reports/summary", { params });
 return data?.data || { rows: [] };
};

export const getViaticoAtsXml = async (params = {}) => {
 const { data } = await api.get("/viaticos/ats/xml", { params });
 return data?.data || data;
};

export const syncViaticoSri = async (payload) => {
 const { data } = await api.post("/viaticos/sync-sri", payload);
 return data?.data || data;
};

export const uploadViaticoInvoicesTxt = async (viaticoId, txtContent, categories = {}, options = {}) => {
  const { data } = await api.post(
    `/viaticos/${viaticoId}/invoices/txt`,
    { txt_content: txtContent, categories },
    { headers: options.flow ? { "x-viaticos-flow": options.flow } : {} }
  );
  return data?.data || data;
};

export const submitViaticoForReview = async (viaticoId) => {
  const { data } = await api.post(`/viaticos/${viaticoId}/submit-review`);
  return data?.data || data;
};

export const previewViaticoInvoicesTxt = async (viaticoId, txtContent) => {
  const { data } = await api.post(`/viaticos/${viaticoId}/invoices/txt/preview`, { txt_content: txtContent });
  return data?.data || data;
};

export const setViaticoInvoiceCategory = async (invoiceId, category) => {
  const { data } = await api.patch(`/viaticos/invoices/${invoiceId}/category`, { category });
  return data?.data || data;
};

export const enrichViaticoInvoiceFromSri = async (invoiceId) => {
 const { data } = await api.post(`/viaticos/invoices/${invoiceId}/enrich-sri`);
 return data?.data || data;
};

export const deleteViaticoInvoice = async (invoiceId) => {
 const { data } = await api.delete(`/viaticos/invoices/${invoiceId}`);
 return data?.data || data;
};

export const deleteViaticoInvoicesBatch = async (invoiceIds) => {
 const { data } = await api.post("/viaticos/invoices/batch-delete", { invoice_ids: invoiceIds });
 return data?.data || data;
};

export const listViaticoInvoices = async (viaticoId) => {
 const { data } = await api.get(`/viaticos/${viaticoId}/invoices`);
 return data?.data || [];
};

// Notas de venta manual
export const createManualNote = async (viaticoId, payload, options = {}) => {
 const { data } = await api.post(`/viaticos/${viaticoId}/invoices/manual`, payload, {
  headers: options.flow ? { "x-viaticos-flow": options.flow } : {},
 });
 return data?.data || data;
};

export const listManualNotes = async (viaticoId) => {
 const { data } = await api.get(`/viaticos/${viaticoId}/invoices/manual`);
 return data?.data || [];
};

export const updateManualNote = async (noteId, payload, options = {}) => {
 const { data } = await api.patch(`/viaticos/invoices/manual/${noteId}`, payload, {
  headers: options.flow ? { "x-viaticos-flow": options.flow } : {},
 });
 return data?.data || data;
};

export const deleteManualNote = async (noteId, options = {}) => {
 const { data } = await api.delete(`/viaticos/invoices/manual/${noteId}`, {
  headers: options.flow ? { "x-viaticos-flow": options.flow } : {},
 });
 return data?.data || data;
};

// Compras sin factura
export const createPurchaseNoInvoice = async (viaticoId, payload, options = {}) => {
 const { data } = await api.post(`/viaticos/${viaticoId}/purchases-no-invoice`, payload, {
  headers: options.flow ? { "x-viaticos-flow": options.flow } : {},
 });
 return data?.data || data;
};

export const listPurchasesNoInvoice = async (viaticoId) => {
 const { data } = await api.get(`/viaticos/${viaticoId}/purchases-no-invoice`);
 return data?.data || [];
};

export const updatePurchaseNoInvoice = async (purchaseId, payload, options = {}) => {
 const { data } = await api.patch(`/viaticos/purchases/${purchaseId}`, payload, { headers: options.flow ? { "x-viaticos-flow": options.flow } : {} });
 return data?.data || data;
};

export const deletePurchaseNoInvoice = async (purchaseId, options = {}) => {
 const { data } = await api.delete(`/viaticos/purchases/${purchaseId}`, { headers: options.flow ? { "x-viaticos-flow": options.flow } : {} });
 return data?.data || data;
};

export const approvePurchaseNoInvoice = async (purchaseId, payload) => {
 const { data } = await api.patch(`/viaticos/purchases/${purchaseId}/approve`, payload);
 return data?.data || data;
};

export const getViaticoConfigPolicy = async () => {
 const { data } = await api.get("/viaticos/config/policy");
 return data?.data || {};
};

export const getViaticoKmSettlementPreview = async (period) => {
 const { data } = await api.get("/viaticos/km-settlements", { params: { period } });
 return data?.data || {};
};

export const applyViaticoKmSettlement = async (payload) => {
 const { data } = await api.post("/viaticos/km-settlements", payload);
 return data?.data || data;
};

// Valor por km automatico (historial de tarifas; solo jefe_financiero registra)
export const listViaticoKmRates = async () => {
 const { data } = await api.get("/viaticos/config/km-rates");
 return data?.data || [];
};

export const setViaticoKmRate = async (ratePerKm, validFrom) => {
 const { data } = await api.post("/viaticos/config/km-rates", { rate_per_km: ratePerKm, valid_from: validFrom });
 return data?.data || null;
};

// Precio del galon por tipo de combustible (solo jefe_financiero registra; topa la factura de combustible)
export const listViaticoFuelPrices = async () => {
  const { data } = await api.get("/viaticos/config/fuel-prices");
  return data?.data || [];
};

export const setViaticoFuelPrice = async (fuelType, pricePerGallon, validFrom) => {
  const { data } = await api.post("/viaticos/config/fuel-prices", { fuel_type: fuelType, price_per_gallon: pricePerGallon, valid_from: validFrom });
  return data?.data || null;
};

// Facturas automaticas: TXT del mes (se reparte por fecha) y bandeja del correo de facturas
export const uploadViaticosMonthTxt = async (txtContent) => {
 const { data } = await api.post("/viaticos/sri/txt-month", { txt_content: txtContent });
 return data?.data || null;
};

export const listViaticoInvoiceInbox = async (status = null) => {
 const { data } = await api.get("/viaticos/invoice-inbox", { params: status ? { status } : {} });
 return data?.data || { items: [], mailboxes: [] };
};

export const assignViaticoInboxInvoice = async (id, allowanceId) => {
 const { data } = await api.post(`/viaticos/invoice-inbox/${id}/assign`, { allowance_id: allowanceId });
 return data?.data || null;
};

export const discardViaticoInboxInvoice = async (id) => {
 const { data } = await api.post(`/viaticos/invoice-inbox/${id}/discard`);
 return data?.data || null;
};

export const syncViaticoInvoiceMail = async () => {
 const { data } = await api.post("/viaticos/invoice-inbox/sync-mail");
 return data?.data || null;
};

// Revision previa al envio: resumen del mes y posibles facturas faltantes o sobrantes
export const getViaticosMonthReview = async (month) => {
 const { data } = await api.get("/viaticos/month/review", { params: { month } });
 return data?.data || null;
};

// Envio automatico del mes: "Enviar ahora" cierra la ventana de completado del colaborador
export const finalizeViaticosMonth = async (month) => {
 const { data } = await api.post("/viaticos/month/finalize", { month });
 return data?.data || null;
};

// Plazo semanal: Talento Humano lista los vencidos y reabre uno (una vez, con motivo)
export const listExpiredViaticos = async () => {
 const { data } = await api.get("/viaticos/expired");
 return data?.data || [];
};

export const reopenExpiredViatico = async (allowanceId, reason) => {
 const { data } = await api.post(`/viaticos/${allowanceId}/reopen-expired`, { reason });
 return data?.data || null;
};

// Tarjeta corporativa por colaborador (Finanzas): define el medio de pago deducido de cada factura
export const listViaticoCorporateCards = async () => {
 const { data } = await api.get("/viaticos/config/corporate-cards");
 return data?.data || [];
};

export const setViaticoCorporateCard = async (userId, hasCorporateCard) => {
 const { data } = await api.put(`/viaticos/config/corporate-cards/${userId}`, { has_corporate_card: hasCorporateCard });
 return data?.data || null;
};

// Talento Humano: viatico de cada salida operacional y anulacion
export const getOperationalExitsViaticoStatus = async (exceptionIds = []) => {
 if (!exceptionIds.length) return [];
 const { data } = await api.get("/viaticos/operational-exits/status", { params: { ids: exceptionIds.join(",") } });
 return data?.data || [];
};

export const annulOperationalExit = async (exceptionId, reason) => {
 const { data } = await api.post(`/viaticos/operational-exits/${exceptionId}/annul`, { reason });
 return data?.data || null;
};

export const updateViaticoWorkflow = async (viaticoId, payload) => {
 const { data } = await api.patch(`/viaticos/${viaticoId}/workflow`, payload);
 return data?.data || data;
};

export const requestViaticoAnticipo = async (viaticoId, payload) => {
 const { data } = await api.post(`/viaticos/${viaticoId}/anticipos`, payload);
 return data?.data || data;
};

export const listViaticoAnticipos = async (viaticoId) => {
 const { data } = await api.get(`/viaticos/${viaticoId}/anticipos`);
 return data?.data || [];
};

export const updateViaticoAnticipo = async (anticipoId, payload) => {
 const { data } = await api.patch(`/viaticos/anticipos/${anticipoId}`, payload);
 return data?.data || data;
};

export const requestViaticoCorrection = async (viaticoId, observation) => {
  const { data } = await api.patch(`/viaticos/${viaticoId}/request-correction`, { observation });
  return data?.data || data;
};

export const reviewerNoteViaticoInvoice = async (invoiceId, note, action = "flag") => {
  const { data } = await api.patch(`/viaticos/invoices/${invoiceId}/reviewer-note`, { note, action });
  return data?.data || data;
};

export const submitViaticoMonth = async (allowanceIds) => {
  const { data } = await api.post("/viaticos/submit-month", { allowance_ids: allowanceIds });
  return data?.data || data;
};

export const listViaticosTalentoReview = async (params = {}) => {
  const { data } = await api.get("/viaticos/review/talento", { params });
  return data?.data || [];
};

export const listViaticosFinanceReview = async (params = {}) => {
  const { data } = await api.get("/viaticos/review/finance", { params });
  return data?.data || [];
};

export const exportViaticosUserReport = async (params = {}) => {
  const { data } = await api.get("/viaticos/reports/user-export", { params });
  return data?.data || [];
};

export const uploadBatchReceipt = async (payload) => {
  const { data } = await api.post("/viaticos/batch-receipt", payload);
  return data?.data || data;
};

export const getViaticoReceipt = async (viaticoId) => {
  const { data } = await api.get(`/viaticos/${viaticoId}/receipt`);
  return data?.data || null;
};
