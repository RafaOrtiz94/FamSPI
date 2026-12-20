import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { FiAlertTriangle, FiCalendar, FiCheckCircle, FiClock, FiGift, FiCheckSquare, FiFileText, FiGlobe, FiPlus, FiSun, FiUsers, FiXCircle } from "react-icons/fi";
import { AnimatedTabs, HeroButton, PageHero, StatTile } from "../../../../core/ui/components/PageKit";
import PermisoVacacionModal from "../modals/PermisoVacacionModal";
import { useUI } from "../../../../core/ui/UIContext";
import { DATA_UPDATE_SCOPES, useScopedAutoUpdate } from "../../../../core/api";
import { getMisSolicitudes, getVacationSummary } from "../../../../core/api/permisosApi";
import { useAuth } from "../../../../core/auth/AuthContext";
import { formatVacationDaysHours } from "../utils/vacationDisplay";
import { calculateInclusiveCalendarDays } from "../utils/solicitudesHelpers";

const PermisosStatusWidget = lazy(() => import("../components/PermisosStatusWidget"));
const PermisosConsolidadoView = lazy(() => import("../components/PermisosConsolidadoView"));
const PermisosGlobalRequestsWidget = lazy(() => import("../components/PermisosGlobalRequestsWidget"));
const PermisosColaboradoresAlbum = lazy(() => import("../components/PermisosColaboradoresAlbum"));
const PermisosCompensatorios = lazy(() => import("../components/PermisosCompensatorios"));
const PermisosCumpleanos = lazy(() => import("../components/PermisosCumpleanos"));
const AprobacionPermisosView = lazy(() => import("../components/AprobacionPermisosView"));

const SECTION_META = {
  mine: {
    title: "Mis solicitudes",
    subtitle: "Personal",
    description: "Gestiona tus propios permisos, vacaciones y subida de justificantes.",
    icon: FiCalendar,
  },
  compensatorios: {
    title: "Feriados trabajados",
    subtitle: "Días compensatorios",
    description: "Registra los feriados que trabajaste y toma el día libre a cambio.",
    icon: FiGift,
  },
  cumpleanos: {
    title: "Cumpleaños",
    subtitle: "Día libre",
    description: "Tu día libre por cumpleaños: sube la coordinación y elige la fecha.",
    icon: FiGift,
  },
  consolidado: {
    title: "Consolidado",
    subtitle: "Talento Humano · RR.HH. & Finanzas",
    description: "Estado por colaborador con fechas, detalle expandible y exportación a CSV o PDF.",
    icon: FiFileText,
  },
  global: {
    title: "Solicitudes globales",
    subtitle: "Seguimiento",
    description: "Consulta consolidada de solicitudes sin mezclarla con la gestión personal diaria.",
    icon: FiGlobe,
  },
  gerencia_album: {
    title: "Álbum de colaboradores",
    subtitle: "Gerencia",
    description: "Navegación por tarjetas para revisar disponibilidad y detalle por colaborador.",
    icon: FiUsers,
  },
  gerencia_approvals: {
    title: "Aprobaciones",
    subtitle: "Gestión",
    description: "Revisa y gestiona las solicitudes de tu equipo y el historial de aprobados.",
    icon: FiCheckSquare,
  },
};

const SectionLoader = ({ label }) => (
  <div className="space-y-3" aria-busy="true" aria-label={`Cargando ${label}`}>
    <div className="h-16 animate-pulse rounded-2xl bg-slate-100" />
    <div className="h-40 animate-pulse rounded-2xl bg-slate-100" />
  </div>
);

