import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiActivity, FiAlertTriangle, FiCheck, FiChevronDown, FiExternalLink, FiFileText, FiRefreshCw, FiUpload } from "react-icons/fi";
import api from "../../../../core/api";
import { useUI } from "../../../../core/ui/UIContext";
import { useParams } from "react-router-dom";
import { useAuth } from "../../../../core/auth/AuthContext";
import { recordBusinessCaseTelemetry } from "../../../../core/utils/businessCaseTelemetry";
import { promptDialog } from "../../../../core/ui/utils/promptDialog";
import { formatDateTimeSafe } from "../../../../shared/utils/dateUtils";
import SectionEditorBadge from "./SectionEditorBadge";
import { roleToLabel } from "../../../../core/utils/businessCaseFlowState";
import {
 PREDICTION_VALIDATOR_ROLES,
 PredictionCell,
 PredictionChangeModal,
 SECTION_ITEM_TYPE,
 SheetDifferenceModal,
 predictionKey,
 useDeterminationPredictions,
} from "./DeterminationPredictions";
import {
 getDeterminationsStatDocumentInfo,
 uploadDeterminationsStatDocument,
} from "../../../../core/api/businessCaseApi";

const isAffirmative = (value) => {
 const normalized = String(value ?? "").trim().toLowerCase();
 return value === true || ["true", "1", "yes", "si", "sí"].includes(normalized);
};
// Public BC: only acp_comercial. Private BC: only backoffice.
const PUBLIC_BC_TYPES = new Set(["public", "comodato_publico"]);
// Roles que ejecutan la parte técnica (inspección, actas, calibradores propios)
// "jefe_servicio_tecnico" es el mismo puesto que jefe_servicio/jefe_tecnico
// (ver ROLE_GROUPS.jefe_servicio en backend/src/middlewares/roles.js) --
// faltaba aqui, asi que ese usuario nunca veia el boton para bloquear
// controles/calibradores/materiales aunque el backend hubiera dejado ya
// listas las otras 3 subsecciones.
const TECNICO_ROLES = new Set(["jefe_tecnico", "jefe_servicio", "jefe_servicio_tecnico"]);
const ROW_WINDOW_STEP = 24;
const DET_DEBUG_VERSION = "2026-05-13-det-save-v5";
const DET_DEBUG_ENABLED = (() => {
 const envFlag = String(process.env.REACT_APP_BC_CONSUMPTION_DEBUG || "").trim().toLowerCase() === "true";
 if (envFlag) return true;
 if (typeof window === "undefined") return false;
 const search = String(window.location.search || "").toLowerCase();
 if (search.includes("bc_consumption_debug=1") || search.includes("bcdebug=1")) return true;
 try {
 const localFlag = String(window.localStorage?.getItem("bc_consumption_debug") || "").trim().toLowerCase();
 return localFlag === "1" || localFlag === "true" || localFlag === "yes" || localFlag === "on";
 } catch (_err) {
 return false;
 }
})();

const debugInfo = (...args) => {
 if (!DET_DEBUG_ENABLED) return;
 console.info(...args);
};

const debugWarn = (...args) => {
 if (!DET_DEBUG_ENABLED) return;
 console.warn(...args);
};

const debugError = (...args) => {
 if (!DET_DEBUG_ENABLED) return;
 console.error(...args);
};

const summarizeItemsForAudit = (items = [], limit = 30) => {
 const safe = Array.isArray(items) ? items : [];
 return {
 total: safe.length,
 nonZero: safe.filter((item) => Number(item?.annualQty ?? item?.annualQuantity ?? 0) > 0).length,
 zeros: safe.filter((item) => Number(item?.annualQty ?? item?.annualQuantity ?? 0) <= 0).length,
 sample: safe.slice(0, limit).map((item) => ({
 key: item?.key || null,
 type: item?.type || null,
 itemId: item?.itemId || null,
 name: item?.name || null,
 source: item?.source || null,
 catalogId: item?.catalogId ?? null,
 equipmentId: item?.equipmentId ?? null,
 annualQty: Number(item?.annualQty ?? item?.annualQuantity ?? 0),
 })),
 };
};

const logFrontAudit = (label, payload = {}) => {
 try {
 console.groupCollapsed(label);
 Object.entries(payload).forEach(([key, value]) => console.log(key, value));
 console.groupEnd();
 } catch (_err) {
 console.log(label, payload);
 }
};

const getNaturalErrorMessage = (err, fallback) => {
 const status = Number(err?.response?.status || 0);
 const raw = String(err?.response?.data?.message || "").trim();
 const code = String(err?.response?.data?.code || "").trim().toUpperCase();
 if (status === 403) return "No tienes permiso para realizar esta acción en esta etapa.";
 if (status === 409 && code.startsWith("BC_INSPECTION")) return raw || fallback;
 if (status === 409 && code === "DETERMINATIONS_SLA_EXPIRED_EXTENSION_REQUIRED") return raw || fallback;
 if (status === 409) return "La información cambió mientras trabajabas. Recarga esta sección e intenta nuevamente.";
 if (!raw) return fallback;
 if (/\b(4\d\d|5\d\d)\b/.test(raw) || /forbidden|conflict|unauthorized|status/i.test(raw)) return fallback;
 return raw;
};

const formatSelectedFileSize = (bytes) => {
 const size = Number(bytes || 0);
 if (!Number.isFinite(size) || size <= 0) return "0 KB";
 if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
 return `${Math.max(1, Math.round(size / 1024))} KB`;
};

const requestUnlockSubsection = async (bcId, subsection, reason) => {
 const payload = { subsection, reason };
 console.log("[BC_AUDIT][FE][REQUEST_UNLOCK][REQUEST]", { bcId, payload });
 const response = await api.post(`/business-case/${bcId}/determinations/request-unlock-subsection`, payload);
 console.log("[BC_AUDIT][FE][REQUEST_UNLOCK][RESPONSE]", {
  bcId,
  subsection,
  status: response?.status || null,
  data: response?.data || null,
 });
 return response?.data || null;
};

const resolveUnlockSubsection = async (bcId, requestId, approve, resolutionNotes = "") => {
 const payload = {
  request_id: requestId,
  approve: Boolean(approve),
  resolution_notes: resolutionNotes,
 };
 console.log("[BC_AUDIT][FE][RESOLVE_UNLOCK][REQUEST]", { bcId, payload });
 const response = await api.post(`/business-case/${bcId}/determinations/resolve-unlock-subsection`, payload);
 console.log("[BC_AUDIT][FE][RESOLVE_UNLOCK][RESPONSE]", {
  bcId,
  requestId,
  status: response?.status || null,
  data: response?.data || null,
 });
 return response?.data || null;
};

const deriveLegacyConsumptionKey = (key) => {
 const normalized = String(key || "").trim();
 if (!normalized) return null;
 const parts = normalized.split(":");
 if (parts.length === 3 && (parts[0] === "cons" || parts[0] === "det")) {
 return `${parts[0]}:${parts[2]}`;
 }
 return null;
};

const normalizeExcludedAgainstItems = (items = [], excluded = []) => {
 const safeItems = Array.isArray(items) ? items : [];
 const safeExcluded = Array.isArray(excluded) ? excluded : [];
 if (!safeItems.length || !safeExcluded.length) return safeExcluded;

 const protectedKeys = new Set();
 safeItems.forEach((item) => {
 const key = String(item?.key || "").trim();
 if (key) protectedKeys.add(key);
 const legacy = deriveLegacyConsumptionKey(key);
 if (legacy) protectedKeys.add(legacy);
 if (item?.catalogId != null && item?.equipmentId != null) {
 const prefix = String(item?.type || "").toLowerCase() === "determinacion" ? "det" : "cons";
 protectedKeys.add(`${prefix}:${item.equipmentId}:${item.catalogId}`);
 protectedKeys.add(`${prefix}:${item.catalogId}`);
 }
 });
 return safeExcluded.filter((key) => !protectedKeys.has(String(key || "").trim()));
};

const normalizeTextKey = (value) => String(value || "").trim().toLowerCase();

const getInformationScore = (item = {}) => {
 let score = 0;
 const weightedKeys = [
 "roche_code",
 "category",
 "unit",
 "presentation",
 "brand",
 "supplier",
 "metadata",
 "notes",
 "valid_from",
 "valid_to",
 "calculation_formula",
 ];
 weightedKeys.forEach((key) => {
 const value = item?.[key];
 if (value == null) return;
 if (typeof value === "string" && value.trim() === "") return;
 if (Array.isArray(value) && value.length === 0) return;
 if (typeof value === "object" && !Array.isArray(value) && Object.keys(value || {}).length === 0) return;
 score += 2;
 });

 if (item?.status === "activo") score += 3;
 if (item?.updated_at) score += 1;
 if (item?.created_at) score += 1;

 return score;
};

const pickMostCompleteByBusinessKey = (items = [], typeFallback = "") => {
 const picked = new Map();

 items.forEach((item) => {
 const businessKey = [
 normalizeTextKey(item?.equipment_id),
 normalizeTextKey(item?.type || item?.category || typeFallback),
 normalizeTextKey(item?.name),
 ].join("|");

 const current = picked.get(businessKey);
 if (!current) {
 picked.set(businessKey, item);
 return;
 }

 const currentScore = getInformationScore(current);
 const incomingScore = getInformationScore(item);
 if (incomingScore > currentScore) {
 picked.set(businessKey, item);
 return;
 }

 if (incomingScore === currentScore) {
 const currentUpdated = new Date(current?.updated_at || current?.created_at || 0).getTime();
 const incomingUpdated = new Date(item?.updated_at || item?.created_at || 0).getTime();
 if (incomingUpdated > currentUpdated) {
 picked.set(businessKey, item);
 }
 }
 });

 return Array.from(picked.values());
};

const getTypeFamily = (type) => {
 const normalized = normalizeTextKey(type);
 if (normalized === "reactivo" || normalized === "determinacion") return "reactivo_determinacion";
 return normalized || "consumible";
};

