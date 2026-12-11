import React, { useEffect } from "react";
import { useAuth } from "../../../core/auth/AuthContext";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";

// Views
import JefeComercialView from "../components/dashboard/JefeComercialView";
import ComercialView from "../components/dashboard/ComercialView";
import BackofficeView from "../components/dashboard/BackofficeView";
import ACPComercialView from "../components/dashboard/ACPComercialView";

// API
import { getCommercialSummary } from "../../../core/api/dashboardApi";
import { useApi } from "../../../core/hooks/useApi";

const transformResponseIdentity = (response) => response;

const ComercialDashboard = () => {
 const { user } = useAuth();

 // API call for commercial summary
 const { data: summaryData, execute: fetchSummary, loading: summaryLoading, error: summaryError } = useApi(
 getCommercialSummary,
 { globalLoader: false, transformResponse: transformResponseIdentity }
 );

 const role = user?.role?.toLowerCase() || "";
 const isManager = role.includes("jefe") || role.includes("gerente") || role.includes("director");

 // El resumen global (cacheado) solo lo usa el inicio del jefe; asesor y ACP leen su inicio personal.
 useEffect(() => {
 if (isManager) fetchSummary();
 }, [fetchSummary, isManager]);

 const handleRefresh = async () => {
 await fetchSummary();
 };

 const renderView = () => {
 if (isManager) {
 return (
 <JefeComercialView
 onRefresh={handleRefresh}
 summaryData={summaryData}
 summaryLoading={summaryLoading}
 summaryError={summaryError}
 />
 );
 }

 if (role.includes("backoffice")) {
 return (
 <BackofficeView
 onRefresh={handleRefresh}
 />
 );
 }

 if (role.includes("acp")) {
 return (
 <ACPComercialView />
 );
 }

 // Default to Comercial (Sales Rep) view
 return (
 <ComercialView />
 );
 };

 return (
 <DashboardLayout>
 {renderView()}
 </DashboardLayout>
 );
};

export default ComercialDashboard;
