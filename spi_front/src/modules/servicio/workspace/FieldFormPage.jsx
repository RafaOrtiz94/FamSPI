import React from "react";
import { Link } from "react-router-dom";
import { FiChevronLeft } from "react-icons/fi";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import { ServiceFormBody } from "./ServiceForms";
import { SERVICE_FORMS } from "./formRegistry";
import { FieldFormsIllustration } from "./ServiceIllustrations";
import { PageHero } from "./WorkspaceUi";
import "../design/tokens.css";

/**
 * Página de un formulario de campo (rutas /desinfeccion, /asistencia, /verificacion). Se conserva para
 * los enlaces existentes y sus claves de acceso; el formulario toma el contexto (?source_type, ?client_name…) de la URL.
 */
const FieldFormPage = ({ formKey }) => {
  const form = SERVICE_FORMS[formKey];
  return (
    <DashboardLayout includeWidgets={false}>
      <div className="st-scope mx-auto max-w-5xl space-y-5">
        <Link to="/dashboard/servicio-tecnico/aplicaciones" className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: "var(--st-text-muted)" }}>
          <FiChevronLeft size={15} /> Aplicaciones técnicas
        </Link>
        <PageHero eyebrow={`Formulario de campo · ${form.code}`} title={form.label} description={form.hint} illustration={<FieldFormsIllustration className="h-24 w-32" />} />
        <ServiceFormBody formKey={formKey} />
      </div>
    </DashboardLayout>
  );
};

export default FieldFormPage;
