/**
 * Dashboard API
 * Endpoints para métricas y resúmenes de dashboards por rol
 */

import api from './index';

/**
 * Obtener resumen para dashboard comercial
 * @returns {Promise} Wrapper compatible con useApi (ok + data)
 */
export const getCommercialSummary = async () => {
    const response = await api.get('/dashboard/comercial/summary');
    // Retornar wrapper compatible: useApi espera data.ok para determinar success
    return {
        ok: true,
        data: response.data.data,
        message: response.data.message || "Dashboard summary loaded successfully"
    };
};

// Inicio personal comercial: mi mes, agenda de hoy, clientes, solicitudes y (jefe) equipo
export const getCommercialHome = async () => {
    const response = await api.get('/dashboard/comercial/me');
    return response.data?.data || null;
};

// Inicio de Gerencia General: "Te toca" + panorama (compras, Business Case, equipo comercial)
export const getGerenciaHome = async ({ items } = {}) => {
    const response = await api.get('/dashboard/gerencia/home', { params: items ? { items } : undefined });
    return response.data?.data || null;
};

// Control gerencial (solo lectura)
const gerenciaControl = (path) => async (params) => {
    const response = await api.get(`/dashboard/gerencia/control/${path}`, { params });
    return response.data?.data || null;
};
export const getControlTiAssets = gerenciaControl('ti-assets');
export const getControlAssignments = gerenciaControl('assignments');
export const getControlBusinessCaseTimes = gerenciaControl('business-case-times');
export const getControlConsumableTimes = gerenciaControl('consumable-times');
export const getControlCrm = gerenciaControl('crm');
export const getControlTeam = gerenciaControl('team');
export const getControlTeamPerson = (userId, params) => gerenciaControl(`team/${encodeURIComponent(userId)}`)(params);

const dashboardApi = {
    getCommercialSummary,
    getCommercialHome,
    getGerenciaHome,
};

export default dashboardApi;