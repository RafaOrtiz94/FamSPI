import axios from "axios";

// Mismo backend que el resto de la app (antes apuntaba fijo a produccion, tambien desde staging local).
const DEFAULT_PROD_API_ORIGIN = "https://spi-backend-983537733948.us-central1.run.app";
const resolveApplicantsBase = () => {
 if (process.env.REACT_APP_APPLICANTS_API_URL) return process.env.REACT_APP_APPLICANTS_API_URL.replace(/\/$/, "");
 const raw = process.env.REACT_APP_API_ABSOLUTE_URL || process.env.REACT_APP_API_BASE_URL || "";
 const origin = (String(raw).trim().replace(/\/+$/, "") || DEFAULT_PROD_API_ORIGIN).replace(/\/api\/v1$/i, "").replace(/\/api$/i, "");
 return `${origin}/api/applicants`;
};

const getAuthHeaders = () => {
 const token = localStorage.getItem("accessToken");
 return token ? { Authorization: `Bearer ${token}` } : {};
};

export const getApplicants = async (params = {}) => {
 const { data } = await axios.get(resolveApplicantsBase(), {
 params,
 headers: getAuthHeaders(),
 });
 return data;
};

export const getApplicantById = async (id) => {
 const { data } = await axios.get(`${resolveApplicantsBase()}/${id}`, {
 headers: getAuthHeaders(),
 });
 return data;
};

export const getOrphanApplicants = async () => {
 const { data } = await axios.get(`${resolveApplicantsBase()}/orphans`, {
 headers: getAuthHeaders(),
 });
 return data;
};

export const linkApplicantToRequest = async (applicantId, personnelRequestId) => {
 const { data } = await axios.patch(
 `${resolveApplicantsBase()}/${applicantId}/personnel-request`,
 { personnel_request_id: personnelRequestId },
 { headers: getAuthHeaders() },
 );
 return data;
};

const applicantsApi = {
 getApplicants,
 getApplicantById,
 getOrphanApplicants,
 linkApplicantToRequest,
};

export default applicantsApi;
