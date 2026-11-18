import React from "react";
import {
 FiCheckCircle, FiClock, FiLock, FiAlertTriangle, FiUser, FiChevronDown, FiEye,
 FiActivity, FiClipboard, FiHardDrive, FiLink2, FiBarChart2, FiDollarSign, FiCreditCard, FiFlag,
 FiSend, FiTruck, FiFileText, FiCpu,
} from "react-icons/fi";
import { useAuth } from "../../../../core/auth/AuthContext";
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
 title: "Datos Generales",
 description: "Cliente, contrato y requerimientos basicos",
 icon: FiUser
 },
 {
 id: "lab",
 title: "Entorno Laboratorio",
 description: "Configuracion y operacion del laboratorio",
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
 description: "Seleccion y configuracion de equipos",
 icon: FiHardDrive
 },
 {
 id: "lis",
 title: "Integracion LIS",
 description: "Sistema de informacion laboratorio",
 icon: FiLink2
 },
 {
 id: "determinations",
 title: "Determinaciones",
 description: "Analisis y cuantificaciones",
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
 description: "Cotizacion, precio unitario de la inversion y depreciacion en una sola vista",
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
 description: "Decision final del BC para cierre y continuidad en compras",
 icon: FiFlag
 },
 {
 id: "pricing_lab",
 title: "Cálculo automático (beta)",
 description: "Vista TI paralela para precios calculados desde el Sheet",
 icon: FiCpu
 },
 {
 id: "offer_workspace",
 title: "Oferta Comercial",
 description: "Hoja editable, PDF visible y decision final del comercial creador",
 icon: FiSend
 },
 {
 id: "dispatch_workspace",
 title: "Cantidades Maximas",
 description: "Sincronizacion desde Sheet y control operativo posterior a factibilidad",
 icon: FiTruck
 },
 // Va al final: es solo lectura (resumen de todo lo demas), no un
 // formulario propio -- no tiene sentido que participe del estado
 // completado/pendiente ni que aparezca intercalada entre secciones
 // editables (ver getSectionStatus mas abajo, que la trata aparte).
 {
 id: "consumption_export",
 title: "Resumen",
 description: "Resumen de todo lo registrado en el Business Case hasta este punto",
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
 const roleVisibleSections = roleConfig.visible === "all"
 ? availableSections
 : availableSections.filter(s => roleConfig.visible.includes(s.id));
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
  locked: "Bloqueado",
  completed: "Completado",
  "in-progress": "En curso",
  pending: "Pendiente",
  info: "Solo lectura",
  }[status] || "Pendiente");

  const selectedSectionData = visibleSections.find((section) => section.id === selectedSection);
  const selectedSectionStatus = selectedSectionData
  ? getSectionStatus(selectedSectionData.id)
  : null;

  return (
  <>
  <div className="hidden min-w-0 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-5 lg:sticky lg:top-6 lg:block lg:p-6">
  <div className="space-y-2">
  <div className="mb-4 flex min-w-0 items-center justify-between gap-3 lg:mb-6">
  <h3 className="min-w-0 text-lg font-bold tracking-tight text-gray-900">Secciones</h3>
 </div>

  <div className="grid min-w-0 grid-cols-1 gap-2">
 {visibleSections.map((section) => {
 const status = getSectionStatus(section.id);
 const isSelected = selectedSection === section.id;
 const isReadOnly = !canEditSection(section.id);
 const isDeterminations = section.id === "determinations";
 const countdown = isDeterminations ? getDeterminationsCountdown() : null;
 const needsStatDoc = isDeterminations && determinationsGate?.requiresDocument;
 const statDocReady = isDeterminations && determinationsGate?.documentUploaded;
 const isExpired = isDeterminations && determinationsGate?.isExpired;

 return (
 <button
 key={section.id}
 onClick={() => onSectionSelect(section.id)}
  className={`w-full min-w-0 rounded-xl p-3 text-left transition-all duration-200 ${status.isLocked
 ? "opacity-60 cursor-not-allowed bg-gray-50 border border-gray-100"
 : isSelected
 ? "bg-blue-50 border border-blue-200 shadow-sm ring-1 ring-blue-200"
 : "hover:bg-gray-50 border border-transparent hover:shadow-sm"
 }`}
 >
  <div className="flex min-w-0 items-start gap-3">
 {/* Status icon */}
 <div className={`flex-shrink-0 mt-0.5 ${status.color}`}>
 <status.icon size={18} />
 </div>

 {/* Section content */}
  <div className="min-w-0 flex-1">
  <div className="mb-1 flex min-w-0 flex-wrap items-center gap-2">
 <section.icon size={14} className="shrink-0 text-gray-400" />
  <h4 className={`min-w-0 flex-1 break-words text-sm font-semibold ${status.isLocked ? "text-gray-500" : isSelected ? "text-blue-900" : "text-gray-900"
 }`}>
 {section.label || section.title}
 </h4>
 {(status.isLocked || (isReadOnly && status.status !== "info")) && (
  <FiLock
  size={12}
  className="shrink-0 text-gray-400"
  title={status.isLocked ? "Bloqueado" : "Solo lectura"}
  aria-label={status.isLocked ? "Bloqueado" : "Solo lectura"}
  />
 )}
 {preflowRequired.has(section.id) && (
 <span
 className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-full ${
 preflow?.isExpired
 ? "bg-rose-100 text-rose-700"
 : "bg-indigo-100 text-indigo-700"
 }`}
 title="Seccion requerida para iniciar flujo de compras"
 >
 Preflow
 </span>
 )}
 </div>

  <p className="mb-2 break-words text-xs leading-relaxed text-gray-500 line-clamp-2">
 {section.description}
 </p>

 {sectionCompleteness[section.id] != null && (
 <div className="mb-2">
 <div className="flex items-center justify-between mb-0.5">
 <span className="text-[10px] text-gray-400 font-medium">Completitud</span>
 <span className={`text-[10px] font-semibold ${
   sectionCompleteness[section.id].percent === 100 ? 'text-emerald-600'
   : sectionCompleteness[section.id].percent >= 50 ? 'text-amber-600'
   : 'text-red-500'
 }`}>
 {sectionCompleteness[section.id].percent}%
 </span>
 </div>
 <div className="h-1 w-full rounded-full bg-gray-100">
 <div
 className={`h-1 rounded-full transition-all ${
   sectionCompleteness[section.id].percent === 100 ? 'bg-emerald-500'
   : sectionCompleteness[section.id].percent >= 50 ? 'bg-amber-400'
   : 'bg-red-400'
 }`}
 style={{ width: `${sectionCompleteness[section.id].percent}%` }}
 />
 </div>
 </div>
 )}

 {isDeterminations && (
 <div className="mt-2 flex flex-wrap gap-1.5">
 {needsStatDoc && (
 <span
 className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-full ${
 statDocReady ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
 }`}
 >
 {statDocReady ? "Documento cargado" : "Documento pendiente"}
 </span>
 )}
 {countdown && (
 <span
 className={`text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded-full ${
 isExpired ? "bg-rose-100 text-rose-700" : "bg-sky-100 text-sky-700"
 }`}
 >
 {isExpired ? "Ventana vencida" : `Tiempo ${countdown}`}
 </span>
 )}
 </div>
 )}

 {/* Ownership info */}
 {status.completedBy && (
 <div className="flex items-center gap-1.5 text-xs text-green-600 font-medium bg-green-50 px-2 py-0.5 rounded-full w-fit">
 <FiUser size={10} />
  <span className="break-words">{status.completedBy}</span>
 </div>
 )}

 {status.currentOwner && (
 <div className="flex items-center gap-1.5 text-xs text-yellow-700 font-medium bg-yellow-50 px-2 py-0.5 rounded-full w-fit">
 <FiUser size={10} />
  <span className="break-words">Edit: {status.currentOwner}</span>
 </div>
 )}

 {status.subsectionProgress && (
 <div className="flex items-center gap-1.5 text-xs text-indigo-700 font-medium bg-indigo-50 px-2 py-0.5 rounded-full w-fit">
 <FiLock size={10} />
  <span className="break-words">{status.subsectionProgress} bloqueadas</span>
 </div>
 )}
 </div>
 </div>
 </button>
 );
 })}
 </div>
  </div>
  </div>

  <div className="sticky top-2 z-20 min-w-0 lg:hidden">
  <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
  <div className="mb-2 flex items-center justify-between gap-3">
  <div className="min-w-0">
  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-gray-400">Seccion activa</p>
  <p className="mt-1 truncate text-xs text-gray-500">{visibleSections.length} secciones disponibles</p>
  </div>
  {selectedSectionStatus && (
  <span className={`flex shrink-0 items-center gap-1.5 text-xs font-semibold ${selectedSectionStatus.color}`}>
  <selectedSectionStatus.icon size={14} />
  {getStatusLabel(selectedSectionStatus.status)}
  </span>
  )}
  </div>
  <button
  type="button"
  onClick={() => setMobileOpen(true)}
  className="flex w-full min-w-0 items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 px-3 py-3 text-left transition-colors hover:bg-blue-100"
  aria-label="Abrir secciones del Business Case"
  >
  <span className="shrink-0 rounded-lg bg-white p-2 text-blue-700 shadow-sm">
  {React.createElement(selectedSectionData?.icon || FiClipboard, { size: 16 })}
  </span>
  <span className="min-w-0 flex-1">
  <span className="block truncate text-sm font-semibold text-blue-950">
  {selectedSectionData?.label || selectedSectionData?.title || "Selecciona una seccion"}
  </span>
  <span className="mt-0.5 block truncate text-xs text-blue-700">
  {selectedSectionData?.description || "Navega por los apartados del caso"}
  </span>
  </span>
  <FiChevronDown className="shrink-0 text-blue-700" size={18} />
  </button>
  </div>
  </div>

  <Modal
  open={mobileOpen}
  onClose={() => setMobileOpen(false)}
  closeOnBackdrop
  title="Secciones del Business Case"
  maxWidth="max-w-xl"
  >
  <div className="grid gap-2">
  {visibleSections.map((section) => {
  const status = getSectionStatus(section.id);
  const isSelected = selectedSection === section.id;
  const isReadOnly = !canEditSection(section.id);
  const StatusIcon = status.icon;
  return (
  <button
  key={section.id}
  type="button"
  onClick={() => {
  onSectionSelect(section.id);
  setMobileOpen(false);
  }}
  className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 text-left transition-colors ${isSelected
  ? "border-blue-200 bg-blue-50"
  : "border-gray-100 bg-white hover:border-blue-100 hover:bg-gray-50"
  }`}
  >
  <StatusIcon className={`shrink-0 ${status.color}`} size={18} />
  <span className="min-w-0 flex-1">
  <span className={`block break-words text-sm font-semibold ${isSelected ? "text-blue-900" : "text-gray-900"}`}>
  {section.label || section.title}
  </span>
  <span className="mt-0.5 block break-words text-xs text-gray-500">{section.description}</span>
  </span>
  <span className="flex shrink-0 flex-col items-end gap-1">
  <span className={`text-[10px] font-semibold uppercase ${status.color}`}>
  {getStatusLabel(status.status)}
  </span>
  {isReadOnly && status.status !== "info" && <FiLock size={10} className="text-gray-400" aria-label="Solo lectura" />}
  </span>
  </button>
  );
  })}
  </div>
  </Modal>
  </>
  );
};

export default SectionNavigator;