const getCatalogRowCompletenessScore = (row = {}) => {
 let score = 0;
 if (String(row?.name || "").trim()) score += 2;
 if (String(row?.itemId || "").trim()) score += 2;
 if (String(row?.manufacturerId || "").trim()) score += 2;
 if (String(row?.equipmentName || "").trim()) score += 1;
 if (row?.catalogId != null) score += 1;
 if (row?.catalogKind === "consumable") score += 5;
 if (normalizeTextKey(row?.type) === "determinacion") score += 1;
 return score;
};

const getCatalogRowBusinessKey = (row = {}) => {
  if (row?.catalogId != null) {
    return [
      normalizeTextKey(row?.equipmentId),
      row?.catalogKind || "catalog",
      "catalog",
      normalizeTextKey(row?.catalogId),
    ].join("|");
  }
  const equipmentKey = normalizeTextKey(row?.equipmentId);
  const manufacturerKey = normalizeTextKey(row?.manufacturerId || row?.itemId);
  if (manufacturerKey) return [equipmentKey, "manufacturer", manufacturerKey].join("|");
  return [equipmentKey, normalizeTextKey(row?.name), getTypeFamily(row?.type)].join("|");
};

const dedupeCatalogRowsForUI = (items = []) => {
 const picked = new Map();
 items.forEach((row) => {
 const key = getCatalogRowBusinessKey(row);
 const current = picked.get(key);
 if (!current) {
 picked.set(key, row);
 return;
 }
 const currentScore = getCatalogRowCompletenessScore(current);
 const incomingScore = getCatalogRowCompletenessScore(row);
 if (incomingScore > currentScore) {
 picked.set(key, row);
 }
 });
 return Array.from(picked.values());
};

const toUiType = (type) => {
 const family = getTypeFamily(type);
 if (family === "reactivo_determinacion") return "reactivo";
 return family || "consumible";
};

const dedupeVisibleRowsForUI = (items = []) => {
 const byStableKey = new Map();
 (Array.isArray(items) ? items : []).forEach((row) => {
 if (!row) return;
 const stableKey = String(row?.key || "").trim();
 if (!stableKey) return;
 if (!byStableKey.has(stableKey)) {
 byStableKey.set(stableKey, row);
 }
 });
 return Array.from(byStableKey.values());
};

const normalizePersistedItemForUI = (item = {}) => {
 const normalizedType = toUiType(item?.type || "consumible");
 const rawQty = item?.annualQty ?? item?.annualQuantity ?? 0;
 const parsedQty = Number(rawQty);
 const annualQty = Number.isFinite(parsedQty) ? parsedQty : 0;
 return {
 ...item,
 type: normalizedType,
 annualQty,
 annualQuantity: annualQty,
 };
};

const normalizePersistedItemsForUI = (items = []) =>
 (Array.isArray(items) ? items : []).map((item) => normalizePersistedItemForUI(item));

const buildDebugQtySample = (rows = [], drafts = {}, getSavedRow = () => null, limit = 25) =>
 (Array.isArray(rows) ? rows : []).slice(0, limit).map((row) => ({
 key: row?.key || null,
 legacyKey: row?.legacyKey || null,
 itemId: row?.itemId || null,
 name: row?.name || null,
 draftQty: drafts?.[row?.key] ?? (row?.legacyKey ? drafts?.[row.legacyKey] : undefined) ?? null,
 savedQty: getSavedRow(row)?.annualQty ?? getSavedRow(row)?.annualQuantity ?? null,
 }));

const DETERMINATION_CATEGORY_CONFIG = [
 {
 key: "reactivos",
 title: "Reactivos",
 // Edita Jefe Comercial siempre, mas ACP Comercial en BC publico o
 // Backoffice Comercial en BC privado (nunca los tres a la vez) -- antes
 // decia "comercial / acp comercial / backoffice" como si los 3 aplicaran
 // simultaneamente.
 description: "Edita Jefe Comercial y, según el tipo de compra, ACP Comercial (pública) o Backoffice Comercial (privada).",
 types: new Set(["reactivo", "determinacion"]),
 },
 {
 key: "controles",
 title: "Controles",
 // El rol real es jefe_servicio (alias jefe_tecnico/jefe_servicio_tecnico) --
 // "jefe tecnico / tecnico" era un nombre de rol legacy que ya no existe.
 description: "Edita Jefe de Servicio.",
 types: new Set(["control"]),
 },
 {
 key: "calibradores",
 title: "Calibradores",
 description: "Edita Jefe de Servicio.",
 types: new Set(["calibrador"]),
 },
 {
 key: "materiales",
 title: "Materiales",
 description: "Edita Jefe de Servicio.",
 types: new Set(["consumible", "material"]),
 },
];

const subsectionFromType = (type) => {
 const normalized = String(type || "").trim().toLowerCase();
 if (normalized === "reactivo" || normalized === "determinacion") return "reactivos";
 if (normalized === "control") return "controles";
 if (normalized === "calibrador") return "calibradores";
 return "materiales";
};

