import React from "react";
import {
 FiCheckCircle, FiClock, FiLock, FiAlertTriangle, FiUser, FiChevronDown, FiEye,
 FiActivity, FiClipboard, FiHardDrive, FiLink2, FiBarChart2, FiDollarSign, FiCreditCard, FiFlag,
 FiSend, FiTruck, FiFileText, FiCpu, FiZap,
} from "react-icons/fi";
import { useAuth } from "../../../../core/auth/AuthContext";
import { ownerToLabel } from "../../../../core/utils/businessCaseFlowState";
import Modal from "../../../../core/ui/components/Modal";
import {
 canRoleEditSection,
 resolveRoleSectionConfig,
} from "./roleSectionConfig";

const SectionNavigator = ({
 selectedSection,
 uiGuidance,
 onSectionSelect,
 sectionCompleteness = {}
}) => {
  const { user } = useAuth();
  const [, setNowTick] = React.useState(Date.now());
  const [mobileOpen, setMobileOpen] = React.useState(false);
 const userRole = String(user?.role || "").trim().toLowerCase().replace(/[\s-]+/g, "_");

 const { sectionOwnership } = uiGuidance;
 const { rules } = sectionOwnership;
 const preflow = uiGuidance?.preflow || null;
 const preflowRequired = new Set(preflow?.requiredSections || []);

 // Get role config, default to showing all if role not found
 const roleConfig = resolveRoleSectionConfig(userRole);
 const determinationsGate = uiGuidance?.workspaceData?.determinations_gate || null;

 // Full section list
 const allSections = [
 {
 id: "general",
 title: "Datos generales",
 description: "Cliente, contrato y requerimientos básicos",
 icon: FiUser
 },
 {
 id: "lab",
 title: "Entorno del laboratorio",
 description: "Configuración y operación del laboratorio",
 icon: FiActivity
 },
 {
 id: "requirement",
 title: "Condiciones del BC",
 description: "Plazos, entregas y observaciones clave",
 icon: FiClipboard
 },
 {
 id: "equipment",
 title: "Equipamiento",
 description: "Selección y configuración de equipos",
 icon: FiHardDrive
 },
 {
 id: "lis",
 title: "Integración LIS",
 description: "Sistema de información del laboratorio",
 icon: FiLink2
 },
 {
 id: "determinations",
 title: "Determinaciones",
 description: "Pruebas, controles, calibradores y materiales",
 icon: FiBarChart2
 },
 {
 id: "investments",
 title: "Inversiones",
 description: "Costos adicionales y presupuestos",
 icon: FiDollarSign
 },
 // BC-12: estas dos secciones ya estaban soportadas en roleSectionConfig.js
 // y SectionContent.jsx (solo jefe_operaciones/jefe_financiero editan, cada
 // uno su clase), pero nunca se agregaron aqui -- por eso nunca aparecian en
 // el sidebar aunque el backend/permiso ya las dejara editar.
 {
 id: "investment_values",
 title: "Precios de inversiones",
 label: "Precios de inversiones",
 description: "Cotización, precio unitario y depreciación en una sola vista",
 icon: FiCreditCard
 },
 {
 id: "investment_values_fin",
 hidden: true,
 title: "Precios — Inversiones Financieras",
 description: "Precio unitario de servicios y mano de obra del carrito (solo Jefe Financiero)",
 icon: FiCreditCard
 },
 {
 id: "feasibility",
 title: "Factibilidad",
 description: "Decisión final del caso y paso a compras",
 icon: FiFlag
 },
 {
 id: "pricing_lab",
 title: "Cálculo automático (beta)",
 description: "Vista de TI con precios calculados desde la hoja",
 icon: FiCpu
 },
 {
 id: "offer_workspace",
 title: "Oferta comercial",
 description: "Hoja editable, PDF y decisión del comercial que creó el caso",
 icon: FiSend
 },
 {
 id: "dispatch_workspace",
 title: "Cantidades máximas",
 description: "Topes de entrega desde la hoja, después de la factibilidad",
 icon: FiTruck
 },
 // Va al final: es solo lectura (resumen de todo lo demas), no un
 // formulario propio -- no tiene sentido que participe del estado
 // completado/pendiente ni que aparezca intercalada entre secciones
 // editables (ver getSectionStatus mas abajo, que la trata aparte).
 {
 id: "consumption_export",
 title: "Resumen",
 description: "Todo lo registrado en el caso hasta ahora",
 icon: FiFileText
 },
 ];

 // Filter sections based on role
 // pricing_lab es deliberadamente mas estricto que visible="all": durante
 // construccion ni admin ni otro rol debe descubrir la seccion por el sidebar.
 const availableSections = allSections.filter((section) => (
 !section.hidden && (
 section.id !== "pricing_lab" || ["jefe_ti", "jefe_de_ti"].includes(userRole)
 )
 ));
 // actingRole: backoffice_comercial por rol adicional en BC privado suma sus secciones; la oferta
 // se lista si el backend deja verla (se filtra abajo por canViewOfferWorkspace).
 const actingConfig = uiGuidance?.permissions?.actingRole
 ? resolveRoleSectionConfig(uiGuidance.permissions.actingRole)
 : null;
 const isRoleVisible = (config, id) => config?.visible === "all" || (Array.isArray(config?.visible) && config.visible.includes(id));
 const roleVisibleSections = availableSections.filter((s) => (
 isRoleVisible(roleConfig, s.id)
 || isRoleVisible(actingConfig, s.id)
 || (s.id === "offer_workspace" && uiGuidance?.permissions?.canViewOfferWorkspace === true)
 ));
 // BC cerrado no factible: solo el Resumen queda navegable, sin importar el rol.
 const isClosedNoFactible = uiGuidance?.workflowState?.currentStage === "cerrado_no_factible";
 const visibleSectionsBase = isClosedNoFactible
 ? availableSections.filter((s) => s.id === "consumption_export")
 : roleVisibleSections;
 const visibleSections = visibleSectionsBase.filter((section) => {
 if (section.id !== "offer_workspace") return true;
 return uiGuidance?.permissions?.canViewOfferWorkspace === true;
 });

 // Check if section is editable by current role
 const canEditSection = (sectionId) => {
 if (sectionId === "investments") {
 const investmentRule = rules?.investments || {};
 const investmentMetadata = investmentRule?.metadata || {};
 const explicitCanEditInvestments = uiGuidance?.permissions?.canEditInvestments;
 if (explicitCanEditInvestments !== undefined) return explicitCanEditInvestments === true;
 return investmentRule?.canUserEdit !== false
 && (
 investmentMetadata?.requires_stat_document !== true
 || investmentMetadata?.stat_document_uploaded === true
 );
 }
 if (sectionId === "determinations") {
 return uiGuidance?.permissions?.canEditDeterminations === true;
 }
 if (sectionId === "offer_workspace") {
 return (
 uiGuidance?.permissions?.canManageOfferWorkspace === true
 || uiGuidance?.permissions?.canDecideOfferWorkspace === true
 );
 }
 if (sectionId === "dispatch_workspace") {
 // Mismo patron que investments/determinations/offer_workspace arriba:
 // dispatch_workspace tiene reglas propias post-factibilidad en el
 // backend (businessCase.controller.js: solo editable si isFeasibleDecision
 // es true, y siempre false antes de decidir factibilidad) -- el mapa
 // estatico de roleSectionConfig no sabe nada de eso, asi que sin este
 // caso especial la barra lateral podia marcar la seccion como editable
 // por rol aunque el BC ni siquiera tuviera decision de factibilidad.
 return rules?.dispatch_workspace?.canUserEdit === true;
 }
 // canUserEdit del backend es true por defecto (no mira el rol): solo su
 // false (seccion bloqueada/cerrada) es concluyente; el resto lo decide el rol.
 if (rules?.[sectionId]?.canUserEdit === false) return false;
 return canRoleEditSection(roleConfig, sectionId);
 };

 React.useEffect(() => {
 const timer = setInterval(() => {
 setNowTick(Date.now());
 }, 60 * 1000);
 return () => clearInterval(timer);
 }, []);

 const getDeterminationsCountdown = () => {
 if (!determinationsGate?.deadlineAt) return null;
 const deadline = new Date(determinationsGate.deadlineAt);
 if (Number.isNaN(deadline.getTime())) return null;
 const ms = deadline.getTime() - Date.now();
 if (ms <= 0) return "Vencido";
 const hours = Math.floor(ms / (1000 * 60 * 60));
 const minutes = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
 return `${hours}h ${minutes}m`;
 };

 const getSectionStatus = (sectionId) => {
 // Resumen es solo lectura: nunca "completado" ni "pendiente", no aplica.
 if (sectionId === "consumption_export" || sectionId === "pricing_lab") {
 return { status: "info", icon: FiEye, color: "text-gray-400" };
 }
 // Determinaciones tiene su propio lock por subseccion (reactivos/controles/
 // calibradores/materiales, en determinations_gate.sectionLocks) ademas del
 // lock de seccion completa de BusinessCaseDataOwnership -- este sidebar
 // nunca lo leia, asi que un BC con 2 de 4 subsecciones bloqueadas se veia
 // igual que uno sin ninguna ("En curso", sin mas detalle).
 const determinationsSubsectionProgress = sectionId === "determinations" && determinationsGate?.sectionLocks
 ? (() => {
 const keys = ["reactivos", "controles", "calibradores", "materiales"];
 const locked = keys.filter((key) => determinationsGate.sectionLocks[key]).length;
 return locked > 0 && locked < keys.length ? `${locked}/${keys.length} subsecciones` : null;
 })()
 : null;
 const rule = sectionId === "investment_values"
 ? {
 ...(rules.investment_values_fin || {}),
 isCompleted: Boolean(rules.investment_values_fin?.isCompleted),
 isLocked: Boolean(rules.investment_values_op?.isLocked || rules.investment_values_fin?.isLocked),
 currentOwner: rules.investment_values_fin?.currentOwner || rules.investment_values_op?.currentOwner || null,
 completedBy: rules.investment_values_fin?.completedBy || rules.investment_values_op?.completedBy || null,
 completedAt: rules.investment_values_fin?.completedAt || rules.investment_values_op?.completedAt || null,
 }
 : rules[sectionId];
 const isLocked = Boolean(rule?.isLocked);

 // Priority: locked > completed > in-progress > pending
 // (el estado "observed" se elimino: dependia de observationData, que el
 // backend siempre envia null -- ver getUIGuidance en businessCase.controller.js.
 // No hay ningun flujo real que produzca observaciones por seccion hoy.)
 if (isLocked && !rule?.isCompleted) {
 return {
 status: "locked",
 icon: FiLock,
 color: "text-gray-400",
 isLocked: true,
 subsectionProgress: determinationsSubsectionProgress,
 };
 }

 if (!rule) return { status: "pending", icon: FiClock, color: "text-gray-400", subsectionProgress: determinationsSubsectionProgress };

 if (rule.isCompleted) {
 return {
 status: "completed",
 icon: FiCheckCircle,
 color: "text-green-600",
 completedBy: rule.completedBy,
 completedAt: rule.completedAt
 };
 }

 if (rule.currentOwner) {
 return {
 status: "in-progress",
 icon: FiAlertTriangle,
 color: "text-yellow-600",
 currentOwner: rule.currentOwner,
 subsectionProgress: determinationsSubsectionProgress,
 };
 }

  return { status: "pending", icon: FiClock, color: "text-gray-400", subsectionProgress: determinationsSubsectionProgress };
  };

  const getStatusLabel = (status) => ({
  locked: "Bloqueada",
  completed: "Completada",
  "in-progress": "En curso",
  pending: "Pendiente",
  info: "Solo lectura",
  }[status] || "Pendiente");

  // Tono por estado (paleta clara): completada emerald, en curso amber, te toca blue, resto slate.
  const STATUS_TONE = {
  completed: { chip: "bg-emerald-50 text-emerald-600", pill: "bg-emerald-50 text-emerald-700" },
  "in-progress": { chip: "bg-amber-50 text-amber-600", pill: "bg-amber-50 text-amber-700" },
  locked: { chip: "bg-slate-100 text-slate-500", pill: "bg-slate-100 text-slate-600" },
  info: { chip: "bg-sky-50 text-sky-600", pill: "bg-sky-50 text-sky-700" },
  pending: { chip: "bg-slate-100 text-slate-500", pill: "bg-slate-100 text-slate-600" },
  };
  const isYourTurn = (sectionId, status) => !status.isLocked && status.status !== "completed" && status.status !== "info" && canEditSection(sectionId);

  const selectedSectionData = visibleSections.find((section) => section.id === selectedSection);
  const selectedSectionStatus = selectedSectionData ? getSectionStatus(selectedSectionData.id) : null;
  const completedCount = visibleSections.filter((s) => getSectionStatus(s.id).status === "completed").length;

  const renderSectionButton = (section, index, { onPick, compact = false } = {}) => {
  const status = getSectionStatus(section.id);
  const isSelected = selectedSection === section.id;
  const isReadOnly = !canEditSection(section.id);
  const yourTurn = isYourTurn(section.id, status);
  const tone = STATUS_TONE[status.status] || STATUS_TONE.pending;
  const isDeterminations = section.id === "determinations";
  const countdown = isDeterminations ? getDeterminationsCountdown() : null;
  const needsStatDoc = isDeterminations && determinationsGate?.requiresDocument;
  const statDocReady = isDeterminations && determinationsGate?.documentUploaded;
  const isExpired = isDeterminations && determinationsGate?.isExpired;
  const completeness = sectionCompleteness[section.id];

  return (
  <button
  key={section.id}
  type="button"
  onClick={() => onPick(section.id)}
  aria-current={isSelected ? "step" : undefined}
  title={status.isLocked ? "Sección bloqueada: se abre cuando termine la etapa anterior" : isReadOnly && status.status !== "info" ? "Puedes verla, pero tu rol no la edita" : undefined}
  className={`flex w-full min-w-0 items-start gap-3 rounded-2xl border p-3 text-left transition ${
  isSelected
  ? "border-blue-200 bg-blue-50/70 ring-1 ring-blue-100"
  : status.isLocked
  ? "border-slate-100 bg-slate-50/60"
  : "border-transparent hover:border-slate-200 hover:bg-slate-50"
  }`}
  >
  <span className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${yourTurn ? "bg-blue-50 text-blue-600" : tone.chip}`}>
  {status.status === "completed" ? <FiCheckCircle size={18} aria-hidden="true" /> : status.isLocked ? <FiLock size={16} aria-hidden="true" /> : <section.icon size={18} aria-hidden="true" />}
  <span className="absolute -left-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border border-white bg-white px-1 text-[11px] font-semibold text-slate-600 shadow-sm">{index + 1}</span>
  </span>
  <span className="min-w-0 flex-1">
  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
  <span className={`min-w-0 break-words text-sm font-semibold ${isSelected ? "text-blue-800" : status.isLocked ? "text-slate-500" : "text-slate-900"}`}>
  {section.label || section.title}
  </span>
  {yourTurn ? (
  <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-xs font-semibold text-white">
  <FiZap size={12} aria-hidden="true" /> Te toca
  </span>
  ) : (
  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone.pill}`}>{getStatusLabel(status.status)}</span>
  )}
  </span>
  {!compact && <span className="mt-0.5 block break-words text-xs leading-5 text-slate-600 line-clamp-2">{section.description}</span>}

  {completeness != null && (
  <span className="mt-2 flex items-center gap-2">
  <span className="h-1.5 flex-1 rounded-full bg-slate-100">
  <span
  className={`block h-1.5 rounded-full ${completeness.percent === 100 ? "bg-emerald-500" : completeness.percent >= 50 ? "bg-amber-400" : "bg-rose-400"}`}
  style={{ width: `${completeness.percent}%` }}
  />
  </span>
  <span className="text-xs font-semibold text-slate-600">{completeness.percent}%</span>
  </span>
  )}

  {(preflowRequired.has(section.id) || needsStatDoc || countdown || status.completedBy || status.currentOwner || status.subsectionProgress || (isReadOnly && status.status !== "info" && !status.isLocked)) && (
  <span className="mt-2 flex flex-wrap gap-1.5">
  {preflowRequired.has(section.id) && (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${preflow?.isExpired ? "bg-rose-50 text-rose-700" : "bg-indigo-50 text-indigo-700"}`} title="Necesaria para iniciar el flujo de compras">
  Requerida para compras
  </span>
  )}
  {needsStatDoc && (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statDocReady ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
  {statDocReady ? "Documento cargado" : "Falta el documento"}
  </span>
  )}
  {countdown && (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${isExpired ? "bg-rose-50 text-rose-700" : "bg-sky-50 text-sky-700"}`}>
  {isExpired ? "Plazo vencido" : `Quedan ${countdown}`}
  </span>
  )}
  {status.completedBy && (
  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
  <FiUser size={12} aria-hidden="true" /> <span className="break-all">{status.completedBy}</span>
  </span>
  )}
  {status.currentOwner && (
  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
  <FiUser size={12} aria-hidden="true" /> <span className="break-all">Editando: {ownerToLabel(status.currentOwner)}</span>
  </span>
  )}
  {status.subsectionProgress && (
  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
  <FiLock size={12} aria-hidden="true" /> {status.subsectionProgress} cerradas
  </span>
  )}
  {isReadOnly && status.status !== "info" && !status.isLocked && (
  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
  <FiEye size={12} aria-hidden="true" /> Solo lectura
  </span>
  )}
  </span>
  )}
  </span>
  </button>
  );
  };

  return (
  <>
  <nav aria-label="Secciones del Business Case" className="hidden min-w-0 rounded-3xl border border-slate-200 bg-white lg:sticky lg:top-6 lg:block">
  <header className="border-b border-slate-100 px-5 py-4">
  <h2 className="text-base font-semibold text-slate-900">Secciones</h2>
  <p className="text-xs text-slate-600">{completedCount} de {visibleSections.length} completadas</p>
  </header>
  <div className="grid min-w-0 grid-cols-1 gap-1.5 p-3">
  {visibleSections.map((section, index) => renderSectionButton(section, index, { onPick: onSectionSelect }))}
  </div>
  </nav>

  <div className="sticky top-2 z-20 min-w-0 lg:hidden">
  <button
  type="button"
  onClick={() => setMobileOpen(true)}
  className="flex min-h-[56px] w-full min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm transition hover:bg-slate-50"
  aria-label="Cambiar de sección del Business Case"
  >
  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
  {React.createElement(selectedSectionData?.icon || FiClipboard, { size: 18, "aria-hidden": true })}
  </span>
  <span className="min-w-0 flex-1">
  <span className="block text-xs text-slate-600">
  Sección {Math.max(1, visibleSections.findIndex((s) => s.id === selectedSection) + 1)} de {visibleSections.length}
  {selectedSectionStatus ? ` · ${getStatusLabel(selectedSectionStatus.status)}` : ""}
  </span>
  <span className="block truncate text-sm font-semibold text-slate-900">
  {selectedSectionData?.label || selectedSectionData?.title || "Elige una sección"}
  </span>
  </span>
  <span className="shrink-0 text-xs font-semibold text-blue-700">Cambiar</span>
  <FiChevronDown className="shrink-0 text-blue-700" size={16} aria-hidden="true" />
  </button>
  </div>

  <Modal
  open={mobileOpen}
  onClose={() => setMobileOpen(false)}
  closeOnBackdrop
  title="Secciones del Business Case"
  maxWidth="max-w-xl"
  >
  <p className="mb-3 text-xs text-slate-600">{completedCount} de {visibleSections.length} completadas</p>
  <div className="grid gap-1.5">
  {visibleSections.map((section, index) => renderSectionButton(section, index, {
  compact: true,
  onPick: (id) => { onSectionSelect(id); setMobileOpen(false); },
  }))}
  </div>
  </Modal>
  </>
  );
};

export default SectionNavigator;
