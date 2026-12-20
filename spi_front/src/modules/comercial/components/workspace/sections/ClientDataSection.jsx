import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { FiCheckCircle, FiChevronDown, FiUsers } from "react-icons/fi";
import { useParams } from "react-router-dom";
import api from "../../../../../core/api";
import { useUI } from "../../../../../core/ui/UIContext";
import { useAuth } from "../../../../../core/auth/AuthContext";
import SectionEditorBadge from "../SectionEditorBadge";
import LocationManager from "../../LocationManager";
import ProvinciaCiudadInput from "../../../../../components/ProvinciaCiudadInput";
import { useAutoEditSection } from "../BusinessCaseWorkspaceContext";

const SECTION_FIELDS = {
 general: [
 "client",
 "locationId",
 "clientType",
 "contractingEntity",
 "provinceCity",
 "processCode",
 "contractObject",
 "contractObjectType",
 "smartObjective",
 "referentialBudget",
 "maxTradeInPercent",
 "notes",
 ],
};

const SECTION_ORDER = ["general"];

// Mismos roles que ya autoriza el backend en POST /sections/:section/unlock
// (businessCase.routes.js) -- unico camino para reabrir "general" una vez
// que comercial guardo y quedo bloqueada automaticamente.
// Asesores: el backend (clients.service ensureClientAccess) responde 403 al
// abrir sedes de un cliente asignado a otro asesor -- se avisa antes de elegirlo.
const ADVISOR_ROLES = new Set(["comercial", "asesor_comercial", "analista_comercial"]);
const GENERAL_REOPEN_ROLES = new Set(["acp_comercial", "backoffice", "backoffice_comercial", "jefe_comercial"]);
const CONTRACT_OBJECT_TYPE_OPTIONS = [
 { value: "TODO COMPRADO", label: "TODO COMPRADO" },
 { value: "DETERMINACION", label: "DETERMINACION" },
 { value: "DETERMINACION EFECTIVA", label: "DETERMINACION EFECTIVA" },
];

const normalizeText = (value) => String(value || "").trim().toLowerCase();

const getClientLabel = (client) =>
 client?.nombre ||
 client?.commercial_name ||
 client?.name ||
 client?.display_name ||
 client?.email ||
 client?.identificador ||
 client?.id ||
 "Cliente";

const getClientAssignmentSummary = (client, currentUserEmail) => {
 const details = Array.isArray(client?.assignment_details) ? client.assignment_details : [];
 const activeDetails = details.filter((item) => item && item.is_active !== false);
 if (!activeDetails.length) {
 return { label: "Sin asignar", tone: "slate" };
 }

 const myEmail = String(currentUserEmail || "").trim().toLowerCase();
 const isAssignedToMe = myEmail && activeDetails.some(
 (item) => String(item?.assigned_to_email || "").toLowerCase() === myEmail,
 );

 if (isAssignedToMe) {
 return { label: "Tu cliente", tone: "emerald" };
 }

 const names = activeDetails
 .map((item) => item?.assigned_to_name || item?.assigned_to_email || "")
 .map((value) => String(value || "").trim())
 .filter(Boolean);

 return {
 label: names.length ? `Asignado a ${names[0]}` : "Asignado",
 tone: "amber",
 };
};

const toCleanText = (value) => {
 const normalized = String(value || "").trim();
 return normalized || "";
};

const resolveProvinceCityFromClient = (client) => {
 if (!client || typeof client !== "object") return "";

 // Prefer explicit shipping fields, then fall back to other known variants.
 const province =
 toCleanText(client?.shipping_province) ||
 toCleanText(client?.establishment_province) ||
 toCleanText(client?.provincia) ||
 toCleanText(client?.province);
 const city =
 toCleanText(client?.shipping_city) ||
 toCleanText(client?.establishment_city) ||
 toCleanText(client?.ciudad) ||
 toCleanText(client?.city);

 return [province, city].filter(Boolean).join(", ");
};

const resolveProvinceCityFromLocation = (location) => {
 if (!location || typeof location !== "object") return "";
 const province = toCleanText(location?.province);
 const city = toCleanText(location?.city);
 return [province, city].filter(Boolean).join(", ");
};

const getLocationLabel = (location) => {
 if (!location || typeof location !== "object") return "";
 const provinceCity = resolveProvinceCityFromLocation(location);
 const name = toCleanText(location?.name);
 if (name && provinceCity) return `${name} - ${provinceCity}`;
 return name || provinceCity || toCleanText(location?.address) || "Sede";
};

const normalizeClientType = (value) => {
 const normalized = String(value || "").trim().toLowerCase();
 if (["persona_natural", "natural", "pn"].includes(normalized)) return "persona_natural";
 if (["persona_juridica", "juridica", "jurídica", "pj", "sub_distribuidor"].includes(normalized)) {
 return "persona_juridica";
 }
 return "";
};

const isPublicPurchaseType = (value) => {
 const normalized = String(value || "").trim().toLowerCase();
 return normalized.includes("public");
};

const isKnownPrivateContractObject = (value) =>
 CONTRACT_OBJECT_TYPE_OPTIONS.some((option) => option.value === String(value || "").trim());

