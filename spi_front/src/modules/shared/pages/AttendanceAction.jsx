// src/modules/shared/pages/AttendanceAction.jsx
import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertCircle, FiArrowRight, FiBriefcase, FiCalendar, FiCheckCircle, FiClock, FiCornerDownLeft, FiEdit3, FiFlag,
  FiHome, FiLoader, FiLogOut, FiMapPin, FiNavigation, FiRefreshCw, FiSend, FiTruck, FiUser, FiUserPlus, FiUsers,
} from "react-icons/fi";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import {
  marcarEntrada,
  marcarAlmuerzoSalida,
  marcarAlmuerzoEntrada,
  marcarSalida,
  marcarSalidaOficina,
  marcarEntradaOficina,
  marcarSalidaCampo,
  marcarEntradaCampo,
  marcarLlegadaDestino,
  marcarCierreViaje,
  marcarVisitaEntrada,
  marcarVisitaSalida,
  getTodayAttendance,
  getActiveException,
  createTeleworkRequest,
  getTeleworkRequests,
  justifyLateArrival,
  requestEntryRegularization,
  startPermissionEntry,
  finishPermissionExit,
  updateExceptionStatus,
  flushAttendanceOfflineQueue,
} from "../../../core/api/attendanceApi";
import { getLocationForAction, readCachedLocation, startLocationPrewarm, stopLocationPrewarm } from "../../../shared/utils/attendanceLocationCache";
import { fetchClients } from "../../../core/api/clientsApi";
import ECUADOR_LOCATIONS from "../../../data/ecuadorGeography";
import IconIllustration from "../../../core/ui/components/IconIllustration";
import SearchableSelect from "../../../core/ui/components/SearchableSelect";
import QuickChoiceChips from "../../../core/ui/components/QuickChoiceChips";
import ChoiceCard from "../../../core/ui/components/ChoiceCard";
import { PageHero, SectionCard, fadeUp } from "../../../core/ui/components/PageKit";
import CameraCaptureField from "../../../core/ui/components/CameraCaptureField";
import VehicleFuelFields from "../../../core/ui/components/VehicleFuelFields";
import { getAttendanceErrorInfo } from "../../../core/ui/attendanceErrorUtils";
import {
  isOperationalFlow,
  getAttendanceNextStepHint,
  getAttendanceHelpHint,
  validateOperationalCategoryStep,
  validateOperationalVehicleStart,
  validateOperationalVehicleClosure,
  buildOperationalStartPayload,
  buildOperationalClosurePayload,
  buildOperationalTripClosePayload,
  isOperationalExitCategory,
  isTeleworkCategory,
  validateOperationalDestinationStep,
  resolveAttendanceActionKey,
  resolveAttendanceIntentKey,
  resolveAttendanceFlowStep,
  resolveAttendanceShortcutIntent,
  recentEntryOptions,
  buildCityOptions,
  rememberRecentEntry,
  QUICK_VISIT_REASONS,
} from "../../../core/ui/attendanceFlowUtils";

const TODAY_CONTEXT_CACHE_KEY = "attendance-shortcuts:today-context";
const TODAY_CONTEXT_CACHE_TTL_MS = 30000;
const GPS_ACCURACY_GOOD_METERS = 40;
const GPS_ACCURACY_STABLE_METERS = 120;
const GPS_ACCURACY_LIMIT_METERS = 250;

const getLocalDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const formatGpsAccuracy = (accuracy) => {
  const parsed = Number(accuracy);
  return Number.isFinite(parsed) && parsed >= 0 ? `${Math.round(parsed)} m` : "Sin lectura";
};

const describeGpsSignal = (accuracy) => {
  const parsed = Number(accuracy);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      label: "Buscando senal",
      toneClass: "bg-slate-200 text-slate-600",
      helper: "Esperando la primera lectura GPS del dispositivo.",
    };
  }

  if (parsed <= GPS_ACCURACY_GOOD_METERS) {
    return {
      label: "Senal alta",
      toneClass: "bg-emerald-100 text-emerald-700",
      helper: "La precisión es sólida para completar la marcación.",
    };
  }

  if (parsed <= GPS_ACCURACY_STABLE_METERS) {
    return {
      label: "Senal estable",
      toneClass: "bg-sky-100 text-sky-700",
      helper: "La lectura va mejorando y suele resolver la marcación.",
    };
  }

  if (parsed <= GPS_ACCURACY_LIMIT_METERS) {
    return {
      label: "Senal limitada",
      toneClass: "bg-amber-100 text-amber-700",
      helper: "Todavia esta cerca del limite. Espera unos segundos mas.",
    };
  }

  return {
    label: "Senal debil",
    toneClass: "bg-rose-100 text-rose-700",
    helper: "Muevete a una zona abierta o cerca de una ventana antes de reintentar.",
  };
};

const describeGpsSource = (source) => {
  switch (String(source || "").trim()) {
    case "prewarm_watch":
      return "Lectura continua del dispositivo";
    case "browser_high_accuracy":
    case "current":
    case "watch":
    case "live_watch":
      return "GPS preciso del dispositivo";
    case "browser_quick":
    case "quick_coarse":
      return "Lectura rapida del dispositivo";
    case "cache_extended":
    case "cached":
      return "Ultima lectura guardada";
    default:
      return "GPS del dispositivo";
  }
};

const readCachedTodayContext = () => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(TODAY_CONTEXT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.savedAt || !parsed?.data) return null;
    if ((Date.now() - Number(parsed.savedAt)) > TODAY_CONTEXT_CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
};

const writeCachedTodayContext = (data) => {
  if (typeof window === "undefined") return;
  try {
    if (!data) {
      window.sessionStorage.removeItem(TODAY_CONTEXT_CACHE_KEY);
      return;
    }
    window.sessionStorage.setItem(
      TODAY_CONTEXT_CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), data }),
    );
  } catch {}
};

const resolveLegacyCompatibilityTarget = ({ actionKey, allowedActionKeys = [], nextActionKey = null }) => {
  if (!actionKey) return nextActionKey || null;

  if (["llegada-destino", "cliente-entrada"].includes(actionKey)) {
    if (allowedActionKeys.includes("cliente-entrada")) return "cliente-entrada";
    if (allowedActionKeys.includes("llegada-destino")) return "llegada-destino";
  }

  if (["cliente-salida", "salida-cliente"].includes(actionKey)) {
    if (allowedActionKeys.includes("cliente-salida")) return "cliente-salida";
    if (allowedActionKeys.includes("retorno-operacional")) return "retorno-operacional";
  }

  if (["entrada-oficina", "entrada-campo", "cierre-viaje"].includes(actionKey)) {
    if (allowedActionKeys.includes("cierre-viaje")) return "cierre-viaje";
    if (allowedActionKeys.includes("entrada-oficina")) return "entrada-oficina";
    if (allowedActionKeys.includes("entrada-campo")) return "entrada-campo";
  }

  return nextActionKey || null;
};

const resolveShortcutParam = (params, keys = []) => {
  for (const key of keys) {
    const value = String(params.get(key) || "").trim();
    if (value) return value;
  }
  return "";
};

const parseOptionalBooleanParam = (value) => {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) return null;
  if (["1", "true", "si", "sí", "yes"].includes(normalized)) return true;
  if (["0", "false", "no"].includes(normalized)) return false;
  return null;
};

const parseActionParams = (search) => {
  const params = new URLSearchParams(search || "");
  const returnToOfficeParam = resolveShortcutParam(params, ["return_to_office", "retorno_oficina", "returnToOffice"]);
  return {
    clientId: resolveShortcutParam(params, ["client_id", "cliente_id", "clientId"]),
    prospectName: resolveShortcutParam(params, ["prospect_name", "prospecto", "prospectName"]),
    destinationCity: resolveShortcutParam(params, ["destination_city", "destinationCity", "ciudad", "city"]),
    description: resolveShortcutParam(params, ["motivo", "descripcion", "description"]),
    observations: resolveShortcutParam(params, ["observaciones", "observacion", "observations", "obs"]),
    returnToOffice: parseOptionalBooleanParam(returnToOfficeParam),
    returnUrl: resolveShortcutParam(params, ["return_url", "returnUrl", "redirect"]),
  };
};

const normalizeText = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

function getClientCity(client = {}) {
  return String(client?.city || client?.ciudad || client?.shipping_city || "").trim();
}

const withTimeout = (promise, ms, timeoutMessage) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutMessage || "Operación agotada por tiempo"));
    }, ms);
    Promise.resolve(promise)
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });

const OPERATIONAL_CATEGORY_OPTIONS = [
  { value: "operacional", label: "Salida operacional", helper: "Gestión laboral fuera de la oficina" },
  { value: "teletrabajo", label: "Teletrabajo", helper: "Jornada laboral desde ubicación remota" },
];

const OPERATIONAL_VISIT_TYPE_OPTIONS = [
  { value: "cronograma", label: "Cliente de cronograma", helper: "Visita planificada del día" },
  { value: "prospecto", label: "Prospecto", helper: "Gestión comercial nueva" },
  { value: "otra", label: "Otra gestión", helper: "Banco, ministerio, proveedor u otro destino" },
];

// --- Piezas visuales de la pantalla de marcación (skill diseno-ui-spi, esqueleto E).
// Se marca casi siempre desde el celular: barra de acción fija abajo, campos de
// 16 px (evita el zoom de iOS al enfocar) y objetivos táctiles de 48 px.
const INPUT_CLASS =
  "min-h-[48px] w-full rounded-2xl border border-slate-300 bg-white px-3 py-2 text-base text-slate-800 placeholder:text-slate-400 focus-visible:border-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-200 disabled:bg-slate-50 sm:text-sm";
const LABEL_CLASS = "text-xs font-semibold uppercase tracking-[0.08em] text-slate-600";
const PRIMARY_BTN_CLASS =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-base font-semibold text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm";
const SECONDARY_BTN_CLASS =
  "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-base font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] sm:text-sm";

const CATEGORY_ICONS = { operacional: FiBriefcase, teletrabajo: FiHome };
const VISIT_TYPE_ICONS = { cronograma: FiCalendar, prospecto: FiUserPlus, otra: FiMapPin };

function ActionScreen({ eyebrow = "Asistencia", title, subtitle, icon, accents = [], chips = [], footer, children }) {
  const reduce = useReducedMotion();
  return (
    <div className="min-h-[100dvh] overflow-x-hidden bg-gradient-to-b from-sky-50/70 via-white to-white">
      <div className={`mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:pt-8 ${footer ? "pb-48" : "pb-10"}`}>
        <PageHero eyebrow={eyebrow} title={title} subtitle={subtitle} icon={icon} accents={accents} chips={chips} />
        <motion.div {...fadeUp(reduce, 1)} className="flex flex-col gap-4">
          {children}
        </motion.div>
      </div>
      {footer ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur">
          <div className="mx-auto w-full max-w-2xl px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>
        </div>
      ) : null}
    </div>
  );
}

