import React from "react";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import ServiceAgenda from "../workspace/ServiceAgenda";
import "../design/tokens.css";

// Cronograma único del área: la jefatura ve al equipo (o lo suyo); el ingeniero, sus actividades.
const ServicioAgendaPage = () => (
  <DashboardLayout includeWidgets={false}>
    <ServiceAgenda />
  </DashboardLayout>
);

export default ServicioAgendaPage;
