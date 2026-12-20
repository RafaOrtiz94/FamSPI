import api from "./index";

// Estructura de la compañía (organigrama). Lectura para todos; edición para Talento Humano y gerencia.
const data = (res) => res.data?.data;

export const getOrgStructure = async () => data(await api.get("/org-structure"));
export const getOrgUsers = async () => data(await api.get("/org-structure/users")) || [];
export const createOrgPosition = async (body) => data(await api.post("/org-structure/positions", body));
export const updateOrgPosition = async (id, body) => data(await api.put(`/org-structure/positions/${id}`, body));
export const deleteOrgPosition = async (id) => data(await api.delete(`/org-structure/positions/${id}`));
export const saveOrgArea = async (id, body) =>
  data(id ? await api.put(`/org-structure/areas/${id}`, body) : await api.post("/org-structure/areas", body));
export const createOrgLink = async (body) => data(await api.post("/org-structure/links", body));
export const deleteOrgLink = async (id) => data(await api.delete(`/org-structure/links/${id}`));
export const uploadOrgProfileDocument = async (id, file) => {
  const form = new FormData();
  form.append("file", file);
  return data(await api.post(`/org-structure/positions/${id}/profile-document`, form, { headers: { "Content-Type": "multipart/form-data" } }));
};