const DeterminationsSection = ({
 businessCase,
 permissions = {},
 featureFlags = {},
 ownership = {},
 onSave = () => {}
}) => {
 const { id: bcId } = useParams();
 const { showToast } = useUI();
 const { user } = useAuth();
 const [catalogDeterminations, setCatalogDeterminations] = useState([]);
 const [catalogConsumables, setCatalogConsumables] = useState([]);
 const [gateInfo, setGateInfo] = useState(null);
 const [gateLoading, setGateLoading] = useState(false);
 const [uploadingDocument, setUploadingDocument] = useState(false);
 const [documentUploadProgress, setDocumentUploadProgress] = useState(null);
 const [selectedDocument, setSelectedDocument] = useState(null);
 const [sheetUrl, setSheetUrl] = useState(null);
 const [sheetSyncing, setSheetSyncing] = useState(false);
 const [sheetSyncFailed, setSheetSyncFailed] = useState(false);
 const statDocumentInputRef = useRef(null);
 const [savedItems, setSavedItems] = useState([]);
 const [excludedKeys, setExcludedKeys] = useState([]);
 const [loading, setLoading] = useState(false);
 const [saving, setSaving] = useState(false);
 const autosaveTimeoutRef = useRef(null);
 const pendingQtyChangesRef = useRef({});
 const editedRowsRef = useRef({});
 const [quantityDrafts, setQuantityDrafts] = useState({});
 const quantityDraftsRef = useRef({});
 const [rowWindowByGroup, setRowWindowByGroup] = useState({});
 const [collapsedSections, setCollapsedSections] = useState({});
 const savedItemsRef = useRef([]);
 const excludedKeysRef = useRef([]);
 const consumptionVersionRef = useRef(null);
 const [equipmentIds, setEquipmentIds] = useState([]);
 const [equipmentMeta, setEquipmentMeta] = useState({});

 const lastSavedKeysRef = useRef([]);

 const canEditBase = permissions.canEditDeterminations === true && ownership?.canUserEdit !== false;
 // actingRole: backoffice_comercial por rol adicional en BC privado (lo resuelve el backend).
 const currentRole = permissions?.actingRole || user?.role;
 const normalizedCurrentRole = String(currentRole || "").trim().toLowerCase();
 const isJefeComercial = normalizedCurrentRole === "jefe_comercial";
 const gateActive = gateInfo?.enabledForBusinessCase === true;
 const gatePhase = String(gateInfo?.phase || "commercial_input").toLowerCase();
 const editorLabels = (gateInfo?.editors || []).map((role) => roleToLabel(role) || role).join(", ");
 const quantitiesLocked = gateInfo?.quantitiesLocked === true;
 const isTechnicalRole = TECNICO_ROLES.has(normalizedCurrentRole);
 // Prediccion del motor para calibradores, controles y materiales (los reactivos vienen de
 // DET/AÑO/PROCESO del Sheet). Jefe de Servicio la valida o la cambia explicando el motivo.
 const predictions = useDeterminationPredictions(bcId);
 const canValidatePredictions = PREDICTION_VALIDATOR_ROLES.has(normalizedCurrentRole);
 const [predictionToChange, setPredictionToChange] = useState(null);
 const [predictionToJustify, setPredictionToJustify] = useState(null);
 const [predictionBusy, setPredictionBusy] = useState(false);
 const validatePredictionItems = async (items, successMessage) => {
  setPredictionBusy(true);
  try {
   await predictions.validate(items);
   showToast(successMessage, "success");
  } catch (requestError) {
   showToast(requestError?.response?.data?.message || "No se pudo guardar la validación.", "error");
  } finally {
   setPredictionBusy(false);
  }
 };
 const predictionForRow = (row, sectionKey) => (
  SECTION_ITEM_TYPE[sectionKey]
   ? predictions.byKey.get(predictionKey(row?.equipmentId, SECTION_ITEM_TYPE[sectionKey], getManufacturerId(row))) || null
   : null
 );
 const canUploadDocument = gateInfo?.permissions?.canUploadDocument === true;
 const uploadReadiness = gateInfo?.uploadReadiness || null;
 const uploadBlockingMessage = uploadReadiness?.message || null;
 const uploadMissingSections = Array.isArray(uploadReadiness?.missingSections)
 ? uploadReadiness.missingSections
 : [];
 const inspectionRequestInfo = gateInfo?.inspectionRequest || null;
 const selectedDocumentSummary = selectedDocument
 ? `${selectedDocument.name} (${formatSelectedFileSize(selectedDocument.size)})`
 : "Aun no has seleccionado un archivo.";
 const canEditByGate = gateInfo?.permissions?.canEditDeterminations === true;
 const canEditFinal = (gateActive ? (canEditBase && canEditByGate) : canEditBase) && !quantitiesLocked;
 const technicalSlaExpired = gateInfo?.extensionRequired === true || gateInfo?.technicalSlaExpired === true;
 const canReopenCommercial = isJefeComercial && gatePhase === "technical_review";
 // Ventana de 48h vencida ANTES de validar reactivos (fase aun comercial) --
 // reopenDeterminationsCommercial solo aplica DESPUES de validar, asi que sin
 // esto el BC quedaba bloqueado sin ninguna accion visible para nadie.
 const canRenewCommercialWindow = isJefeComercial && gatePhase === "commercial_input" && gateInfo?.isExpired === true;
 const sectionLocks = gateInfo?.sectionLocks || {};
 const isSubsectionLocked = (subsectionKey) => Boolean(sectionLocks?.[subsectionKey]) || quantitiesLocked;
 const allSubsectionsLocked = ["reactivos", "controles", "calibradores", "materiales"].every((key) => isSubsectionLocked(key));
 // Bloquea controles + calibradores + materiales (no cierra la seccion).
 // Se oculta una vez que las 3 ya estan bloqueadas -- a partir de ahi el
 // unico paso pendiente es el cierre explicito de mas abajo.
 const canCloseAllTechnicalSubsections =
 canEditFinal &&
 isTechnicalRole &&
 gatePhase === "technical_review" &&
 !quantitiesLocked &&
 !allSubsectionsLocked;
 const pendingUnlockBySubsection = useMemo(() => {
 const map = {};
 (gateInfo?.unlockRequests || [])
  .filter((entry) => String(entry?.status || "").toLowerCase() === "pending")
  .forEach((entry) => {
   const key = String(entry?.subsection || "").trim().toLowerCase();
   if (key && !map[key]) map[key] = entry;
  });
 return map;
}, [gateInfo?.unlockRequests]);

 const isPublicBC = PUBLIC_BC_TYPES.has(businessCase?.bc_purchase_type);

 const loadEquipmentData = useCallback(() => {
 if (!bcId) return;
 // Solo el backup que se instala simultaneamente forma parte del equipo
 // operativo que debe aparecer en determinaciones y consumibles.
 // Unica fuente real: businessCase.extra.equipment_details. Antes habia un
 // fallback a GET /business-case/:id/equipment-details, pero esa ruta nunca
 // existio en el backend (siempre 404 silencioso) -- quitado.
 const detailsFromExtra = businessCase?.extra?.equipment_details;
 if (!Array.isArray(detailsFromExtra) || !detailsFromExtra.length) {
 debugWarn("No hay equipment_details en el Business Case");
 return;
 }
 const ids = detailsFromExtra.flatMap((pair) => [
  pair?.primary_id,
  isAffirmative(pair?.backup_install_simultaneous) ? pair?.backup_id : null,
 ]).filter(Boolean);
 if (ids.length) {
 setEquipmentIds(Array.from(new Set(ids)));
 }
 }, [bcId, businessCase?.extra?.equipment_details]);

 const loadCatalog = useCallback(async () => {
 if (!equipmentIds.length) return;
 setLoading(true);
 try {
 const start = Date.now();
 const determinationsList = [];
 const consumablesList = [];
 const nextEquipmentMeta = {};
 await Promise.all(
 equipmentIds.map(async (id) => {
 const [detailsRes, detsRes, consRes] = await Promise.all([
 api.get(`/equipment-catalog/${id}`),
 api.get(`/equipment-catalog/${id}/determinations`),
 api.get(`/equipment-catalog/${id}/consumables`),
 ]);
 const equipmentName =
 detailsRes.data?.data?.equipment_name ||
 detailsRes.data?.data?.name ||
 `Equipo ${id}`;
 nextEquipmentMeta[id] = equipmentName;
 const dets = detsRes.data?.data || [];
 const cons = consRes.data?.data || [];
 determinationsList.push(
 ...dets.map((det) => ({
 ...det,
 equipment_id: id,
 equipment_name: equipmentName,
 }))
 );
 consumablesList.push(
 ...cons.map((item) => ({
 ...item,
 equipment_id: id,
 equipment_name: equipmentName,
 }))
 );
 })
 );
 const dedupedDeterminations = pickMostCompleteByBusinessKey(determinationsList, "determinacion");
 const dedupedConsumables = pickMostCompleteByBusinessKey(consumablesList, "consumible");
 setCatalogDeterminations(dedupedDeterminations);
 setCatalogConsumables(dedupedConsumables);
 setEquipmentMeta((prev) => ({ ...prev, ...nextEquipmentMeta }));
 recordBusinessCaseTelemetry({
 section: "determinations",
 type: "load_catalog_success",
 durationMs: Date.now() - start,
 success: true,
 });
 } catch (err) {
 showToast("No se pudieron cargar items del catalogo", "error");
 recordBusinessCaseTelemetry({
 section: "determinations",
 type: "load_catalog_error",
 success: false,
 });
 } finally {
 setLoading(false);
 }
 }, [equipmentIds, showToast]);

 const loadExisting = useCallback(async () => {
 if (!bcId) return;
 const start = Date.now();
 try {
 const res = await api.get(`/business-case/${bcId}/consumption-items`, {
 params: { _t: Date.now() },
 });
 const data = res?.data?.data || {};
 const items = Array.isArray(data?.items) ? data.items : [];
 const excludedRaw = Array.isArray(data?.excluded) ? data.excluded : [];
 const normalizedItems = normalizePersistedItemsForUI(items);
 const excluded = normalizeExcludedAgainstItems(normalizedItems, excludedRaw);
 const version = data?.version || null;
 logFrontAudit("[BC_AUDIT][FE][GET_CONSUMPTION_ITEMS]", {
 bcId,
 version,
 excludedRawCount: excludedRaw.length,
 excludedFinalCount: excluded.length,
 rawSummary: summarizeItemsForAudit(items),
 normalizedSummary: summarizeItemsForAudit(normalizedItems),
 });
 console.log("[BC_AUDIT][FE][LOAD_EXISTING]", {
 bcId,
 version,
 itemsCount: items.length,
 excludedCount: excluded.length,
 nonZeroItems: items.filter((item) => Number(item?.annualQty ?? item?.annualQuantity ?? 0) > 0).length,
 });
 pendingQtyChangesRef.current = {};
 editedRowsRef.current = {};
 if (autosaveTimeoutRef.current) {
 clearTimeout(autosaveTimeoutRef.current);
 autosaveTimeoutRef.current = null;
 }
 consumptionVersionRef.current = version;
 setSavedItems(normalizedItems);
 setExcludedKeys(excluded);
 setQuantityDrafts(() => {
 const next = {};
 normalizedItems.forEach((item) => {
 if (!item?.key) return;
 next[item.key] = String(item.annualQty ?? item.annualQuantity ?? 0);
 });
 quantityDraftsRef.current = next;
 return next;
 });
  debugInfo("[DET_DEBUG] loadExisting:success", {
  bcId,
  items: items.length,
  excluded: excluded.length,
  loadedKeysSample: items.slice(0, 10).map((item) => item?.key),
  loadedNonZeroSample: items
  .filter((item) => Number(item?.annualQty ?? item?.annualQuantity ?? 0) > 0)
  .slice(0, 15)
  .map((item) => ({
  key: item?.key || null,
  itemId: item?.itemId || null,
  annualQty: item?.annualQty ?? item?.annualQuantity ?? 0,
  })),
  lastSavedKeysSample: lastSavedKeysRef.current.slice(0, 10),
  });
 recordBusinessCaseTelemetry({
 section: "determinations",
 type: "load_existing_success",
 durationMs: Date.now() - start,
 success: true,
 });
 return;
 } catch (err) {
 if (err?.response?.status === 304) {
 // 304 no trae cuerpo útil para axios; mantenemos estado actual y evitamos fallback destructivo.
 return;
 }
 // Fail-safe estricto: no hidratar desde metadata para evitar sobreescritura con ceros.
 // Si falla el endpoint fuente-de-verdad (bc_consumption_items), mantenemos estado actual.
 debugError("[DET_DEBUG] loadExisting:error_source_of_truth", {
 bcId,
 message: err?.response?.data?.message || err?.message,
 status: err?.response?.status || null,
 });
 showToast("No se pudo cargar consumos desde base de datos. Reintenta en unos segundos.", "error");
 recordBusinessCaseTelemetry({
 section: "determinations",
 type: "load_existing_error",
 success: false,
 });
 }
 }, [
 bcId,
 showToast,
 ]);

 const loadGateInfo = useCallback(async () => {
 if (!bcId) return;
 setGateLoading(true);
 try {
 const data = await getDeterminationsStatDocumentInfo(bcId);
 setGateInfo(data || null);
 } catch (err) {
 debugWarn("No se pudo cargar informacion del documento estadistico", err?.message || err);
 setGateInfo(null);
 } finally {
 setGateLoading(false);
 }
 }, [bcId]);

 const loadExistingSheetUrl = useCallback(async () => {
  if (!bcId) return;
  try {
   const res = await api.get(`/business-case/${bcId}/sheets/preview`);
   const url = res?.data?.data?.last_generation?.sheet_url;
   setSheetUrl(url || null);
  } catch (_err) {
   setSheetUrl(null);
  }
 }, [bcId]);

 useEffect(() => {
 debugInfo("[DET_DEBUG_VERSION]", DET_DEBUG_VERSION, { bcId });
 }, [bcId]);

 useEffect(() => {
 loadEquipmentData();
 }, [loadEquipmentData]);

 useEffect(() => {
 if (equipmentIds.length) {
 loadCatalog();
 }
 }, [equipmentIds, loadCatalog]);

 useEffect(() => {
 loadExisting();
 }, [loadExisting]);

 // Refuerzo de hidratacion:
 // cuando cambia el snapshot del BC (refresh de workspace), forzar GET fuente-de-verdad.
 useEffect(() => {
 if (!bcId) return;
 console.log("[BC_AUDIT][FE][RELOAD_ON_BC_SNAPSHOT]", {
 bcId,
 businessCaseUpdatedAt: businessCase?.updated_at || businessCase?.updatedAt || null,
 });
 loadExisting();
 }, [bcId, businessCase?.updated_at, businessCase?.updatedAt, loadExisting]);

 // Refuerzo adicional: al volver a la pestaña/ventana, rehidratar desde backend.
 useEffect(() => {
 if (!bcId) return undefined;
 const onVisibilityOrFocus = () => {
 if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
 console.log("[BC_AUDIT][FE][RELOAD_ON_FOCUS]", { bcId });
 loadExisting();
 };
 window.addEventListener("focus", onVisibilityOrFocus);
 document.addEventListener("visibilitychange", onVisibilityOrFocus);
 return () => {
 window.removeEventListener("focus", onVisibilityOrFocus);
 document.removeEventListener("visibilitychange", onVisibilityOrFocus);
 };
 }, [bcId, loadExisting]);

 useEffect(() => {
 loadGateInfo();
 }, [loadGateInfo]);

 useEffect(() => {
 loadExistingSheetUrl();
 }, [loadExistingSheetUrl]);

 useEffect(() => {
 savedItemsRef.current = savedItems;
 }, [savedItems]);

 useEffect(() => {
 excludedKeysRef.current = excludedKeys;
 }, [excludedKeys]);

 useEffect(() => {
 return () => {
 if (autosaveTimeoutRef.current) {
 clearTimeout(autosaveTimeoutRef.current);
 autosaveTimeoutRef.current = null;
 }
 pendingQtyChangesRef.current = {};
 };
 }, []);

 const catalogItems = useMemo(() => {
 const determinations = (catalogDeterminations || []).map((det) => ({
 key: `det:${det.equipment_id}:${det.id}`,
 legacyKey: `det:${det.id}`,
 type: toUiType("determinacion"),
 catalogKind: "determination",
 name: det.name,
 itemId: det.roche_code || null,
 manufacturerId: det.roche_code || null,
 source: "catalog",
 catalogId: det.id,
 equipmentId: det.equipment_id,
 equipmentName: det.equipment_name,
 }));
 const consumables = (catalogConsumables || []).map((item) => ({
 key: `cons:${item.equipment_id}:${item.id}`,
 legacyKey: `cons:${item.id}`,
 type: toUiType(item.type || "consumible"),
 catalogKind: "consumable",
 name: item.name,
 itemId: item.supplier_code || null,
 manufacturerId: item.supplier_code || null,
 source: "catalog",
 catalogId: item.id,
 equipmentId: item.equipment_id,
 equipmentName: item.equipment_name,
 }));
 const dedupedRows = dedupeCatalogRowsForUI([...determinations, ...consumables]);
 return dedupedRows.sort((a, b) => a.name.localeCompare(b.name));
 }, [catalogDeterminations, catalogConsumables]);

const savedMap = useMemo(() => {
const map = {};
const resolvePrefix = (rawType) => {
const family = getTypeFamily(rawType);
if (family === "reactivo_determinacion") return "det";
return "cons";
};
(savedItems || []).forEach((item) => {
if (!item) return;
if (item.key) map[item.key] = item;
if (item.catalogId && item.equipmentId) {
const prefix = resolvePrefix(item.type);
map[`${prefix}:${item.equipmentId}:${item.catalogId}`] = item;
}
});
return map;
}, [savedItems]);

 const mergedRows = useMemo(() => {
 const customItems = (savedItems || []).filter((item) => item.source === "custom");
 const persistedSyncedItems = (savedItems || []).filter((item) => item.source !== "custom");
 const catalogVisible = (catalogItems || []).filter((item) => {
 if (excludedKeys.includes(item.key)) return false;
 if (item.legacyKey && excludedKeys.includes(item.legacyKey)) return false;
 return true;
 });
 const normalizedPersistedSynced = persistedSyncedItems.map((item) => ({
 ...item,
 type: toUiType(item?.type),
 manufacturerId: item.manufacturerId || item.itemId || null,
 equipmentName: item.equipmentName || "Manual",
 equipmentId: item.equipmentId || null,
 }));
 const enrichedCustom = customItems.map((item) => ({
 ...item,
 type: toUiType(item?.type),
 manufacturerId: item.manufacturerId || item.itemId || null,
 equipmentName: item.equipmentName || "Manual",
 equipmentId: item.equipmentId || null,
 }));
 return dedupeVisibleRowsForUI([
 ...catalogVisible,
 ...normalizedPersistedSynced,
 ...enrichedCustom,
 ]);
 }, [catalogItems, savedItems, excludedKeys]);

 const groupedByEquipment = useMemo(() => {
 const groups = {};
 mergedRows.forEach((row) => {
 const groupKey = row.equipmentId ? `eq:${row.equipmentId}` : `manual:${row.equipmentName || row.name}`;
 if (!groups[groupKey]) {
 const categories = {};
 DETERMINATION_CATEGORY_CONFIG.forEach((section) => {
 categories[section.key] = [];
 });
 groups[groupKey] = {
 key: groupKey,
 name: row.equipmentName || "Manual",
 equipmentId: row.equipmentId || null,
 categories,
 };
 }
 const normalizedType = String(row.type || "").toLowerCase();
 const targetSection = DETERMINATION_CATEGORY_CONFIG.find((section) =>
 section.types.has(normalizedType),
 );
 if (targetSection) {
 groups[groupKey].categories[targetSection.key].push(row);
 }
 });

 // Ensure every selected equipment appears even if it has no catalog items
 equipmentIds.forEach((id) => {
 const groupKey = `eq:${id}`;
 if (!groups[groupKey]) {
 const categories = {};
 DETERMINATION_CATEGORY_CONFIG.forEach((section) => {
 categories[section.key] = [];
 });
 groups[groupKey] = {
 key: groupKey,
 name: equipmentMeta[id] || `Equipo ${id}`,
 equipmentId: id,
 categories,
 };
 }
 });

 return Object.values(groups).sort((a, b) => a.name.localeCompare(b.name));
 }, [mergedRows, equipmentIds, equipmentMeta]);

 const getSavedRow = useCallback((row) => {
 if (!row) return null;
 const direct = savedMap[row.key] || (row.legacyKey ? savedMap[row.legacyKey] : null);
 if (direct) return direct;

 const normalizedType = String(row.type || "").trim().toLowerCase();
 const normalizedItemId = String(row.itemId || "").trim();
 const normalizedName = String(row.name || "").trim().toLowerCase();
 const rowCatalogId = row.catalogId ?? null;
 const rowEquipmentId = row.equipmentId ?? null;
 const rowEquipmentNormalized = String(rowEquipmentId ?? "").trim();

 return (savedItemsRef.current || []).find((item) => {
 if (!item) return false;
 const itemType = String(item.type || "").trim().toLowerCase();
 const itemId = String(item.itemId || "").trim();
 const itemName = String(item.name || "").trim().toLowerCase();
 const itemCatalogId = item.catalogId ?? null;
 const itemEquipmentId = item.equipmentId ?? null;
 const itemEquipmentNormalized = String(itemEquipmentId ?? "").trim();
 const sameEquipment = rowEquipmentNormalized === itemEquipmentNormalized;
 const rowEquipmentMissing = rowEquipmentId == null || rowEquipmentNormalized === "";
 const itemEquipmentMissing = itemEquipmentId == null || itemEquipmentNormalized === "";

  if (
  rowCatalogId !== null &&
  itemCatalogId !== null &&
  String(rowCatalogId) === String(itemCatalogId) &&
  (sameEquipment || rowEquipmentMissing || itemEquipmentMissing)
  ) {
  return true;
  }

  if (
  rowCatalogId !== null &&
  itemCatalogId !== null &&
  String(rowCatalogId) !== String(itemCatalogId) &&
  sameEquipment
  ) {
  return false;
  }

  if (
  normalizedItemId &&
  itemId &&
 normalizedItemId === itemId &&
 normalizedType === itemType &&
 (sameEquipment || rowEquipmentMissing || itemEquipmentMissing)
 ) {
 return true;
 }

 return (
 normalizedName &&
 normalizedName === itemName &&
 normalizedType === itemType &&
 (sameEquipment || rowEquipmentMissing || itemEquipmentMissing)
 );
 }) || null;
}, [savedMap]);

 const getManufacturerId = (row) => {
 const saved = getSavedRow(row);
 return String(
 row?.manufacturerId ??
 row?.itemId ??
 saved?.manufacturerId ??
 saved?.itemId ??
 ""
 ).trim();
 };

 // eslint-disable-next-line react-hooks/exhaustive-deps
 const getQtyInputValue = (row) => {
 const draftValue = quantityDrafts[row.key];
 if (draftValue !== undefined) return draftValue;
 if (row?.legacyKey && quantityDrafts[row.legacyKey] !== undefined) {
 return quantityDrafts[row.legacyKey];
 }
 const savedValue = getSavedRow(row)?.annualQty;
 return String(savedValue ?? 0);
 };

 const getPlannedQtyValue = (row) => {
 const value = getSavedRow(row)?.plannedQty;
 return value === null || value === undefined ? "0" : String(value);
 };

 const getSheetQtyDisplayValue = (row, sectionKey) => (
 sectionKey === "reactivos" ? getQtyInputValue(row) : getPlannedQtyValue(row)
 );

 useEffect(() => {
 if (!DET_DEBUG_ENABLED) return;
 if (!mergedRows.length) return;
 const sample = buildDebugQtySample(mergedRows, quantityDraftsRef.current, getSavedRow, 40);
 const nonZeroDrafts = sample.filter((item) => Number(item?.draftQty ?? 0) > 0).length;
 const nonZeroSaved = sample.filter((item) => Number(item?.savedQty ?? 0) > 0).length;
 debugInfo("[BC_CONSUMPTION][FE][RENDER_QTY_SNAPSHOT]", {
 bcId,
 mergedRows: mergedRows.length,
 sampleSize: sample.length,
 nonZeroDrafts,
 nonZeroSaved,
 sample,
 });
 }, [bcId, mergedRows, savedItems, getSavedRow]);

 const toPositiveNumber = (value) => {
 const normalized = String(value ?? "").trim().replace(",", ".");
 const parsed = Number(normalized);
 if (!Number.isFinite(parsed)) return 0;
 return parsed > 0 ? parsed : 0;
 };

 const hasSyncedReactivos = (mergedRows || []).some((row) =>
  subsectionFromType(row?.type) === "reactivos" &&
  toPositiveNumber(quantityDraftsRef.current?.[row?.key] ?? getSavedRow(row)?.annualQty ?? row?.annualQty ?? 0) > 0
 );
 const canValidateReactivosByRole =
  isJefeComercial ||
  (isPublicBC ? normalizedCurrentRole === "acp_comercial" : normalizedCurrentRole === "backoffice_comercial");

 // El vencimiento de SLA ya no bloquea esta accion, solo se muestra como
 // aviso (ver banner de technicalSlaExpired mas abajo).
 const canValidateReactivos =
  gatePhase === "commercial_input" &&
  gateInfo?.documentUploaded === true &&
  canValidateReactivosByRole &&
  !quantitiesLocked &&
  !isSubsectionLocked("reactivos") &&
  hasSyncedReactivos;

 // Boton "Validar reactivos" oculto por falta de sync (no por permisos/fase)
 // -- sin este aviso el paso parece trabado para jefe_comercial/acp_comercial.
 const needsReactivoSyncBeforeValidate =
  gatePhase === "commercial_input" &&
  gateInfo?.documentUploaded === true &&
  canValidateReactivosByRole &&
  !quantitiesLocked &&
  !isSubsectionLocked("reactivos") &&
  !hasSyncedReactivos;


const getWindowLimit = (groupKey, tableType) =>
 rowWindowByGroup[`${groupKey}:${tableType}`] || ROW_WINDOW_STEP;

const isSectionCollapsed = (groupKey, sectionKey) =>
 collapsedSections[`${groupKey}:${sectionKey}`] !== false;

const toggleSectionCollapsed = (groupKey, sectionKey) => {
 const stateKey = `${groupKey}:${sectionKey}`;
 setCollapsedSections((prev) => ({
 ...prev,
 // Sin valor la seccion esta cerrada (ver isSectionCollapsed): el primer clic debe abrirla.
 [stateKey]: prev[stateKey] === false,
 }));
};

const expandRowWindow = (groupKey, tableType) => {
 setRowWindowByGroup((prev) => {
 const key = `${groupKey}:${tableType}`;
 const current = prev[key] || ROW_WINDOW_STEP;
 return { ...prev, [key]: current + ROW_WINDOW_STEP };
 });
};

// Wrapper unico para las acciones del gate de determinaciones -- antes cada
// handler repetia a mano el mismo guard/try/catch/finally (9 copias casi
// identicas). Centraliza: guard de bcId/saving, el ciclo de refresco
// (loadExisting opcional + loadGateInfo + onSave) y el toast de exito/error.
const runGateAction = async (action, { successMsg, fallbackErrorMsg, refreshExisting = false } = {}) => {
 if (!bcId || saving) return;
 setSaving(true);
 try {
  await action();
  if (refreshExisting) await loadExisting();
  await loadGateInfo();
  onSave({ refresh: true, markComplete: false });
  if (successMsg) showToast(successMsg, "success");
 } catch (err) {
  showToast(getNaturalErrorMessage(err, fallbackErrorMsg), "error");
 } finally {
  setSaving(false);
 }
};

const handleValidateSubsection = (sectionKey, sectionTitle = "seccion") =>
 runGateAction(
  () => api.post(`/business-case/${bcId}/determinations/lock-subsection`, { subsection: sectionKey }),
  {
   refreshExisting: true,
   successMsg: sectionKey === "reactivos"
    ? "Reactivos validados. Se notifico a Servicio para completar controles, calibradores y materiales."
    : `${sectionTitle} validado y cerrado correctamente.`,
   fallbackErrorMsg: `No se pudo validar ${sectionTitle.toLowerCase()}.`,
  },
 );

const handleValidateReactivos = async () => {
 if (!canValidateReactivos) return;
 await handleValidateSubsection("reactivos", "Reactivos");
};

// Bloqueo en un solo paso, solo para jefe_servicio: controles + calibradores
// + materiales. NO cierra la seccion "Determinaciones" -- eso es una accion
// explicita y separada (ver handleCloseDeterminationsSection), nunca un
// efecto secundario automatico de este boton.
const handleCloseAllTechnicalSubsections = () =>
 runGateAction(
  () => api.post(`/business-case/${bcId}/determinations/lock-all-technical-subsections`),
  {
   refreshExisting: true,
   successMsg: "Controles, calibradores y materiales bloqueados correctamente.",
   fallbackErrorMsg: "No se pudieron bloquear las subsecciones tecnicas.",
  },
 );

const handleRequestUnlockSubsection = async (sectionKey) => {
 if (!bcId || saving) return;
 const reason = await promptDialog({
  title: "Solicitar desbloqueo",
  message: `Motivo para solicitar desbloqueo de ${sectionKey}:`,
  required: true,
  confirmText: "Enviar solicitud",
 });
 if (!reason || !reason.trim()) return;
 await runGateAction(
  () => requestUnlockSubsection(bcId, sectionKey, reason.trim()),
  {
   successMsg: `Solicitud enviada a Jefe Comercial para ${sectionKey}.`,
   fallbackErrorMsg: `No se pudo solicitar desbloqueo para ${sectionKey}.`,
  },
 );
};

const handleRenewCommercialWindow = () =>
 runGateAction(
  () => api.post(`/business-case/${bcId}/determinations/renew-commercial-window`),
  {
   successMsg: "Ventana comercial renovada por 48 horas.",
   fallbackErrorMsg: "No se pudo renovar la ventana comercial.",
  },
 );

const handleReopenCommercial = () =>
 runGateAction(
  () => api.post(`/business-case/${bcId}/determinations/reopen-commercial`),
  {
   successMsg: "Fase comercial reabierta. El equipo comercial puede volver a editar.",
   fallbackErrorMsg: "No se pudo reabrir la fase comercial.",
  },
 );

const handleResolveUnlockSubsection = async (requestEntry, approve) => {
 if (!bcId || !requestEntry?.id || saving) return;
 const notes = (await promptDialog({
  title: approve ? "Aprobar desbloqueo" : "Rechazar desbloqueo",
  message: approve ? "Notas de aprobación (opcional):" : "Motivo de rechazo:",
  required: !approve,
  confirmText: approve ? "Aprobar" : "Rechazar",
 })) || "";
 if (!approve && !notes.trim()) {
 showToast("Debes indicar el motivo de rechazo.", "warning");
 return;
 }
 await runGateAction(
  () => resolveUnlockSubsection(bcId, requestEntry.id, approve, notes.trim()),
  {
   successMsg: approve
    ? `Desbloqueo aprobado para ${requestEntry.subsection}.`
    : `Desbloqueo rechazado para ${requestEntry.subsection}.`,
   fallbackErrorMsg: "No se pudo resolver la solicitud.",
  },
 );
};

 const triggerAutoSheetSync = useCallback(async (caseId, options = {}) => {
  if (!caseId) return;
  setSheetSyncing(true);
  setSheetSyncFailed(false);
  let ok = false;
  try {
   // force_recreate solo cuando el usuario dispara la sincronizacion a mano
   // (boton "Actualizar hoja") -- garantiza formato correcto (copia fresca
   // del Sheet maestro) en vez de reescribir valores sobre un archivo previo
   // que pudo haberse creado con el metodo viejo. El trigger automatico tras
   // subir el documento estadistico no fuerza recreacion (primera vez, no
   // hay archivo previo que corregir).
   const res = await api.post(`/business-case/${caseId}/sheets/generate`, {
    force_recreate: Boolean(options.forceRecreate),
   });
   const jobId = res?.data?.data?.job_id;
   if (!jobId) return;
   let attempts = 0;
   const poll = async () => {
    if (attempts >= 24) return;
    attempts += 1;
    await new Promise((r) => setTimeout(r, attempts < 8 ? 1000 : attempts < 16 ? 2000 : 3000));
     const statusRes = await api.get(`/business-case/${caseId}/sheets/jobs/${jobId}`);
     const job = statusRes?.data?.data || statusRes?.data;
     if (job?.status === "completed" && job?.sheet_url) {
     setSheetUrl(job.sheet_url);
     ok = true;
      return;
     }
    if (job?.status === "failed") return;
    await poll();
   };
   await poll();
  } catch (err) {
   console.warn("[DET] auto-sheet-sync error", err?.message);
  } finally {
   setSheetSyncing(false);
   if (!ok) setSheetSyncFailed(true);
  }
 }, []);

 const handleUploadStatDocument = async () => {
 if (!bcId) {
 showToast("No se encontro el Business Case", "error");
 return;
 }
 if (!selectedDocument) {
 showToast("Selecciona un archivo para cargar", "warning");
 return;
 }
 const allowedMimeTypes = new Set([
 "application/pdf",
 "application/msword",
 "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
 "application/vnd.ms-excel",
 "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
 "text/csv",
 "image/png",
 "image/jpeg",
 ]);
 const maxBytes = 15 * 1024 * 1024;
 if (selectedDocument.size > maxBytes) {
 showToast("El archivo supera 15MB.", "error");
 return;
 }
 if (selectedDocument.type && !allowedMimeTypes.has(selectedDocument.type)) {
 showToast("Tipo de archivo no permitido. Usa PDF, Word, Excel, CSV o imagen.", "error");
 return;
 }
 try {
 setUploadingDocument(true);
 setDocumentUploadProgress(0);
 await uploadDeterminationsStatDocument(bcId, selectedDocument, {
 onUploadProgress: (event) => {
  if (!event.total) return;
  setDocumentUploadProgress(Math.min(100, Math.round((event.loaded * 100) / event.total)));
 },
 });
 setDocumentUploadProgress(100);
 showToast("Documento estadístico cargado. Generando hoja de Sheets...", "success");
 setSelectedDocument(null);
 if (statDocumentInputRef.current) statDocumentInputRef.current.value = "";
 await loadGateInfo();
 onSave({ refresh: true, markComplete: false });
 triggerAutoSheetSync(bcId);
 } catch (err) {
 showToast(getNaturalErrorMessage(err, "No se pudo cargar el documento"), "error");
 } finally {
 setUploadingDocument(false);
 setDocumentUploadProgress(null);
 }
 };

 // Reusa el formatter compartido (zona horaria Ecuador real, no la del
 // navegador) en vez de un toLocaleString local -- ver shared/utils/dateUtils.js.
 const formatGateDateTime = (value) => formatDateTimeSafe(value, "dd/MM/yyyy HH:mm", "No definido");

 const gateSteps = useMemo(() => {
 const hasDoc = Boolean(gateInfo?.documentUploaded);
 const canEdit = Boolean(gateInfo?.permissions?.canEditDeterminations);
 const expired = Boolean(gateInfo?.isExpired);
 const inspectionRequested = Boolean(gateInfo?.inspectionRequest?.request_id);
 return [
 {
 id: "doc",
 label: "Documento estadistico",
 status: hasDoc ? "done" : "pending",
 },
 {
 id: "role",
 // Mismo responsable que la fila "Le toca editar" (un solo mensaje).
 label: canEdit ? "Puedes editar" : hasDoc && editorLabels ? `Esperando a ${editorLabels}` : "Responsable habilitado",
 status: hasDoc && canEdit ? "done" : hasDoc ? "active" : "pending",
 },
 {
 id: "window",
 label: expired ? "Ventana 48h vencida" : "Ventana 48h tras validacion",
 status: expired ? "blocked" : hasDoc ? "pending" : "pending",
 },
 {
 id: "inspection",
 label: "Inspeccion de ambiente",
 status: inspectionRequested ? "done" : hasDoc ? "active" : "pending",
 },
 ];
 }, [gateInfo, editorLabels]);

 // ponytail: administracion manual de items (agregar/editar/quitar) removida --
 // las cantidades ahora se sincronizan desde el Sheet oficial
 // (syncConsumptionQuantitiesFromSheet en el backend). Esta seccion solo
 // muestra el resumen de lo ya sincronizado.

 return (
 <div className="space-y-5 animate-fadeIn">
 <SheetDifferenceModal
  prediction={predictionToJustify}
  reasons={predictions.data?.justificationReasons || undefined}
  processMonths={predictions.data?.processMonths}
  onClose={() => setPredictionToJustify(null)}
  onSave={async (decision) => {
   await predictions.validate([decision]);
   showToast("Justificación guardada.", "success");
  }}
 />
 <PredictionChangeModal
  prediction={predictionToChange}
  onClose={() => setPredictionToChange(null)}
  onSave={async (decision) => {
   await predictions.validate([decision]);
   showToast(decision.reason ? "Cambio guardado con su motivo." : "Predicción validada.", "success");
  }}
 />
 <div className="flex items-start gap-3">
 <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
 <FiActivity size={19} aria-hidden="true" />
 </div>
 <div className="min-w-0">
 <h2 className="text-base font-semibold text-slate-900 sm:text-lg">Consumos anuales</h2>
 <p className="text-sm text-slate-600">
 Registra el consumo anual que informa el laboratorio para cada ítem, según los equipos seleccionados.
 </p>
 <div className="mt-2">
 <SectionEditorBadge ownership={ownership} />
 </div>
 </div>
 </div>

 <div className="space-y-3 rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
 <div className="flex flex-col gap-1">
 <h3 className="text-sm font-semibold text-slate-900">Documento estadístico para determinaciones</h3>
 <p className="text-xs text-slate-600">
 El comercial carga este documento para habilitar las determinaciones. El plazo general de 48 horas empieza cuando se validan los reactivos y el caso pasa a Servicio.
 </p>
 </div>
 {gateLoading ? (
 <div className="text-xs text-slate-600">Cargando el estado del documento…</div>
 ) : (
 <div className="space-y-3">
 <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
 {gateSteps.map((step) => (
 <div
 key={step.id}
 className={`rounded-lg border px-3 py-2 text-xs ${
 step.status === "done"
 ? "border-emerald-200 bg-emerald-50 text-emerald-700"
 : step.status === "active"
 ? "border-sky-200 bg-sky-50 text-sky-700"
 : step.status === "blocked"
 ? "border-rose-200 bg-rose-50 text-rose-700"
 : "border-slate-200 bg-slate-50 text-slate-600"
 }`}
 >
 <div className="font-semibold">{step.label}</div>
 </div>
 ))}
 </div>
 {gateInfo?.documentUploaded ? (
 <div className="rounded-xl border border-slate-100 bg-slate-50/60 px-4 py-3 space-y-3">
 {/* Fila 1: identidad del documento (izquierda) | fechas (derecha) */}
 <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-0 text-xs text-slate-700">
 <div className="flex-1 min-w-0 space-y-1">
 <div>
 <span className="font-semibold text-slate-600">Documento:</span>{" "}
 {gateInfo?.document?.driveLink ? (
 <a
 href={gateInfo.document.driveLink}
 target="_blank"
 rel="noreferrer"
 className="text-blue-700 hover:underline break-words"
 >
 {gateInfo?.document?.name || "Ver archivo"}
 </a>
 ) : (
 <span className="break-words">{gateInfo?.document?.name || "Cargado"}</span>
 )}

 </div>
 <div>
 <span className="font-semibold text-slate-600">Subido por:</span> {gateInfo?.document?.uploadedByEmail || "N/A"}
 </div>
 </div>

 <div className="hidden sm:block w-px self-stretch bg-slate-200 mx-4" aria-hidden="true" />

 <div className="flex-1 min-w-0 space-y-1 sm:text-right">
 <div>
 <span className="font-semibold text-slate-600">Habilitado:</span> {formatGateDateTime(gateInfo?.enabledAt)}
 </div>
 <div>
 <span className="font-semibold text-slate-600">Vence:</span> {formatGateDateTime(gateInfo?.deadlineAt)}
 </div>
 </div>
 </div>

 {/* Fila 2: responsables (izquierda) | fase actual como badge (derecha) */}
 <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-0 pt-2 border-t border-slate-200 text-xs text-slate-700">
 <div className="flex-1 min-w-0">
 <span className="font-semibold text-slate-600">Le toca editar:</span> {editorLabels || "Nadie (fase bloqueada)"}
 </div>
 <div className="flex-shrink-0">
 <span
 className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
 gatePhase === "technical_review"
 ? "bg-sky-100 text-sky-700"
 : gatePhase === "locked"
 ? "bg-rose-100 text-rose-700"
 : "bg-blue-100 text-blue-700"
 }`}
 >
 Fase: {gatePhase === "technical_review" ? "Revision tecnica" : gatePhase === "locked" ? "Bloqueada" : "Carga comercial"}
 </span>
 </div>
 </div>
 </div>
 ) : (
 <div className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
 Aun no se ha cargado el documento estadistico. La seccion de determinaciones permanece bloqueada.
 </div>
 )}

 {/* ponytail: el bloque "Hoja de Sheets disponible / Actualizar hoja /
     Sincronizar cantidades / Abrir en Sheets" se movio a CaseHeader.jsx --
     es un elemento universal del BC, no solo de Determinaciones. */}
 {sheetSyncing && (
 <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
  <FiRefreshCw size={14} className="text-emerald-600 animate-spin flex-shrink-0" />
  <span className="text-xs text-emerald-800 font-medium">Generando hoja de cálculo en Google Sheets...</span>
 </div>
 )}

  {/* Documento cargado pero sin hoja: estado + reintento (antes remitia a
      un boton "Actualizar hoja" que solo ve jefe_ti). */}
  {gateInfo?.documentUploaded && !sheetUrl && !sheetSyncing && (
  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5" role="status">
  <FiAlertTriangle size={14} className="flex-shrink-0 text-amber-600" />
  <span className="flex-1 text-xs font-medium text-amber-800">
  {sheetSyncFailed ? "No se pudo generar la hoja de Google Sheets." : "La hoja de Google Sheets de este Business Case aún no está generada."}
  </span>
  <button
  type="button"
  onClick={() => triggerAutoSheetSync(bcId)}
  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-amber-800 transition hover:bg-amber-100"
  >
  <FiRefreshCw size={12} />
  {sheetSyncFailed ? "Reintentar" : "Generar hoja"}
  </button>
  </div>
  )}

  {canUploadDocument && !gateInfo?.documentUploaded && (
  <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
  <div className="space-y-1">
  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-600">
  <FiUpload size={13} />
  Carga comercial
  </div>
  <p className="text-sm font-semibold text-slate-900">Selecciona y carga el documento estadistico</p>
  <p className="text-xs text-slate-600">
  Formatos permitidos: PDF, Word, Excel, CSV e imagen. Tamano maximo: 15 MB.
  </p>
  </div>
  <span className="inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-600 border border-slate-200">
  {selectedDocument ? "Archivo listo" : "Pendiente de seleccion"}
  </span>
  </div>
  {uploadBlockingMessage ? (
  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-800 space-y-2">
  <div className="font-semibold">La carga aun no esta habilitada.</div>
  <div>{uploadBlockingMessage}</div>
  {uploadMissingSections.length > 0 ? (
  <div className="flex flex-wrap gap-2">
  {uploadMissingSections.map((section) => (
  <span
  key={section.key || section.label}
  className="inline-flex items-center rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-amber-800 border border-amber-200"
  >
  {section.label || section.key}
  </span>
  ))}
  </div>
  ) : null}
  </div>
  ) : null}
  <input
  ref={statDocumentInputRef}
  type="file"
  accept=".pdf,.doc,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg"
  onChange={(e) => setSelectedDocument(e.target.files?.[0] || null)}
  className="hidden"
  disabled={uploadingDocument}
  />
  <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-4">
  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
  <div className="space-y-1">
  <div className="text-xs font-semibold text-slate-900">{selectedDocument ? selectedDocument.name : "Ningun archivo seleccionado"}</div>
  <div className="text-xs text-slate-600">{selectedDocumentSummary}</div>
  </div>
  <div className="flex flex-col sm:flex-row gap-2">
  <button
  type="button"
  onClick={() => statDocumentInputRef.current?.click()}
  disabled={uploadingDocument}
  className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-slate-700 hover:bg-slate-100"
  >
  <FiFileText size={14} />
  {selectedDocument ? "Cambiar archivo" : "Elegir archivo"}
  </button>
  <button
  type="button"
  onClick={handleUploadStatDocument}
  disabled={!selectedDocument || uploadingDocument || uploadReadiness?.canUpload === false}
  className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl bg-blue-600 px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
  >
  <FiUpload size={14} />
  {uploadingDocument ? "Cargando documento..." : "Subir documento"}
  </button>
  </div>
  </div>
  {uploadingDocument && (
  <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-3" role="status" aria-live="polite">
  <div className="flex items-center justify-between gap-3 text-xs font-semibold text-blue-800">
  <span className="inline-flex items-center gap-2"><FiRefreshCw size={14} className="animate-spin" />Subiendo documento estadístico…</span>
  <span>{documentUploadProgress === null ? "Preparando" : `${documentUploadProgress}%`}</span>
  </div>
  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-blue-100">
  <div className="h-full rounded-full bg-blue-600 transition-all duration-200" style={{ width: `${documentUploadProgress ?? 5}%` }} />
  </div>
  <p className="mt-2 text-xs text-blue-700">No cierres esta pantalla hasta recibir la confirmación.</p>
  </div>
  )}
  </div>
  </div>
  )}
  {/* Botón reemplazar — solo cuando ya hay documento y el usuario puede subir */}
  {canUploadDocument && gateInfo?.documentUploaded && (
  <div className="flex items-center justify-end">
  <input
  ref={statDocumentInputRef}
  type="file"
  accept=".pdf,.doc,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg"
  onChange={(e) => setSelectedDocument(e.target.files?.[0] || null)}
  className="hidden"
  />
  {selectedDocument ? (
  <div className="flex items-center gap-2">
  <span className="text-xs text-slate-600 truncate max-w-[180px]">{selectedDocument.name}</span>
  <button
  type="button"
  onClick={handleUploadStatDocument}
  disabled={uploadingDocument}
  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-blue-600 px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
  >
  <FiUpload size={12} />
  {uploadingDocument ? "Subiendo..." : "Subir reemplazo"}
  </button>
  <button type="button" onClick={() => setSelectedDocument(null)} className="text-xs text-slate-600 hover:text-slate-600">Cancelar</button>
  </div>
  ) : (
  <button
  type="button"
  onClick={() => statDocumentInputRef.current?.click()}
  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-slate-600 hover:bg-slate-50"
  >
  <FiUpload size={12} />
  Reemplazar documento
  </button>
  )}
  </div>
  )}

 {gateInfo?.documentUploaded && (
 <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
 <div className="flex items-center justify-between gap-3">
 <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-600">
 <FiFileText size={13} />
 Inspeccion de ambiente por costos
 </div>
 <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
 inspectionRequestInfo?.status === "approved"
 ? "bg-emerald-100 text-emerald-700"
 : inspectionRequestInfo?.status === "rejected"
 ? "bg-rose-100 text-rose-700"
 : inspectionRequestInfo?.request_id
 ? "bg-sky-100 text-sky-700"
 : "bg-amber-100 text-amber-700"
 }`}>
 {inspectionRequestInfo?.status === "approved"
 ? "Aprobada"
 : inspectionRequestInfo?.status === "rejected"
 ? "Rechazada"
 : inspectionRequestInfo?.request_id
 ? "Solicitada"
 : "No solicitada"}
 </span>
 </div>
 <p className="mt-2 text-xs text-slate-600">
 Usa la herramienta flotante "Inspeccion de ambiente" (boton inferior derecho) para solicitarla o revisar su estado en detalle.
 </p>
 </div>
 )}

{technicalSlaExpired && (
<div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
 Aviso: la ventana SLA de 48 horas de Jefe de Servicio vencio. Esto ya no bloquea la edicion ni la sincronizacion, pero se recomienda solicitar una prorroga a Jefe Comercial para regularizar el flujo.
</div>
)}
{!canEditFinal && (
<div className="text-xs text-slate-600 bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
 {quantitiesLocked
 ? "Las cantidades quedaron bloqueadas tras cierre tecnico. Solicita reapertura con Jefe Comercial."
 : "No tienes habilitada la edicion de determinaciones para este flujo."}
</div>
)}
{canRenewCommercialWindow && (
<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
 <div className="text-xs text-amber-800">
 Venció el plazo de 48 horas para sincronizar y validar reactivos. Renuévalo para continuar.
 </div>
 <button
 type="button"
 onClick={handleRenewCommercialWindow}
 disabled={saving}
 className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl bg-amber-600 px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
 >
 <FiRefreshCw size={14} />
 Renovar ventana 48h
 </button>
</div>
)}
 </div>
 )}
 </div>

 {/* Acciones de cierre tecnico: van al final del bloque de estado/documento,
     no arriba de todo -- no tiene sentido mostrar la accion de cierre antes
     de que el usuario vea el estado del documento/inspeccion/ventana. */}
 {canCloseAllTechnicalSubsections && (
 <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
 <div className="text-xs text-emerald-800">
 Cuando controles, calibradores y materiales ya tengan sus cantidades sincronizadas, puedes bloquearlos todos de una vez.
 </div>
 <button
 type="button"
 onClick={handleCloseAllTechnicalSubsections}
 disabled={saving}
 className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl bg-emerald-600 px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
 >
 <FiCheck size={14} />
 Bloquear controles, calibradores y materiales
 </button>
 </div>
 )}

 {loading ? (
 <div className="flex justify-center py-12">
 <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
 </div>
 ) : (
 <div className="space-y-5">
 {groupedByEquipment.map((group) => {
 return (
 <div key={group.key} className="space-y-4">
 <div className="flex items-center justify-between">
 <div>
 <h3 className="text-base font-semibold text-slate-900">{group.name}</h3>
 <p className="text-xs text-slate-600">
 Consumos anuales sincronizados desde la hoja oficial del Business Case.
 </p>
 </div>
 </div>

{DETERMINATION_CATEGORY_CONFIG.map((section) => {
const rowsRaw = group.categories?.[section.key] || [];
const rowsFiltered =
gatePhase === "technical_review" && isTechnicalRole && section.key === "reactivos"
? rowsRaw.filter((row) => toPositiveNumber(getQtyInputValue(row)) > 0)
: rowsRaw;
// Subsecciones con prediccion: primero lo que hay que revisar, luego lo que tiene cantidad o
// prediccion; al final los productos en 0 sin prediccion. Asi lo relevante no queda tras "Mostrar mas".
const rowRank = (row) => {
 const prediction = predictionForRow(row, section.key);
 if (prediction?.confidence?.level === "review" && Number(prediction?.predicted) > 0) return 0;
 return prediction || toPositiveNumber(getQtyInputValue(row)) > 0 ? 1 : 2;
};
const rows = SECTION_ITEM_TYPE[section.key]
? rowsFiltered.map((row, index) => ({ row, index, rank: rowRank(row) }))
 .sort((a, b) => a.rank - b.rank || a.index - b.index).map(({ row }) => row)
: rowsFiltered;
const subsectionLocked = isSubsectionLocked(section.key);
const pendingUnlock = pendingUnlockBySubsection[section.key] || null;
const rowLimit = getWindowLimit(group.key, section.key);
 const visibleRows = rows.slice(0, rowLimit);
 const isCollapsed = isSectionCollapsed(group.key, section.key);
 // Reactivos se validan con DET/AÑO/PROCESO. Las subsecciones técnicas
 // (controles, calibradores y materiales) se validan visualmente con Producto
 // a Enviar, porque es la columna que llena jefe_servicio en el Sheet.
 const hasRows = rows.length > 0;
 const hasSyncedItems = hasRows && rows.some((row) => (
 toPositiveNumber(getSheetQtyDisplayValue(row, section.key)) > 0
 ));
 // Reactivos: cierre individual de acp_comercial/jefe_comercial (es su unica
 // seccion). Controles/calibradores/materiales: el cierre NUNCA es
 // individual por subseccion -- jefe_servicio debe usar el boton combinado
 // "Bloquear controles, calibradores y materiales" mas abajo, que bloquea
 // las 3 juntas. Por eso aqui siempre es false para esas 3.
 const canValidateSection = section.key === "reactivos" ? canValidateReactivos : false;

 return (
 <div key={`${group.key}:${section.key}`} className="overflow-hidden rounded-3xl border border-slate-200 bg-white">
 <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3 text-left">
 <div className="min-w-[12rem] flex-1">
 <h4 className="text-sm font-semibold text-slate-800">{section.title}</h4>
 <p className="text-xs text-slate-600">{section.description}</p>
 </div>
 <div className="flex flex-wrap items-center gap-2">
{sheetUrl && (
<a
href={sheetUrl}
target="_blank"
rel="noreferrer"
onClick={(event) => event.stopPropagation()}
className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-white text-emerald-700 sm:h-8 sm:w-8 transition-colors hover:bg-emerald-50"
title={`Abrir Sheet oficial para ${section.title.toLowerCase()}`}
aria-label={`Abrir Sheet oficial para ${section.title.toLowerCase()}`}
>
<FiExternalLink size={14} />
</a>
)}
{canValidateSection && (
<button
type="button"
onClick={(event) => {
event.stopPropagation();
handleValidateSubsection(section.key, section.title);
}}
disabled={saving}
className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-600 sm:h-8 sm:w-8 text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
title={`Validar y cerrar ${section.title.toLowerCase()}`}
aria-label={`Validar y cerrar ${section.title.toLowerCase()}`}
>
<FiCheck size={14} />
</button>
)}
{/* ponytail: las cantidades ahora se sincronizan desde el Sheet oficial
    (ver syncConsumptionQuantitiesFromSheet en el backend) -- se quitaron
    "Guardar seccion" e "Importar cantidades", ya no aplican. "Bloquear
    subseccion" tambien se quito: sin edicion manual no hay nada que
    bloquear yendo hacia adelante. Se deja el flujo de desbloqueo por si
    alguna subseccion ya quedo bloqueada de antes de este cambio. */}
{subsectionLocked && !pendingUnlock && !isJefeComercial && (
<button
type="button"
onClick={(event) => {
event.stopPropagation();
handleRequestUnlockSubsection(section.key);
}}
disabled={saving}
className="inline-flex items-center gap-1 min-h-[40px] rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-700 sm:min-h-[32px] sm:text-xs hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed"
>
Solicitar desbloqueo
</button>
)}
{pendingUnlock && (
<span className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold bg-amber-50 text-amber-700">
Desbloqueo pendiente
</span>
)}
{isJefeComercial && pendingUnlock && (
<>
<button
type="button"
onClick={(event) => {
event.stopPropagation();
handleResolveUnlockSubsection(pendingUnlock, true);
}}
disabled={saving}
className="inline-flex items-center gap-1 min-h-[40px] rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 sm:min-h-[32px] sm:text-xs disabled:opacity-50 disabled:cursor-not-allowed"
>
Aprobar desbloqueo
</button>
<button
type="button"
onClick={(event) => {
event.stopPropagation();
handleResolveUnlockSubsection(pendingUnlock, false);
}}
disabled={saving}
className="inline-flex items-center gap-1 min-h-[40px] rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-sm font-semibold text-rose-700 hover:bg-rose-50 sm:min-h-[32px] sm:text-xs disabled:opacity-50 disabled:cursor-not-allowed"
>
Rechazar desbloqueo
</button>
</>
)}
<span
className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${
 !hasRows
 ? "bg-slate-100 text-slate-600"
 : hasSyncedItems
 ? "bg-emerald-50 text-emerald-700"
 : "bg-amber-50 text-amber-700"
}`}
 >
 <FiCheck size={12} aria-hidden="true" />
 {!hasRows ? "Sin elementos" : hasSyncedItems ? "Sincronizado" : "Pendiente"}
 </span>
 <button
 type="button"
 onClick={() => toggleSectionCollapsed(group.key, section.key)}
 className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 sm:h-8 sm:w-8"
 aria-expanded={!isCollapsed}
 aria-label={isCollapsed ? "Expandir sección" : "Contraer sección"}
 >
 <FiChevronDown
 className={`transition-transform ${isCollapsed ? "" : "rotate-180"}`}
 size={16}
 />
 </button>
 </div>
 </div>

 {!isCollapsed && (
 <>
 <div className="overflow-x-auto">
 <table className="min-w-[640px] text-xs sm:text-sm">
 <thead className="bg-slate-50/50">
 <tr className="text-left text-slate-600 border-b border-slate-100">
 <th className="py-3 px-4 font-semibold">Tipo</th>
 <th className="py-3 px-4 font-semibold">Nombre</th>
 <th className="py-3 px-4 font-semibold">
 {/* acp_comercial/jefe_comercial cierran reactivos mirando la
     cantidad negociada (DET/AÑO/PROCESO); jefe_servicio ve las 4
     secciones desde su propia perspectiva de despacho, por eso ve
     Producto a Enviar incluso en reactivos. */}
 {section.key === "reactivos" ? "DET/AÑO/PROCESO (Sheet)" : "PRODUCTO A ENTREGAR (Sheet)"}
 </th>
 {SECTION_ITEM_TYPE[section.key] && (
  <th className="py-3 px-4 font-semibold">Predicción del motor</th>
 )}
 </tr>
 </thead>
 <tbody className="divide-y divide-slate-50">
 {visibleRows.map((row) => {
 const manufacturerId = getManufacturerId(row);
 return (
 <tr key={row.key} className="hover:bg-slate-50/50 transition-colors">
 <td className="py-3 px-4 text-slate-600">
 <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
 {row.type}
 </span>
 </td>
 <td className="py-3 px-4">
 <div className="space-y-0.5">
 <span className="font-semibold text-slate-900">{row.name}</span>
 {manufacturerId && (
 <div className="text-xs text-slate-600">ID fabricante: {manufacturerId}</div>
 )}
 </div>
 </td>
 <td className="py-3 px-4 font-medium text-slate-900">
 {getSheetQtyDisplayValue(row, section.key)}
 </td>
 {SECTION_ITEM_TYPE[section.key] && (
  <td className="py-3 px-4 align-top">
   <PredictionCell
    prediction={predictionForRow(row, section.key)}
    canValidate={canValidatePredictions}
    busy={predictionBusy}
    onValidate={(prediction) => validatePredictionItems([{
     equipmentId: prediction.equipmentId, itemType: prediction.itemType, supplierCode: prediction.supplierCode,
    }], "Predicción validada.")}
    onChange={(prediction) => setPredictionToChange(prediction)}
    onJustify={(prediction) => setPredictionToJustify(prediction)}
   />
  </td>
 )}
 </tr>
 );
 })}
 {!rows.length && (
 <tr>
 <td colSpan={SECTION_ITEM_TYPE[section.key] ? 4 : 3} className="py-8 text-center text-slate-600">
 No hay elementos en {section.title.toLowerCase()} para este equipo.
 </td>
 </tr>
 )}
 </tbody>
 </table>
 </div>
 {SECTION_ITEM_TYPE[section.key] && (() => {
  const sectionPredictions = rows.map((row) => predictionForRow(row, section.key)).filter((prediction) => prediction && Number(prediction.predicted) > 0);
  if (!sectionPredictions.length) return null;
  const toReview = sectionPredictions.filter((prediction) => prediction.confidence?.level === "review").length;
  const emptyInSheet = sectionPredictions.filter((prediction) => !(Number(prediction.sheetPlanned) > 0)).length;
  return (
   <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-100 bg-slate-50">
    <span className="text-xs text-slate-700">
     <span className="font-semibold text-amber-800">{toReview} para revisar</span> · {sectionPredictions.length - toReview} confiables en {section.title.toLowerCase()}.
     {emptyInSheet > 0 && ` ${emptyInSheet} sin cantidad en el Sheet.`}
    </span>
    {canValidatePredictions && gatePhase === "technical_review" && emptyInSheet > 0 && (
     <button
      type="button"
      disabled={predictionBusy}
      onClick={async () => {
       setPredictionBusy(true);
       try {
        const result = await predictions.fill();
        showToast(`Motor: ${result.written || 0} cantidad(es) escritas en el Sheet. ${result.review || 0} para revisar.`, "success");
        onSave({ refresh: true, markComplete: false });
       } catch (requestError) {
        showToast(requestError?.response?.data?.message || "No se pudo llenar el Sheet con el motor.", "error");
       } finally {
        setPredictionBusy(false);
       }
      }}
      className="min-h-[40px] rounded-xl border border-emerald-300 bg-white px-3 py-2 text-sm active:scale-[0.97] sm:min-h-[36px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
     >
      Llenar PRODUCTO A ENTREGAR con el motor
     </button>
    )}
   </div>
  );
 })()}
 {rows.length > visibleRows.length && (
 <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70">
 <button
 type="button"
 onClick={() => expandRowWindow(group.key, section.key)}
 className="text-xs font-semibold text-blue-700 hover:text-blue-800"
 >
 Mostrar mas ({rows.length - visibleRows.length} restantes)
 </button>
 </div>
 )}
 </>
 )}
 </div>
 );
 })}
 </div>
 );
 })}
 </div>
 )}

 {/* Footer principal: acciones directas, sin modo "Editar" -- todo viene del
     Sheet, no hay nada que editar/guardar a mano en esta pantalla. */}
 <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-slate-100">
  <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
   {saving && (
    <>
     <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-blue-500" />
     <span className="text-blue-600">Guardando...</span>
    </>
   )}
   {!saving && canReopenCommercial && (
    <span className="text-amber-600 font-semibold">Sección cerrada por el equipo comercial — solo Jefe Comercial puede reabrir.</span>
   )}
  </div>

  {needsReactivoSyncBeforeValidate && (
   <div className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2 sm:text-right">
    Aun no hay cantidades de reactivos sincronizadas. Usa "Sincronizar cantidades desde Sheet" en el encabezado del Business Case (arriba de las pestañas) para poder validar y enviar a Servicio.
   </div>
  )}

  <div className="flex flex-wrap gap-2 sm:justify-end">
   {/* jefe_comercial: botón reabrir cuando ya terminó la fase comercial */}
   {canReopenCommercial && (
    <button
     type="button"
     onClick={handleReopenCommercial}
     disabled={saving}
     className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 text-sm font-semibold hover:bg-amber-100 transition-all disabled:opacity-50 w-full sm:w-auto"
    >
     Reabrir para edición
    </button>
   )}

   {/* acp_comercial/jefe_comercial: cierra Reactivos (unica seccion de comercial) */}
   {canValidateReactivos && (
    <button
     type="button"
     onClick={handleValidateReactivos}
     disabled={saving}
     className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 active:scale-[0.99] transition-all disabled:opacity-50 w-full sm:w-auto"
     title="Valida los reactivos sincronizados y habilita la etapa tecnica"
    >
     <FiCheck size={16} />
     Validar reactivos y enviar a Servicio
    </button>
   )}
  </div>
 </div>

 </div>
 );
};

export default DeterminationsSection;
