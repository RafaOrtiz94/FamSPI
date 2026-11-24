import React from "react";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import ServiceRequestsBoard from "../workspace/requests/ServiceRequestsBoard";
import "../design/tokens.css";

// Solicitudes de servicio: inspecciones de ambiente (F.ST-20) y retiros (F.ST-21) que crea Comercial.
// Servicio no crea solicitudes aquí: decide, coordina y ejecuta, en un tablero por etapa.
const ServicioSolicitudesPage = () => (
  <DashboardLayout includeWidgets={false}>
    <ServiceRequestsBoard />
  </DashboardLayout>
);

export default ServicioSolicitudesPage;
