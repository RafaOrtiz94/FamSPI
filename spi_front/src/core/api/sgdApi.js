import api from "./index";

// SGD - Sistema de Gestión Documental (backend/src/modules/sgd).
const unwrap = (res) => res?.data?.data ?? res?.data;

export const listSgdDocuments = (params = {}) => api.get("/sgd/documents", { params }).then(unwrap);
export const getSgdDocument = (id) => api.get(`/sgd/documents/${id}`).then(unwrap);
export const getSgdCandidates = () => api.get("/sgd/candidates").then(unwrap);
export const getSgdNextCode = (area) => api.get("/sgd/next-code", { params: { area } }).then(unwrap);
export const createSgdDocument = (payload) => api.post("/sgd/documents", payload).then(unwrap);
export const importSgdDocument = (formData) => api.post("/sgd/documents/import", formData, { timeout: 300000 }).then(unwrap);
export const getSgdCompliance = () => api.get("/sgd/compliance").then(unwrap);
export const markSgdReviewed = (documentId, payload) => api.post(`/sgd/documents/${documentId}/reviewed`, payload).then(unwrap);
export const updateSgdRecordInfo = (documentId, payload) => api.put(`/sgd/documents/${documentId}/record-info`, payload).then(unwrap);
export const addSgdLink = (documentId, relatedId) => api.post(`/sgd/documents/${documentId}/links`, { related_id: relatedId }).then(unwrap);
export const removeSgdLink = (documentId, relatedId) => api.delete(`/sgd/documents/${documentId}/links/${relatedId}`).then(unwrap);
export const addSgdCopy = (documentId, payload) => api.post(`/sgd/documents/${documentId}/copies`, payload).then(unwrap);
export const withdrawSgdCopy = (copyId, payload = {}) => api.post(`/sgd/copies/${copyId}/withdraw`, payload).then(unwrap);
export const createSgdChangeRequest = (documentId, reason) => api.post(`/sgd/documents/${documentId}/change-requests`, { reason }).then(unwrap);
export const rejectSgdChangeRequest = (requestId, note) => api.post(`/sgd/change-requests/${requestId}/resolve`, { decision: "rechazada", note }).then(unwrap);
export const addSgdExternalEdition = (documentId, formData) => api.post(`/sgd/documents/${documentId}/editions`, formData, { timeout: 300000 }).then(unwrap);
export const createSgdVersion = (documentId, payload) => api.post(`/sgd/documents/${documentId}/versions`, payload).then(unwrap);
export const submitSgdVersion = (versionId, payload = {}) => api.post(`/sgd/versions/${versionId}/submit`, payload).then(unwrap);
export const reviewSgdVersion = (versionId, payload) => api.post(`/sgd/versions/${versionId}/review`, payload).then(unwrap);
export const approveSgdVersion = (versionId, payload) => api.post(`/sgd/versions/${versionId}/approve`, payload).then(unwrap);
export const cancelSgdVersion = (versionId, payload) => api.post(`/sgd/versions/${versionId}/cancel`, payload).then(unwrap);
export const resolveSgdObservation = (observationId, payload) => api.post(`/sgd/observations/${observationId}/resolve`, payload).then(unwrap);

export const sgdErrorMessage = (error, fallback = "No se pudo completar la acción. Intenta de nuevo.") =>
  error?.response?.data?.message || fallback;

// Fase 2: lista maestra, lectura y PDF firmado (los archivos van con el token, por eso se bajan como blob).
export const getSgdMasterList = (type) => api.get("/sgd/master-list", { params: type ? { type } : {} }).then(unwrap);
export const acknowledgeSgdVersion = (versionId) => api.post(`/sgd/versions/${versionId}/acknowledge`).then(unwrap);
export const remindSgdAcknowledgements = (versionId) => api.post(`/sgd/versions/${versionId}/remind`).then(unwrap);

const fetchBlob = async (url, params) => {
  const res = await api.get(url, { params, responseType: "blob" });
  return res.data;
};
export const openSgdSignedPdf = async (versionId) => {
  const tab = window.open("", "_blank");
  let blob;
  try {
    blob = await fetchBlob(`/sgd/versions/${versionId}/pdf`);
  } catch (error) {
    tab?.close();
    throw error;
  }
  const href = URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
  if (tab) tab.location.href = href; else window.location.assign(href);
  setTimeout(() => URL.revokeObjectURL(href), 60000);
};
export const downloadSgdMasterListXlsx = async (type) => {
  const blob = await fetchBlob("/sgd/master-list.xlsx", type ? { type } : {});
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = type === "registro" ? "F.CA-07_Lista_maestra_de_registros.xlsx" : type === "procedimiento" ? "F.CA-06_Lista_maestra_de_procedimientos.xlsx" : "Lista_maestra_SGD.xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
};
