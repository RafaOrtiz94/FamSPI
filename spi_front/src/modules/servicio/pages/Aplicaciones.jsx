import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { FiExternalLink, FiMapPin, FiRefreshCw, FiUser, FiFileText, FiAlertTriangle } from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { DashboardLayout } from "../../../core/ui/layouts/DashboardLayout";
import { getAvailableTechnicalApplications } from "../../../core/api/technicalApplicationsApi";
import { ServiceFormModal, FormTile } from "../workspace/ServiceForms";
import { SERVICE_FORMS } from "../workspace/formRegistry";
import { FieldFormsIllustration, ClearDayIllustration } from "../workspace/ServiceIllustrations";
import { EmptyState, LoadingState, PageHero, Panel, SectionHeader } from "../workspace/WorkspaceUi";
import "../design/tokens.css";

const roleTokens = (user) =>
  [user?.role, user?.scope].flatMap((v) => String(v || "").toLowerCase().split(",")).map((v) => v.trim()).filter(Boolean);

// Formularios de campo del área (F.ST-02/04/05/09 y el entrenamiento guiado ST-01-01) más las
// aplicaciones técnicas registradas (documentos por cliente). ?open=<formulario> abre uno directo.
const AplicacionesTecnicas = () => {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [openForm, setOpenForm] = useState(() => (SERVICE_FORMS[params.get("open")] ? params.get("open") : null));
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Destacados según el rol: el ingeniero ve primero desinfección/verificación; el especialista de
  // aplicaciones, entrenamiento; la jefatura ve todo con el mismo peso.
  const tokens = useMemo(() => roleTokens(user), [user]);
  const specialty = tokens.includes("esp_app") ? "esp_app" : tokens.includes("ing_servicio") ? "ing_servicio" : null;
  const keys = Object.keys(SERVICE_FORMS);
  const featured = specialty ? keys.filter((k) => SERVICE_FORMS[k].audience?.includes(specialty)) : keys;
  const others = keys.filter((k) => !featured.includes(k));

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getAvailableTechnicalApplications();
      setApplications(Array.isArray(result) ? result : []);
    } catch (err) {
      setError(err?.response?.status === 401 ? "Tu sesión expiró: vuelve a iniciar sesión para ver las aplicaciones registradas." : "No se pudieron cargar las aplicaciones registradas.");
      setApplications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <DashboardLayout includeWidgets={false}>
      <div className="st-scope space-y-5">
        <PageHero
          eyebrow="Servicio técnico · Formularios de campo"
          title="Aplicaciones técnicas"
          description="Los formularios que se llenan en campo, con firma y evidencias. Ábrelos aquí o desde la actividad del cronograma para que lleguen con los datos de la visita."
          illustration={<FieldFormsIllustration className="h-32 w-40" />}
        />

        <Panel>
          <SectionHeader eyebrow={specialty ? "Para ti" : "Formularios"} title={specialty ? "Tus formularios" : "Todos los formularios"} count={featured.length} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {featured.map((key, i) => (
              <FormTile key={key} formKey={key} index={i} onOpen={setOpenForm} />
            ))}
          </div>
          {others.length ? (
            <>
              <p className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: "var(--st-text-faint)" }}>Otros formularios</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {others.map((key, i) => (
                  <FormTile key={key} formKey={key} index={i + featured.length} compact onOpen={setOpenForm} />
                ))}
              </div>
            </>
          ) : null}
        </Panel>

        <Panel>
          <SectionHeader
            eyebrow="Por cliente"
            title="Aplicaciones registradas"
            count={applications.length}
            action={
              <button type="button" onClick={load} aria-label="Actualizar" className="rounded-full p-2 hover:bg-[var(--st-surface-sunken)]">
                <FiRefreshCw size={15} className={loading ? "animate-spin" : ""} style={{ color: "var(--st-text-muted)" }} />
              </button>
            }
          />
          {error ? (
            <p className="mb-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm" style={{ background: "var(--st-warning-soft)", color: "var(--st-warning)" }}>
              <FiAlertTriangle size={14} /> {error}
            </p>
          ) : null}
          {loading ? (
            <LoadingState label="Cargando aplicaciones registradas…" />
          ) : applications.length ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {applications.map((app, i) => (
                <motion.article
                  key={app.id || app._id || `${app.client}-${i}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i, 9) * 0.04 }}
                  className="flex flex-col gap-2 rounded-[var(--st-radius-md)] border p-4"
                  style={{ borderColor: "var(--st-border)", background: "var(--st-surface)" }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold" style={{ color: "var(--st-text)" }}>{app.client || app.cliente || "Cliente"}</h3>
                    {app.status ? (
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: "var(--st-info-soft)", color: "var(--st-info)" }}>{app.status}</span>
                    ) : null}
                  </div>
                  <div className="space-y-1 text-xs" style={{ color: "var(--st-text-muted)" }}>
                    {app.location ? <p className="flex items-center gap-1.5"><FiMapPin size={12} /> {app.location}</p> : null}
                    {app.assignee ? <p className="flex items-center gap-1.5"><FiUser size={12} /> {app.assignee}</p> : null}
                    {app.type ? <p className="flex items-center gap-1.5"><FiFileText size={12} /> {app.type}</p> : null}
                  </div>
                  {app.url ? (
                    <a href={app.url} target="_blank" rel="noreferrer" className="mt-auto inline-flex items-center gap-1.5 pt-1 text-xs font-semibold" style={{ color: "var(--st-accent)" }}>
                      Abrir documento <FiExternalLink size={12} />
                    </a>
                  ) : null}
                </motion.article>
              ))}
            </div>
          ) : (
            <EmptyState illustration={<ClearDayIllustration className="h-20 w-20" />} title="Sin aplicaciones registradas" text="Cuando se registren aplicaciones técnicas por cliente, aparecerán aquí con su documento." />
          )}
        </Panel>

        <ServiceFormModal formKey={openForm} open={Boolean(openForm)} onClose={() => setOpenForm(null)} prefill={{ responsable: user?.fullname || user?.name || "" }} />
      </div>
    </DashboardLayout>
  );
};

export default AplicacionesTecnicas;
