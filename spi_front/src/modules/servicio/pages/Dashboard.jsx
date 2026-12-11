import React from "react";
import { useAuth } from "../../../core/auth/AuthContext";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import BusinessCasePendingWidget from "../../../core/ui/widgets/BusinessCasePendingWidget";
import CoordinationCenter from "../workspace/CoordinationCenter";
import MyDayView from "../workspace/MyDayView";
import { isServiceLead } from "../workspace/useServiceWorkspace";
// Las variables --st-* viven en tokens.css: esta es la puerta de entrada del área.
import "../design/tokens.css";

// Inicio del área de Servicio Técnico: la jefatura coordina al equipo; el ingeniero ve su día.
const ServicioDashboard = () => {
  const { user } = useAuth();
  const lead = isServiceLead(user);
  return (
    <DashboardLayout includeWidgets={false}>
      {lead ? (
        <>
          <BusinessCasePendingWidget />
          <CoordinationCenter />
        </>
      ) : (
        <MyDayView />
      )}
    </DashboardLayout>
  );
};

export default ServicioDashboard;