function ActionFooter({ error, primaryLabel, onPrimary, primaryDisabled = false, primaryIcon: PrimaryIcon = FiCheckCircle, onCancel, cancelLabel = "Cancelar" }) {
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          <FiAlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
      <div className={`grid gap-2 ${onCancel ? "grid-cols-[1fr_2fr]" : "grid-cols-1"}`}>
        {onCancel ? (
          <button type="button" onClick={onCancel} className={SECONDARY_BTN_CLASS}>{cancelLabel}</button>
        ) : null}
        <button type="button" onClick={onPrimary} disabled={primaryDisabled} className={PRIMARY_BTN_CLASS}>
          {PrimaryIcon ? <PrimaryIcon size={16} aria-hidden="true" /> : null}
          {primaryLabel}
        </button>
      </div>
    </div>
  );
}

function StepCard({ icon, tone, title, subtitle, index = 0, children }) {
  return (
    <SectionCard icon={icon} tone={tone} title={title} subtitle={subtitle} index={index}>
      <div className="space-y-3 p-4 sm:p-5">{children}</div>
    </SectionCard>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className={LABEL_CLASS}>{label}</span>
      {children}
      {hint ? <span className="text-xs text-slate-600">{hint}</span> : null}
    </label>
  );
}

function CenteredState({ icon, tone = "sky", title, children }) {
  const reduce = useReducedMotion();
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-gradient-to-b from-sky-50/70 via-white to-white px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <motion.div {...fadeUp(reduce)} className="w-full max-w-md rounded-3xl border border-slate-200 bg-white px-5 py-8 text-center shadow-sm sm:px-8">
        <div className="mb-4 flex justify-center"><IconIllustration icon={icon} tone={tone} size="md" /></div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {children}
      </motion.div>
    </div>
  );
}