const AccordionSection = ({
 id,
 title,
 description,
 isOpen,
 onToggle,
 statusBadge,
 children,
 onInteraction,
}) => (
 <div
 className="overflow-hidden rounded-3xl border border-slate-200 bg-white"
 onFocusCapture={() => onInteraction?.(id)}
 >
 <button
 type="button"
 onClick={() => onToggle(id)}
 aria-expanded={isOpen}
 aria-controls={`section-panel-${id}`}
 className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-200 sm:px-5"
 >
 <div className="min-w-0 flex-1">
 <p className="text-base font-semibold text-slate-900">{title}</p>
 {description && <p className="mt-0.5 text-sm text-slate-600">{description}</p>}
 {statusBadge && <div className="mt-2 sm:hidden">{statusBadge}</div>}
 </div>
 <div className="flex shrink-0 items-center gap-2 sm:gap-3">
 {statusBadge && <div className="hidden sm:block">{statusBadge}</div>}
 <div className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-200 ${isOpen ? "bg-blue-50 text-blue-600 rotate-180" : "bg-slate-100 text-slate-600"}`}>
 <FiChevronDown size={16} />
 </div>
 </div>
 </button>
 <div
 id={`section-panel-${id}`}
 className={`transition-all duration-300 ease-in-out ${isOpen ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"} overflow-hidden`}
 >
 <div className="px-4 sm:px-5 pb-5 pt-0">{children}</div>
 </div>
 </div>
);

const ClientDataSection = ({
 businessCase,
 uiGuidance,
 permissions = {},
 ownership = {},
 onSave = () => {}
}) => {
 const { id: bcId } = useParams();
 const { showToast, showLoader, hideLoader } = useUI();
 const { user: currentUser } = useAuth();
 const [clients, setClients] = useState([]);
 const [loadingClients, setLoadingClients] = useState(false);
 const [saving, setSaving] = useState(false);
 const [loading, setLoading] = useState(true);
 const [isEditing, setIsEditing] = useState(false);
 useAutoEditSection("general", () => setIsEditing(true));

 const [showClientDropdown, setShowClientDropdown] = useState(false);
 const [filteredClients, setFilteredClients] = useState([]);
 const [isClientInputFocused, setIsClientInputFocused] = useState(false);
 const [, setShowLocationDropdown] = useState(false);
 const [, setFilteredLocations] = useState([]);
 const [isNewClient, setIsNewClient] = useState(false);
 const [clientLocations, setClientLocations] = useState([]);
 const [selectedLocation, setSelectedLocation] = useState(null);

 // Explicit state for selected client to handle async reconciliation
 const [selectedClient, setSelectedClient] = useState(null);
 const fallbackBusinessCase = useMemo(() => uiGuidance?.businessCase || null, [uiGuidance?.businessCase]);
 const bcPurchaseType = businessCase?.bc_purchase_type || fallbackBusinessCase?.bc_purchase_type || "";
 const startedAsPublic = isPublicPurchaseType(bcPurchaseType);
 const originLabel = startedAsPublic ? "Compra publica" : "Compra privada";

 const defaultValues = useMemo(() => ({}), []);

 const {
 register,
 handleSubmit,
 watch,
 reset,
 setValue,
 formState: { errors },
 } = useForm({ defaultValues });

 const [naFields, setNaFields] = useState({});
const watchClient = watch("client");
const watchLocationId = watch("locationId");
const watchClientType = watch("clientType");
const watchProvinceCity = watch("provinceCity");
 const selectedClientLabel = selectedClient ? normalizeText(getClientLabel(selectedClient)) : "";
 const [openSections, setOpenSections] = useState(() =>
 SECTION_ORDER.reduce((acc, id) => {
 acc[id] = true;
 return acc;
 }, {}),
 );

 const initializeForm = useCallback(() => {
 if (!bcId) return;

 try {
 const metadata =
 businessCase?.modern_bc_metadata ||
 fallbackBusinessCase?.modern_bc_metadata ||
 {};
 const metadataGeneral =
 metadata?.general_data && typeof metadata.general_data === "object"
 ? metadata.general_data
 : {};
 const savedLocationId =
  businessCase?.client_location_id ||
  fallbackBusinessCase?.client_location_id ||
  metadata.client_location_id ||
  metadataGeneral.client_location_id ||
  "";
 const initialData = {
 client:
 businessCase?.client_name ||
 fallbackBusinessCase?.client_name ||
 "",
 clientType:
 startedAsPublic
 ? "persona_juridica"
 : normalizeClientType(
 businessCase?.clientType ||
 fallbackBusinessCase?.clientType ||
 metadata.clientType ||
 metadataGeneral.clientType ||
 "",
 ),
 contractingEntity:
 businessCase?.contractingEntity ||
 fallbackBusinessCase?.contractingEntity ||
 metadata.contractingEntity ||
 metadataGeneral.contractingEntity ||
 "",
 provinceCity:
 businessCase?.provinceCity ||
 fallbackBusinessCase?.provinceCity ||
 metadata.provinceCity ||
 metadataGeneral.provinceCity ||
 "",
 processCode:
 businessCase?.processCode ||
 businessCase?.process_code ||
 fallbackBusinessCase?.processCode ||
 fallbackBusinessCase?.process_code ||
 "",
 contractObject:
 businessCase?.contractObject ||
 businessCase?.contract_object ||
 fallbackBusinessCase?.contractObject ||
 fallbackBusinessCase?.contract_object ||
 "",
 contractObjectType:
 businessCase?.contract_object_type ||
 fallbackBusinessCase?.contract_object_type ||
 metadata.contract_object_type ||
 metadataGeneral.contract_object_type ||
 (isKnownPrivateContractObject(
  businessCase?.contractObject ||
  businessCase?.contract_object ||
  fallbackBusinessCase?.contractObject ||
  fallbackBusinessCase?.contract_object,
 )
  ? (businessCase?.contractObject || businessCase?.contract_object || fallbackBusinessCase?.contractObject || fallbackBusinessCase?.contract_object)
  : ""),
 smartObjective:
 businessCase?.smart_objective ||
 fallbackBusinessCase?.smart_objective ||
 metadata.smart_objective ||
 metadata.smartObjective ||
 metadataGeneral.smart_objective ||
 metadataGeneral.smartObjective ||
 "",
 referentialBudget:
 metadata.referential_budget ??
 metadataGeneral.referential_budget ??
 businessCase?.bc_equipment_cost ??
 fallbackBusinessCase?.bc_equipment_cost ??
 "",
 maxTradeInPercent:
 metadata.max_trade_in_percent ??
 metadataGeneral.max_trade_in_percent ??
 "",
 notes:
 businessCase?.notes ||
 fallbackBusinessCase?.notes ||
 metadata.notes ||
 metadataGeneral.notes ||
 "",
 locationId: savedLocationId ? String(savedLocationId) : "",
 };

 reset(initialData);
 } catch (err) {
 showToast("Error inicializando formulario", "error");
 console.error("Error initializing form:", err);
 } finally {
 setLoading(false);
 }
 }, [
 bcId,
 businessCase,
 fallbackBusinessCase,
 reset,
 showToast,
 startedAsPublic,
 ]);

 const sectionHasErrors = (sectionId) =>
 SECTION_FIELDS[sectionId]?.some((field) => Boolean(errors[field])) ?? false;

 const toggleSection = (sectionId) => {
 setOpenSections((prev) => ({ ...prev, [sectionId]: !prev[sectionId] }));
 };

 const handleSectionInteraction = (sectionId) => {
 setOpenSections((prev) => {
 if (prev[sectionId]) return prev;
 return { ...prev, [sectionId]: true };
 });
 };

 // Mismos campos con `required` en register() (client, clientType, smartObjective).
 const requiredFilled = [watchClient, watchClientType, watch("smartObjective")]
 .every((value) => String(value ?? "").trim() !== "");

 const renderStatusBadge = (sectionId) => {
 const hasError = sectionHasErrors(sectionId);
 const [cls, label] = hasError
 ? ["bg-rose-50 text-rose-600", "Requiere atención"]
 : requiredFilled
 ? ["bg-emerald-50 text-emerald-600", "Listo"]
 : ["bg-amber-50 text-amber-700", "Faltan datos obligatorios"];
 return <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>{label}</span>;
 };

 const toggleNA = (field) => {
 setNaFields((prev) => {
 const next = { ...prev, [field]: !prev[field] };
 setValue(field, next[field] ? "N/A" : "", { shouldDirty: true });
 return next;
 });
 };

 const isNA = (field) => Boolean(naFields[field]);

 const renderNAButton = (field) => (
 <button
 type="button"
 onClick={() => toggleNA(field)}
 aria-pressed={isNA(field)}
 title={isNA(field) ? "Quitar No aplica" : "Marcar como No aplica"}
 className={`min-h-[40px] rounded-full border px-3 text-xs font-semibold transition active:scale-[0.97] sm:min-h-[28px] ${isNA(field) ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
 >
 N/A
 </button>
 );

 const naInputClass = (field) =>
 `w-full border rounded-xl px-4 py-2.5 transition-all outline-none ${
 isNA(field) 
 ? "bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed" 
 : "bg-white border-slate-200 focus:ring-2 focus:ring-blue-100 focus:border-blue-300 text-slate-900 placeholder-slate-400"
 }`;

 useEffect(() => {
 initializeForm();
 }, [initializeForm]);

 useEffect(() => {
 SECTION_ORDER.forEach((sectionId) => {
 const hasError = SECTION_FIELDS[sectionId]?.some((field) => Boolean(errors[field]));
 if (hasError) {
 setOpenSections((prev) => {
 if (prev[sectionId]) return prev;
 return { ...prev, [sectionId]: true };
 });
 }
 });
 }, [errors]);

 const findClientByInput = useCallback((value) => {
 const needle = normalizeText(value);
 if (!needle) return null;
 return (
 clients.find((c) => String(c.id) === String(value)) ||
 clients.find((c) => normalizeText(c.email) === needle) ||
 clients.find((c) => normalizeText(c.identificador) === needle) ||
 clients.find((c) => normalizeText(getClientLabel(c)) === needle) ||
 null
 );
 }, [clients]);

 useEffect(() => {
 const fetchClients = async () => {
 setLoadingClients(true);
 try {
 // must_include_client_id: el cliente ya guardado en el BC puede quedar
 // fuera de la pagina por defecto (backend ordena por mas reciente) --
 // se pide explicito para que siempre resuelva, sin importar su antiguedad.
 const res = await api.get("/clients", {
 params: {
 include_all_for_business_case: true,
 must_include_client_id: businessCase?.client_id || undefined,
 },
 });
 const payload = res.data?.data ?? res.data;
 const parsedClients = Array.isArray(payload?.items)
 ? payload.items
 : Array.isArray(payload?.clients)
 ? payload.clients
 : Array.isArray(payload?.data)
 ? payload.data
 : Array.isArray(payload)
 ? payload
 : [];
 setClients(parsedClients);
 } catch (err) {
 console.warn("No se pudieron cargar clientes", err.message);
 } finally {
 setLoadingClients(false);
 }
 };

 fetchClients();
 }, [businessCase?.client_id]);

 // Resolve selected client when both client list and saved values are available
 useEffect(() => {
 if (clients.length === 0) return;

 if (businessCase?.client_id) {
 const clientOption = clients.find((c) => String(c.id) === String(businessCase.client_id));
 if (clientOption) {
 const label = getClientLabel(clientOption);
 setSelectedClient(clientOption);
 setValue("client", label, { shouldDirty: false });
 }
 return;
 }

 const fromName = findClientByInput(businessCase?.client_name);
 if (fromName) {
 setSelectedClient(fromName);
 setValue("client", getClientLabel(fromName), { shouldDirty: false });
 }
 }, [clients, businessCase?.client_id, businessCase?.client_name, setValue, findClientByInput]);

 useEffect(() => {
 const term = normalizeText(watchClient);
 if (!term) {
 setFilteredClients([]);
 setShowClientDropdown(false);
 setSelectedClient(null);
 setClientLocations([]);
 setSelectedLocation(null);
 setValue("locationId", "", { shouldDirty: true, shouldValidate: true });
 setIsNewClient(false);
 return;
 }

 const exact = findClientByInput(watchClient);
 setSelectedClient(exact);
 setIsNewClient(Boolean(term) && !exact);

 const exactLabel = exact ? normalizeText(getClientLabel(exact)) : "";
 if (exact && term === exactLabel && (!selectedClientLabel || selectedClientLabel === exactLabel)) {
 setFilteredClients([]);
 setShowClientDropdown(false);
 return;
 }

 if (term.length < 2) {
 setFilteredClients([]);
 setShowClientDropdown(false);
 return;
 }

 const matches = clients
 .filter((client) => {
 const haystack = [
 getClientLabel(client),
 client?.identificador,
 client?.client_email,
 client?.shipping_city,
 client?.shipping_province,
 ]
 .map((value) => normalizeText(value))
 .filter(Boolean)
 .join(" ");
 return haystack.includes(term);
 })
 .slice(0, 8);
 setFilteredClients(matches);
 setShowClientDropdown(isClientInputFocused && !exact && matches.length > 0);

 // La lista inicial solo trae los clientes mas recientes (paginada) -- si
 // no hay match local, se busca en el backend (que si consulta la tabla
 // completa por nombre/ruc/id) para no dejar invisibles clientes antiguos.
 if (matches.length === 0 && term.length >= 3) {
 const timer = setTimeout(async () => {
 try {
 const res = await api.get("/clients", {
 params: { include_all_for_business_case: true, q: watchClient },
 });
 const payload = res.data?.data ?? res.data;
 const found = Array.isArray(payload) ? payload : [];
 if (found.length) {
 setClients((prev) => {
 const existingIds = new Set(prev.map((c) => String(c.id)));
 const toAdd = found.filter((c) => !existingIds.has(String(c.id)));
 return toAdd.length ? [...prev, ...toAdd] : prev;
 });
 }
 } catch (err) {
 console.warn("No se pudo buscar clientes en el servidor", err.message);
 }
 }, 300);
 return () => clearTimeout(timer);
 }
 }, [watchClient, clients, setValue, findClientByInput, selectedClientLabel, isClientInputFocused]);

 useEffect(() => {
 if (!selectedClient) return;
 if (!Array.isArray(clientLocations) || !clientLocations.length) {
 setSelectedLocation(null);
 setValue("locationId", "", { shouldDirty: false, shouldValidate: false });
 return;
 }

 const byFormId = clientLocations.find((location) => String(location.id) === String(watchLocationId));
 const fallbackLocation = byFormId || clientLocations.find((location) => location.is_main) || clientLocations[0];
 if (!fallbackLocation) return;

 setSelectedLocation(fallbackLocation);
 if (!byFormId) {
 setValue("locationId", String(fallbackLocation.id), { shouldDirty: false, shouldValidate: false });
 }
 }, [selectedClient, clientLocations, watchLocationId, setValue]);

 useEffect(() => {
 if (startedAsPublic) {
 setValue("clientType", "persona_juridica", { shouldDirty: true });
 return;
 }

 if (!selectedClient) return;

 const currentType = normalizeClientType(watchClientType);
 if (currentType) return;

 const suggestedType = normalizeClientType(
 selectedClient?.client_type ||
 selectedClient?.person_type ||
 selectedClient?.tipo_persona,
 );
 if (suggestedType) {
 setValue("clientType", suggestedType, { shouldDirty: false });
 }
 }, [
 selectedClient,
 setValue,
 startedAsPublic,
 watchClientType
 ]);

 useEffect(() => {
 const term = normalizeText(watchProvinceCity);
 if (!selectedClient || !clientLocations.length) {
 setFilteredLocations([]);
 setShowLocationDropdown(false);
 return;
 }

 if (!term) {
 setFilteredLocations(clientLocations.slice(0, 8));
 return;
 }

 const matches = clientLocations
 .filter((location) => {
 const haystack = [
 getLocationLabel(location),
 location?.address,
 location?.city,
 location?.province,
 ]
 .map((value) => normalizeText(value))
 .filter(Boolean)
 .join(" ");
 return haystack.includes(term);
 })
 .slice(0, 8);
 setFilteredLocations(matches);
 }, [clientLocations, selectedClient, watchProvinceCity]);

 useEffect(() => {
 if (Boolean(naFields.provinceCity)) return;

 if (selectedLocation) {
 setValue("provinceCity", getLocationLabel(selectedLocation), { shouldDirty: false, shouldValidate: true });
 return;
 }

 if (selectedClient && !clientLocations.length) {
 const fallbackProvinceCity = resolveProvinceCityFromClient(selectedClient);
 if (fallbackProvinceCity) {
 setValue("provinceCity", fallbackProvinceCity, { shouldDirty: false, shouldValidate: false });
 }
 }
 }, [clientLocations.length, selectedClient, selectedLocation, setValue, naFields.provinceCity]);

 const handleSave = async (formData) => {
 if (!bcId) {
 showToast("Primero crea el Business Case", "warning");
 return;
 }

 const selected = selectedClient || findClientByInput(formData.client);
 const client_name = selected ? getClientLabel(selected) : String(formData.client || "").trim();
 const client_id = selected?.id && Number.isFinite(Number(selected.id)) ? Number(selected.id) : undefined;
 const selectedLocationValue =
 selectedLocation ||
 clientLocations.find((location) => String(location.id) === String(formData.locationId));
 const client_location_id =
 selectedLocationValue?.id && Number.isFinite(Number(selectedLocationValue.id))
 ? Number(selectedLocationValue.id)
 : null;
 const client_location_name = selectedLocationValue?.name || null;
 const locationProvinceCity = selectedLocationValue
 ? resolveProvinceCityFromLocation(selectedLocationValue)
 : "";

 const finalClientType = startedAsPublic
 ? "persona_juridica"
 : normalizeClientType(formData.clientType);
 const normalizedSmartObjective = String(formData.smartObjective || "").trim();
 const finalContractingEntity = startedAsPublic ? String(formData.contractingEntity || "").trim() : null;
 const finalProcessCode = startedAsPublic ? String(formData.processCode || "").trim() || null : null;
 const contractObjectType = String(formData.contractObjectType || "").trim() || null;
 const normalizedReferentialBudget =
 formData.referentialBudget === "" || formData.referentialBudget === null || formData.referentialBudget === undefined
 ? null
 : Number(formData.referentialBudget);
 const finalReferentialBudget = Number.isFinite(normalizedReferentialBudget) ? normalizedReferentialBudget : null;
 const normalizedMaxTradeInPercent =
 formData.maxTradeInPercent === "" || formData.maxTradeInPercent === null || formData.maxTradeInPercent === undefined
 ? null
 : Number(formData.maxTradeInPercent);
 const finalMaxTradeInPercent = Number.isFinite(normalizedMaxTradeInPercent) ? normalizedMaxTradeInPercent : null;

 const metadata = {
 notes: formData.notes,
 clientType: finalClientType,
 contractingEntity: finalContractingEntity,
 provinceCity: formData.provinceCity || locationProvinceCity || "",
 referential_budget: finalReferentialBudget,
 max_trade_in_percent: finalMaxTradeInPercent,
 client_location_id,
 client_location_name,
 installation_address: selectedLocationValue?.address || null,
 installation_city: selectedLocationValue?.city || null,
 installation_province: selectedLocationValue?.province || null,
 installation_lat: selectedLocationValue?.lat ?? null,
 installation_lng: selectedLocationValue?.lng ?? null,
 contract_object_type: contractObjectType,
 general_data: {
 notes: formData.notes,
 smart_objective: normalizedSmartObjective,
 smartObjective: normalizedSmartObjective,
 clientType: finalClientType,
 contractingEntity: finalContractingEntity,
 provinceCity: formData.provinceCity || locationProvinceCity || "",
 referential_budget: finalReferentialBudget,
 max_trade_in_percent: finalMaxTradeInPercent,
 client_location_id,
 client_location_name,
 installation_address: selectedLocationValue?.address || null,
 installation_city: selectedLocationValue?.city || null,
 installation_province: selectedLocationValue?.province || null,
 installation_lat: selectedLocationValue?.lat ?? null,
 installation_lng: selectedLocationValue?.lng ?? null,
 contract_object_type: contractObjectType,
 },
 };

 showLoader();
 setSaving(true);

 try {
 // Update business case metadata
 const response = await api.put(`/business-case/${bcId}`, {
 client_id,
 client_name,
 process_code: finalProcessCode,
 contract_object: formData.contractObject || null,
 modern_bc_metadata: metadata,
 });

 // El servidor pasa los datos generales a la hoja ya generada; si no pudo, se avisa sin perder el guardado.
 const sheetSync = response?.data?.sheet_sync;
 if (sheetSync && sheetSync.synced === false && sheetSync.reason !== "no_sheet") {
 showToast(`Datos guardados, pero no se pudo sincronizar con la hoja: ${sheetSync.error || "error desconocido"}`, "error");
 } else if (sheetSync?.synced) {
 showToast("Datos del cliente guardados y sincronizados con la hoja", "success");
 } else {
 showToast("Datos del cliente guardados correctamente", "success");
 }
 setIsEditing(false);
 onSave();

 } catch (error) {
 showToast(
 error.response?.data?.message || error.message || "No se pudo guardar los datos del cliente",
 "error",
 );
 } finally {
 hideLoader();
 setSaving(false);
 }
 };

 // Check permissions based on role
 const canEdit = () => {
 const role = permissions?.userRole || "comercial";
 const hasRoleAccess = [
 "comercial",
 "acp_comercial",
 "backoffice_comercial",
 "jefe_comercial",
 "jefe_tecnico",
 "jefe_operaciones",
 ].includes(role);
 const hasGeneralPermission = permissions?.canEditGeneral === true || permissions?.canEdit !== false;
 return hasRoleAccess && hasGeneralPermission && ownership?.canUserEdit !== false;
 };

 // Reabrir "general" tras el auto-bloqueo al guardar comercial (ver
 // update() en businessCase.controller.js). Reutiliza el endpoint generico
 // de bloqueo/desbloqueo por seccion, ya restringido a estos mismos roles
 // en el backend -- no hace falta flujo de "solicitar desbloqueo".
 const canReopenGeneral = ownership?.isLocked === true && GENERAL_REOPEN_ROLES.has(permissions?.userRole || "");

 const handleReopenGeneral = async () => {
 if (!bcId || saving) return;
 setSaving(true);
 try {
  await api.post(`/business-case/${bcId}/sections/general/unlock`);
  onSave();
  showToast("Sección reabierta para edición.", "success");
 } catch (err) {
  showToast(err?.response?.data?.message || "No se pudo reabrir la sección.", "error");
 } finally {
  setSaving(false);
 }
 };

 if (loading) {
 return (
 <div className="space-y-4">
 <div className="flex items-center gap-3">
 <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 animate-pulse">
 <FiCheckCircle className="text-slate-600" size={24} />
 </div>
 <div>
 <div className="h-5 w-48 bg-slate-200 rounded-md animate-pulse mb-2"></div>
 <div className="h-4 w-32 bg-slate-100 rounded-md animate-pulse"></div>
 </div>
 </div>
 <div className="h-32 animate-pulse rounded-3xl bg-slate-100"></div>
 </div>
 );
 }

 return (
 <div className="space-y-5">
 <div className="flex items-start gap-3">
 <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
 <FiCheckCircle size={19} aria-hidden="true" />
 </div>
 <div className="min-w-0">
 <h2 className="text-base font-semibold text-slate-900 sm:text-lg">Datos comerciales y operativos</h2>
 <p className="mt-0.5 text-sm text-slate-600">
 Captura lo necesario para que operaciones pueda continuar con el Business Case.
 {!canEdit() && " (Solo lectura)"}
 </p>
 <div className="mt-2 flex flex-wrap items-center gap-2">
 <div className="inline-flex items-center rounded-full border border-sky-100 bg-white px-3 py-1 text-xs font-semibold text-slate-700">
 Origen del flujo: {originLabel}
 </div>
 <SectionEditorBadge ownership={ownership} />
 </div>
 </div>
 </div>

 {/* Permission warning */}
 {!canEdit() && (
 <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
 <span className="text-sm font-medium text-amber-700">
 {ownership?.isLocked
 ? "Comercial ya guardó esta sección y quedó en solo lectura."
 : "No tienes permisos para editar datos del cliente en el estado actual."}
 </span>
 {canReopenGeneral && (
 <button
  type="button"
  onClick={handleReopenGeneral}
  disabled={saving}
  className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl border border-amber-200 bg-white px-3 py-2 text-sm font-semibold text-amber-700 hover:bg-amber-100 active:scale-[0.97] disabled:opacity-50 w-full sm:w-auto sm:min-h-[36px]"
 >
  Reabrir para edición
 </button>
 )}
 </div>
 )}

 <form className="space-y-5" onSubmit={handleSubmit(handleSave)}>
 <AccordionSection
 id="general"
 title="Datos comerciales"
 description="Captura los datos clave del cliente y del contrato."
 isOpen={openSections.general}
 onToggle={toggleSection}
 statusBadge={renderStatusBadge("general")}
 onInteraction={handleSectionInteraction}
 >
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5 pt-2">

 <label className="flex flex-col gap-1.5">
 <span className="text-sm font-semibold text-slate-700 flex items-center gap-2">
 <FiUsers className="text-slate-600" /> Nombre del cliente
 </span>
 <div className="relative">
 <input
 type="text"
 className={`w-full border rounded-xl px-4 py-2.5 transition-all outline-none border-slate-200 focus:ring-2 focus:ring-blue-100 focus:border-blue-300 text-slate-900 placeholder-slate-400 ${
 selectedClient ? "bg-emerald-50" : isNewClient ? "bg-blue-50" : "bg-white"
 }`}
 placeholder={loadingClients ? "Cargando clientes..." : "Escribe o selecciona un cliente"}
 disabled={!isEditing}
 {...register("client", { required: "El cliente es obligatorio" })}
 onChange={(event) => {
 setValue("client", event.target.value, { shouldDirty: true, shouldValidate: true });
 }}
 onFocus={() => {
 setIsClientInputFocused(true);
 if (!selectedClient && filteredClients.length > 0) setShowClientDropdown(true);
 }}
 onBlur={() => setTimeout(() => {
 setIsClientInputFocused(false);
 setShowClientDropdown(false);
 }, 120)}
 />
 {selectedClient && (
 <span className="absolute right-2 top-2 rounded bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800">
 Registrado
 </span>
 )}
 {isNewClient && !selectedClient && (
 <span className="absolute right-2 top-2 rounded bg-blue-100 px-2 py-1 text-xs font-semibold text-blue-800">
 Nuevo
 </span>
 )}
 {showClientDropdown && filteredClients.length > 0 && (
 <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
 {filteredClients.map((client) => {
 const assignment = getClientAssignmentSummary(client, currentUser?.email);
 const blockedForAdvisor = assignment.tone === "amber" && ADVISOR_ROLES.has(permissions?.userRole || "");
 return (
 <button
 key={client.id}
 type="button"
 className={`w-full border-b border-slate-100 px-3 py-2 text-left ${blockedForAdvisor ? "cursor-not-allowed opacity-60" : "hover:bg-slate-50"}`}
 title={blockedForAdvisor ? "Cliente de otro asesor: pide la reasignación a Jefatura de operaciones" : undefined}
 onMouseDown={(event) => event.preventDefault()}
 onClick={() => {
 if (blockedForAdvisor) {
 showToast(`${getClientLabel(client)} está ${assignment.label.toLowerCase()}. Pide la reasignación a Jefatura de operaciones para usarlo.`, "warning");
 return;
 }
 const label = getClientLabel(client);
 setValue("client", label, { shouldDirty: true, shouldValidate: true });
 setSelectedClient(client);
 setClientLocations([]);
 setSelectedLocation(null);
 setValue("provinceCity", "", { shouldDirty: true, shouldValidate: true });
 setValue("locationId", "", { shouldDirty: true, shouldValidate: true });
 setIsNewClient(false);
 setShowClientDropdown(false);
 }}
 >
 <div className="flex items-start justify-between gap-3">
 <div>
 <p className="text-sm font-medium text-slate-900">{getClientLabel(client)}</p>
 <p className="text-xs text-slate-500">
 {[client?.identificador, client?.shipping_city, client?.shipping_province].filter(Boolean).join(" • ") || "Cliente registrado"}
 </p>
 </div>
 <span
 className={`rounded-full px-2 py-1 text-xs font-semibold flex-shrink-0 ${
 assignment.tone === "emerald"
 ? "bg-emerald-100 text-emerald-800"
 : assignment.tone === "amber"
 ? "bg-amber-100 text-amber-800"
 : "bg-slate-100 text-slate-600"
 }`}
 >
 {assignment.label}
 </span>
 </div>
 </button>
 );
 })}
 </div>
 )}
 </div>
 {loadingClients && (
 <p className="ml-1 inline-flex items-center gap-1.5 text-xs font-medium text-blue-500">
 <span className="h-3 w-3 animate-spin rounded-full border-2 border-blue-200 border-t-blue-500" aria-hidden="true" />
 Cargando clientes...
 </p>
 )}
 {/* Texto libre con coincidencias: se marca "Nuevo" solo, asi que se sugiere elegir de la lista. */}
 {!loadingClients && isEditing && !selectedClient && String(watchClient || "").trim() !== "" && filteredClients.length > 0 && (
 <p className="ml-1 text-xs font-medium text-amber-700">Selecciona un cliente de la lista (o regístralo como nuevo).</p>
 )}
 {errors.client && <p className="text-xs text-rose-500 font-medium ml-1">{errors.client.message}</p>}
 </label>

 <input type="hidden" {...register("locationId")} />
 <div className="md:col-span-2">
 {selectedClient ? (
 <LocationManager
 clientId={selectedClient.id}
 canEdit={isEditing}
 selectedLocationId={watchLocationId}
 onSelectLocation={(location) => {
 setSelectedLocation(location || null);
 setValue("locationId", location?.id ? String(location.id) : "", { shouldDirty: true, shouldValidate: true });
 const autoProvinceCity = getLocationLabel(location);
 if (!naFields.provinceCity && autoProvinceCity) {
 setValue("provinceCity", autoProvinceCity, { shouldDirty: true, shouldValidate: false });
 }
 }}
 onLocationsChange={(locations) => {
 setClientLocations(Array.isArray(locations) ? locations : []);
 }}
 />
 ) : isNewClient ? (
 <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-4 text-sm">
 <p className="font-semibold text-blue-900 mb-1">Cliente nuevo</p>
 <p className="text-blue-700">
 Las sedes de instalación se registran desde el módulo de Clientes una vez creado el cliente.
 Completa Provincia / Ciudad manualmente para continuar.
 </p>
 </div>
 ) : (
 <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm text-slate-500">
 Selecciona primero un cliente para gestionar sus sedes de instalación.
 </div>
 )}
 </div>

 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Tipo de Cliente</span>
 </div>
 <select
 className="w-full border rounded-xl px-4 py-2.5 transition-all outline-none bg-slate-50 border-slate-200 focus:bg-white focus:ring-2 focus:ring-blue-100 focus:border-blue-400 text-slate-900 disabled:bg-slate-100 disabled:text-slate-600"
 {...register("clientType", { required: "El tipo de cliente es obligatorio" })}
 disabled={!isEditing ||startedAsPublic}
 >
 <option value="">Selecciona tipo</option>
 <option value="persona_natural">Persona natural</option>
 <option value="persona_juridica">Persona juridica</option>
 </select>
 {startedAsPublic && (
 <p className="text-xs text-slate-500 ml-1">
 En compras publicas, el tipo de cliente siempre es persona juridica.
 </p>
 )}
 {errors.clientType && <p className="text-xs text-rose-500 font-medium ml-1">{errors.clientType.message}</p>}
 </label>

 {startedAsPublic && (
 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Entidad contratante</span>
 {renderNAButton("contractingEntity")}
 </div>
 <input
 type="text"
 className={naInputClass("contractingEntity")}
 disabled={isNA("contractingEntity") || !isEditing}
 {...register("contractingEntity")}
 />
 </label>
 )}

 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Provincia / Ciudad</span>
 </div>
 <ProvinciaCiudadInput
 value={watchProvinceCity || ""}
 disabled={!isEditing}
 onChange={(text) => {
   setValue("provinceCity", text, { shouldDirty: true, shouldValidate: true });
   if (selectedLocation && normalizeText(getLocationLabel(selectedLocation)) !== normalizeText(text)) {
     setSelectedLocation(null);
     setValue("locationId", "", { shouldDirty: true, shouldValidate: true });
   }
 }}
 onSelect={(loc) => {
   setValue("provinceCity", loc.label, { shouldDirty: true, shouldValidate: true });
 }}
 />
 </label>
 {selectedClient && clientLocations.length > 0 && !watchLocationId && (
 <p className="text-xs text-amber-600 -mt-2 md:col-span-2">
 Selecciona una sede de instalación desde el selector de sedes.
 </p>
 )}
 {startedAsPublic && (
 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Código del proceso</span>
 {renderNAButton("processCode")}
 </div>
 <input
 type="text"
 className={naInputClass("processCode")}
 disabled={isNA("processCode") || !isEditing}
 {...register("processCode")}
 />
 </label>
 )}

 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Objeto de contratación</span>
 </div>
 <textarea
 className={naInputClass("contractObject")}
 disabled={!isEditing}
 rows={3}
 placeholder="Describe libremente el objeto de contratación"
 {...register("contractObject", {
  validate: (value) => {
   if (String(value || "").trim()) return true;
   return "El objeto de contratación es obligatorio";
  },
 })}
 />
 {errors.contractObject && <p className="ml-1 text-xs font-medium text-rose-500">{errors.contractObject.message}</p>}
 </label>
 <label className="flex flex-col gap-1.5">
 <span className="text-sm font-semibold text-slate-700">Modalidad</span>
 <select
 className={naInputClass("contractObjectType")}
 disabled={!isEditing}
 {...register("contractObjectType", {
  validate: (value) => Boolean(String(value || "").trim()) || "Selecciona la modalidad",
 })}
 >
 <option value="">Selecciona una opción</option>
 {CONTRACT_OBJECT_TYPE_OPTIONS.map((option) => (
  <option key={option.value} value={option.value}>
   {option.label}
  </option>
 ))}
 </select>
 <p className="text-xs text-slate-600">La modalidad define el montaje de la oferta; no modifica el texto del objeto.</p>
 {errors.contractObjectType && <p className="ml-1 text-xs font-medium text-rose-500">{errors.contractObjectType.message}</p>}
 </label>
 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Presupuesto Referencial del proceso</span>
 </div>
 <input
 type="number"
 min={0}
 step="0.01"
 inputMode="decimal"
 className="w-full border rounded-xl px-4 py-2.5 transition-all outline-none bg-slate-50 border-slate-200 focus:bg-white focus:ring-2 focus:ring-blue-100 focus:border-blue-400 text-slate-900 placeholder-slate-400 disabled:bg-slate-100 disabled:text-slate-600"
 placeholder="Solo numeros"
 disabled={!isEditing}
 {...register("referentialBudget", {
 min: { value: 0, message: "El presupuesto no puede ser negativo" },
 })}
 />
 {errors.referentialBudget && <p className="text-xs text-rose-500 font-medium ml-1">{errors.referentialBudget.message}</p>}
 </label>

 <label className="flex flex-col gap-1.5">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Porcentaje máximo de canje</span>
 </div>
 <input
 type="number"
 min={0}
 max={100}
 step="0.01"
 inputMode="decimal"
 className="w-full border rounded-xl px-4 py-2.5 transition-all outline-none bg-slate-50 border-slate-200 focus:bg-white focus:ring-2 focus:ring-blue-100 focus:border-blue-400 text-slate-900 placeholder-slate-400 disabled:bg-slate-100 disabled:text-slate-600"
 placeholder="Solo numeros, 0-100"
 disabled={!isEditing}
 {...register("maxTradeInPercent", {
 min: { value: 0, message: "El porcentaje no puede ser negativo" },
 max: { value: 100, message: "El porcentaje no puede superar 100" },
 })}
 />
 {errors.maxTradeInPercent && <p className="text-xs text-rose-500 font-medium ml-1">{errors.maxTradeInPercent.message}</p>}
 </label>

 <label className="flex flex-col gap-1.5 md:col-span-2">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Objetivo SMART</span>
 </div>
 <textarea
 rows={3}
 className="w-full border rounded-xl px-4 py-2.5 transition-all outline-none bg-slate-50 border-slate-200 focus:bg-white focus:ring-2 focus:ring-blue-100 focus:border-blue-400 text-slate-900 placeholder-slate-400 disabled:bg-slate-100 disabled:text-slate-600"
 disabled={!isEditing}
 placeholder="Ejemplo: Incrementar cobertura diagnostica en 20% en 12 meses con trazabilidad mensual."
 {...register("smartObjective", { required: "El objetivo SMART es obligatorio" })}
 />
 {errors.smartObjective && <p className="text-xs text-rose-500 font-medium ml-1">{errors.smartObjective.message}</p>}
 </label>
 <label className="flex flex-col gap-1.5 md:col-span-2">
 <div className="flex items-center justify-between">
 <span className="text-sm font-semibold text-slate-700">Notas / contexto</span>
 {renderNAButton("notes")}
 </div>
 <textarea
 rows={3}
 className={naInputClass("notes")}
 disabled={isNA("notes") || !isEditing}
 {...register("notes")}
 />
 </label>
 </div>
 </AccordionSection>

 {/* Section Actions */}
 {canEdit() && (
 <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-slate-100">
 <p className="text-xs text-slate-600">
  {isEditing ? "Los cambios se guardan al presionar Guardar." : "Sección en modo solo lectura."}
 </p>
 {isEditing ? (
  <div className="flex gap-2 sm:justify-end">
  <button
  type="button"
  onClick={() => { initializeForm(); setIsEditing(false); }}
  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 active:scale-[0.97] transition-all w-full sm:w-auto sm:min-h-[36px]"
  >
  Cancelar
  </button>
  <button
  type="submit"
  disabled={saving}
  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 active:scale-[0.97] transition-all disabled:opacity-60 disabled:scale-100 w-full sm:w-auto sm:min-h-[36px]"
  >
  {saving ? "Guardando…" : "Guardar"}
  </button>
  </div>
 ) : (
  <button
  type="button"
  onClick={() => setIsEditing(true)}
  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 active:scale-[0.97] transition-all w-full sm:w-auto sm:min-h-[36px]"
  >
  Editar
  </button>
 )}
 </div>
 )}
 </form>
 </div>
 );
};

export default ClientDataSection;
