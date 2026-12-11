import api from './index';

export const listCollaborators = async (params = {}) => {
  const { data } = await api.get('/collaborators', { params });
  return data;
};

export const getCollaboratorProfile = async (id) => {
  const { data } = await api.get(`/collaborators/${id}/profile`);
  return data;
};

export const updateCollaboratorProfile = async (id, payload) => {
  const { data } = await api.put(`/collaborators/${id}/profile`, payload);
  return data;
};

export const uploadCollaboratorDocument = async (id, docType, file, options = {}) => {
  const formData = new FormData();
  formData.append('docType', docType);
  formData.append('file', file);
  const { data } = await api.post(`/collaborators/${id}/documents`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    ...options,
  });
  return data;
};

export const resolveCollaboratorQualificationPending = async (id, legacyId, payload) => {
  const { data } = await api.post(
    `/collaborators/${id}/qualification-pending/${legacyId}/resolve`,
    payload,
  );
  return data;
};

export const getCollaboratorStats = async () => {
  const { data } = await api.get('/collaborators/stats');
  return data;
};

export const getDocumentsReport = async (params = {}) => {
  const { data } = await api.get('/collaborators/documents/report', { params });
  return data;
};

export const generateDocumentsConsolidated = async (payload = {}) => {
  const response = await api.post('/collaborators/documents/report/consolidated-pdf', payload, {
    responseType: 'blob',
  });
  return response;
};


// Pedidos de TH sobre documentos del colaborador (actualizar / firmar con FamSign).
export const listDocumentRequests = async (id) => (await api.get(`/collaborators/${id}/document-requests`)).data?.data || [];
export const requestDocumentUpdate = async (id, docType, reason) =>
  (await api.post(`/collaborators/${id}/document-requests`, { doc_type: docType, reason })).data?.data;
export const sendDocumentForSignature = async (id, docType, file, thSigns) => {
  const formData = new FormData();
  formData.append('doc_type', docType);
  formData.append('th_signs', thSigns ? 'true' : 'false');
  formData.append('file', file);
  return (await api.post(`/collaborators/${id}/document-requests/sign`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })).data?.data;
};
export const cancelDocumentRequest = async (id, requestId) => (await api.delete(`/collaborators/${id}/document-requests/${requestId}`)).data?.data;