const AttendanceAction = () => {
  const { action } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useUI();

  const [status, setStatus] = useState("initializing"); // initializing, geolocating, processing, success, error
  const [message, setMessage] = useState("");
  const [errorDetails, setErrorDetails] = useState("");
  const [availableClients, setAvailableClients] = useState([]);
  const [clientSearchTerm, setClientSearchTerm] = useState("");
  const [loadingClients, setLoadingClients] = useState(false);
  const [manualClientId, setManualClientId] = useState("");
  const [manualProspectName, setManualProspectName] = useState("");
  const [manualReason, setManualReason] = useState("");
  const [manualPostVisitAction, setManualPostVisitAction] = useState("");
  const [manualStepError, setManualStepError] = useState("");
  const [activeOperationalException, setActiveOperationalException] = useState(null);
  const [operationalCategory, setOperationalCategory] = useState("");
  const [operationalVisitType, setOperationalVisitType] = useState("cronograma");
  const [operationalDetail, setOperationalDetail] = useState("");
  const [teleworkRequestDate, setTeleworkRequestDate] = useState(() => getLocalDateKey());
  const [teleworkRequests, setTeleworkRequests] = useState([]);
  const [teleworkRequestsLoading, setTeleworkRequestsLoading] = useState(false);
  const [selectedTeleworkRequestId, setSelectedTeleworkRequestId] = useState("");
  const [teleworkRequestMode, setTeleworkRequestMode] = useState("approved");
  const [operationalDestination, setOperationalDestination] = useState("");
  const [operationalDestinationCity, setOperationalDestinationCity] = useState("");
  const [usesPersonalVehicle, setUsesPersonalVehicle] = useState("no");
  const [startOdometerKm, setStartOdometerKm] = useState("");
  const [endOdometerKm, setEndOdometerKm] = useState("");
  const [startOdometerPhoto, setStartOdometerPhoto] = useState(null);
  const [endOdometerPhoto, setEndOdometerPhoto] = useState(null);
  const [manualSubmitNonce, setManualSubmitNonce] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const [resolvedShortcutAction, setResolvedShortcutAction] = useState(null);
  const [legacyOverrideAction, setLegacyOverrideAction] = useState(null);
  const [todayAttendance, setTodayAttendance] = useState(null);
  const [compatibilityPrompt, setCompatibilityPrompt] = useState(null);
  const [entryRegularizationReason, setEntryRegularizationReason] = useState("");
  const [entryRegularizationLoading, setEntryRegularizationLoading] = useState(false);
  const [lateJustificationReason, setLateJustificationReason] = useState("");
  const [lateJustificationLoading, setLateJustificationLoading] = useState(false);
  const [exitConfirmAccepted, setExitConfirmAccepted] = useState(false);
  const [liveGpsReading, setLiveGpsReading] = useState(null);
  const processedRef = useRef(false);
  const executionKeyRef = useRef("");
  const lowAccuracyRecoveryAttemptedRef = useRef(false);
  const actionParams = parseActionParams(location.search);
  const executionKey = `${action || ""}|${location.search || ""}|${location.key || ""}|${user?.id || ""}`;
  const shortcutIntentKey = useMemo(() => resolveAttendanceIntentKey(action), [action]);

  useEffect(() => {
    if (actionParams.prospectName) {
      setOperationalVisitType("prospecto");
    } else if (actionParams.clientId) {
      setOperationalVisitType("cronograma");
    }
  }, [actionParams.clientId, actionParams.prospectName]);

  const ensureExceptionFlow = useCallback(async (expectedFlow) => {
    const activeResponse = await getActiveException();
    const activeException = activeResponse?.data;
    const operationalFlow = isOperationalFlow(activeException);

    if (expectedFlow === "operational") {
      if (!activeException) {
        throw new Error("No tienes una salida operacional activa para cerrar.");
      }
      if (!operationalFlow) {
        throw new Error("La salida activa actual es inesperada. Usa el flujo de regreso imprevisto.");
      }
      return;
    }

    if (!activeException) {
      throw new Error("La marcación solicitada ya no está disponible en la interfaz.");
    }
    if (operationalFlow) {
      throw new Error("La salida activa actual es operacional. Usa el flujo operacional para continuar.");
    }
  }, []);

  const resolveVisitExitPayload = useCallback(async (params = {}) => {
    const directClientId = params.clientId ? Number(params.clientId) : null;
    const directProspectName = String(params.prospectName || "").trim();
    if (directClientId || directProspectName) {
      return {
        client_id: Number.isFinite(directClientId) && directClientId > 0 ? directClientId : undefined,
        prospect_name: directProspectName || undefined,
      };
    }

    try {
      const today = await getTodayAttendance();
      const activeVisit = today?.active_field_visit || null;
      const activeClientId = Number(activeVisit?.client_id);
      const activeProspectName = String(activeVisit?.prospect_name || "").trim();

      return {
        client_id: Number.isFinite(activeClientId) && activeClientId > 0 ? activeClientId : undefined,
        prospect_name: activeProspectName || undefined,
      };
    } catch {
      // Allow backend auto-resolution of latest active visit.
      return {};
    }
  }, []);

  const ACTION_MAP = useMemo(() => ({
    entrada: {
      fn: async (currentLoc, _params, markMeta) => marcarEntrada(currentLoc, markMeta),
      label: "Entrada",
      syncTarget: "entry",
      requiresParams: false,
      icon: <FiClock className="text-blue-500" />,
    },
    "almuerzo-salida": {
      fn: async (currentLoc, _params, markMeta) => marcarAlmuerzoSalida(currentLoc, markMeta),
      label: "Salida a almuerzo",
      syncTarget: "lunch_start",
      requiresParams: false,
      icon: <FiClock className="text-orange-500" />,
    },
    "salida-almuerzo": {
      fn: async (currentLoc, _params, markMeta) => marcarAlmuerzoSalida(currentLoc, markMeta),
      label: "Salida a almuerzo",
      syncTarget: "lunch_start",
      requiresParams: false,
      icon: <FiClock className="text-orange-500" />,
    },
    almuerzo: {
      fn: async (currentLoc, _params, markMeta) => marcarAlmuerzoSalida(currentLoc, markMeta),
      label: "Salida a almuerzo",
      syncTarget: "lunch_start",
      requiresParams: false,
      icon: <FiClock className="text-orange-500" />,
    },
    "almuerzo-entrada": {
      fn: async (currentLoc, _params, markMeta) => marcarAlmuerzoEntrada(currentLoc, markMeta),
      label: "Entrada de almuerzo",
      syncTarget: "lunch_end",
      requiresParams: false,
      icon: <FiClock className="text-green-500" />,
    },
    "entrada-almuerzo": {
      fn: async (currentLoc, _params, markMeta) => marcarAlmuerzoEntrada(currentLoc, markMeta),
      label: "Entrada de almuerzo",
      syncTarget: "lunch_end",
      requiresParams: false,
      icon: <FiClock className="text-green-500" />,
    },
    salida: {
      fn: async (currentLoc, _params, markMeta) => marcarSalida(currentLoc, markMeta),
      label: "Salida final",
      syncTarget: "exit",
      requiresParams: false,
      icon: <FiClock className="text-red-500" />,
    },
    "salida-final": {
      fn: async (currentLoc, _params, markMeta) => marcarSalida(currentLoc, markMeta),
      label: "Salida final",
      syncTarget: "exit",
      requiresParams: false,
      icon: <FiClock className="text-red-500" />,
    },
    "permission-entry-start": {
      fn: async (currentLoc) => startPermissionEntry(currentLoc),
      label: "Entrada + salida a permiso",
      syncTarget: "permission_start",
      requiresParams: false,
      icon: <FiClock className="text-cyan-500" />,
    },
    "permission-exit-finish": {
      fn: async (currentLoc) => finishPermissionExit(currentLoc),
      label: "Salida del permiso",
      syncTarget: "permission_end",
      requiresParams: false,
      icon: <FiCheckCircle className="text-cyan-500" />,
    },
    "salida-oficina": {
      fn: async (currentLoc, params, markMeta) =>
        marcarSalidaOficina(currentLoc, buildOperationalStartPayload({
          description: params.description,
          category: params.operationalCategory,
          usesPersonalVehicle: params.usesPersonalVehicle,
          startKm: params.startOdometerKm,
          startPhoto: params.startOdometerPhoto,
          destinationLabel: params.destinationLabel,
          destinationCity: params.destinationCity,
          teleworkRequestId: params.teleworkRequestId,
        }), markMeta),
      label: "Salida operacional",
      syncTarget: "start",
      requiresParams: false,
      icon: <FiClock className="text-amber-500" />,
    },
    "entrada-oficina": {
      fn: async (currentLoc, _params, markMeta) => {
        await ensureExceptionFlow("operational");
        return marcarEntradaOficina(currentLoc, buildOperationalClosurePayload({
          endKm: _params.endOdometerKm,
          endPhoto: _params.endOdometerPhoto,
        }), markMeta);
      },
      label: "Cierre operacional",
      syncTarget: "return",
      requiresParams: false,
      icon: <FiClock className="text-amber-500" />,
    },
    "salida-campo": {
      fn: async (currentLoc, params, markMeta) =>
        marcarSalidaCampo(currentLoc, buildOperationalStartPayload({
          description: params.description,
          category: params.operationalCategory,
          usesPersonalVehicle: params.usesPersonalVehicle,
          startKm: params.startOdometerKm,
          startPhoto: params.startOdometerPhoto,
          destinationLabel: params.destinationLabel,
          destinationCity: params.destinationCity,
          teleworkRequestId: params.teleworkRequestId,
        }), markMeta),
      label: "Salida operacional",
      syncTarget: "start",
      requiresParams: false,
      icon: <FiClock className="text-amber-500" />,
    },
    "entrada-campo": {
      fn: async (currentLoc, _params, markMeta) => {
        await ensureExceptionFlow("operational");
        return marcarEntradaCampo(currentLoc, buildOperationalClosurePayload({
          endKm: _params.endOdometerKm,
          endPhoto: _params.endOdometerPhoto,
        }), markMeta);
      },
      label: "Cierre operacional",
      syncTarget: "return",
      requiresParams: false,
      icon: <FiClock className="text-amber-500" />,
    },
    "llegada-destino": {
      fn: async (currentLoc, _params, markMeta) => {
        await ensureExceptionFlow("operational");
        return marcarLlegadaDestino(currentLoc, markMeta);
      },
      label: "Llegada a destino",
      syncTarget: "arrival",
      requiresParams: false,
      icon: <FiMapPin className="text-amber-500" />,
    },
    "cierre-viaje": {
      fn: async (currentLoc, params, markMeta) => {
        await ensureExceptionFlow("operational");
        return marcarCierreViaje(currentLoc, buildOperationalTripClosePayload({
          closureReason: params.description,
          endKm: params.endOdometerKm,
          endPhoto: params.endOdometerPhoto,
        }), markMeta);
      },
      label: "Cierre de viaje",
      syncTarget: "return",
      requiresParams: false,
      icon: <FiCheckCircle className="text-amber-500" />,
    },
    "retorno-operacional": {
      fn: async (currentLoc) => {
        await ensureExceptionFlow("operational");
        return updateExceptionStatus("RETURNING", currentLoc);
      },
      label: "Retorno operacional",
      syncTarget: "returning",
      requiresParams: false,
      icon: <FiMapPin className="text-amber-500" />,
    },
    "regreso-operacional": {
      fn: async (currentLoc) => {
        await ensureExceptionFlow("operational");
        return updateExceptionStatus("RETURNING", currentLoc);
      },
      label: "Retorno operacional",
      syncTarget: "returning",
      requiresParams: false,
      icon: <FiMapPin className="text-amber-500" />,
    },
    "cliente-entrada": {
      fn: async (currentLoc, params, markMeta) => {
        if (!params.clientId && !params.prospectName) {
          throw new Error("Para entrada cliente debes enviar client_id o prospect_name en la URL.");
        }
        return marcarVisitaEntrada({
          location: currentLoc,
          occurred_at: markMeta?.occurred_at,
          client_id: params.clientId ? Number(params.clientId) : undefined,
          prospect_name: params.prospectName || undefined,
          destination_city: params.destinationCity || undefined,
          observations: params.observations || params.description || undefined,
        });
      },
      label: "Entrada cliente",
      syncTarget: "arrival",
      requiresParams: true,
      icon: <FiClock className="text-violet-500" />,
    },
    "entrada-cliente": {
      fn: async (currentLoc, params, markMeta) => {
        if (!params.clientId && !params.prospectName) {
          throw new Error("Para entrada cliente debes enviar client_id o prospect_name en la URL.");
        }
        return marcarVisitaEntrada({
          location: currentLoc,
          occurred_at: markMeta?.occurred_at,
          client_id: params.clientId ? Number(params.clientId) : undefined,
          prospect_name: params.prospectName || undefined,
          destination_city: params.destinationCity || undefined,
          observations: params.observations || params.description || undefined,
        });
      },
      label: "Entrada cliente",
      syncTarget: "arrival",
      requiresParams: true,
      icon: <FiClock className="text-violet-500" />,
    },
    "cliente-salida": {
      fn: async (currentLoc, params, markMeta) => {
        const visitScopePayload = await resolveVisitExitPayload(params);
        return marcarVisitaSalida({
          location: currentLoc,
          occurred_at: markMeta?.occurred_at,
          ...visitScopePayload,
          observations: params.observations || params.description || undefined,
          return_to_office: params.returnToOffice,
          post_visit_action: params.postVisitAction,
        });
      },
      label: "Salida cliente",
      syncTarget: "departure",
      requiresParams: false,
      icon: <FiClock className="text-violet-500" />,
    },
    "salida-cliente": {
      fn: async (currentLoc, params, markMeta) => {
        const visitScopePayload = await resolveVisitExitPayload(params);
        return marcarVisitaSalida({
          location: currentLoc,
          occurred_at: markMeta?.occurred_at,
          ...visitScopePayload,
          observations: params.observations || params.description || undefined,
          return_to_office: params.returnToOffice,
          post_visit_action: params.postVisitAction,
        });
      },
      label: "Salida cliente",
      syncTarget: "departure",
      requiresParams: false,
      icon: <FiClock className="text-violet-500" />,
    },
  }), [ensureExceptionFlow, resolveVisitExitPayload]);

  const canonicalLegacyAction = useMemo(() => resolveAttendanceActionKey(action), [action]);
  const effectiveActionKey = shortcutIntentKey ? resolvedShortcutAction : (legacyOverrideAction || canonicalLegacyAction || action);
  const config = effectiveActionKey ? ACTION_MAP[effectiveActionKey] : null;
  // Fase 8 (Plan Maestro Asistencia): ayuda contextual breve antes de pedir GPS.
  const helpHint = useMemo(() => getAttendanceHelpHint(effectiveActionKey), [effectiveActionKey]);
  const operationalPhase = effectiveActionKey === "salida-oficina" || effectiveActionKey === "salida-campo"
    ? "start"
    : effectiveActionKey === "entrada-oficina" || effectiveActionKey === "entrada-campo"
      ? "end"
      : effectiveActionKey === "cierre-viaje"
        ? "close"
        : null;
  const requiresOperationalStep = Boolean(operationalPhase);
  const activeOperationalUsesPersonalVehicle = Boolean(activeOperationalException?.uses_personal_vehicle);
  const activeOperationalIsTelework = isTeleworkCategory(activeOperationalException?.operational_category);
  const shouldPromptExitConfirmation = effectiveActionKey === "salida";
  const shouldOfferEntryRegularization = Boolean(
    !todayAttendance?.entry_time &&
    !todayAttendance?.late_policy?.entryPendingRegularization &&
    todayAttendance?.late_policy?.entryMarkCutoffPassed &&
    (effectiveActionKey === "entrada" || shortcutIntentKey === "resolver-entrada-tardia")
  );
  const shouldShowPendingEntryRegularization = Boolean(todayAttendance?.late_policy?.entryPendingRegularization);
  const shouldOfferLateJustification = Boolean(
    todayAttendance?.late_policy?.justification?.canJustify &&
    shortcutIntentKey === "resolver-entrada-tardia"
  );

  const getNextStepHint = useCallback((currentAction) => getAttendanceNextStepHint(currentAction), []);

  const resolveFriendlyDuplicateMessage = useCallback(({ currentAction, statusCode, backendCode, backendMessage }) => {
    const msg = String(backendMessage || "").toLowerCase();
    const hasAlreadyMarked =
      msg.includes("ya has marcado") ||
      msg.includes("ya tienes una salida") ||
      msg.includes("ya se encontraba cerrada") ||
      msg.includes("ya estaba cerrada");
    const noActiveButLikelyCompleted = statusCode === 404 && backendCode === "NO_ACTIVE_OPERATIONAL";

    if (!hasAlreadyMarked && !noActiveButLikelyCompleted) {
      return null;
    }

    return `Esta marcación ya estaba registrada. ${getNextStepHint(currentAction)}`;
  }, [getNextStepHint]);
  const needsManualClientStep = Boolean(
    config?.requiresParams && !actionParams.clientId && !actionParams.prospectName
  );
  const isClientExitAction = effectiveActionKey === "cliente-salida" || effectiveActionKey === "salida-cliente";
  const needsPostVisitDecisionStep = Boolean(
    isClientExitAction && actionParams.returnToOffice === null && !manualPostVisitAction
  );

  const selectedOperationalClient = useMemo(
    () => availableClients.find((client) => String(client.id) === String(actionParams.clientId || manualClientId)) || null,
    [actionParams.clientId, availableClients, manualClientId],
  );
  const todayKey = getLocalDateKey();
  const approvedTeleworkRequests = useMemo(
    () => teleworkRequests
      .filter((request) =>
        String(request?.status || "").toUpperCase() === "APPROVED"
        && !request?.consumed_at
      )
      .sort((a, b) => String(a?.request_date || "").localeCompare(String(b?.request_date || ""))),
    [teleworkRequests],
  );
  const markableTeleworkRequests = useMemo(
    () => approvedTeleworkRequests.filter((request) => String(request?.request_date || "").slice(0, 10) === todayKey),
    [approvedTeleworkRequests, todayKey],
  );
  const selectedTeleworkRequest = useMemo(
    () => approvedTeleworkRequests.find((request) => String(request.id) === String(selectedTeleworkRequestId)) || null,
    [approvedTeleworkRequests, selectedTeleworkRequestId],
  );
  const operationalCityOptions = useMemo(() => {
    return buildCityOptions(
      ECUADOR_LOCATIONS.map((location) => location?.canton),
      availableClients.map((client) => client?.city || client?.ciudad || client?.shipping_city),
    );
  }, [availableClients]);
  const resolvedOperationalDestination = useMemo(() => {
    if (isOperationalExitCategory(operationalCategory)) {
      if (operationalVisitType === "cronograma") {
        return {
          label: String(
            selectedOperationalClient?.commercial_name
            || selectedOperationalClient?.business_name
            || selectedOperationalClient?.name
            || selectedOperationalClient?.nombre
            || selectedOperationalClient?.razon_social
            || ""
          ).trim(),
          city: String(selectedOperationalClient?.city || selectedOperationalClient?.ciudad || selectedOperationalClient?.shipping_city || operationalDestinationCity || "").trim(),
        };
      }
      if (operationalVisitType === "prospecto") {
        return {
          label: String(actionParams.prospectName || manualProspectName || "").trim(),
          city: String(operationalDestinationCity || "").trim(),
        };
      }
      return {
        label: String(operationalDestination || "").trim(),
        city: String(operationalDestinationCity || "").trim(),
      };
    }

    if (String(operationalCategory || "").trim().toLowerCase() === "teletrabajo") {
      return {
        label: selectedTeleworkRequest && teleworkRequestMode === "approved" ? "Teletrabajo" : "",
        city: String((teleworkRequestMode === "approved" ? selectedTeleworkRequest?.city : "") || operationalDestinationCity || "").trim(),
      };
    }

    return {
      label: String(operationalDestination || "").trim(),
      city: String(operationalDestinationCity || "").trim(),
    };
  }, [
    actionParams.prospectName,
    manualProspectName,
    operationalCategory,
    operationalDestinationCity,
    operationalDestination,
    operationalVisitType,
    selectedOperationalClient,
    selectedTeleworkRequest,
    teleworkRequestMode,
  ]);
  const renderOperationalCityField = ({ value, onChange } = {}) => {
    const selectedCity = operationalCityOptions.find(
      (city) => normalizeText(city) === normalizeText(value),
    ) || "";

    return (
      <SearchableSelect
        label="Ciudad"
        ariaLabel="Ciudad de la salida"
        options={operationalCityOptions.map((city) => ({ value: city, label: city }))}
        value={selectedCity}
        onChange={(city) => onChange(city)}
        placeholder="Escribe la ciudad, por ejemplo Ambato"
        emptyText="No encontramos esa ciudad. Revisa cómo la escribiste."
        hint={selectedCity ? null : "Escribe las primeras letras y toca la ciudad."}
      />
    );
  };
  const effectiveActionParams = useMemo(
    () => ({
      clientId: actionParams.clientId || manualClientId,
      prospectName: actionParams.prospectName || manualProspectName,
      description: actionParams.description || operationalDetail || manualReason,
      observations: actionParams.observations,
      returnToOffice: actionParams.returnToOffice ?? (manualPostVisitAction === "return_to_office"),
      postVisitAction: actionParams.returnToOffice === null
        ? manualPostVisitAction || undefined
        : (actionParams.returnToOffice ? "return_to_office" : "continue_operation"),
      operationalCategory,
      usesPersonalVehicle: usesPersonalVehicle === "si",
      startOdometerKm,
      endOdometerKm,
      startOdometerPhoto,
      endOdometerPhoto,
      destinationLabel: resolvedOperationalDestination.label,
      destinationCity: actionParams.destinationCity
        || operationalDestinationCity
        || getClientCity(selectedOperationalClient)
        || resolvedOperationalDestination.city,
      teleworkRequestDate: teleworkRequestMode === "approved" && selectedTeleworkRequest ? selectedTeleworkRequest.request_date : teleworkRequestDate,
      teleworkRequestId: teleworkRequestMode === "approved" && selectedTeleworkRequest ? selectedTeleworkRequest.id : "",
    }),
    [
      actionParams.clientId,
      actionParams.prospectName,
      actionParams.description,
      actionParams.observations,
      actionParams.returnToOffice,
      actionParams.destinationCity,
      manualClientId,
      manualProspectName,
      manualReason,
      manualPostVisitAction,
      operationalCategory,
      operationalDetail,
      operationalDestinationCity,
      usesPersonalVehicle,
      startOdometerKm,
      endOdometerKm,
      startOdometerPhoto,
      endOdometerPhoto,
      resolvedOperationalDestination.city,
      resolvedOperationalDestination.label,
      selectedOperationalClient,
      selectedTeleworkRequest,
      teleworkRequestMode,
      teleworkRequestDate,
    ]
  );
  // Regla de negocio confirmada: si el cronograma aplica (hay clientes
  // planificados para hoy), se elige de una lista cerrada -- no se permite
  // escribir un nombre libre (mismo criterio que AttendanceWidget). Los ya
  // visitados hoy (visit_status del fetchClients) van al final, pero siguen
  // seleccionables por si hace falta una re-visita.
  const scheduledClientsToday = useMemo(
    () => availableClients
      .filter((client) => {
        const info = client?.scheduled_info || {};
        return Boolean(info?.is_planned_commercial || info?.is_planned_technical || info?.is_planned);
      })
      .sort((a, b) => {
        const aVisited = String(a?.visit_status || "").trim().toLowerCase() === "visited";
        const bVisited = String(b?.visit_status || "").trim().toLowerCase() === "visited";
        return Number(aVisited) - Number(bVisited);
      }),
    [availableClients],
  );

  const needsSharedClientCatalog = needsManualClientStep || (requiresOperationalStep && operationalPhase === "start" && Boolean(operationalCategory));

  useEffect(() => {
    if (!needsSharedClientCatalog || !user || authLoading) return;

    let isMounted = true;
    const loadClients = async () => {
      setLoadingClients(true);
      try {
        // Fase 5 (Plan Maestro Asistencia): trae info de cronograma para priorizar
        // en la lista a los clientes ya planificados para hoy (contexto conocido).
        const response = await fetchClients({ include_schedule_info: true, schedule_scope: "mine" });
        const clients = Array.isArray(response?.clients) ? response.clients : [];
        const isScheduledToday = (client) => {
          const info = client?.scheduled_info || {};
          return Boolean(info?.is_planned_commercial || info?.is_planned_technical || info?.is_planned);
        };
        const sorted = [...clients].sort((a, b) => Number(isScheduledToday(b)) - Number(isScheduledToday(a)));
        if (isMounted) {
          setAvailableClients(sorted);
          setStatus("initializing");
        }
      } catch (err) {
        if (isMounted) {
          setManualStepError("No se pudo cargar la lista de clientes. Intenta recargar.");
        }
      } finally {
        if (isMounted) {
          setLoadingClients(false);
        }
      }
    };

    loadClients();
    return () => {
      isMounted = false;
    };
  }, [needsSharedClientCatalog, user, authLoading]);

  // El listado inicial trae solo los 100 clientes mas recientes (hay ~1.700):
  // lo escrito se busca tambien en el servidor y se suma a la lista local.
  useEffect(() => {
    const q = clientSearchTerm.trim();
    if (!needsSharedClientCatalog || q.length < 3) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const response = await fetchClients({ q, include_schedule_info: true, schedule_scope: "mine" });
        const found = Array.isArray(response?.clients) ? response.clients : [];
        if (cancelled || !found.length) return;
        setAvailableClients((prev) => {
          const known = new Set(prev.map((client) => String(client.id)));
          const extra = found.filter((client) => !known.has(String(client.id)));
          return extra.length ? [...prev, ...extra] : prev;
        });
      } catch {
        // la lista local sigue sirviendo
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [clientSearchTerm, needsSharedClientCatalog]);

  useEffect(() => {
    if (
      !requiresOperationalStep ||
      operationalPhase !== "start" ||
      !isTeleworkCategory(operationalCategory) ||
      !user ||
      authLoading
    ) {
      return;
    }

    let cancelled = false;
    const loadTeleworkRequests = async () => {
      setTeleworkRequestsLoading(true);
      try {
        const response = await getTeleworkRequests({ scope: "mine" });
        if (cancelled) return;
        const requests = Array.isArray(response?.data?.requests) ? response.data.requests : [];
        setTeleworkRequests(requests);
        const todayApproved = requests.find((request) =>
          String(request?.status || "").toUpperCase() === "APPROVED"
          && !request?.consumed_at
          && String(request?.request_date || "").slice(0, 10) === getLocalDateKey()
        );
        if (todayApproved) {
          setSelectedTeleworkRequestId(String(todayApproved.id));
          setTeleworkRequestMode("approved");
          setTeleworkRequestDate(String(todayApproved.request_date || "").slice(0, 10));
          setOperationalDestinationCity(String(todayApproved.city || ""));
          setOperationalDetail(String(todayApproved.reason || ""));
        } else {
          setTeleworkRequestMode("request");
        }
      } catch {
        if (!cancelled) {
          setManualStepError("No se pudieron cargar tus solicitudes de teletrabajo aprobadas.");
        }
      } finally {
        if (!cancelled) setTeleworkRequestsLoading(false);
      }
    };

    loadTeleworkRequests();
    return () => {
      cancelled = true;
    };
  }, [authLoading, operationalCategory, operationalPhase, requiresOperationalStep, user]);

  useEffect(() => {
    let cancelled = false;
    const resolveTodayContext = async () => {
      setResolvedShortcutAction(null);
      setLegacyOverrideAction(null);
      setCompatibilityPrompt(null);
      setStatus("initializing");
      setMessage("");
      setErrorDetails("");
      try {
        const cached = readCachedTodayContext();
        const todayResponse = cached ? { data: cached } : await getTodayAttendance();
        if (cancelled) return;
        const todayData = todayResponse?.data || todayResponse || {};
        setTodayAttendance(todayData);
        writeCachedTodayContext(todayData);

        const todayFlowStep = resolveAttendanceFlowStep(todayData?.canonical_flow || null);
        if (shortcutIntentKey) {
          const resolution = resolveAttendanceShortcutIntent({
            rawIntent: shortcutIntentKey,
            attendanceData: todayData,
          });

          if (shortcutIntentKey === "resolver-entrada-tardia" && todayData?.late_policy?.justification?.canJustify && todayData?.entry_time) {
            return;
          }

          if (!resolution.isAvailable || !resolution.resolvedActionKey) {
            setStatus("error");
            setMessage("Este atajo no esta disponible ahora.");
            setErrorDetails(resolution.reason || "No existe una acción válida para el estado actual de asistencia.");
            return;
          }
          setResolvedShortcutAction(resolution.resolvedActionKey);
          return;
        }

        if (canonicalLegacyAction && todayFlowStep.allowedActionKeys.includes(canonicalLegacyAction)) {
          return;
        }

        const compatibilityTarget = resolveLegacyCompatibilityTarget({
          actionKey: canonicalLegacyAction,
          allowedActionKeys: todayFlowStep.allowedActionKeys,
          nextActionKey: todayFlowStep.nextActionKey,
        });

        if (canonicalLegacyAction && compatibilityTarget) {
          setLegacyOverrideAction(compatibilityTarget);
          setCompatibilityPrompt({
            originalAction: canonicalLegacyAction,
            remappedAction: compatibilityTarget,
            message: "Este atajo ya no corresponde al paso actual de hoy. Puedes continuar con la acción permitida.",
          });
          return;
        }

        if (canonicalLegacyAction && todayFlowStep.currentStep === "entry_pending_regularization") {
          return;
        }

        if (!shortcutIntentKey && !canonicalLegacyAction) {
          setStatus("error");
          setMessage("La ruta de asistencia no existe.");
          setErrorDetails("No se reconoció la acción solicitada.");
        }
      } catch (err) {
        if (cancelled) return;
        const info = getAttendanceErrorInfo(err, "No se pudo resolver el atajo.", "error");
        setStatus("error");
        setMessage("No se pudo preparar la marcación.");
        setErrorDetails(info.message || "Error desconocido");
      }
    };

    resolveTodayContext();
    return () => {
      cancelled = true;
    };
  }, [canonicalLegacyAction, retryTick, shortcutIntentKey]);

  useEffect(() => {
    if (!requiresOperationalStep || operationalPhase === "start" || !user || authLoading) return;

    let cancelled = false;
    const loadActiveOperational = async () => {
      try {
        const response = await getActiveException();
        if (cancelled) return;
        const activeException = response?.data || null;
        setActiveOperationalException(activeException);
        if (activeException?.description && !operationalDetail) {
          setOperationalDetail(String(activeException.description).split("\n")[0] || "");
        }
      } catch {
        if (!cancelled) {
          setManualStepError("No se pudo cargar la salida operacional activa. Reintenta.");
        }
      }
    };

    loadActiveOperational();
    return () => {
      cancelled = true;
    };
  }, [authLoading, operationalDetail, operationalPhase, requiresOperationalStep, user]);

  useEffect(() => {
    if (executionKeyRef.current !== executionKey) {
      executionKeyRef.current = executionKey;
      processedRef.current = false;
      setStatus("initializing");
      setMessage("");
      setErrorDetails("");
      setManualPostVisitAction("");
      setManualStepError("");
      setActiveOperationalException(null);
      setOperationalCategory("");
      setOperationalDetail("");
      setTeleworkRequestDate(getLocalDateKey());
      setTeleworkRequests([]);
      setTeleworkRequestsLoading(false);
      setSelectedTeleworkRequestId("");
      setTeleworkRequestMode("approved");
      setOperationalDestination("");
      setOperationalDestinationCity("");
      setUsesPersonalVehicle("no");
      setStartOdometerKm("");
      setEndOdometerKm("");
      setStartOdometerPhoto(null);
      setEndOdometerPhoto(null);
      setManualSubmitNonce(0);
      setResolvedShortcutAction(null);
      setLegacyOverrideAction(null);
      setTodayAttendance(null);
      setCompatibilityPrompt(null);
      lowAccuracyRecoveryAttemptedRef.current = false;
      setEntryRegularizationReason("");
      setEntryRegularizationLoading(false);
      setLateJustificationReason("");
      setLateJustificationLoading(false);
      setExitConfirmAccepted(false);
    }
  }, [executionKey]);

  useEffect(() => {
    if (status !== "geolocating") return undefined;
    const timer = setTimeout(() => {
      if (status === "geolocating") {
        processedRef.current = false;
        setStatus("error");
        setMessage("No se pudo obtener tu ubicación a tiempo.");
        setErrorDetails("El GPS tardó demasiado. Reintenta y verifica permisos de ubicación para este sitio.");
      }
    }, 22000);
    return () => clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (status !== "geolocating") {
      setLiveGpsReading(null);
      return undefined;
    }

    const cachedReading = readCachedLocation();
    setLiveGpsReading(cachedReading || null);

    if (!navigator?.geolocation) {
      return undefined;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setLiveGpsReading({
          latitude: Number(position?.coords?.latitude),
          longitude: Number(position?.coords?.longitude),
          accuracy: Number(position?.coords?.accuracy || 0),
          timestamp: Number(position?.timestamp || Date.now()),
          source: "live_watch",
        });
      },
      () => {
        // El flujo principal ya informa permisos o fallos; aqui solo reflejamos lecturas disponibles.
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [status]);

  // Prewarm GPS as soon as the page loads so cache is warm when needed
  useEffect(() => {
    startLocationPrewarm();
    return () => stopLocationPrewarm();
  }, []);

  // AttendanceAction can be opened directly, without mounting the dashboard
  // widget that normally flushes the offline queue. Keep pending marks moving
  // as soon as this flow loads or the connection returns.
  useEffect(() => {
    const flushPendingMarks = () => {
      flushAttendanceOfflineQueue().catch(() => {
        // The queue remains persisted and will retry on the next online event.
      });
    };

    flushPendingMarks();
    window.addEventListener("online", flushPendingMarks);
    return () => window.removeEventListener("online", flushPendingMarks);
  }, []);

  const handleConfirmMark = useCallback(async (currentLoc, occurredAt) => {
    if (!currentLoc || !config) return;
    setStatus("processing");
    try {
      let markParams = effectiveActionParams;
      if (operationalPhase === "start" && isTeleworkCategory(operationalCategory)) {
        let request = effectiveActionParams.teleworkRequestId
          ? approvedTeleworkRequests.find((item) => String(item?.id) === String(effectiveActionParams.teleworkRequestId)) || null
          : null;
        if (!request) {
          const requestResponse = await createTeleworkRequest({
            city: effectiveActionParams.destinationCity,
            location: currentLoc,
            locationAccuracy: currentLoc?.accuracy,
            reason: effectiveActionParams.description,
            requestDate: effectiveActionParams.teleworkRequestDate,
          });
          request = requestResponse?.data || null;
        }
        const requestIsForToday = String(request?.request_date || "").slice(0, 10) === getLocalDateKey();
        if (String(request?.status || "").toUpperCase() !== "APPROVED" || !requestIsForToday) {
          setStatus("success");
          setMessage(
            request?.status === "REJECTED"
              ? "La solicitud anterior fue rechazada. Puedes volver a solicitar teletrabajo."
              : requestIsForToday
                ? "Solicitud enviada a Talento Humano. Podrás marcar cuando sea aprobada."
                : `Solicitud registrada para el ${request?.request_date}. Marca teletrabajo ese dia cuando este aprobada.`,
          );
          setErrorDetails("");
          showToast("Solicitud de teletrabajo enviada a Talento Humano.", "info");
          writeCachedTodayContext(null);
          setTimeout(() => navigate(actionParams.returnUrl || "/dashboard", { replace: true }), 2500);
          return;
        }
        markParams = {
          ...effectiveActionParams,
          destinationLabel: "Teletrabajo",
          destinationCity: request.city || effectiveActionParams.destinationCity,
          description: request.reason || "Teletrabajo",
          teleworkRequestId: request.id,
        };
      }

      const response = await config.fn(currentLoc, markParams, { occurred_at: occurredAt || new Date().toISOString() });
      if (response?.ok) {
        const isOperationalClosure = effectiveActionKey === "entrada-oficina"
          || effectiveActionKey === "entrada-campo"
          || effectiveActionKey === "cierre-viaje";
        const persistedEndKm = response?.data?.odometer_end_km;
        const persistedEndPhoto = response?.data?.odometer_end_photo_drive_url || response?.data?.odometer_end_photo_drive_file_id;
        if (isOperationalClosure && activeOperationalUsesPersonalVehicle && (persistedEndKm === null || persistedEndKm === undefined || !persistedEndPhoto)) {
          throw new Error("El cierre no confirmó el kilometraje o la fotografía final. Intenta nuevamente.");
        }
        setStatus("success");
        setMessage(response.message || `${config.label} registrada correctamente.`);
        showToast(response.message || `${config.label} registrada`, "success");
        // "Salir del cliente" es neutral -- no decide aqui si la operacion
        // termina. Si el usuario ya esta en el destino donde cierra la
        // jornada, cierra con el atajo "cierre-viaje" por separado, cuando
        // este listo (mismo criterio que el widget, ver handleFieldVisitMark).
        const destination = actionParams.returnUrl || "/dashboard";
        setTimeout(() => {
          navigate(destination, { replace: true });
        }, 3500);
        return;
      }
      throw new Error(response?.message || "Error al procesar la solicitud.");
    } catch (err) {
      let finalError = err;
      let statusCode = Number(finalError?.response?.status || 0);
      let backendCode = String(finalError?.response?.data?.code || "").trim();
      let backendMessage = String(finalError?.response?.data?.message || "").trim();
      if (backendCode === "LOCATION_ACCURACY_LOW" && !lowAccuracyRecoveryAttemptedRef.current) {
        lowAccuracyRecoveryAttemptedRef.current = true;
        setStatus("geolocating");
        setMessage("La precisión GPS fue insuficiente. Buscando una lectura más precisa.");
        setErrorDetails(backendMessage || "Reintentando con una nueva lectura GPS sin usar cache reciente.");

        try {
          const refreshedLoc = await withTimeout(
            getLocationForAction({ forceRefresh: true }),
            30000,
            "El GPS no logró mejorar la precisión a tiempo. Reintenta en una zona con mejor señal."
          );

          if (refreshedLoc?.accuracy && currentLoc?.accuracy && refreshedLoc.accuracy >= currentLoc.accuracy) {
            throw new Error(
              `La nueva lectura GPS sigue siendo imprecisa (${Math.round(refreshedLoc.accuracy)}m). Muevete a una zona abierta y reintenta.`
            );
          }

          setStatus("processing");
          setMessage("Ubicación actualizada. Reintentando marcación.");
          setErrorDetails("");
          const retryResponse = await config.fn(
            refreshedLoc,
            effectiveActionParams,
            { occurred_at: occurredAt || new Date().toISOString() }
          );

          if (retryResponse?.ok) {
            const destination = actionParams.returnUrl || "/dashboard";
            setStatus("success");
            setMessage(retryResponse.message || `${config.label} registrada correctamente.`);
            showToast(retryResponse.message || `${config.label} registrada`, "success");
            setTimeout(() => {
              navigate(destination, { replace: true });
            }, 3500);
            return;
          }

          throw new Error(retryResponse?.message || "Error al procesar la solicitud.");
        } catch (retryErr) {
          finalError = retryErr;
          statusCode = Number(finalError?.response?.status || 0);
          backendCode = String(finalError?.response?.data?.code || "").trim();
          backendMessage = String(finalError?.response?.data?.message || "").trim();
        }
      }

      const isClientExitAction = effectiveActionKey === "cliente-salida" || effectiveActionKey === "salida-cliente";
      if (
        isClientExitAction &&
        statusCode === 404 &&
        (backendCode === "NO_ACTIVE_VISIT" || /no se encontró una visita activa/i.test(backendMessage))
      ) {
        setStatus("success");
        setMessage("La salida cliente ya estaba cerrada o no tenía una visita activa pendiente.");
        setErrorDetails("");
        showToast("No había visita activa pendiente. Estado sincronizado.", "info");
        setTimeout(() => {
          navigate(actionParams.returnUrl || "/dashboard", { replace: true });
        }, 2500);
        return;
      }

      const duplicateMessage = resolveFriendlyDuplicateMessage({
        currentAction: effectiveActionKey,
        statusCode,
        backendCode,
        backendMessage,
      });
      if (duplicateMessage) {
        setStatus("success");
        setMessage(duplicateMessage);
        setErrorDetails("");
        showToast("Marcación ya registrada. Continuando flujo.", "info");
        setTimeout(() => {
          navigate(actionParams.returnUrl || "/dashboard", { replace: true });
        }, 2500);
        return;
      }

      const info = getAttendanceErrorInfo(finalError, "No se pudo completar la marcación.", "error");
      setStatus("error");
      setMessage(`No se pudo registrar la ${config.label.toLowerCase()}.`);
      setErrorDetails(info.message || "Error desconocido");
      showToast(info.message || "Error de red", info.type || "error");
    }
  }, [
    actionParams.returnUrl,
    config,
    effectiveActionKey,
    effectiveActionParams,
    activeOperationalUsesPersonalVehicle,
    approvedTeleworkRequests,
    navigate,
    operationalCategory,
    operationalPhase,
    resolveFriendlyDuplicateMessage,
    showToast,
  ]);

  useEffect(() => {
    if (authLoading || !user || processedRef.current || !config) return;
    if (shortcutIntentKey && !effectiveActionKey) return;
    if (compatibilityPrompt) return;
    if (shouldPromptExitConfirmation && !exitConfirmAccepted) return;
    if (shouldOfferEntryRegularization || shouldShowPendingEntryRegularization || shouldOfferLateJustification) return;
    if (needsManualClientStep && manualSubmitNonce === 0) return;
    if (needsPostVisitDecisionStep) return;
    if (requiresOperationalStep && manualSubmitNonce === 0) return;

    let cancelled = false;
    const resolveLocationOnly = async () => {
      processedRef.current = true;
      const intentAt = new Date().toISOString();
      setStatus("geolocating");
      try {
        const currentLoc = await withTimeout(
          getLocationForAction(),
          20000,
          "GPS tardó demasiado en responder. Verifica permisos de ubicación y vuelve a intentar."
        );
        if (cancelled) return;
        setStatus("processing");
        setMessage("Ubicación lista. Registrando marcación.");
        setErrorDetails("");
        await handleConfirmMark(currentLoc, intentAt);
      } catch (err) {
        if (!cancelled) {
          const info = getAttendanceErrorInfo(err, "No se pudo obtener la ubicación.", "error");
          setStatus("error");
          setMessage("No se pudo obtener tu ubicación.");
          setErrorDetails(info.message || "Error desconocido");
          showToast(info.message || "Error de red", info.type || "error");
          processedRef.current = false;
        }
      }
    };

    resolveLocationOnly();
    return () => { cancelled = true; };
  }, [
    authLoading,
    user,
    config,
    compatibilityPrompt,
    exitConfirmAccepted,
    effectiveActionKey,
    navigate,
    showToast,
    needsManualClientStep,
    needsPostVisitDecisionStep,
    requiresOperationalStep,
    manualSubmitNonce,
    retryTick,
    effectiveActionParams,
    actionParams.returnUrl,
    handleConfirmMark,
    resolveFriendlyDuplicateMessage,
    shouldOfferEntryRegularization,
    shouldOfferLateJustification,
    shouldPromptExitConfirmation,
    shouldShowPendingEntryRegularization,
    shortcutIntentKey,
  ]);

  // Fase 3 (Plan Maestro Asistencia): reintento sin recargar la pagina, para no
  // perder el contexto ya ingresado (cliente, motivo, kilometraje) en el paso manual.
  const handleRetry = useCallback(() => {
    processedRef.current = false;
    lowAccuracyRecoveryAttemptedRef.current = false;
    setLiveGpsReading(null);
    setStatus("initializing");
    setMessage("");
    setErrorDetails("");
    setCompatibilityPrompt(null);
    setExitConfirmAccepted(false);
    setRetryTick((tick) => tick + 1);
  }, []);

  const gpsSignal = useMemo(
    () => describeGpsSignal(liveGpsReading?.accuracy),
    [liveGpsReading?.accuracy]
  );
  const gpsSourceLabel = useMemo(
    () => describeGpsSource(liveGpsReading?.source),
    [liveGpsReading?.source]
  );

  const handleEntryRegularizationSubmit = useCallback(async () => {
    const normalizedReason = String(entryRegularizationReason || "").trim();
    if (normalizedReason.length < 8) {
      setManualStepError("Describe el motivo con al menos 8 caracteres.");
      return;
    }
    setManualStepError("");
    setEntryRegularizationLoading(true);
    try {
      const res = await requestEntryRegularization({ reason: normalizedReason });
      if (res?.ok) {
        setStatus("success");
        setMessage(res?.message || "Solicitud enviada a Talento Humano.");
        setErrorDetails("");
        showToast(res?.message || "Solicitud enviada a Talento Humano.", "success");
        writeCachedTodayContext(null);
        setTimeout(() => navigate(actionParams.returnUrl || "/dashboard", { replace: true }), 2500);
        return;
      }
      throw new Error(res?.message || "No se pudo enviar la solicitud.");
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error enviando solicitud", "error");
      setManualStepError(info.message || "No se pudo enviar la solicitud.");
      showToast(info.message || "Error enviando solicitud", info.type || "error");
    } finally {
      setEntryRegularizationLoading(false);
    }
  }, [actionParams.returnUrl, entryRegularizationReason, navigate, showToast]);

  const handleLateJustificationSubmit = useCallback(async () => {
    const normalizedReason = String(lateJustificationReason || "").trim();
    if (normalizedReason.length < 8) {
      setManualStepError("Describe una justificacion de al menos 8 caracteres.");
      return;
    }
    setManualStepError("");
    setLateJustificationLoading(true);
    try {
      const res = await justifyLateArrival({
        reason: normalizedReason,
        date: todayAttendance?.date || undefined,
      });
      if (res?.ok) {
        setStatus("success");
        setMessage(res?.message || "Justificacion de atraso registrada.");
        setErrorDetails("");
        showToast(res?.message || "Justificacion de atraso registrada.", "success");
        writeCachedTodayContext(null);
        setTimeout(() => navigate(actionParams.returnUrl || "/dashboard", { replace: true }), 2500);
        return;
      }
      throw new Error(res?.message || "No se pudo registrar la justificacion.");
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error registrando justificacion", "error");
      setManualStepError(info.message || "No se pudo registrar la justificacion.");
      showToast(info.message || "Error registrando justificacion", info.type || "error");
    } finally {
      setLateJustificationLoading(false);
    }
  }, [actionParams.returnUrl, lateJustificationReason, navigate, showToast, todayAttendance?.date]);


  const rememberTypedEntries = () => {
    if (operationalVisitType === "otra") rememberRecentEntry("destination", operationalDestination);
    if (!manualClientId) rememberRecentEntry("prospect", manualProspectName);
  };

  const handleManualClientSubmit = () => {
    setManualStepError("");
    if (requiresOperationalStep) {
      // Mitigacion D1: regla compartida con AttendanceWidget.submitOperationalModal
      // via attendanceFlowUtils.js (misma logica, un solo lugar para mantenerla).
      if (operationalPhase === "start") {
        const categoryCheck = validateOperationalCategoryStep(operationalCategory);
        if (!categoryCheck.ok) {
          setManualStepError(categoryCheck.error);
          return;
        }
        if (isTeleworkCategory(operationalCategory)) {
          if (teleworkRequestMode === "approved") {
            if (!selectedTeleworkRequest) {
              setManualStepError("Selecciona una solicitud aprobada para hoy o usa la opcion de solicitar una nueva.");
              return;
            }
            const requestDate = String(selectedTeleworkRequest.request_date || "").slice(0, 10);
            if (requestDate !== getLocalDateKey()) {
              setManualStepError("Esta solicitud esta aprobada para otra fecha. Solo puedes marcar la solicitud aprobada de hoy.");
              return;
            }
            setManualSubmitNonce(Date.now());
            return;
          }
        }
        const vehicleStartCheck = validateOperationalVehicleStart({
          usesPersonalVehicle: usesPersonalVehicle === "si",
          startKm: startOdometerKm,
          startPhoto: startOdometerPhoto,
        });
        if (!vehicleStartCheck.ok) {
          setManualStepError(vehicleStartCheck.error);
          return;
        }
        const destinationCheck = validateOperationalDestinationStep({
          category: operationalCategory,
          visitType: operationalVisitType,
          destinationLabel: resolvedOperationalDestination.label,
          destinationCity: resolvedOperationalDestination.city,
        });
        if (!destinationCheck.ok) {
          setManualStepError(destinationCheck.error);
          return;
        }
        rememberTypedEntries();
      }
      if (operationalPhase === "end" || operationalPhase === "close") {
        const vehicleClosureCheck = validateOperationalVehicleClosure({
          requiresClosure: activeOperationalUsesPersonalVehicle,
          endKm: endOdometerKm,
          endPhoto: endOdometerPhoto,
        });
        if (!vehicleClosureCheck.ok) {
          setManualStepError(vehicleClosureCheck.error);
          return;
        }
      }
      setManualSubmitNonce(Date.now());
      return;
    }

    if (!manualClientId && !manualProspectName.trim()) {
      setManualStepError("Selecciona un cliente o escribe el nombre del prospecto.");
      return;
    }
    if (!String(effectiveActionParams.destinationCity || "").trim()) {
      setManualStepError("Selecciona o busca la ciudad de la visita.");
      return;
    }
    if (!manualReason.trim()) {
      setManualStepError("El motivo es obligatorio para registrar esta marcación.");
      return;
    }
    rememberTypedEntries();
    setManualSubmitNonce(Date.now());
  };

  const handlePostVisitDecision = (nextAction) => {
    setManualStepError("");
    setManualPostVisitAction(nextAction);
  };

  const goHome = () => navigate("/dashboard");

  if (shortcutIntentKey && !effectiveActionKey && status !== "error") {
    return (
      <CenteredState icon={FiLoader} tone="sky" title="Preparando atajo">
        <p className="mt-2 text-sm text-slate-600">Validando el siguiente paso correcto de tu asistencia.</p>
      </CenteredState>
    );
  }

  if (compatibilityPrompt && config) {
    const originalLabel = ACTION_MAP[compatibilityPrompt.originalAction]?.label || "Otro paso";
    const remappedLabel = ACTION_MAP[compatibilityPrompt.remappedAction]?.label || config.label;
    return (
      <ActionScreen
        title="Atajo actualizado"
        subtitle={compatibilityPrompt.message}
        icon={FiRefreshCw}
        footer={(
          <ActionFooter
            primaryLabel={`Continuar con ${remappedLabel}`}
            primaryIcon={FiArrowRight}
            onPrimary={() => setCompatibilityPrompt(null)}
            onCancel={goHome}
          />
        )}
      >
        <StepCard icon={FiRefreshCw} tone="bg-amber-50 text-amber-600" title="Tu paso de hoy cambió">
          <div className="grid gap-2 text-sm">
            <p className="flex flex-col gap-0.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 sm:flex-row sm:justify-between">
              <span className="text-slate-600">Atajo que abriste</span>
              <span className="font-semibold text-slate-800">{originalLabel}</span>
            </p>
            <p className="flex flex-col gap-0.5 rounded-2xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 sm:flex-row sm:justify-between">
              <span className="text-blue-800">Paso correcto ahora</span>
              <span className="font-semibold text-blue-900">{remappedLabel}</span>
            </p>
          </div>
        </StepCard>
      </ActionScreen>
    );
  }

  if (shouldPromptExitConfirmation) {
    return (
      <ActionScreen
        title="Confirmar salida final"
        subtitle="Esta marcación cierra tu jornada de hoy."
        icon={FiLogOut}
        footer={(
          <ActionFooter
            primaryLabel="Sí, registrar salida"
            primaryIcon={FiLogOut}
            onPrimary={() => setExitConfirmAccepted(true)}
            onCancel={goHome}
          />
        )}
      >
        <StepCard icon={FiClock} tone="bg-amber-50 text-amber-600" title="Antes de salir">
          <p className="text-sm text-slate-600">
            Si todavía tienes una visita o una salida operacional abierta, ciérrala primero desde tu asistencia.
            Después de registrar la salida final ya no podrás marcar otra acción hoy.
          </p>
        </StepCard>
      </ActionScreen>
    );
  }

  if (shouldShowPendingEntryRegularization) {
    return (
      <CenteredState icon={FiClock} tone="amber" title="Entrada en revisión">
        <p className="mt-2 text-sm text-slate-600">
          Tu entrada de hoy ya fue enviada a Talento Humano. No necesitas registrar otra acción desde este atajo.
        </p>
        <button type="button" onClick={goHome} className={`${PRIMARY_BTN_CLASS} mt-6`}>Volver al inicio</button>
      </CenteredState>
    );
  }

  if (shouldOfferEntryRegularization || shouldOfferLateJustification) {
    const isRegularization = shouldOfferEntryRegularization;
    const value = isRegularization ? entryRegularizationReason : lateJustificationReason;
    const loading = isRegularization ? entryRegularizationLoading : lateJustificationLoading;
    const remaining = Math.max(0, 8 - value.trim().length);
    return (
      <ActionScreen
        title={isRegularization ? "Solicitar regularización de entrada" : "Justificar atraso"}
        subtitle={isRegularization
          ? "La hora límite para marcar entrada hoy ya pasó. Envía el motivo a Talento Humano."
          : "Tu entrada se registró con atraso. Envía la justificación de hoy."}
        icon={FiEdit3}
        footer={(
          <ActionFooter
            error={manualStepError}
            primaryLabel={loading ? "Enviando…" : (isRegularization ? "Enviar a Talento Humano" : "Registrar justificación")}
            primaryIcon={FiSend}
            primaryDisabled={loading}
            onPrimary={isRegularization ? handleEntryRegularizationSubmit : handleLateJustificationSubmit}
            onCancel={goHome}
          />
        )}
      >
        <StepCard icon={FiEdit3} tone="bg-indigo-50 text-indigo-600" title="Motivo">
          <Field label="Describe lo ocurrido" hint={remaining > 0 ? `Faltan ${remaining} caracteres como mínimo.` : "Listo para enviar."}>
            <textarea
              value={value}
              onChange={(e) => (isRegularization ? setEntryRegularizationReason : setLateJustificationReason)(e.target.value)}
              rows={4}
              placeholder="Ejemplo: tráfico por cierre de vía en la panamericana"
              className={`${INPUT_CLASS} min-h-[120px]`}
            />
          </Field>
        </StepCard>
      </ActionScreen>
    );
  }

  if (!config && status !== "error") {
    return (
      <CenteredState icon={FiAlertCircle} tone="rose" title="Acción no válida">
        <p className="mt-2 text-sm text-slate-600">El atajo de asistencia que abriste no existe. Vuelve al inicio y marca desde tu asistencia.</p>
        <button type="button" onClick={goHome} className={`${PRIMARY_BTN_CLASS} mt-6`}>Volver al inicio</button>
      </CenteredState>
    );
  }

  if (needsPostVisitDecisionStep) {
    return (
      <ActionScreen title="Salida del cliente" subtitle="Elige qué sigue después de cerrar la visita." icon={FiLogOut}>
        <StepCard icon={FiArrowRight} tone="bg-blue-50 text-blue-600" title="¿Qué haces ahora?">
          <div className="grid gap-2">
            <ChoiceCard
              icon={FiNavigation}
              title="Continuar operación"
              helper="Mantiene la salida abierta para visitar otro cliente o destino."
              onClick={() => handlePostVisitDecision("continue_operation")}
            />
            <ChoiceCard
              icon={FiCornerDownLeft}
              title="Iniciar retorno"
              helper="Pasa la salida a regreso hacia la oficina."
              onClick={() => handlePostVisitDecision("return_to_office")}
            />
          </div>
          <p className="text-xs text-slate-600">
            ¿Terminaste la jornada aquí? Usa el atajo "Cierre de viaje" cuando estés listo para cerrar.
          </p>
        </StepCard>
        <button type="button" onClick={goHome} className={SECONDARY_BTN_CLASS}>Cancelar</button>
      </ActionScreen>
    );
  }

  const renderScheduledClientCards = () => (
    <div className="grid gap-2">
      {scheduledClientsToday.map((client) => {
        const active = String(manualClientId) === String(client.id);
        const name = String(
          client?.commercial_name || client?.business_name || client?.name || client?.nombre || `Cliente #${client.id}`
        ).trim();
        const city = String(client?.city || client?.ciudad || "").trim();
        const isVisitedToday = String(client?.visit_status || "").trim().toLowerCase() === "visited";
        return (
          <ChoiceCard
            key={client.id}
            active={active}
            muted={isVisitedToday}
            icon={FiCalendar}
            title={name}
            helper={isVisitedToday ? `${city ? `${city} · ` : ""}Ya visitado hoy: elígelo solo si es una re-visita.` : (city || "Sin ciudad registrada")}
            badge={isVisitedToday ? (
              <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-700">Visitado</span>
            ) : null}
            onClick={() => {
              setManualClientId(String(client.id));
              setManualProspectName("");
              setOperationalDestinationCity(getClientCity(client));
              setManualStepError("");
            }}
          />
        );
      })}
    </div>
  );

  const renderClientSearch = () => (
    <SearchableSelect
      label="Buscar cliente"
      ariaLabel="Buscar cliente"
      loading={loadingClients}
      disabled={loadingClients}
      options={availableClients.map((client) => ({
        value: String(client.id),
        label: String(client?.commercial_name || client?.business_name || client?.name || client?.nombre || client?.razon_social || `Cliente #${client.id}`).trim(),
        description: [
          getClientCity(client),
          `N.º ${client.id}`,
          (client?.scheduled_info?.is_planned_commercial || client?.scheduled_info?.is_planned_technical || client?.scheduled_info?.is_planned) ? "Programado hoy" : "",
        ].filter(Boolean).join(" · "),
        keywords: String(client?.razon_social || client?.business_name || ""),
      }))}
      value={manualClientId}
      onChange={(id) => {
        setManualClientId(id);
        setManualStepError("");
        if (id) {
          const resolvedClient = availableClients.find((client) => String(client.id) === String(id));
          setManualProspectName("");
          setOperationalDestinationCity(getClientCity(resolvedClient));
        } else {
          setOperationalDestinationCity("");
        }
      }}
      onQueryChange={setClientSearchTerm}
      placeholder="Nombre, ciudad o número del cliente"
      emptyText="No hay clientes con ese nombre. Usa Prospecto si es nuevo."
    />
  );

  const renderLoadingClients = () => (
    <div className="grid gap-2" aria-hidden="true">
      {[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-slate-100" />)}
    </div>
  );

  if (needsManualClientStep && manualSubmitNonce === 0) {
    return (
      <ActionScreen
        title={config?.label || "Visita a cliente"}
        subtitle="Indica a qué cliente vas y el motivo de la visita."
        icon={FiUsers}
        footer={(
          <ActionFooter
            error={manualStepError}
            primaryLabel="Registrar visita"
            onPrimary={handleManualClientSubmit}
            onCancel={goHome}
          />
        )}
      >
        <StepCard icon={FiCalendar} tone="bg-blue-50 text-blue-600" title="Cliente" subtitle="Paso 1">
          {loadingClients ? renderLoadingClients() : scheduledClientsToday.length > 0 ? renderScheduledClientCards() : renderClientSearch()}
          <SearchableSelect
            label="¿No está en la lista? Escribe el prospecto"
            options={recentEntryOptions("prospect")}
            inputValue={manualProspectName}
            onInputChange={(text) => {
              setManualProspectName(text);
              if (text.trim()) {
                setManualClientId("");
              }
            }}
            onSelect={(option) => {
              setManualProspectName(option.value);
              setManualClientId("");
            }}
            placeholder="Nombre del prospecto"
          />
        </StepCard>

        <StepCard icon={FiMapPin} tone="bg-sky-50 text-sky-600" title="Ciudad y motivo" subtitle="Paso 2">
          {renderOperationalCityField({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })}
          {manualClientId ? (
            <p className="-mt-1 text-xs text-slate-600">Puedes cambiar la ciudad si la visita es en otra sede.</p>
          ) : null}
          <Field label="Motivo (obligatorio)" hint="Toca una opción o escribe el motivo.">
            <QuickChoiceChips ariaLabel="Motivos frecuentes" options={QUICK_VISIT_REASONS} value={manualReason} onPick={setManualReason} />
            <input
              type="text"
              value={manualReason}
              enterKeyHint="done"
              autoCapitalize="sentences"
              onChange={(e) => setManualReason(e.target.value)}
              placeholder="Otro motivo"
              className={`${INPUT_CLASS} mt-1`}
            />
          </Field>
        </StepCard>
      </ActionScreen>
    );
  }

  if (requiresOperationalStep && manualSubmitNonce === 0) {
    const requiresVehicleClosure = operationalPhase !== "start" && activeOperationalUsesPersonalVehicle;
    const isStart = operationalPhase === "start";
    const isTeleworkStart = isStart && isTeleworkCategory(operationalCategory);
    const isExitStart = isStart && isOperationalExitCategory(operationalCategory);
    const selectedClientLacksCity = operationalVisitType === "cronograma" && Boolean(manualClientId)
      && !String(selectedOperationalClient?.city || selectedOperationalClient?.ciudad || selectedOperationalClient?.shipping_city || "").trim();
    const title = isStart
      ? (isTeleworkStart ? "Registrar teletrabajo" : "Registrar salida")
      : (activeOperationalIsTelework ? "Finalizar teletrabajo" : "Cerrar salida operacional");
    const subtitle = isStart
      ? (isTeleworkStart
        ? "Registra tu jornada remota con la ciudad desde la que trabajas."
        : "Elige el tipo de salida, el destino y cómo te movilizas.")
      : (activeOperationalIsTelework
        ? "Confirma el cierre de tu jornada remota."
        : "Completa el cierre de la salida operacional activa.");
    const primaryLabel = activeOperationalIsTelework
      ? "Finalizar teletrabajo"
      : isTeleworkStart
        ? (teleworkRequestMode === "approved" && selectedTeleworkRequest ? "Registrar teletrabajo" : "Solicitar teletrabajo")
        : isStart ? "Registrar salida" : "Registrar cierre";
    let stepNumber = 0;
    const nextStep = () => `Paso ${++stepNumber}`;

    return (
      <ActionScreen
        title={title}
        subtitle={subtitle}
        icon={isTeleworkStart || activeOperationalIsTelework ? FiHome : FiNavigation}
        accents={[FiMapPin]}
        footer={(
          <ActionFooter
            error={manualStepError}
            primaryLabel={primaryLabel}
            primaryIcon={isTeleworkStart && teleworkRequestMode !== "approved" ? FiSend : FiCheckCircle}
            onPrimary={handleManualClientSubmit}
            onCancel={goHome}
          />
        )}
      >
        {isStart ? (
          <>
            <StepCard icon={FiBriefcase} tone="bg-blue-50 text-blue-600" title="Tipo de salida" subtitle={nextStep()}>
              <div className="grid gap-2 sm:grid-cols-2">
                {OPERATIONAL_CATEGORY_OPTIONS.map((option) => (
                  <ChoiceCard
                    key={option.value}
                    icon={CATEGORY_ICONS[option.value] || FiBriefcase}
                    active={operationalCategory === option.value}
                    title={option.label}
                    helper={option.helper}
                    onClick={() => {
                      setOperationalCategory(option.value);
                      setManualStepError("");
                      if (option.value === "teletrabajo") {
                        setUsesPersonalVehicle("no");
                      } else {
                        setSelectedTeleworkRequestId("");
                      }
                    }}
                  />
                ))}
              </div>
            </StepCard>

            {isExitStart ? (
              <StepCard icon={FiMapPin} tone="bg-sky-50 text-sky-600" title="¿A dónde vas?" subtitle={nextStep()}>
                <div className="grid gap-2 sm:grid-cols-3">
                  {OPERATIONAL_VISIT_TYPE_OPTIONS.map((option) => (
                    <ChoiceCard
                      key={option.value}
                      icon={VISIT_TYPE_ICONS[option.value] || FiMapPin}
                      active={operationalVisitType === option.value}
                      title={option.label}
                      helper={option.helper}
                      onClick={() => {
                        setOperationalVisitType(option.value);
                        setManualStepError("");
                      }}
                    />
                  ))}
                </div>

                {operationalVisitType === "cronograma" ? (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    {loadingClients ? renderLoadingClients() : scheduledClientsToday.length > 0 ? (
                      <>
                        <p className={LABEL_CLASS}>Clientes de tu cronograma de hoy</p>
                        {renderScheduledClientCards()}
                      </>
                    ) : (
                      <>
                        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
                          No tienes clientes planificados hoy. Busca el cliente o usa "Prospecto" u "Otra gestión".
                        </p>
                        {renderClientSearch()}
                      </>
                    )}
                    {selectedClientLacksCity
                      ? renderOperationalCityField({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })
                      : null}
                  </div>
                ) : null}

                {operationalVisitType === "prospecto" ? (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <SearchableSelect
                      label="Prospecto"
                      options={recentEntryOptions("prospect")}
                      inputValue={manualProspectName}
                      onInputChange={(text) => {
                        setManualProspectName(text);
                        setManualClientId("");
                      }}
                      onSelect={(option) => {
                        setManualProspectName(option.value);
                        setManualClientId("");
                      }}
                      placeholder="Nombre del prospecto"
                    />
                    {renderOperationalCityField({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })}
                  </div>
                ) : null}

                {operationalVisitType === "otra" ? (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <SearchableSelect
                      label="Destino"
                      options={recentEntryOptions("destination")}
                      inputValue={operationalDestination}
                      onInputChange={setOperationalDestination}
                      onSelect={(option) => setOperationalDestination(option.value)}
                      placeholder="Banco Pichincha matriz, Ministerio de Trabajo…"
                      hint="Te sugerimos los destinos que ya usaste en este teléfono."
                    />
                    {renderOperationalCityField({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })}
                  </div>
                ) : null}
              </StepCard>
            ) : null}

            {isTeleworkStart ? (
              <StepCard icon={FiHome} tone="bg-emerald-50 text-emerald-600" title="Jornada remota" subtitle={nextStep()}>
                {teleworkRequestsLoading ? renderLoadingClients() : null}

                {!teleworkRequestsLoading && markableTeleworkRequests.length > 0 ? (
                  <div className="space-y-2">
                    <p className={LABEL_CLASS}>Aprobadas para hoy</p>
                    {markableTeleworkRequests.map((request) => (
                      <ChoiceCard
                        key={request.id}
                        icon={FiCheckCircle}
                        active={teleworkRequestMode === "approved" && String(selectedTeleworkRequestId) === String(request.id)}
                        title={`Teletrabajo · ${request.city || "Sin ciudad"}`}
                        helper={request.reason ? `Motivo: ${request.reason}` : `Fecha: ${String(request.request_date || "").slice(0, 10)}`}
                        onClick={() => {
                          setSelectedTeleworkRequestId(String(request.id));
                          setTeleworkRequestMode("approved");
                          setTeleworkRequestDate(String(request.request_date || "").slice(0, 10));
                          setOperationalDestinationCity(String(request.city || ""));
                          setOperationalDetail(String(request.reason || ""));
                          setManualStepError("");
                        }}
                      />
                    ))}
                  </div>
                ) : null}

                {!teleworkRequestsLoading && markableTeleworkRequests.length === 0 ? (
                  <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">
                    No tienes solicitudes aprobadas para hoy. Puedes enviar una nueva abajo.
                  </p>
                ) : null}

                {!teleworkRequestsLoading && approvedTeleworkRequests.some((request) => String(request?.request_date || "").slice(0, 10) !== todayKey) ? (
                  <p className="rounded-2xl border border-sky-100 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-800">
                    Tienes solicitudes aprobadas para otra fecha. Solo se marca la aprobada para hoy.
                  </p>
                ) : null}

                <div className="space-y-3 border-t border-slate-100 pt-3">
                  <ChoiceCard
                    icon={FiSend}
                    active={teleworkRequestMode === "request"}
                    title="Solicitar teletrabajo"
                    helper="Si todavía no tienes una solicitud aprobada."
                    onClick={() => {
                      setTeleworkRequestMode("request");
                      setSelectedTeleworkRequestId("");
                      setOperationalDetail("");
                      setManualStepError("");
                    }}
                  />
                  {teleworkRequestMode === "request" ? (
                    <>
                      <Field label="Fecha del teletrabajo">
                        <input
                          type="date"
                          min={getLocalDateKey()}
                          value={teleworkRequestDate}
                          onChange={(event) => setTeleworkRequestDate(event.target.value)}
                          className={INPUT_CLASS}
                        />
                      </Field>
                      {renderOperationalCityField({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })}
                      <Field label="Motivo (opcional)">
                        <textarea
                          value={operationalDetail}
                          onChange={(event) => setOperationalDetail(event.target.value)}
                          rows={2}
                          placeholder="Indica el motivo de la jornada remota"
                          className={INPUT_CLASS}
                        />
                      </Field>
                    </>
                  ) : null}
                </div>
              </StepCard>
            ) : null}

            {!isTeleworkStart && operationalCategory ? (
              <StepCard icon={FiTruck} tone="bg-indigo-50 text-indigo-600" title="Movilidad" subtitle={nextStep()}>
                <div className="grid gap-2 sm:grid-cols-2">
                  <ChoiceCard
                    icon={FiUser}
                    active={usesPersonalVehicle === "no"}
                    title="Sin vehículo personal"
                    helper="Transporte de la empresa, taxi o a pie."
                    onClick={() => setUsesPersonalVehicle("no")}
                  />
                  <ChoiceCard
                    icon={FiTruck}
                    active={usesPersonalVehicle === "si"}
                    title="Con vehículo personal"
                    helper="Pide kilometraje y foto para el viático."
                    onClick={() => setUsesPersonalVehicle("si")}
                  />
                </div>
                {usesPersonalVehicle === "si" ? (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <Field label="Kilometraje inicial">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={startOdometerKm}
                        onChange={(e) => setStartOdometerKm(e.target.value)}
                        className={INPUT_CLASS}
                        placeholder="Ejemplo: 152340"
                      />
                    </Field>
                    <CameraCaptureField
                      label="Foto del kilometraje inicial"
                      hint="Tómala ahora, al momento de salir."
                      value={startOdometerPhoto}
                      onChange={setStartOdometerPhoto}
                      fileNamePrefix="odometro_inicio"
                    />
                  </div>
                ) : null}
              </StepCard>
            ) : null}
          </>
        ) : (
          <>
            {activeOperationalIsTelework ? (
              <StepCard icon={FiHome} tone="bg-emerald-50 text-emerald-600" title="Jornada remota activa">
                <p className="text-sm text-slate-600">Confirma el cierre cuando termines tu jornada de teletrabajo. No se pide destino ni kilometraje.</p>
                <p className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700">
                  Ciudad: {activeOperationalException?.operational_destination_city || "Sin ciudad registrada"}
                </p>
              </StepCard>
            ) : (
              <StepCard
                icon={FiFlag}
                tone="bg-blue-50 text-blue-600"
                title={operationalPhase === "close" ? "Cierre fuera de oficina" : "Cierre de la salida"}
                subtitle={requiresVehicleClosure ? "Requiere kilometraje final y foto." : "Sin control de kilometraje."}
              >
                {activeOperationalException?.operational_destination_label ? (
                  <p className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-700">
                    Destino: <span className="font-semibold">{activeOperationalException.operational_destination_label}</span>
                    {activeOperationalException?.operational_destination_city ? ` · ${activeOperationalException.operational_destination_city}` : ""}
                  </p>
                ) : null}
                <Field label={operationalPhase === "close" ? "Motivo del cierre fuera de oficina" : "Observación de cierre"}>
                  <textarea
                    value={operationalDetail}
                    onChange={(e) => setOperationalDetail(e.target.value)}
                    rows={3}
                    placeholder="Qué se hizo en la salida"
                    className={INPUT_CLASS}
                  />
                </Field>
              </StepCard>
            )}

            {requiresVehicleClosure ? (
              <StepCard icon={FiTruck} tone="bg-indigo-50 text-indigo-600" title="Vehículo personal" subtitle="Datos para el viático">
                <Field label="Kilometraje final">
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={endOdometerKm}
                    onChange={(e) => setEndOdometerKm(e.target.value)}
                    className={INPUT_CLASS}
                    placeholder="Ejemplo: 152380"
                  />
                </Field>
                <CameraCaptureField
                  label="Foto del kilometraje final"
                  hint="Tómala ahora, al momento del cierre."
                  value={endOdometerPhoto}
                  onChange={setEndOdometerPhoto}
                  fileNamePrefix="odometro_fin"
                />
                <VehicleFuelFields
                  inputClassName={INPUT_CLASS}
                  labelClassName={`mb-1.5 block ${LABEL_CLASS}`}
                />
              </StepCard>
            ) : null}
          </>
        )}
      </ActionScreen>
    );
  }

  if (status === "success") {
    return (
      <CenteredState icon={FiCheckCircle} tone="emerald" title="¡Listo!">
        <p className="mt-2 text-base font-medium text-emerald-700">{message}</p>
        <p className="mt-4 text-sm text-slate-600">Te llevamos al inicio en unos segundos.</p>
        <button type="button" onClick={goHome} className={`${SECONDARY_BTN_CLASS} mt-6`}>Ir ahora</button>
      </CenteredState>
    );
  }

  if (status === "error") {
    return (
      <CenteredState icon={FiAlertCircle} tone="rose" title="No se pudo registrar">
        <p className="mt-2 text-base font-medium text-rose-700">{message}</p>
        {errorDetails ? (
          <p className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-sm text-slate-600">{errorDetails}</p>
        ) : null}
        <div className="mt-6 grid gap-2">
          <button type="button" onClick={handleRetry} className={PRIMARY_BTN_CLASS}>
            <FiRefreshCw size={16} aria-hidden="true" /> Reintentar
          </button>
          <button type="button" onClick={goHome} className={SECONDARY_BTN_CLASS}>Ir al inicio</button>
        </div>
      </CenteredState>
    );
  }

  if (status === "geolocating") {
    return (
      <CenteredState icon={FiMapPin} tone="sky" title="Obteniendo ubicación">
        <p className="mt-2 text-sm text-slate-600">Mantén el teléfono quieto unos segundos, mejor cerca de una ventana o al aire libre.</p>
        <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left">
          <div className="flex items-center justify-between gap-3">
            <span className={LABEL_CLASS}>Señal GPS</span>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${gpsSignal.toneClass}`}>{gpsSignal.label}</span>
          </div>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-2xl font-semibold text-slate-900">{formatGpsAccuracy(liveGpsReading?.accuracy)}</p>
              <p className="mt-0.5 text-xs text-slate-600">{gpsSourceLabel}</p>
            </div>
            <p className="text-xs leading-5 text-slate-600 sm:max-w-[12rem] sm:text-right">{gpsSignal.helper}</p>
          </div>
          <p className="mt-3 border-t border-slate-200 pt-3 text-xs text-slate-600">
            Se acepta una precisión de hasta {GPS_ACCURACY_LIMIT_METERS} m.
          </p>
        </div>
        {helpHint ? <p className="mt-4 text-xs text-slate-600">{helpHint}</p> : null}
      </CenteredState>
    );
  }

  if (status === "processing") {
    return (
      <CenteredState icon={FiLoader} tone="sky" title={`Registrando ${String(config?.label || "marcación").toLowerCase()}`}>
        <p className="mt-2 text-sm text-slate-600">No cierres esta pantalla, estamos guardando tu marcación.</p>
      </CenteredState>
    );
  }

  return (
    <CenteredState icon={FiLoader} tone="slate" title="Verificando sesión">
      <p className="mt-2 text-sm text-slate-600">Un momento…</p>
    </CenteredState>
  );
};

export default AttendanceAction;