const PermisosPage = () => {
 const { showToast } = useUI();
 const { user } = useAuth();
 const location = useLocation();
 const [openModal, setOpenModal] = useState(false);
 const [submitted, setSubmitted] = useState(false);
 const [vacationSummary, setVacationSummary] = useState(null);
 const [vacationRequests, setVacationRequests] = useState([]);
 const [loadingSummary, setLoadingSummary] = useState(false);
 const [activeSection, setActiveSection] = useState("mine");

 const isGerenciaGeneral = useMemo(() => {
 const normalizeRole = (value) =>
 String(value || "")
 .trim()
 .toLowerCase()
 .replace(/[\s-]+/g, "_");
 const candidates = [user?.role, user?.scope, user?.role_name].map(normalizeRole);
 return candidates.includes("gerencia_general");
 }, [user]);

 const handleSuccess = () => {
 setSubmitted(true);
 };

 const calculateDays = (req) => {
 if (req?.duracion_dias) return Number(req.duracion_dias) || 0;
 if (!req?.fecha_inicio || !req?.fecha_fin) return 0;
 return calculateInclusiveCalendarDays(req.fecha_inicio, req.fecha_fin);
 };

 const loadSummary = async ({ silent = false } = {}) => {
 if (isGerenciaGeneral) return;

 if (!silent) setLoadingSummary(true);
 try {
 const [mineResp, summaryResp] = await Promise.all([
 getMisSolicitudes(),
 getVacationSummary(),
 ]);
 if (mineResp?.ok) {
 const onlyVacations = (mineResp.data || []).filter(
 (req) => req.tipo_solicitud === "vacaciones",
 );
 setVacationRequests(onlyVacations);
 }
 if (summaryResp?.ok) {
 setVacationSummary(summaryResp.data || null);
 }
 } catch (error) {
 console.error("Error loading vacation summary:", error);
 showToast("No se pudo cargar el resumen de vacaciones", "warning");
 } finally {
 if (!silent) setLoadingSummary(false);
 }
 };

 useEffect(() => {
 loadSummary();
 // eslint-disable-next-line react-hooks/exhaustive-deps
 }, [isGerenciaGeneral]);

 useScopedAutoUpdate(
 [DATA_UPDATE_SCOPES.PERMISOS, DATA_UPDATE_SCOPES.VACACIONES],
 () => {
 loadSummary({ silent: true });
 },
 [isGerenciaGeneral],
 );

 const vacationStats = useMemo(() => {
 const totals = {
 requested: 0,
 approved: 0,
 rejected: 0,
 cancelled: 0,
 };
 vacationRequests.forEach((req) => {
 const days = calculateDays(req);
 const status = String(req?.status || "").trim().toLowerCase();
 totals.requested += days;
 if (["approved", "aprobado"].includes(status)) totals.approved += days;
 if (["rejected", "rechazado"].includes(status)) totals.rejected += days;
 if (["cancelled", "cancelado"].includes(status)) totals.cancelled += days;
 });
 return totals;
 }, [vacationRequests]);

 const remainingDays = useMemo(() => {
    if (!vacationSummary) return 0;
    // Use server-computed remaining — includes carry-over, charged permisos, and pending
    return Number(vacationSummary.remaining ?? 0);
  }, [vacationSummary]);
 const remainingVacationDisplay = useMemo(() => formatVacationDaysHours(remainingDays), [remainingDays]);
 const requestedVacationDisplay = useMemo(() => formatVacationDaysHours(vacationStats.requested), [vacationStats.requested]);
 const approvedVacationDisplay = useMemo(() => formatVacationDaysHours(vacationStats.approved), [vacationStats.approved]);
 const rejectedVacationDisplay = useMemo(() => formatVacationDaysHours(vacationStats.rejected), [vacationStats.rejected]);
 const cancelledVacationDisplay = useMemo(() => formatVacationDaysHours(vacationStats.cancelled), [vacationStats.cancelled]);

 const isTalentRole = useMemo(() => {
 const normalizeRole = (value) =>
 String(value || "")
 .trim()
 .toLowerCase()
 .replace(/[\s-]+/g, "_");

 const candidates = [user?.role, user?.scope, user?.role_name].map(normalizeRole);

 return candidates.some((role) =>
      ["talento_humano", "jefe_talento_humano", "jefe_financiero", "jefe_finanzas", "jefe_ti", "admin", "administrador"].includes(role)
    );
  }, [user]);

 const canViewGlobalRequestsWidget = useMemo(() => {
 const normalizeRole = (value) =>
 String(value || "")
 .trim()
 .toLowerCase()
 .replace(/[\s-]+/g, "_");

 const candidates = [user?.role, user?.scope, user?.role_name].map(normalizeRole);
 return candidates.some((role) => ["jefe_ti", "jefe_financiero"].includes(role));
 }, [user]);

 const isJefeRole = useMemo(() => {
    const normalize = (val) => String(val || "").trim().toLowerCase();
    const candidates = [user?.role, user?.scope, user?.role_name].map(normalize);
    return candidates.some(
      (c) => c.includes("jefe") || c.includes("gerencia") || c.includes("gerente") || c === "admin"
    );
  }, [user]);

  const availableSections = useMemo(() => {
    const sections = ["mine", "compensatorios", "cumpleanos"]; // Siempre incluir 'mis solicitudes'

    if (isGerenciaGeneral) return ["gerencia_album", "gerencia_approvals", "cumpleanos"];

    if (isTalentRole) {
      sections.push("consolidado");
      if (!sections.includes("gerencia_approvals")) {
        sections.push("gerencia_approvals");
      }
    }
    if (canViewGlobalRequestsWidget) sections.push("global");

    // Si es jefe o gerencia, permitir ver el widget de aprobaciones
    if (isJefeRole) {
      if (!sections.includes("gerencia_approvals")) {
        sections.push("gerencia_approvals");
      }
    }

    return sections;
  }, [isGerenciaGeneral, isTalentRole, canViewGlobalRequestsWidget, isJefeRole]);
 const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
 const urlTab = searchParams.get("tab");

 useEffect(() => {
 if (activeSection !== "mine" && !availableSections.includes(activeSection)) {
 setActiveSection(availableSections[0] || "mine");
 }
 }, [activeSection, availableSections]);

 useEffect(() => {
 if (!urlTab) return;
 const approvalTabs = new Set(["approve", "cancellation_requests", "study_enrollments", "waiting"]);
 if (approvalTabs.has(urlTab) && availableSections.includes("gerencia_approvals")) {
 setActiveSection("gerencia_approvals");
 } else if (["mine", "cumpleanos", "compensatorios"].includes(urlTab) && availableSections.includes(urlTab)) {
 setActiveSection(urlTab);
 }
 }, [urlTab, availableSections]);
 const containerClass = "mx-auto flex w-full max-w-7xl flex-col gap-5";

  const renderActiveSection = () => {
    switch (activeSection) {
      case "mine":
        return (
          <Suspense fallback={<SectionLoader label="mis solicitudes" />}>
            <PermisosStatusWidget />
          </Suspense>
        );
      case "compensatorios":
        return (
          <Suspense fallback={<SectionLoader label="feriados trabajados" />}>
            <PermisosCompensatorios isTalentoHumano={isTalentRole} />
          </Suspense>
        );
      case "cumpleanos":
        return (
          <Suspense fallback={<SectionLoader label="día libre por cumpleaños" />}>
            <PermisosCumpleanos />
          </Suspense>
        );
      case "consolidado":
        return (
          <Suspense fallback={<SectionLoader label="consolidado" />}>
            <PermisosConsolidadoView />
          </Suspense>
        );
      case "global":
        return (
          <Suspense fallback={<SectionLoader label="solicitudes globales" />}>
            <PermisosGlobalRequestsWidget />
          </Suspense>
        );
      case "gerencia_album":
        return (
          <Suspense fallback={<SectionLoader label="álbum de colaboradores" />}>
            <PermisosColaboradoresAlbum compact />
          </Suspense>
        );
      case "gerencia_approvals":
        return (
          <Suspense fallback={<SectionLoader label="aprobaciones" />}>
            <AprobacionPermisosView compact={isGerenciaGeneral} />
          </Suspense>
        );
      default:
        return (
          <Suspense fallback={<SectionLoader label="mis solicitudes" />}>
            <PermisosStatusWidget />
          </Suspense>
        );
    }
  };

 const show = (v) => (loadingSummary ? "…" : v);
 return (
 <div className={containerClass}>
 <PageHero
 eyebrow="Talento Humano"
 title="Permisos y vacaciones"
 subtitle="Pide permisos o vacaciones, sigue su aprobación y sube tus justificantes en un solo lugar."
 icon={FiCalendar}
 accents={[FiSun, FiCheckCircle, FiFileText]}
 chips={!isGerenciaGeneral && !loadingSummary ? [{ icon: FiSun, label: `${remainingDays < 0 ? "Déficit" : "Disponibles"}: ${formatVacationDaysHours(Math.abs(remainingDays)).shortText}` }] : []}
 actions={!isGerenciaGeneral ? (
 <HeroButton icon={FiPlus} primary onClick={() => setOpenModal(true)}>{submitted ? "Pedir otro" : "Nueva solicitud"}</HeroButton>
 ) : null}
 />

 {!isGerenciaGeneral && (
 <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
 <StatTile index={0} icon={remainingDays < 0 ? FiAlertTriangle : FiSun} tone={remainingDays < 0 ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"} label={remainingDays < 0 ? "Déficit" : "Disponibles"} value={show(formatVacationDaysHours(Math.abs(remainingDays)).shortText)} hint={remainingDays < 0 ? `−${formatVacationDaysHours(Math.abs(remainingDays)).decimalText}` : (remainingVacationDisplay.decimalText !== remainingVacationDisplay.shortText ? remainingVacationDisplay.decimalText : "Saldo de vacaciones")} />
 <StatTile index={1} icon={FiClock} tone="bg-blue-50 text-blue-600" label="Solicitados" value={show(requestedVacationDisplay.shortText)} hint={requestedVacationDisplay.decimalText !== requestedVacationDisplay.shortText ? requestedVacationDisplay.decimalText : "Este periodo"} />
 <StatTile index={2} icon={FiCheckCircle} tone="bg-emerald-50 text-emerald-600" label="Aprobados" value={show(approvedVacationDisplay.shortText)} hint={approvedVacationDisplay.decimalText !== approvedVacationDisplay.shortText ? approvedVacationDisplay.decimalText : "Este periodo"} />
 <StatTile index={3} icon={FiXCircle} tone="bg-rose-50 text-rose-600" label="Rechazados" value={show(rejectedVacationDisplay.shortText)} hint={rejectedVacationDisplay.decimalText !== rejectedVacationDisplay.shortText ? rejectedVacationDisplay.decimalText : "Este periodo"} />
 <StatTile index={4} icon={FiXCircle} tone="bg-slate-100 text-slate-600" label="Cancelados" value={show(cancelledVacationDisplay.shortText)} hint={cancelledVacationDisplay.decimalText !== cancelledVacationDisplay.shortText ? cancelledVacationDisplay.decimalText : "Este periodo"} />
 </div>
 )}

 {!isGerenciaGeneral && vacationSummary && !loadingSummary && vacationSummary.eligible === false && !vacationSummary.missing_hire_date && (
 <div role="alert" className="flex items-start gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-700">
 <FiAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
 <span>Aún no cumples un año de trabajo. Tus días de vacaciones se acreditan desde{" "}
 <strong>{vacationSummary.eligible_from || "la fecha de aniversario"}</strong>. Puedes pedir vacaciones adelantadas; saldo actual: <strong>{remainingVacationDisplay.text}</strong>.</span>
 </div>
 )}

 {!isGerenciaGeneral && vacationSummary && !loadingSummary && vacationSummary.eligible !== false && remainingDays >= 0 && remainingDays <= 3 && (
 <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
 <FiAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
 <span>Estás cerca de agotar tus vacaciones: te quedan <strong>{formatVacationDaysHours(Math.max(remainingDays, 0)).text}</strong>.</span>
 </div>
 )}

 {!isGerenciaGeneral && vacationSummary && !loadingSummary && remainingDays < 0 && (
 <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
 <FiAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
 <span>Tu saldo de vacaciones es negativo: <strong>{formatVacationDaysHours(Math.abs(remainingDays)).text}</strong>. Consulta con Talento Humano para regularizarlo.</span>
 </div>
 )}

 {!isGerenciaGeneral && vacationSummary?.missing_hire_date && (
 <div role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
 <FiAlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
 <span>Falta registrar tu <strong>fecha de ingreso</strong>. Talento Humano debe completarla para calcular bien tus vacaciones.</span>
 </div>
 )}

 <section className="flex flex-col gap-4">
 {availableSections.length > 1 && (
 <AnimatedTabs
 layoutId="permisos-secciones"
 active={activeSection}
 onChange={setActiveSection}
 tabs={availableSections.map((id) => ({ key: id, label: SECTION_META[id].title, icon: SECTION_META[id].icon }))}
 />
 )}

 {renderActiveSection()}
 </section>

 {!isGerenciaGeneral && (
 <PermisoVacacionModal
 open={openModal}
 onClose={() => setOpenModal(false)}
 onSuccess={handleSuccess}
 />
 )}
 </div>
 );
};

export default PermisosPage;

