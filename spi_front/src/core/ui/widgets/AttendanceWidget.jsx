import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { FiClock, FiCoffee, FiSun, FiMoon, FiHome, FiTrendingUp, FiCheckCircle, FiMapPin, FiChevronLeft, FiChevronRight, FiUsers, FiLogIn, FiLogOut, FiBriefcase, FiCalendar, FiUserPlus, FiTruck, FiUser, FiAlertCircle, FiNavigation, FiCornerDownLeft, FiZap, FiArrowDown, FiChevronDown, FiFlag, FiStar, FiSearch } from "react-icons/fi";
import confetti from "canvas-confetti";

import Button, { actionBtnClass, actionBtnNeutralClass } from "../components/Button";
import Modal from "../components/Modal";
import CameraCaptureField from "../components/CameraCaptureField";
import VehicleFuelFields from "../components/VehicleFuelFields";
import SearchableSelect, { normalizeSearchText } from "../components/SearchableSelect";
import IconIllustration from "../components/IconIllustration";
import WorkdayScene from "./WorkdayScene";
import UnplannedClientPicker, { findVisitClientByName } from "./UnplannedClientPicker";
import ChoiceCard from "../components/ChoiceCard";

import VisitOutcomeFields, { emptyOutcome, outcomeError, outcomePayload } from "../components/VisitOutcomeFields";
import WeeklyFuelCard from "./WeeklyFuelCard";
import { useUI } from "../useUI";
import { getAttendanceErrorInfo } from "../attendanceErrorUtils";
import {
  isOperationalFlow,
  resolveAttendancePendingActions,
  validateOperationalCategoryStep,
  validateOperationalVehicleStart,
  validateOperationalVehicleClosure,
  buildOperationalStartPayload,
  buildOperationalClosurePayload,
  buildOperationalTripClosePayload,
  isOperationalExitCategory,
  isTeleworkCategory,
  validateOperationalDestinationStep,
  recentEntryOptions,
  buildCityOptions,
  rememberRecentEntry,
} from "../attendanceFlowUtils";

import {
  clockIn,
  clockOutLunch,
  clockInLunch,
  clockOut,
  marcarVisitaEntrada,
  marcarVisitaSalida,
  marcarSalidaOficina,
  marcarEntradaOficina,
  marcarAlmuerzoSalidaOperacional,
  marcarAlmuerzoEntradaOperacional,
  marcarLlegadaDestino,
  marcarCierreViaje,
  justifyLateArrival,
  requestEntryRegularization,
  requestExitRegularization,
  registerException,
  finishPermissionExit,
  updateExceptionStatus,
  getActiveException,
  getTodayAttendance,
  createTeleworkRequest,
  getTeleworkRequests,
  getAttendanceLivePresence,
  getAttendanceRange,
  syncAttendanceLocation,
  flushAttendanceOfflineQueue,
  getAttendanceOfflineQueueSize,
  subscribeAttendanceOfflineQueue,
} from "../../api/attendanceApi";
import { useAutoUpdate } from "../../api/index";
import { fetchClients } from "../../api/clientsApi";
import ECUADOR_LOCATIONS from "../../../data/ecuadorGeography";
import { formatTimeSafe, toDate } from "../../../shared/utils/dateUtils";
import { useAuth } from "../../auth/useAuth";
import { useConfirmDialog } from "../components/ReasonModal";
import {
  getLocationForAction as getSharedLocation,
  startLocationPrewarm,
  stopLocationPrewarm,
} from "../../../shared/utils/attendanceLocationCache";

const CATEGORY_ICONS = { operacional: FiBriefcase, teletrabajo: FiHome };
// "En camino a…" del tramo actual de una salida (mismo texto que el panel de presencia del backend).
const describeHeading = (kind, label) => {
  const k = String(kind || "").trim().toLowerCase();
  if (k === "almuerzo") return "En camino al almuerzo";
  // Al final del dia unos vuelven a la oficina y otros, fuera de horario, directo a casa.
  if (k === "oficina") return "Retorno a base";
  if (k !== "cliente" && k !== "gestion") return null;
  const name = String(label || "").trim();
  return name ? `En camino a ${name}` : k === "cliente" ? "En camino a otro cliente" : "En camino a otra gestión";
};
const VISIT_TYPE_ICONS = { cronograma: FiCalendar, cliente: FiBriefcase, prospecto: FiUserPlus, otra: FiMapPin };

const LIVE_PRESENCE_CARD_PAGE_SIZE = 4;
const PUNCTUALITY_BASE_MINUTES = 9 * 60;
const ENTRY_MARK_CUTOFF_MINUTES = 9 * 60 + 20; // 09:20 — after this, entry is blocked
const LUNCH_MAX_DURATION_MINUTES = 60;
const LUNCH_REMINDER_REMAINING_MINUTES = 10;
const ATTENDANCE_LOCATION_FIELDS = Object.freeze({
  entry: "entry_location",
  lunch_start: "lunch_start_location",
  lunch_end: "lunch_end_location",
  exit: "exit_location",
});
const EXCEPTION_LOCATION_FIELDS = Object.freeze({
  start: "start_location",
  arrival: "arrival_location",
  departure: "departure_location",
  return: "return_location",
});

const EXCEPTION_TYPE_LABELS = {
  operacion_campo: "Operación de campo",
  teletrabajo: "Teletrabajo",
  personal: "Salida personal",
  permiso: "Permiso aprobado",
  medico: "Permiso de salud",
};
const exceptionTypeText = (type, fallback) =>
  EXCEPTION_TYPE_LABELS[String(type || "").toLowerCase()] || fallback;

const FIELD_VISIT_TYPE_OPTIONS = Object.freeze([
  { value: "cronograma", label: "Cliente de cronograma", helper: "Visita planificada del día" },
  { value: "cliente", label: "Cliente sin cronograma", helper: "Cliente que ya trabaja con FAM" },
  { value: "prospecto", label: "Prospecto", helper: "Posible cliente nuevo" },
  { value: "otra", label: "Otra gestión", helper: "Banco, ministerio, proveedor u otro destino" },
]);
const OPERATIONAL_CATEGORY_OPTIONS = Object.freeze([
  { value: "operacional", label: "Salida operacional", helper: "Gestión laboral fuera de la oficina" },
  { value: "teletrabajo", label: "Teletrabajo", helper: "Jornada laboral desde ubicación remota" },
]);
const COMMERCIAL_SCHEDULE_ROLES = new Set([
  "comercial",
  "asesor_comercial",
  "acp_comercial",
  "jefe_comercial",
  "backoffice",
  "backoffice_comercial",
]);
const TECHNICAL_SCHEDULE_ROLES = new Set([
  "tecnico",
  "ing_servicio",
  "esp_app",
  "servicio_tecnico",
  "jefe_tecnico",
  "jefe_servicio",
  "jefe_servicio_tecnico",
]);
const hasExactTalentHumanRole = (user = {}) => [
  user.role,
  user.scope,
  user.role_name,
  user.rol,
  ...(Array.isArray(user.roles) ? user.roles : []),
  ...(Array.isArray(user.scopes) ? user.scopes : []),
].map((value) => String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_")).includes("talento_humano");
const CONTROL_INPUT_CLASS =
  "min-h-[48px] w-full rounded-2xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 focus-visible:border-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-200";
const CONTROL_TEXTAREA_CLASS = `${CONTROL_INPUT_CLASS} resize-none`;
const ACTION_BTN_BASE_CLASS = actionBtnClass;
const ACTION_BTN_NEUTRAL_CLASS = actionBtnNeutralClass;
const ACTION_BTN_MODAL_PRIMARY_CLASS =
  "w-full sm:w-auto min-h-[44px] rounded-xl px-6 py-2 font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-70";
const ACTION_BTN_MODAL_SECONDARY_CLASS =
  "w-full sm:w-auto min-h-[44px] rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-70";

const getLocalDateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getLunchCountdown = (lunchStart, now = new Date()) => {
  const start = toDate(lunchStart);
  if (!start || Number.isNaN(start.getTime())) return null;

  const remainingSeconds = Math.max(
    0,
    Math.ceil(((LUNCH_MAX_DURATION_MINUTES * 60 * 1000) - (now.getTime() - start.getTime())) / 1000),
  );
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  return {
    remainingSeconds,
    display: `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`,
  };
};

const getClientDisplayLabel = (client) => {
  const name = String(client?.name || "").trim() || `Cliente ${client?.id || ""}`;
  const city = String(client?.city || "").trim();
  return [name, city].filter(Boolean).join(" · ");
};

const getPlannedVisitTypeMeta = ({ isCommercial, isTechnical }) => {
  if (isCommercial && isTechnical) {
    return {
      label: "Comercial y tecnica",
      badgeClass: "bg-[#DBEAFE] text-[#1D4ED8]",
    };
  }
  if (isTechnical) {
    return {
      label: "Tecnica",
      badgeClass: "bg-[#DCFCE7] text-[#166534]",
    };
  }
  return {
    label: "Comercial",
    badgeClass: "bg-[#E0F2FE] text-[#0C4A6E]",
  };
};

const normalizeClientSearchValue = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const resolveLeadIdFromInput = (inputValue, leads = []) => {
  const raw = String(inputValue || "").trim();
  if (!raw) return null;

  const exact = leads.find((lead) => getClientDisplayLabel(lead).toLowerCase() === raw.toLowerCase());
  if (exact?.id != null) return String(exact.id);

  const byName = leads.filter((lead) => String(lead?.name || "").trim().toLowerCase() === raw.toLowerCase());
  if (byName.length === 1 && byName[0]?.id != null) return String(byName[0].id);

  return null;
};

const InlineEmpty = ({ icon, accents = [], tone = "slate", title, description }) => (
  <div className="flex items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white px-3 py-3">
    <IconIllustration icon={icon} accents={accents} tone={tone} size="xs" still />
    <div className="min-w-0">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description ? <p className="mt-0.5 text-xs text-slate-600">{description}</p> : null}
    </div>
  </div>
);

const formatElapsedHours = (hours) => {
  const totalMinutes = Math.max(0, Math.round(Number(hours || 0) * 60));
  const days = Math.floor(totalMinutes / 1440);
  const h = Math.floor((totalMinutes % 1440) / 60);
  const m = totalMinutes % 60;
  if (days > 0) return `${days} d ${h} h`;
  if (h > 0) return m ? `${h} h ${m} min` : `${h} h`;
  return `${m} min`;
};

const getElapsedMinutes = (value, now = new Date()) => {
  const parsed = toDate(value);
  if (!parsed) return 0;
  return Math.max(0, Math.round((now.getTime() - parsed.getTime()) / 60000));
};

const ECUADOR_TZ = "America/Guayaquil";

const getEcuadorEntryMinutes = (entryTime) => {
  const parsed = toDate(entryTime);
  if (!parsed) return Number.POSITIVE_INFINITY;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ECUADOR_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
  }).formatToParts(parsed);
  const partMap = parts.reduce((acc, p) => {
    if (p.type !== "literal") acc[p.type] = Number(p.value);
    return acc;
  }, {});
  const hour = Number(partMap.hour);
  const minute = Number(partMap.minute);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return Number.POSITIVE_INFINITY;
  return (hour * 60) + minute;
};

const mapActiveTimeOffToExceptionPreset = (timeOff) => {
  if (!timeOff || String(timeOff?.tipo_solicitud || "").toLowerCase() !== "permiso") return null;
  const tipoPermiso = String(timeOff?.tipo_permiso || "").toLowerCase();
  if (tipoPermiso === "salud") {
    return {
      type: "medico",
      description: "Salida por permiso de salud aprobado",
      actionLabel: "Salida a permiso",
      returnLabel: "Entrada de permiso",
    };
  }
  return {
    type: "permiso",
    description: `Salida por permiso de ${tipoPermiso || "colaborador"} aprobado`,
    actionLabel: "Salida a permiso",
    returnLabel: "Entrada de permiso",
  };
};

const isPermissionLikeException = (exception) => {
  const type = String(exception?.type || "").trim().toLowerCase();
  return type === "permiso" || type === "medico";
};

const permissionCoincidesWithEntryStart = (timeOff) => {
  const tipoSolicitud = String(timeOff?.tipo_solicitud || "").trim().toLowerCase();
  if (tipoSolicitud !== "permiso") return false;
  const startMinutes = getEcuadorEntryMinutes(timeOff?.fecha_inicio_hora);
  return Number.isFinite(startMinutes) && startMinutes <= PUNCTUALITY_BASE_MINUTES;
};

const permissionEndsWithWorkdayClose = (timeOff) => {
  const tipoSolicitud = String(timeOff?.tipo_solicitud || "").trim().toLowerCase();
  if (tipoSolicitud !== "permiso") return false;
  const endMinutes = getEcuadorEntryMinutes(timeOff?.fecha_fin_hora);
  return Number.isFinite(endMinutes) && endMinutes >= (18 * 60);
};

const parseLocationCoord = (value) => {
  if (!value || typeof value !== "string") return null;
  const [latRaw, lngRaw] = value.split(",");
  const lat = Number(latRaw?.trim());
  const lng = Number(lngRaw?.trim());
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (Math.abs(lat) <= 0.0005 && Math.abs(lng) <= 0.0005) return null;
  return { lat, lng };
};

const hasValidAttendanceLocation = (record, target) => {
  const field = ATTENDANCE_LOCATION_FIELDS[target];
  if (!field) return true;
  return Boolean(parseLocationCoord(record?.[field]));
};

const hasValidExceptionLocation = (record, target) => {
  const field = EXCEPTION_LOCATION_FIELDS[target];
  if (!field) return true;
  return Boolean(parseLocationCoord(record?.[field]));
};

const mapExceptionStatusToSyncTarget = (status) => {
  const normalized = String(status || "").trim().toUpperCase();
  if (normalized === "ON_SITE") return "arrival";
  if (normalized === "RETURNING") return "departure";
  if (normalized === "COMPLETED") return "return";
  return null;
};

const selectBestTodayAttendance = (rows = []) => {
  const normalized = Array.isArray(rows) ? rows.filter(Boolean) : [];
  if (!normalized.length) return null;

  const toRank = (row) => {
    const hasEntry = row?.entry_time ? 1 : 0;
    const hasExit = row?.exit_time ? 1 : 0;
    const hasGeo =
      (parseLocationCoord(row?.entry_location) ? 1 : 0) +
      (parseLocationCoord(row?.lunch_start_location) ? 1 : 0) +
      (parseLocationCoord(row?.lunch_end_location) ? 1 : 0) +
      (parseLocationCoord(row?.exit_location) ? 1 : 0);
    const updatedAt = toDate(row?.updated_at || row?.created_at)?.getTime() || 0;
    const idRank = Number(row?.id) || 0;
    return [hasEntry, hasExit, hasGeo, updatedAt, idRank];
  };

  return normalized.sort((a, b) => {
    const aRank = toRank(a);
    const bRank = toRank(b);
    for (let i = 0; i < aRank.length; i += 1) {
      if (aRank[i] !== bRank[i]) return bRank[i] - aRank[i];
    }
    return 0;
  })[0];
};

const AttendanceWidget = () => {
  const reduceMotion = useReducedMotion();
  const { showToast } = useUI();
  const { user, handleSessionExpired } = useAuth();

  const [attendance, setAttendance] = useState(null);
  const [loading, setLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [showCelebration, setShowCelebration] = useState(false);

  const [activeException, setActiveException] = useState(null);

  // Geolocation state
  const [locationLoading, setLocationLoading] = useState(false);
  const [cachedLocation, setCachedLocation] = useState(null);
  const [, setCachedLocationAccuracy] = useState(null);
  const [, setLocationTimestamp] = useState(null);
  const [widgetModalOpen, setWidgetModalOpen] = useState(false);
  const [confirm, confirmDialog] = useConfirmDialog();
  const [livePresence, setLivePresence] = useState([]);
  const [selectedPresenceCity, setSelectedPresenceCity] = useState("");
  const [presenceOpen, setPresenceOpen] = useState(false);
  const [agendaExpanded, setAgendaExpanded] = useState(false);
  const [agendaQuery, setAgendaQuery] = useState("");
  const fieldOpsSectionRef = useRef(null);
  const [selectedPresencePage, setSelectedPresencePage] = useState(0);
  const [lateJustificationModalOpen, setLateJustificationModalOpen] = useState(false);
  const [lateJustificationReason, setLateJustificationReason] = useState("");
  const [lateJustificationSubmitting, setLateJustificationSubmitting] = useState(false);
  const [entryRegularizationOpen, setEntryRegularizationOpen] = useState(false);
  const [entryRegularizationReason, setEntryRegularizationReason] = useState("");
  const [entryRegularizationCause, setEntryRegularizationCause] = useState("late");
  const [entryRegularizationArrival, setEntryRegularizationArrival] = useState("");
  const nowHHMM = () => new Date().toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Guayaquil" });
  const [entryRegularizationLoading, setEntryRegularizationLoading] = useState(false);
  const [entryRegularizationSent, setEntryRegularizationSent] = useState(false);
  const [exitRegularization, setExitRegularization] = useState(null); // { date, exitTime, reason }
  const [exitRegularizationLoading, setExitRegularizationLoading] = useState(false);
  const [exitRegularizationSentDates, setExitRegularizationSentDates] = useState([]);
  const [fieldVisitType, setFieldVisitType] = useState("cronograma");
  const [fieldUnplannedClient, setFieldUnplannedClient] = useState(null);
  const [selectedFieldAction, setSelectedFieldAction] = useState("office_exit");
  const [fieldClientId, setFieldClientId] = useState("");
  const [fieldProspectName, setFieldProspectName] = useState("");
  const [fieldLeadId, setFieldLeadId] = useState("");
  const [fieldVisitNotes, setFieldVisitNotes] = useState("");
  const [tripClosureReason, setTripClosureReason] = useState("");
  const [fieldVisitSubmitting, setFieldVisitSubmitting] = useState(false);
  // "¿Cómo te fue?" al salir del cliente: se envía con la salida y queda en el CRM.
  const [visitOutcomeOpen, setVisitOutcomeOpen] = useState(false);
  const [visitOutcome, setVisitOutcome] = useState(emptyOutcome);
  const [visitOutcomeError, setVisitOutcomeError] = useState("");
  // Tras salir de un cliente/destino: a donde va (cliente, gestion, almuerzo, oficina) o "fin" (cerrar aqui).
  const [nextHeading, setNextHeading] = useState(null);
  const [nextHeadingLabel, setNextHeadingLabel] = useState("");
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const doClockOutRef = useRef(null);
  const [scheduledLeadsToday, setScheduledLeadsToday] = useState([]);
  const [scheduledClientsLoading, setScheduledClientsLoading] = useState(false);
  const [plannedVisitAgenda, setPlannedVisitAgenda] = useState([]);
  const [operationalModalOpen, setOperationalModalOpen] = useState(false);
  const [operationalModalPhase, setOperationalModalPhase] = useState("start");
  const [operationalModalError, setOperationalModalError] = useState("");
  const [operationalCategory, setOperationalCategory] = useState("");
  const [operationalDetail, setOperationalDetail] = useState("");
  const [teleworkRequestDate, setTeleworkRequestDate] = useState(() => getLocalDateKey());
  const [teleworkAccessCode, setTeleworkAccessCode] = useState("");
  const [operationalDestinationCity, setOperationalDestinationCity] = useState("");
  const [operationalDestination, setOperationalDestination] = useState("");
  const [operationalVehicleMode, setOperationalVehicleMode] = useState("company");
  const [operationalStartKm, setOperationalStartKm] = useState("");
  const [operationalEndKm, setOperationalEndKm] = useState("");
  const [operationalStartPhoto, setOperationalStartPhoto] = useState(null);
  const [operationalEndPhoto, setOperationalEndPhoto] = useState(null);
  const [teleworkRequests, setTeleworkRequests] = useState([]);
  const [teleworkRequestsLoading, setTeleworkRequestsLoading] = useState(false);
  const [offlineQueueSize, setOfflineQueueSize] = useState(() => getAttendanceOfflineQueueSize());
  const initializedRef = useRef(false);
  const openLateJustificationFlow = useCallback(() => {
    setWidgetModalOpen(false);
    setLateJustificationModalOpen(true);
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    startLocationPrewarm();
    return () => stopLocationPrewarm();
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Cola offline (ver src/shared/utils/attendanceOfflineQueue.js): reintenta
  // las marcaciones guardadas sin conexion apenas vuelve la señal, y mantiene
  // el contador de pendientes actualizado para la bandeja de la Fase 4.
  useEffect(() => {
    const unsubscribe = subscribeAttendanceOfflineQueue((event) => {
      setOfflineQueueSize(Number(event?.detail?.size ?? getAttendanceOfflineQueueSize()));
      // Una marca guardada sin conexion cambia el siguiente paso: se vuelve a proyectar sobre la copia del dia.
      loadAttendance();
    });

    const attemptFlush = async () => {
      if (getAttendanceOfflineQueueSize() === 0) return;
      const result = await flushAttendanceOfflineQueue();
      if (result.flushed.length > 0) {
        showToast(
          `${result.flushed.length} marcación(es) pendiente(s) se enviaron correctamente.`,
          "success",
        );
        await refreshAll();
      }
      if (result.failed.length > 0) {
        showToast(
          `${result.failed.length} marcación(es) pendiente(s) ya no se pudieron aplicar y se descartaron.`,
          "warning",
        );
      }
    };

    attemptFlush();
    window.addEventListener("online", attemptFlush);
    return () => {
      unsubscribe();
      window.removeEventListener("online", attemptFlush);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sistema de actualizaciones automaticas sin loops
  useAutoUpdate(() => {
    refreshAll();
  }, []);

  const loadAttendance = async () => {
    try {
      const res = await getTodayAttendance();
      const todayData = res?.data || null;
      if (todayData) {
        setAttendance(todayData);
        return todayData;
      }
    } catch (err) {
      const status = Number(err?.response?.status || 0);
      if (status === 401) {
        showToast("Tu sesión expiró. Por favor inicia sesión nuevamente.", "warning");
        setAttendance(null);
        try {
          handleSessionExpired?.();
        } catch (logoutErr) {
          console.error("AttendanceWidget logout after 401 failed:", logoutErr);
        }
        return null;
      }
      if (status !== 409) {
        console.error(err);
      }
    }

    if (!user?.id) {
      setAttendance(null);
      return null;
    }

    try {
      const today = getLocalDateKey(new Date());
      const rangeRes = await getAttendanceRange(today, today, user.id);
      const rows = Array.isArray(rangeRes?.data) ? rangeRes.data : [];
      const best = selectBestTodayAttendance(rows);
      setAttendance(best || null);
      return best || null;
    } catch (fallbackErr) {
      console.error("Error loading attendance fallback:", fallbackErr);
      return null;
    }
  };

  const fetchException = async () => {
    try {
      const res = await getActiveException();
      setActiveException(res?.data || null);
    } catch (err) {
      console.error("Error fetching active exception:", err);
    }
  };

  const loadTeleworkRequests = async () => {
    if (!user?.id) return;
    setTeleworkRequestsLoading(true);
    try {
      const response = await getTeleworkRequests();
      setTeleworkRequests(Array.isArray(response?.data?.requests) ? response.data.requests : []);
    } catch (error) {
      const status = Number(error?.response?.status || 0);
      if (status !== 403 && status !== 404) console.error("Error loading telework requests:", error);
      setTeleworkRequests([]);
    } finally {
      setTeleworkRequestsLoading(false);
    }
  };

  const loadLivePresence = async () => {
    try {
      const res = await getAttendanceLivePresence();
      setLivePresence(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      console.error("Error loading live presence:", err);
      setLivePresence([]);
    }
  };

  const loadScheduledClientsForToday = async () => {
    setScheduledClientsLoading(true);
    try {
      const dateKey = attendance?.date || getLocalDateKey(new Date());
      const result = await fetchClients({
        date: dateKey,
        include_schedule_info: true,
        schedule_scope: "mine",
        schedule_window: "approved_period",
      });
      const clients = Array.isArray(result?.clients) ? result.clients : [];
      const agenda = clients
        .filter((client) => !client?.is_prospect)
        .map((client) => {
          const scheduleInfo = client?.scheduled_info || {};
          const isCommercial = Boolean(scheduleInfo?.is_planned_commercial || scheduleInfo?.is_planned);
          const isTechnical = Boolean(scheduleInfo?.is_planned_technical);
          const roleMatches =
            (canSeeCommercialScheduleAgenda && isCommercial) ||
            (canSeeTechnicalScheduleAgenda && isTechnical) ||
            // La agenda se consulta para el usuario autenticado. Los roles
            // sin agenda comercial/tecnica propia tambien deben poder usarla
            // al registrar una salida operacional para visitar a un cliente.
            (!canSeeCommercialScheduleAgenda && !canSeeTechnicalScheduleAgenda && (isCommercial || isTechnical));

          if (!roleMatches) return null;

          const city =
            String(scheduleInfo?.planned_city || client?.shipping_city || "").trim() || "Sin ciudad";
          const name =
            String(client?.commercial_name || client?.nombre || `Cliente #${client?.id || ""}`).trim();
          // fetchClients ya trae el estado de la visita de HOY (client_visit_logs
          // filtrado por fecha) via visit_status -- lo usamos para marcar
          // "Visitado" y mandarlo al final de la lista (permite re-visita).
          const isVisitedToday = String(client?.visit_status || "").trim().toLowerCase() === "visited";
          return {
            id: Number(client.id),
            name,
            city,
            displayLabel: getClientDisplayLabel({ id: client.id, name, city }),
            plannedDate: scheduleInfo?.planned_date || scheduleInfo?.technical_date || dateKey,
            priority: Number(scheduleInfo?.priority || 0),
            notes: String(scheduleInfo?.notes || "").trim(),
            isCommercial,
            isTechnical,
            isVisitedToday,
          };
        })
        .filter(Boolean)
        .sort((a, b) => {
          // Ya visitados van al final -- siguen seleccionables por si hace
          // falta una re-visita, pero no compiten con los pendientes.
          const byVisited = Number(a.isVisitedToday) - Number(b.isVisitedToday);
          if (byVisited !== 0) return byVisited;
          const byPriority = Number(b.priority || 0) - Number(a.priority || 0);
          if (byPriority !== 0) return byPriority;
          return a.name.localeCompare(b.name, "es", { sensitivity: "base" });
        });

      setPlannedVisitAgenda(agenda);

      const leadsToday = Array.isArray(result?.leads) ? result.leads : [];
      setScheduledLeadsToday(
        leadsToday.map((lead) => ({
          id: lead.lead_id,
          name: String(lead.full_name || lead.company_name || `Lead ${lead.lead_id}`).trim(),
          city: String(lead.city || "").trim() || "Sin ciudad",
        })),
      );
    } catch (_error) {
      setPlannedVisitAgenda([]);
      setScheduledLeadsToday([]);
    } finally {
      setScheduledClientsLoading(false);
    }
  };

  const refreshAll = async () => {
    await Promise.allSettled([
      loadAttendance(),
      fetchException(),
      loadLivePresence(),
      loadScheduledClientsForToday(),
      loadTeleworkRequests(),
    ]);
  };

  const getLocationForAction = async ({ forceRefresh = false } = {}) => {
    setLocationLoading(true);
    try {
      const result = await getSharedLocation({ forceRefresh });
      setCachedLocation({ latitude: result.latitude, longitude: result.longitude });
      setCachedLocationAccuracy(result.accuracy ?? null);
      setLocationTimestamp(result.timestamp);
      return result;
    } finally {
      setLocationLoading(false);
    }
  };

  const ensureSyncTargetLocation = async (target, locationPayload, baseRecord = null) => {
    if (!target || !locationPayload) return;
    const currentRecord = baseRecord || attendance || null;
    if (currentRecord && hasValidAttendanceLocation(currentRecord, target)) return;

    try {
      await syncAttendanceLocation(target, locationPayload);
    } catch (syncErr) {
      console.warn("Silent location sync failed:", syncErr?.response?.data?.message || syncErr?.message || syncErr);
    }
  };

  const resolveAttendanceConflict = async (target, locationPayload) => {
    const latest = await loadAttendance();
    if (!latest) return false;

    if (target && !hasValidAttendanceLocation(latest, target)) {
      await ensureSyncTargetLocation(target, locationPayload, latest);
      await loadAttendance();
    }
    return true;
  };

  const ensureSyncExceptionTargetLocation = async (target, locationPayload, baseException = null) => {
    if (!target || !locationPayload) return;
    const currentException = baseException || activeException || null;
    if (currentException && hasValidExceptionLocation(currentException, target)) return;

    try {
      await syncAttendanceLocation(target, locationPayload);
    } catch (syncErr) {
      console.warn("Silent exception location sync failed:", syncErr?.response?.data?.message || syncErr?.message || syncErr);
    }
  };

  const resolveExceptionConflict = async (target, locationPayload) => {
    try {
      const activeResponse = await getActiveException();
      const latestException = activeResponse?.data || null;
      setActiveException(latestException || null);
      if (!latestException) return false;

      if (target && !hasValidExceptionLocation(latestException, target)) {
        await ensureSyncExceptionTargetLocation(target, locationPayload, latestException);
        await fetchException();
      }
      return true;
    } catch (_err) {
      return false;
    }
  };

  const formatTime = (ts) => {
    return formatTimeSafe(ts);
  };

  const celebrate = () => {
    confetti({
      particleCount: 120,
      spread: 80,
      origin: { y: 0.6 },
      colors: ["#3b82f6", "#22c55e", "#6366f1"],
    });
    setShowCelebration(true);
    setTimeout(() => setShowCelebration(false), 2500);
  };

  const calculateProgress = () => {
    const entryDate = toDate(attendance?.entry_time);
    if (!entryDate) return 0;

    const now = new Date();
    let workedMs = now.getTime() - entryDate.getTime();

    const lunchStart = toDate(attendance?.lunch_start_time);
    if (lunchStart) {
      const lunchEnd = toDate(attendance?.lunch_end_time);
      workedMs -= (lunchEnd ? lunchEnd.getTime() : now.getTime()) - lunchStart.getTime();
    }

    const hours = workedMs / (1000 * 60 * 60);
    return Math.min(Math.round((hours / 8) * 100), 100);
  };

  /**
  * Optimized non-blocking attendance handler
  * - Starts geolocation in background
  * - Proceeds with attendance registration regardless of geolocation result
  * - Shows appropriate loading states and feedback
  */
  const handle = async (fn, successMsg, celebrateDay = false, options = {}) => {
    setLoading(true);
    let actionLocation = null;

    try {
      actionLocation = await getLocationForAction();
      const res = await fn(actionLocation);

      if (res.ok) {
        if (res.queued) {
          // Sin conexion: postQueueableMark ya la guardo en localStorage.
          // No hay que refrescar (el servidor no cambio de estado todavia).
          showToast(res.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        if (options?.syncTarget) {
          await ensureSyncTargetLocation(options.syncTarget, actionLocation);
        }
        if (typeof options.onSuccess === "function") {
          await options.onSuccess(res);
        }
        if (celebrateDay) celebrate();
        showToast(successMsg, "success");
        await refreshAll();
      } else {
        showToast("Error registrando asistencia", "error");
      }
    } catch (err) {
      console.error("Attendance registration error:", err);
      const status = Number(err?.response?.status || 0);
      // 422 = GPS required/accuracy low — no conflict recovery, just show error
      if (status !== 422 && (status === 400 || status === 409) && options?.syncTarget) {
        const recovered = await resolveAttendanceConflict(options.syncTarget, actionLocation || cachedLocation || null);
        if (recovered) {
          showToast("La marca ya existia. Se actualizó el estado de asistencia.", "warning");
          await refreshAll();
          return;
        }
      }
      if (options?.syncTarget === "entry" && offerEntryRegularizationOnServerError(err, "la entrada")) return;
      const info = getAttendanceErrorInfo(err, "Error registrando asistencia", "error");
      showToast(info.message, info.type);
    } finally {
      setLoading(false);
    }
  };

  // Si marcar la entrada falla por un error del sistema (5xx), la persona no queda bloqueada:
  // se abre la solicitud de regularización con la hora del intento para Talento Humano.
  const offerEntryRegularizationOnServerError = (err, accion) => {
    if (Number(err?.response?.status || 0) < 500) return false;
    const hora = nowHHMM();
    setEntryRegularizationCause("error");
    setEntryRegularizationArrival(hora);
    setEntryRegularizationReason(`El sistema dio un error al marcar ${accion} a las ${hora}. Pido registrar mi entrada a esa hora.`);
    setEntryRegularizationOpen(true);
    showToast("No se pudo marcar por un error del sistema. Envía la solicitud a Talento Humano con la hora de tu intento.", "error");
    return true;
  };

  /**
  * Optimized exception status update with background geolocation
  */
  const handleExceptionUpdate = async (status, successMsg) => {
    setLoading(true);
    const syncTarget = mapExceptionStatusToSyncTarget(status);
    let actionLocation = null;
    try {
      const activeResponse = await getActiveException();
      const currentActive = activeResponse?.data || null;
      if (!currentActive) {
        showToast("No tienes una salida inesperada activa para continuar.", "warning");
        return;
      }
      if (isOperationalFlow(currentActive)) {
        showToast("La salida activa actual es operacional. Usa los controles operacionales para continuar.", "warning");
        return;
      }

      actionLocation = await getLocationForAction();
      const res = await updateExceptionStatus(status, actionLocation);
      if (res.ok) {
        if (res.queued) {
          showToast(res.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        if (syncTarget) {
          await ensureSyncExceptionTargetLocation(syncTarget, actionLocation);
        }
        showToast(successMsg, "success");
        await refreshAll();
      } else {
        showToast("Error actualizando estado", "error");
      }
    } catch (err) {
      console.error("Exception update error:", err);
      const httpStatus = Number(err?.response?.status || 0);
      if ((httpStatus === 400 || httpStatus === 404 || httpStatus === 409) && syncTarget) {
        const recovered = await resolveExceptionConflict(syncTarget, actionLocation || cachedLocation || null);
        if (recovered) {
          showToast("La marcación ya existia. Se actualizó el estado operativo.", "warning");
          await refreshAll();
          return;
        }
      }
      const info = getAttendanceErrorInfo(err, "Error actualizando estado", "error");
      showToast(info.message, info.type);
    } finally {
      setLoading(false);
    }
  };

  const handleStartApprovedPermission = async () => {
    const preset = mapActiveTimeOffToExceptionPreset(attendance?.active_time_off);
    if (!preset) {
      showToast("No tienes un permiso activo para marcar.", "warning");
      return;
    }
    // Un permiso hasta las 18:00 o despues cierra la jornada al salir: que la persona lo sepa antes.
    if (permissionEndsWithWorkdayClose(attendance?.active_time_off)) {
      const ok = await confirm({
        title: "Salida a permiso y fin de jornada",
        description: `Tu permiso dura hasta las ${formatTimeSafe(attendance?.active_time_off?.fecha_fin_hora, "HH:mm")}, así que al salir tu jornada de hoy quedará cerrada. No tendrás que volver a marcar.`,
        confirmLabel: "Salir y cerrar jornada",
      });
      if (!ok) return;
    }

    setLoading(true);
    let actionLocation = null;
    try {
      actionLocation = await getLocationForAction();
      const res = await registerException(preset.type, preset.description, actionLocation, { isJustified: true });
      if (res?.ok) {
        await ensureSyncExceptionTargetLocation("start", actionLocation);
        showToast(
          res?.workday_closed
            ? `Salida a permiso registrada a las ${formatTimeSafe(new Date(), "HH:mm")}. Tu permiso dura hasta el cierre: la jornada quedó cerrada.`
            : `Salida a permiso registrada a las ${formatTimeSafe(new Date(), "HH:mm")}.`,
          "success",
        );
        await refreshAll();
      } else {
        showToast("No se pudo registrar la salida a permiso.", "error");
      }
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error registrando salida a permiso", "error");
      showToast(info.message, info.type);
    } finally {
      setLoading(false);
    }
  };

  const handleFinishPermissionWithExit = async () => {
    setLoading(true);
    let actionLocation = null;
    try {
      actionLocation = await getLocationForAction();
      const res = await finishPermissionExit(actionLocation);
      if (res?.ok) {
        showToast("Permiso y jornada finalizados.", "success");
        await refreshAll();
      } else {
        showToast("No se pudo finalizar el permiso y la jornada.", "error");
      }
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error registrando salida del permiso y cierre de jornada", "error");
      showToast(info.message, info.type);
    } finally {
      setLoading(false);
    }
  };

  const normalizedUserRole = useMemo(
    () => String(user?.role || "").trim().toLowerCase(),
    [user?.role],
  );
  const canSeeCommercialScheduleAgenda = useMemo(
    () => COMMERCIAL_SCHEDULE_ROLES.has(normalizedUserRole),
    [normalizedUserRole],
  );
  const canSeeTechnicalScheduleAgenda = useMemo(
    () => TECHNICAL_SCHEDULE_ROLES.has(normalizedUserRole),
    [normalizedUserRole],
  );

  useEffect(() => {
    if (fieldVisitType !== "cronograma" || !fieldClientId) return;
    const exists = plannedVisitAgenda.some((client) => String(client.id) === String(fieldClientId));
    if (!exists) setFieldClientId("");
  }, [fieldClientId, fieldVisitType, plannedVisitAgenda]);

  const selectedAgendaClient = useMemo(
    () => plannedVisitAgenda.find((client) => String(client.id) === String(fieldClientId)) || null,
    [fieldClientId, plannedVisitAgenda],
  );
  const selectedLeadDestination = useMemo(
    () => scheduledLeadsToday.find((lead) => String(lead.id) === String(fieldLeadId)) || null,
    [fieldLeadId, scheduledLeadsToday],
  );
  const operationalCityOptions = useMemo(() => {
    return buildCityOptions(
      ECUADOR_LOCATIONS.map((location) => location?.canton),
      [
        ...plannedVisitAgenda.map((item) => item?.city),
        ...scheduledLeadsToday.map((lead) => lead?.city),
      ],
    );
  }, [plannedVisitAgenda, scheduledLeadsToday]);
  const resolvedOperationalDestination = useMemo(() => {
    if (isOperationalExitCategory(operationalCategory)) {
      if (fieldVisitType === "cronograma" && selectedAgendaClient) {
        return {
          label: String(selectedAgendaClient.name || "").trim(),
          city: String(operationalDestinationCity || activeException?.operational_destination_city || selectedAgendaClient.city || "").trim(),
        };
      }
      if (fieldVisitType === "cliente") {
        return {
          label: String(fieldUnplannedClient?.name || "").trim(),
          city: String(operationalDestinationCity || activeException?.operational_destination_city || fieldUnplannedClient?.city || "").trim(),
        };
      }
      if (fieldVisitType === "prospecto") {
        return {
          label: String(fieldProspectName || "").trim(),
          city: String(operationalDestinationCity || activeException?.operational_destination_city || selectedLeadDestination?.city || "").trim(),
        };
      }
      if (fieldVisitType === "otra") {
        return {
          label: String(operationalDestination || "").trim(),
          city: String(operationalDestinationCity || activeException?.operational_destination_city || "").trim(),
        };
      }
      return { label: "", city: "" };
    }

    if (String(operationalCategory || "").trim().toLowerCase() === "teletrabajo") {
      return {
        label: "",
        city: String(operationalDestinationCity || activeException?.operational_destination_city || "").trim(),
      };
    }

    return {
      label: String(operationalDestination || "").trim(),
      city: "",
    };
  }, [
    fieldProspectName,
    fieldUnplannedClient,
    fieldVisitType,
    operationalCategory,
    operationalDestination,
    operationalDestinationCity,
    activeException?.operational_destination_city,
    selectedAgendaClient,
    selectedLeadDestination,
  ]);

  const renderOperationalCityPicker = ({ value, onChange } = {}) => {
    const selectedCity = operationalCityOptions.find(
      (city) => normalizeClientSearchValue(city) === normalizeClientSearchValue(value),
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

  const renderRegisteredVisitSummary = ({ title = "Destino y visita a cliente", stepLabel = "Registrado", allowCityFix = false } = {}) => {
    const headingIsClient = String(activeException?.heading_kind || "").toLowerCase() === "cliente";
    const destinationLabel = String(
      (headingIsClient ? activeException?.heading_label : null)
      || activeException?.operational_destination_label
      || selectedAgendaClient?.name
      || fieldUnplannedClient?.name
      || fieldProspectName
      || operationalDestination
      || "Destino registrado"
    ).trim();
    const destinationCity = String(
      activeException?.operational_destination_city
      || selectedAgendaClient?.city
      || fieldUnplannedClient?.city
      || operationalDestinationCity
      || ""
    ).trim();
    const visitTypeLabel = FIELD_VISIT_TYPE_OPTIONS.find((option) => option.value === fieldVisitType)?.label || "Otra gestión";

    const rows = [
      ["Tipo de visita", visitTypeLabel],
      ["Destino", destinationLabel],
      ["Ciudad", destinationCity || "Sin ciudad"],
    ];

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-slate-900">{title}</p>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">{stepLabel}</span>
        </div>
        <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-0.5 px-3 py-2.5">
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className={`text-sm font-semibold ${value === "Sin ciudad" ? "text-amber-700" : "text-slate-800"}`}>{value}</dd>
            </div>
          ))}
        </dl>
        {!destinationCity && allowCityFix ? (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm text-amber-800">Falta la ciudad del destino. Elígela para poder registrar la llegada.</p>
            {renderOperationalCityPicker({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })}
          </div>
        ) : null}
      </div>
    );
  };

  const renderClientPickerSection = ({
    title = "Tipo de gestión",
    stepLabel = "Paso 1",
    allowCitySelection = true,
    allowDestinationEditing = true,
    showObservations = true,
    allowCronogramCitySelection = false,
  } = {}) => (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        {stepLabel ? <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{stepLabel}</span> : null}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {FIELD_VISIT_TYPE_OPTIONS.map((option) => (
          <ChoiceCard
            key={option.value}
            icon={VISIT_TYPE_ICONS[option.value] || FiMapPin}
            active={fieldVisitType === option.value}
            title={option.label}
            helper={option.helper}
            onClick={() => setFieldVisitType(option.value)}
          />
        ))}
      </div>

      {fieldVisitType === "cronograma" ? (
        scheduledClientsLoading ? (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-500">Cargando clientes de tu cronograma...</p>
        ) : plannedVisitAgenda.length > 0 ? (
          // Regla de negocio confirmada: si el cronograma aplica (hay clientes
          // planificados para hoy), se elige de una lista cerrada -- no se
          // permite escribir un nombre libre. Tarjetas tocables en vez de un
          // <select> nativo para que sea mas visual/interactivo en movil.
          <>
          {(() => {
            const AGENDA_PREVIEW = 4;
            const query = normalizeSearchText(agendaQuery);
            const ordered = [...plannedVisitAgenda]
              .filter((item) => !query || normalizeSearchText(`${item.name} ${item.city || ""}`).includes(query))
              .sort((x, y) => Number(Boolean(x.isVisitedToday)) - Number(Boolean(y.isVisitedToday)));
            const visible = agendaExpanded || query
              ? ordered
              : ordered.filter((item, index) => index < AGENDA_PREVIEW || String(fieldClientId) === String(item.id));
            const hiddenCount = ordered.length - visible.length;
            return (
              <>
                {plannedVisitAgenda.length > AGENDA_PREVIEW ? (
                  <input
                    type="search"
                    value={agendaQuery}
                    onChange={(e) => setAgendaQuery(e.target.value)}
                    placeholder={`Buscar entre tus ${plannedVisitAgenda.length} clientes de hoy`}
                    aria-label="Buscar cliente del cronograma"
                    enterKeyHint="search"
                    className={CONTROL_INPUT_CLASS}
                  />
                ) : null}
                {query && !ordered.length ? (
                  <InlineEmpty icon={FiSearch} accents={[FiUsers]} tone="slate" title="Ningún cliente de hoy coincide" description="Revisa el nombre o usa “Otra gestión”." />
                ) : null}
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2" aria-label="Clientes del cronograma de hoy">
                  {visible.map((item) => {
                    const active = String(fieldClientId) === String(item.id);
                    const visitMeta = getPlannedVisitTypeMeta({
                      isCommercial: item?.isCommercial,
                      isTechnical: item?.isTechnical,
                    });
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setFieldClientId(String(item.id));
                          setOperationalDestinationCity(String(item.city || "").trim());
                        }}
                        aria-pressed={active}
                        className={`flex min-h-[64px] items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                          active
                            ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500"
                            : item.isVisitedToday
                              ? "border-slate-200 bg-slate-50 hover:border-sky-300"
                              : "border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/40"
                        }`}
                        style={{ touchAction: "manipulation" }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 block text-sm font-semibold leading-5 text-slate-800" title={item.name}>{item.name}</span>
                          <span className="mt-0.5 block text-xs text-slate-600">
                            {[item.city && item.city !== "Sin ciudad" ? item.city : null, visitMeta.label].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        {active ? (
                          <FiCheckCircle size={18} className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
                        ) : item.isVisitedToday ? (
                          <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Visitado</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                {!query && (hiddenCount > 0 || agendaExpanded) ? (
                  <button
                    type="button"
                    onClick={() => setAgendaExpanded((open) => !open)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FiChevronDown size={16} className={agendaExpanded ? "rotate-180" : ""} aria-hidden="true" />
                    {agendaExpanded ? "Ver menos" : `Ver ${hiddenCount} ${hiddenCount === 1 ? "cliente más" : "clientes más"}`}
                  </button>
                ) : null}
              </>
            );
          })()}
          {allowCronogramCitySelection ? (
            <div className="space-y-2 pt-1">
              <p className="text-sm font-semibold text-slate-900">Ciudad de la visita</p>
              {activeException?.operational_destination_city || selectedAgendaClient?.city ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {activeException?.operational_destination_city ? (
                <button
                  type="button"
                  onClick={() => setOperationalDestinationCity(String(activeException?.operational_destination_city || "").trim())}
                  className="min-h-[48px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                >
                  Continuar en la ciudad actual
                  <span className="mt-1 block font-normal text-slate-600">{activeException?.operational_destination_city}</span>
                </button>
                ) : null}
                {selectedAgendaClient?.city && selectedAgendaClient.city !== "Sin ciudad" ? (
                <button
                  type="button"
                  onClick={() => setOperationalDestinationCity(String(selectedAgendaClient?.city || "").trim())}
                  className="min-h-[48px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                >
                  Usar ciudad del cliente
                  <span className="mt-1 block font-normal text-slate-600">{selectedAgendaClient?.city}</span>
                </button>
                ) : null}
              </div>
              ) : null}
              {renderOperationalCityPicker({
                value: operationalDestinationCity || activeException?.operational_destination_city || selectedAgendaClient?.city || "",
                onChange: setOperationalDestinationCity,
              })}
            </div>
          ) : null}
          </>
        ) : (
          <InlineEmpty
            icon={FiCalendar}
            accents={[FiUserPlus, FiMapPin]}
            tone="amber"
            title="Sin clientes en tu cronograma de hoy"
            description="Si la visita no estaba planificada, usa “Prospecto” u “Otra gestión”."
          />
        )
      ) : null}

      {fieldVisitType === "cliente" ? (
        <div className="grid gap-3">
          {allowDestinationEditing ? (
            <UnplannedClientPicker
              value={fieldUnplannedClient}
              onChange={(client) => {
                setFieldUnplannedClient(client);
                if (client?.city && !operationalDestinationCity) setOperationalDestinationCity(client.city);
              }}
            />
          ) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-medium text-slate-700">
              Cliente registrado: {fieldUnplannedClient?.name || activeException?.operational_destination_label || "Sin cliente"}
            </p>
          )}
          {allowCitySelection ? renderOperationalCityPicker({ value: operationalDestinationCity || activeException?.operational_destination_city || fieldUnplannedClient?.city || "", onChange: setOperationalDestinationCity }) : null}
        </div>
      ) : null}

      {fieldVisitType === "prospecto" ? (
        <>
          {allowDestinationEditing ? (
            <SearchableSelect
              label="Prospecto"
              ariaLabel="Nombre del prospecto"
              options={[
                ...scheduledLeadsToday.map((lead) => ({
                  value: `lead:${lead.id}`,
                  label: getClientDisplayLabel(lead),
                  description: [lead?.city, "Lead del cronograma"].filter(Boolean).join(" · "),
                  leadId: lead.id,
                })),
                ...recentEntryOptions("prospect"),
              ]}
              inputValue={fieldProspectName}
              onInputChange={(value) => {
                setFieldProspectName(value);
                setFieldLeadId(resolveLeadIdFromInput(value, scheduledLeadsToday) || "");
              }}
              onSelect={(option) => {
                setFieldProspectName(option.label);
                setFieldLeadId(option.leadId ? String(option.leadId) : (resolveLeadIdFromInput(option.label, scheduledLeadsToday) || ""));
              }}
              placeholder="Nombre del prospecto o lead del cronograma"
            />
          ) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-medium text-slate-700">
              Prospecto registrado: {activeException?.operational_destination_label || fieldProspectName || "Sin nombre"}
            </p>
          )}
          {fieldLeadId ? (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-medium text-emerald-700">
              Lead del cronograma: {getClientDisplayLabel(scheduledLeadsToday.find((l) => String(l.id) === String(fieldLeadId)))}
            </p>
          ) : null}
          {allowCitySelection ? renderOperationalCityPicker({
            value: operationalDestinationCity || activeException?.operational_destination_city || selectedLeadDestination?.city || "",
            onChange: setOperationalDestinationCity,
          }) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600">
              Ciudad registrada: {activeException?.operational_destination_city || operationalDestinationCity || "Sin ciudad"}
            </p>
          )}
        </>
      ) : null}

      {fieldVisitType === "otra" ? (
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3">
          {allowDestinationEditing ? (
            <SearchableSelect
              label="Destino"
              ariaLabel="Destino de la salida operacional"
              options={recentEntryOptions("destination")}
              inputValue={operationalDestination}
              onInputChange={setOperationalDestination}
              onSelect={(option) => setOperationalDestination(option.value)}
              placeholder="Banco Pichincha matriz, Ministerio de Trabajo o Proveedor ABC"
              hint="Te sugerimos los destinos que ya usaste en este teléfono."
            />
          ) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm font-medium text-slate-700">
              Destino registrado: {activeException?.operational_destination_label || operationalDestination || "Sin destino"}
            </p>
          )}
          {allowCitySelection ? renderOperationalCityPicker({ value: operationalDestinationCity || activeException?.operational_destination_city || "", onChange: setOperationalDestinationCity }) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-600">
              Ciudad registrada: {activeException?.operational_destination_city || operationalDestinationCity || "Sin ciudad"}
            </p>
          )}
        </div>
      ) : null}

      {showObservations ? (
        <textarea
          rows={2}
          value={fieldVisitNotes}
          onChange={(e) => setFieldVisitNotes(e.target.value)}
          placeholder="Observaciones (opcional)"
          className={CONTROL_TEXTAREA_CLASS}
          aria-label="Observaciones opcionales de la gestión"
        />
      ) : null}
    </div>
  );

  const buildFieldVisitPayload = async ({ includeObservations = false, mode = "entry", locationOverride = null } = {}) => {
    const payload = {};
    const location = locationOverride || await getLocationForAction();
    payload.location = `${location.latitude},${location.longitude}`;
    if (Number.isFinite(location.accuracy) && location.accuracy >= 0) {
      payload.location_accuracy = location.accuracy;
    }
    payload.location_meta = {
      accuracy: location.accuracy ?? null,
      timestamp: location.timestamp || Date.now(),
      source: location.source || "gps",
    };

    if (mode === "exit" && attendance?.active_field_visit) {
      const activeVisitScope = String(attendance.active_field_visit?.visit_scope || "").toLowerCase();
      const activeClientId = Number(attendance.active_field_visit?.client_id);
      const activeProspectName = String(attendance.active_field_visit?.prospect_name || "").trim();
      if (activeVisitScope === "client" && Number.isInteger(activeClientId) && activeClientId > 0) {
        payload.client_id = activeClientId;
      } else if (activeVisitScope === "prospect" && activeProspectName) {
        payload.prospect_name = activeProspectName;
      }
    }

    if (!payload.client_id && !payload.prospect_name && fieldVisitType === "cronograma") {
      const numericClientId = Number(fieldClientId);
      if (!Number.isInteger(numericClientId) || numericClientId <= 0) {
        throw new Error("Debes seleccionar un cliente planificado del cronograma del día.");
      }
      payload.client_id = numericClientId;
    } else if (!payload.client_id && !payload.prospect_name && fieldVisitType === "cliente") {
      const numericClientId = Number(fieldUnplannedClient?.id);
      if (!Number.isInteger(numericClientId) || numericClientId <= 0) {
        throw new Error("Busca y elige el cliente que vas a visitar.");
      }
      payload.client_id = numericClientId;
    } else if (!payload.client_id && !payload.prospect_name && fieldVisitType === "prospecto") {
      const normalizedName = String(fieldProspectName || "").trim();
      if (!normalizedName) {
        throw new Error("Para prospecto debes ingresar un nombre.");
      }
      payload.prospect_name = normalizedName;
      if (!fieldLeadId) rememberRecentEntry("prospect", normalizedName);
      if (fieldLeadId) {
        payload.lead_id = fieldLeadId;
      }
    } else if (!payload.client_id && !payload.prospect_name && fieldVisitType === "otra") {
      // Otra gestion (banco, ministerio, proveedor) no tiene cliente: se registra
      // con el destino escrito, igual que la primera llegada de la salida.
      const destination = String(operationalDestination || "").trim();
      if (!destination) {
        throw new Error("Ingresa el destino de la salida operacional.");
      }
      payload.prospect_name = destination;
      rememberRecentEntry("destination", destination);
    } else if (!payload.client_id && !payload.prospect_name) {
      throw new Error("Elige el tipo de gestión de la salida.");
    }

    if (includeObservations) {
      const normalizedNotes = String(fieldVisitNotes || "").trim();
      if (normalizedNotes) {
        payload.observations = payload.observations
          ? `${payload.observations}\nDetalle de cierre: ${normalizedNotes}`
          : normalizedNotes;
      }
    }

    const destinationCity = String(
      operationalDestinationCity
      || activeException?.operational_destination_city
      || selectedAgendaClient?.city
      || fieldUnplannedClient?.city
      || selectedLeadDestination?.city
      || "",
    ).trim();
    if (destinationCity) payload.operational_destination_city = destinationCity;

    return payload;
  };

  const handleFieldVisitMark = async (kind, extra = {}) => {
    setFieldVisitSubmitting(true);
    try {
      const payload = { ...(await buildFieldVisitPayload({ includeObservations: kind === "exit", mode: kind })), ...extra };
      if (kind === "exit") {
        // "Salir del cliente" es neutral: no decide si la operacion termina
        // aqui. Esa decision se toma despues, con el selector "despues de
        // salir del destino" que ya existe para el caso sin visita abierta.
        payload.return_to_office = false;
        payload.post_visit_action = "continue_operation";
      }
      const res =
        kind === "entry"
          ? await marcarVisitaEntrada(payload)
          : await marcarVisitaSalida(payload);

      if (res?.ok) {
        if (res.queued) {
          if (kind === "exit") setVisitOutcomeOpen(false);
          // Sin conexion: no avanzamos el estado local (selectedFieldAction)
          // porque el servidor todavia no confirmo esta visita -- eso podria
          // adelantar pasos que dependen de un estado que aun no es real.
          showToast(res.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        if (kind === "exit") setVisitOutcomeOpen(false);
        showToast(
          kind === "entry"
            ? "Entrada de cliente registrada correctamente."
            : res.crmOutcome?.saved
              ? "Salida registrada y resultado guardado en el CRM."
              : "Salida de cliente registrada correctamente.",
          "success",
        );
        setSelectedFieldAction(kind === "entry" ? "client_exit" : "client_entry");
        await refreshAll();
      } else {
        showToast("No se pudo registrar la visita de campo.", "error");
      }
    } catch (err) {
      const status = Number(err?.response?.status || 0);
      const backendCode = String(err?.response?.data?.code || "").trim();
      const backendMessage = String(err?.response?.data?.message || "").trim();
      if (
        kind === "exit" &&
        status === 404 &&
        (
          backendCode === "NO_ACTIVE_VISIT" ||
          /no se encontró una visita activa/i.test(backendMessage)
        )
      ) {
        await refreshAll();
        setSelectedFieldAction("client_entry");
        showToast("No habia una visita activa pendiente. El estado ya fue sincronizado.", "info");
        return;
      }
      if (status === 400 || status === 404 || status === 409) {
        await refreshAll();
      }
      const info = getAttendanceErrorInfo(err, "Error registrando visita de campo", "error");
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  const resetOperationalModal = useCallback(() => {
    setOperationalModalError("");
    setOperationalCategory("");
    setOperationalDetail("");
    setTeleworkRequestDate(getLocalDateKey());
    setTeleworkAccessCode("");
    setOperationalDestination("");
    setOperationalDestinationCity("");
    setOperationalVehicleMode("company");
    setOperationalStartKm("");
    setOperationalEndKm("");
    setOperationalStartPhoto(null);
    setOperationalEndPhoto(null);
  }, []);

  const resetFieldVisitDraft = useCallback(() => {
    setFieldVisitType("cronograma");
    setFieldUnplannedClient(null);
    setFieldClientId("");
    setFieldProspectName("");
    setFieldLeadId("");
    setFieldVisitNotes("");
    setNextHeading(null);
    setNextHeadingLabel("");
  }, []);

  const openOperationalModal = useCallback((phase) => {
    setOperationalModalPhase(phase);
    setOperationalModalError("");
    if (phase === "start") {
      resetOperationalModal();
      resetFieldVisitDraft();
    } else {
      setOperationalDetail("");
      setOperationalEndKm("");
      setOperationalEndPhoto(null);
    }
    setOperationalModalOpen(true);
  }, [resetFieldVisitDraft, resetOperationalModal]);

  const submitOperationalModal = async () => {
    const requiresVehicleClosure = operationalModalPhase !== "start" && Boolean(activeException?.uses_personal_vehicle);
    const isClientVisitDraft = isOperationalExitCategory(operationalCategory);

    if (operationalModalPhase === "start") {
      // Mitigacion D1: regla compartida con AttendanceAction.handleManualClientSubmit
      // via attendanceFlowUtils.js (misma logica, un solo lugar para mantenerla).
      const categoryCheck = validateOperationalCategoryStep(operationalCategory);
      if (!categoryCheck.ok) {
        setOperationalModalError(categoryCheck.error);
        return;
      }
    }
    if (operationalModalPhase === "start" && isClientVisitDraft) {
      if (fieldVisitType === "cronograma" && !fieldClientId) {
        setOperationalModalError("Selecciona el cliente del cronograma que vas a visitar.");
        return;
      }
      if (fieldVisitType === "cliente" && !fieldUnplannedClient?.id) {
        setOperationalModalError("Busca y elige el cliente que vas a visitar.");
        return;
      }
      if (fieldVisitType === "prospecto" && !String(fieldProspectName || "").trim()) {
        setOperationalModalError("Ingresa el nombre del prospecto que vas a visitar.");
        return;
      }
      if (fieldVisitType === "otra" && !String(operationalDestination || "").trim()) {
        setOperationalModalError("Ingresa el destino de la salida operacional.");
        return;
      }
    }
    const destinationCheck = validateOperationalDestinationStep({
      category: operationalCategory,
      visitType: fieldVisitType,
      destinationLabel: resolvedOperationalDestination.label,
      destinationCity: resolvedOperationalDestination.city,
    });
    if (operationalModalPhase === "start" && !destinationCheck.ok) {
      setOperationalModalError(
        destinationCheck.error
      );
      return;
    }
    if (operationalModalPhase === "start") {
      const vehicleStartCheck = validateOperationalVehicleStart({
        usesPersonalVehicle: operationalVehicleMode === "personal",
        startKm: operationalStartKm,
        startPhoto: operationalStartPhoto,
      });
      if (!vehicleStartCheck.ok) {
        setOperationalModalError(vehicleStartCheck.error);
        return;
      }
    }
    const vehicleClosureCheck = validateOperationalVehicleClosure({
      requiresClosure: requiresVehicleClosure,
      endKm: operationalEndKm,
      endPhoto: operationalEndPhoto,
    });
    if (!vehicleClosureCheck.ok) {
      setOperationalModalError(vehicleClosureCheck.error);
      return;
    }

    setOperationalModalError("");
    setFieldVisitSubmitting(true);
    let actionLocation = null;
    try {
      actionLocation = await getLocationForAction();
      if (operationalModalPhase === "start") {
        let teleworkRequestId = null;
        let enteredAccessCode = "";
        if (isTeleworkCategory(operationalCategory)) {
          const selectedRequestDate = String(teleworkRequestDate || "").slice(0, 10);
          let request = teleworkRequests.find((item) =>
            String(item?.request_date || "").slice(0, 10) === selectedRequestDate
            && String(item?.status || "").toUpperCase() === "APPROVED"
          ) || null;
          enteredAccessCode = String(teleworkAccessCode || "").trim().toUpperCase();
          if (!request && !enteredAccessCode) {
            const requestResponse = await createTeleworkRequest({
              city: resolvedOperationalDestination.city,
              location: actionLocation,
              locationAccuracy: actionLocation?.accuracy,
              reason: operationalDetail,
              requestDate: teleworkRequestDate,
            });
            request = requestResponse?.data || null;
          }
          const requestIsForToday = String(request?.request_date || "").slice(0, 10) === getLocalDateKey();
          if (!enteredAccessCode && (String(request?.status || "").toUpperCase() !== "APPROVED" || !requestIsForToday)) {
            await loadTeleworkRequests();
            setOperationalModalOpen(false);
            showToast(
              request?.status === "REJECTED"
                ? "La solicitud anterior fue rechazada. Puedes enviar una nueva solicitud."
                : requestIsForToday
                  ? "Solicitud enviada a Talento Humano. Podrás marcar cuando sea aprobada."
                  : `Solicitud registrada para el ${request?.request_date}. Marca teletrabajo ese dia cuando este aprobada.`,
              request?.status === "REJECTED" ? "warning" : "info",
            );
            return;
          }
          teleworkRequestId = request?.id || null;
        }
        if (isClientVisitDraft && fieldVisitType === "otra") rememberRecentEntry("destination", operationalDestination);
        const res = await marcarSalidaOficina(actionLocation, buildOperationalStartPayload({
          description: operationalDetail,
          category: operationalCategory,
          usesPersonalVehicle: operationalVehicleMode === "personal",
          startKm: operationalStartKm,
          startPhoto: operationalStartPhoto,
          destinationLabel: resolvedOperationalDestination.label,
          destinationCity: resolvedOperationalDestination.city,
          teleworkRequestId,
          teleworkAccessCode: enteredAccessCode || null,
        }));
        if (res?.ok) {
          await ensureSyncExceptionTargetLocation("start", actionLocation);
          showToast("Salida operacional registrada.", "success");
          setOperationalModalOpen(false);
          resetOperationalModal();
          setSelectedFieldAction(isClientVisitDraft ? "client_entry" : "office_exit");
          await refreshAll();
          return;
        }
        showToast("No se pudo registrar la salida operacional.", "error");
        return;
      }

      if (operationalModalPhase === "end") {
        const res = await marcarEntradaOficina(actionLocation, buildOperationalClosurePayload({
          endKm: operationalEndKm,
          endPhoto: operationalEndPhoto,
        }));
        if (res?.ok) {
          const persistedEndKm = res?.data?.odometer_end_km;
          const persistedEndPhoto = res?.data?.odometer_end_photo_drive_url || res?.data?.odometer_end_photo_drive_file_id;
          if (requiresVehicleClosure && (persistedEndKm === null || persistedEndKm === undefined || !persistedEndPhoto)) {
            showToast("La salida fue cerrada, pero no se confirmó el kilometraje o la fotografía final. Contacta a Talento Humano.", "error");
            await refreshAll();
            return;
          }
          await ensureSyncExceptionTargetLocation("return", actionLocation);
          const allowanceId = res?.data?.travel_allowance_id;
          showToast(
            allowanceId
              ? `Salida operacional cerrada. Viatico #${allowanceId} preparado.`
              : "Salida operacional cerrada.",
            "success",
          );
          setOperationalModalOpen(false);
          setOperationalEndKm("");
          setOperationalEndPhoto(null);
          await refreshAll();
          return;
        }
        showToast("No se pudo cerrar la salida operacional.", "error");
        return;
      }

      const res = await marcarCierreViaje(actionLocation, buildOperationalTripClosePayload({
        closureReason: operationalDetail || tripClosureReason,
        endKm: operationalEndKm,
        endPhoto: operationalEndPhoto,
      }));
      if (res?.ok) {
        const persistedEndKm = res?.data?.odometer_end_km;
        const persistedEndPhoto = res?.data?.odometer_end_photo_drive_url || res?.data?.odometer_end_photo_drive_file_id;
        if (requiresVehicleClosure && (persistedEndKm === null || persistedEndKm === undefined || !persistedEndPhoto)) {
          showToast("El cierre no confirmó el kilometraje o la fotografía final. Intenta nuevamente.", "error");
          await refreshAll();
          return;
        }
        const allowanceId = res?.data?.travel_allowance_id;
        showToast(
          allowanceId
            ? `Viaje cerrado. Viatico #${allowanceId} preparado.`
            : "Viaje cerrado correctamente desde fuera de oficina.",
          "success",
        );
        setTripClosureReason("");
        setOperationalModalOpen(false);
        setOperationalEndKm("");
        setOperationalEndPhoto(null);
        await refreshAll();
        return;
      }
      showToast("No se pudo cerrar el viaje.", "error");
    } catch (err) {
      const status = Number(err?.response?.status || 0);
      if (operationalModalPhase === "start" && (status === 400 || status === 404 || status === 409)) {
        const recovered = await resolveExceptionConflict("start", actionLocation || cachedLocation || null);
        if (recovered) {
          showToast("La salida operacional ya existia. Estado actualizado.", "warning");
          setOperationalModalOpen(false);
          await refreshAll();
          return;
        }
      }
      if (operationalModalPhase === "end" && (status === 400 || status === 404 || status === 409)) {
        const recovered = await resolveExceptionConflict("return", actionLocation || cachedLocation || null);
        if (recovered) {
          showToast("La entrada operacional ya existia. Estado actualizado.", "warning");
          setOperationalModalOpen(false);
          await refreshAll();
          return;
        }
      }
      const fallbackMessage = operationalModalPhase === "close"
        ? "Error cerrando viaje"
        : operationalModalPhase === "end"
          ? "Error registrando cierre operacional"
          : "Error registrando salida operacional";
      const info = getAttendanceErrorInfo(err, fallbackMessage, "error");
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  const handleOfficeDepartureQuick = async () => {
    if (hasActiveException) {
      if (isFieldOperationFlow) {
        showToast("Ya tienes una operación de campo activa.", "info");
      } else {
        showToast("Tienes una salida inesperada activa. Debes cerrarla antes de iniciar una salida operacional.", "warning");
      }
      return;
    }
    openOperationalModal("start");
  };

  const handleOfficeArrivalQuick = async () => {
    if (!hasActiveException) {
      showToast("No tienes una salida operacional activa para cerrar.", "warning");
      return;
    }
    if (!isFieldOperationFlow) {
      showToast("La salida activa actual es inesperada. Usa el flujo de salida inesperada para cerrarla.", "warning");
      return;
    }
    // Regla de negocio confirmada: no se puede cerrar la operacion con una
    // visita a cliente todavia abierta. El backend tambien la valida
    // (CLIENT_VISIT_MUST_CLOSE_FIRST); este chequeo es solo para dar el
    // aviso de inmediato sin abrir el modal de cierre.
    if (hasOpenFieldVisit) {
      showToast("Tienes una visita a cliente en curso. Marca la salida del cliente antes de cerrar la operación.", "warning");
      return;
    }

    openOperationalModal("end");
  };

  const handleTeleworkClose = async () => {
    if (!isTeleworkFlow) {
      showToast("No tienes una jornada de teletrabajo activa.", "warning");
      return;
    }
    if (teleworkRequiresLunch && !teleworkLunchCompleted) {
      showToast(
        teleworkLunchStarted
          ? "Registra el regreso de almuerzo antes de finalizar el teletrabajo."
          : "Registra la salida y el regreso de almuerzo antes de finalizar el teletrabajo.",
        "warning",
      );
      return;
    }

    setFieldVisitSubmitting(true);
    try {
      const actionLocation = await getLocationForAction();
      const res = await marcarEntradaOficina(actionLocation, {});
      if (res?.ok) {
        showToast("Jornada de teletrabajo finalizada.", "success");
        await refreshAll();
        return;
      }
      showToast(res?.message || "No se pudo finalizar el teletrabajo.", "error");
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error finalizando teletrabajo", "error");
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  const handleLlegadaDestino = async () => {
    if (!isFieldOperationFlow) {
      showToast("No tienes una salida operacional activa.", "warning");
      return;
    }
    setFieldVisitSubmitting(true);
    let actionLocation = null;
    try {
      actionLocation = await getLocationForAction();
      const res = await marcarLlegadaDestino(actionLocation);
      if (res?.ok) {
        if (res.queued) {
          showToast(res.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        showToast("Llegada a destino registrada.", "success");
        await refreshAll();
      } else {
        showToast("No se pudo registrar la llegada a destino.", "error");
      }
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error registrando llegada a destino", "error");
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  // Sale del destino declarando a donde va: queda "En camino a…" hasta marcar la llegada.
  const handleHeadingDeparture = async ({ kind, label = "", city = "" }) => {
    if (!isFieldOperationFlow) {
      showToast("No tienes una salida operacional activa.", "warning");
      return;
    }
    if (kind === "fin") {
      setTripClosureReason(String(fieldVisitNotes || "").trim());
      openOperationalModal("close");
      return;
    }
    const cleanLabel = String(label || "").trim();
    if ((kind === "cliente" || kind === "gestion") && !cleanLabel) {
      showToast(kind === "cliente" ? "Elige el cliente al que vas." : "Escribe a dónde vas.", "warning");
      return;
    }
    setFieldVisitSubmitting(true);
    let actionLocation = null;
    try {
      actionLocation = await getLocationForAction();
      const res = await updateExceptionStatus(kind === "oficina" ? "RETURNING" : "ACTIVE", actionLocation, {
        heading_kind: kind,
        heading_label: cleanLabel || undefined,
        heading_city: String(city || "").trim() || undefined,
      });
      if (res?.ok) {
        if (res.queued) {
          showToast(res.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        await ensureSyncExceptionTargetLocation("departure", actionLocation);
        showToast(`${describeHeading(kind, cleanLabel)}. Marca la llegada cuando estés allí.`, "success");
        setNextHeading(null);
        setNextHeadingLabel("");
        await refreshAll();
      } else {
        showToast("No se pudo registrar la salida.", "error");
      }
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error registrando la salida", "error");
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  const handleOperationalLunchMark = async (direction) => {
    if (!isFieldOperationFlow) {
      showToast("No tienes una salida operacional activa.", "warning");
      return;
    }

    setFieldVisitSubmitting(true);
    try {
      const actionLocation = await getLocationForAction();
      const res = direction === "out"
        ? await marcarAlmuerzoSalidaOperacional(actionLocation)
        : await marcarAlmuerzoEntradaOperacional(actionLocation);

      if (res?.ok) {
        if (res.queued) {
          showToast(res.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        showToast(
          direction === "out"
            ? "Salida a almuerzo operacional registrada."
            : "Regreso de almuerzo operacional registrado.",
          "success",
        );
        await refreshAll();
        return;
      }

      showToast("No se pudo registrar la marcación operacional de almuerzo.", "error");
    } catch (err) {
      const info = getAttendanceErrorInfo(
        err,
        direction === "out"
          ? "Error registrando salida a almuerzo operacional"
          : "Error registrando regreso de almuerzo operacional",
        "error",
      );
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  const handleLlegadaDestinoConVisita = async () => {
    if (!isFieldOperationFlow) {
      showToast("No tienes una salida operacional activa.", "warning");
      return;
    }
    if (!activeOperationRequiresClientVisitFlow) {
      await handleLlegadaDestino();
      return;
    }

    setFieldVisitSubmitting(true);
    let actionLocation = null;
    try {
      actionLocation = await getLocationForAction();
      const arrivalRes = await marcarLlegadaDestino(actionLocation);
      if (!arrivalRes?.ok) {
        showToast("No se pudo registrar la llegada a destino.", "error");
        return;
      }
      if (arrivalRes.queued) {
        // Sin conexion: encolamos solo la llegada. La entrada a cliente
        // depende de que la llegada ya este confirmada por el servidor,
        // asi que no se encadena mientras siga offline.
        showToast(arrivalRes.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
        return;
      }

      const payload = await buildFieldVisitPayload({
        mode: "entry",
        locationOverride: actionLocation,
      });
      const visitRes = await marcarVisitaEntrada(payload);
      if (visitRes?.ok) {
        if (visitRes.queued) {
          showToast(visitRes.message || "Sin conexión: se guardó y se enviará automáticamente.", "warning");
          return;
        }
        showToast("Llegada a destino y entrada a cliente registradas.", "success");
        setSelectedFieldAction("client_exit");
        await refreshAll();
        return;
      }

      showToast("La llegada a destino se registro, pero no la entrada a cliente.", "warning");
      await refreshAll();
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error registrando llegada y entrada a cliente", "error");
      showToast(info.message, info.type);
    } finally {
      setFieldVisitSubmitting(false);
    }
  };

  const handleLateJustificationSubmit = async () => {
    const normalizedReason = String(lateJustificationReason || "").trim();
    if (normalizedReason.length < 8) {
      showToast("Describe una justificación de al menos 8 caracteres.", "warning");
      return;
    }

    setLateJustificationSubmitting(true);
    try {
      const res = await justifyLateArrival({
        reason: normalizedReason,
        date: attendance?.date || undefined,
      });
      if (res?.ok) {
        showToast("Justificación de atraso registrada.", "success");
        setLateJustificationModalOpen(false);
        setLateJustificationReason("");
        await refreshAll();
      } else {
        showToast("No se pudo registrar la justificación.", "error");
      }
    } catch (err) {
      console.error("Late justification error:", err);
      const info = getAttendanceErrorInfo(err, "Error registrando justificación", "error");
      showToast(info.message, info.type);
    } finally {
      setLateJustificationSubmitting(false);
    }
  };

  const handleEntryRegularization = async () => {
    const normalizedReason = String(entryRegularizationReason || "").trim();
    if (normalizedReason.length < 8) {
      showToast("Describe el motivo con al menos 8 caracteres.", "warning");
      return;
    }
    setEntryRegularizationLoading(true);
    try {
      const res = await requestEntryRegularization({ reason: normalizedReason, arrivalTime: entryRegularizationArrival || undefined });
      if (res?.ok) {
        showToast("Solicitud enviada a Talento Humano.", "success");
        setEntryRegularizationOpen(false);
        setEntryRegularizationReason("");
        setEntryRegularizationSent(true);
      } else {
        showToast(res?.message || "No se pudo enviar la solicitud.", "error");
      }
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error enviando solicitud", "error");
      showToast(info.message, info.type);
    } finally {
      setEntryRegularizationLoading(false);
    }
  };

  const handleExitRegularization = async () => {
    const reason = String(exitRegularization?.reason || "").trim();
    if (reason.length < 8) {
      showToast("Describe la observacion con al menos 8 caracteres.", "warning");
      return;
    }
    if (!exitRegularization?.exitTime) {
      showToast("Indica la hora de salida.", "warning");
      return;
    }
    setExitRegularizationLoading(true);
    try {
      const res = await requestExitRegularization({
        date: exitRegularization.date,
        exitTime: exitRegularization.exitTime,
        reason,
      });
      if (res?.ok) {
        showToast("Solicitud enviada a Talento Humano.", "success");
        setExitRegularizationSentDates((prev) => [...prev, exitRegularization.date]);
        setExitRegularization(null);
      } else {
        showToast(res?.message || "No se pudo enviar la solicitud.", "error");
      }
    } catch (err) {
      const info = getAttendanceErrorInfo(err, "Error enviando solicitud", "error");
      showToast(info.message, info.type);
    } finally {
      setExitRegularizationLoading(false);
    }
  };

  const forgottenExitDays = (Array.isArray(attendance?.pending_exit_regularizations)
    ? attendance.pending_exit_regularizations
    : []
  ).filter((row) => !exitRegularizationSentDates.includes(row.date));

  const hasActiveException = Boolean(activeException);
  const isFieldOperationFlow = hasActiveException && isOperationalFlow(activeException);
  const isPermissionFlowActive = hasActiveException && !isFieldOperationFlow && isPermissionLikeException(activeException);
  const activeTimeOff = attendance?.active_time_off || null;
  const activeTimeOffPreset = mapActiveTimeOffToExceptionPreset(activeTimeOff);
  const hasActiveApprovedPermission = Boolean(activeTimeOffPreset);
  const permissionNeedsEntryStart = Boolean(
    hasActiveApprovedPermission &&
    !activeTimeOff?.is_upcoming &&
    !attendance?.entry_time &&
    !hasActiveException &&
    permissionCoincidesWithEntryStart(activeTimeOff)
  );
  const permissionNeedsExitClose = Boolean(
    isPermissionFlowActive &&
    permissionEndsWithWorkdayClose(activeTimeOff)
  );
  const permissionEndsAtEndOfDay = (() => {
    const endRaw = activeTimeOff?.fecha_fin_hora;
    if (!endRaw) return false;
    const d = toDate(endRaw);
    return d ? d.getHours() >= 18 : false;
  })();
  const permissionStartHour = (() => {
    const d = toDate(activeTimeOff?.fecha_inicio_hora);
    return d ? d.getHours() : null;
  })();
  // True when all normal flow steps before the permission have been completed
  const permissionFlowReady = hasActiveApprovedPermission &&
    !!attendance?.entry_time &&
    !attendance?.exit_time &&
    !(attendance?.lunch_start_time && !attendance?.lunch_end_time) && (
      Boolean(attendance?.lunch_end_time) || (permissionStartHour !== null && permissionStartHour < 14)
    );

  const progress = calculateProgress();
  const latePolicy = attendance?.late_policy || null;
  // El corte de 09:20 se corre si hay permiso al inicio de la jornada (fin del permiso + 20 min, lo calcula el backend).
  const entryCutoffMinutes = Number(latePolicy?.entryCutoffMinutes) || ENTRY_MARK_CUTOFF_MINUTES;
  const shouldPromptLateJustification = Boolean(latePolicy?.justification?.canJustify);

  const livePresenceGroups = useMemo(() => {
    const grouped = new Map();
    (Array.isArray(livePresence) ? livePresence : []).forEach((entry) => {
      const city = String(entry?.city_label || "Sin ciudad").trim() || "Sin ciudad";
      if (!grouped.has(city)) {
        grouped.set(city, { city, entries: [] });
      }
      grouped.get(city).entries.push(entry);
    });
    return [...grouped.values()]
      .map((group) => ({
        ...group,
        entries: group.entries.sort((a, b) => String(a?.display_name || "").localeCompare(String(b?.display_name || ""), "es", { sensitivity: "base" })),
        count: group.entries.length,
      }))
      .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city, "es", { sensitivity: "base" }));
  }, [livePresence]);
  const selectedPresenceGroup = useMemo(
    () => livePresenceGroups.find((group) => group.city === selectedPresenceCity) || livePresenceGroups[0] || null,
    [livePresenceGroups, selectedPresenceCity],
  );
  const selectedPresenceEntries = useMemo(() => {
    if (!selectedPresenceGroup) return [];
    const start = selectedPresencePage * LIVE_PRESENCE_CARD_PAGE_SIZE;
    return selectedPresenceGroup.entries.slice(start, start + LIVE_PRESENCE_CARD_PAGE_SIZE);
  }, [selectedPresenceGroup, selectedPresencePage]);
  const totalSelectedPresencePages = Math.max(1, Math.ceil((selectedPresenceGroup?.entries?.length || 0) / LIVE_PRESENCE_CARD_PAGE_SIZE));

  useEffect(() => {
    if (!livePresenceGroups.length) {
      setSelectedPresenceCity("");
      setSelectedPresencePage(0);
      return;
    }
    if (!livePresenceGroups.some((group) => group.city === selectedPresenceCity)) {
      setSelectedPresenceCity(livePresenceGroups[0].city);
      setSelectedPresencePage(0);
    }
  }, [livePresenceGroups, selectedPresenceCity]);

  useEffect(() => {
    if (selectedPresencePage > totalSelectedPresencePages - 1) {
      setSelectedPresencePage(Math.max(0, totalSelectedPresencePages - 1));
    }
  }, [selectedPresencePage, totalSelectedPresencePages]);

  useEffect(() => {
    const dateKey = attendance?.date || getLocalDateKey(new Date());
    if (!dateKey) return;
    const hasBlockingModalOpen = widgetModalOpen;

    if (shouldPromptLateJustification && attendance?.entry_time) {
      const promptKey = `late-justif-prompt:${dateKey}`;
      const modalKey = `late-justif-modal-auto-open:${dateKey}`;
      const alreadyPrompted = window.localStorage.getItem(promptKey);
      if (!alreadyPrompted) {
        window.localStorage.setItem(promptKey, "1");
        showToast(
          `Tienes atraso mayor a 5 minutos. Puedes justificar hoy (${latePolicy?.justification?.remainingMonthly ?? 0} disponibles este mes).`,
          "warning"
        );
      }
      if (!hasBlockingModalOpen && !window.sessionStorage.getItem(modalKey)) {
        window.sessionStorage.setItem(modalKey, "1");
        setLateJustificationModalOpen(true);
      }
      return;
    }

    if (latePolicy?.countsAsLate) {
      const key = `late-justif-exhausted:${dateKey}`;
      const alreadyWarned = window.localStorage.getItem(key);
      if (!alreadyWarned) {
        window.localStorage.setItem(key, "1");
        showToast("El atraso cuenta en acta (sin regularización o sin cupo mensual).", "warning");
      }
    }
  }, [
    attendance?.entry_time,
    attendance?.date,
    latePolicy?.countsAsLate,
    latePolicy?.justification?.remainingMonthly,
    shouldPromptLateJustification,
    showToast,
    widgetModalOpen,
  ]);

  const exceptionStatus = activeException?.status || "NONE";
  const hasOpenFieldVisit = String(attendance?.active_field_visit?.status || "").trim().toLowerCase() === "in_visit";
  const activeOperationalCategory = String(activeException?.operational_category || "").trim().toLowerCase();
  const isTeleworkFlow = isFieldOperationFlow && isTeleworkCategory(activeOperationalCategory);
  const teleworkRequiresLunch = Boolean(activeException?.canonical_flow?.context_flags?.telework_requires_lunch);
  const teleworkLunchStarted = Boolean(attendance?.lunch_start_time);
  const teleworkLunchCompleted = Boolean(attendance?.lunch_end_time);
  const activeOperationRequiresClientVisitFlow = isOperationalExitCategory(activeOperationalCategory);
  const draftOperationRequiresClientVisitFlow = isOperationalExitCategory(operationalCategory);

  useEffect(() => {
    if (!activeOperationRequiresClientVisitFlow) return;
    // Solo recuperar el destino inicial. Despues de salir del primer cliente
    // el formulario representa una nueva visita y sus datos deben ser editables.
    if (activeException?.arrival_time || activeException?.departure_time) return;
    const registeredDestination = String(activeException?.operational_destination_label || "").trim();
    if (!registeredDestination) return;

    const matchingAgendaClient = plannedVisitAgenda.find(
      (client) => normalizeClientSearchValue(client?.name) === normalizeClientSearchValue(registeredDestination),
    );
    if (matchingAgendaClient) {
      if (fieldVisitType !== "cronograma") setFieldVisitType("cronograma");
      if (String(fieldClientId) !== String(matchingAgendaClient.id)) setFieldClientId(String(matchingAgendaClient.id));
      return;
    }

    if (fieldVisitType === "cliente" && fieldUnplannedClient?.id) return;
    // Antes de caer en "Prospecto", ver si el destino es un cliente existente:
    // así una salida a "Cliente sin cronograma" no vuelve como prospecto al recargar.
    let cancelled = false;
    findVisitClientByName(registeredDestination).then((client) => {
      if (cancelled) return;
      if (client) {
        setFieldVisitType("cliente");
        setFieldUnplannedClient(client);
        return;
      }
      setFieldVisitType("prospecto");
      setFieldProspectName(registeredDestination);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeException?.arrival_time,
    activeException?.departure_time,
    activeException?.operational_destination_label,
    activeOperationRequiresClientVisitFlow,
    fieldClientId,
    fieldProspectName,
    fieldUnplannedClient?.id,
    fieldVisitType,
    plannedVisitAgenda,
  ]);

  useEffect(() => {
    if (isFieldOperationFlow) {
      if (exceptionStatus === "RETURNING") {
        if (selectedFieldAction !== "office_entry") {
          setSelectedFieldAction("office_entry");
        }
        return;
      }
      if (activeOperationRequiresClientVisitFlow) {
        if (hasOpenFieldVisit) {
          if (selectedFieldAction !== "client_exit") {
            setSelectedFieldAction("client_exit");
          }
          return;
        }
        if (selectedFieldAction === "office_exit" || selectedFieldAction === "office_entry") {
          setSelectedFieldAction("client_entry");
        }
      }
      return;
    }
    if (!isFieldOperationFlow && exceptionStatus === "NONE" && selectedFieldAction === "office_entry") {
      setSelectedFieldAction("office_exit");
    }
  }, [activeOperationRequiresClientVisitFlow, exceptionStatus, hasOpenFieldVisit, isFieldOperationFlow, selectedFieldAction]);


  const tripSteps = useMemo(() => ([
    {
      key: "office_departure",
      label: "Salida operacional",
      time: activeException?.start_time || null,
      state: activeException?.start_time ? "done" : "current",
    },
    {
      key: "destination_arrival",
      label: "Llegada a destino",
      time: activeException?.arrival_time || null,
      state: activeException?.arrival_time
        ? "done"
        : exceptionStatus === "ACTIVE"
          ? "current"
          : "pending",
    },
    {
      key: "destination_departure",
      label: "Salida del destino",
      time: activeException?.departure_time || null,
      state: activeException?.departure_time
        ? "done"
        : exceptionStatus === "ON_SITE"
          ? "current"
          : "pending",
    },
    {
      key: "office_arrival",
      label: "Cierre de operación",
      time: activeException?.return_time || null,
      state: activeException?.return_time
        ? "done"
        : exceptionStatus === "RETURNING"
          ? "current"
          : "pending",
    },
  ]), [
    activeException?.arrival_time,
    activeException?.departure_time,
    activeException?.return_time,
    activeException?.start_time,
    exceptionStatus,
  ]);

  // Una salida operacional puede durar varios dias, pero activeException.op_lunch_*
  // es un solo par de campos para TODA la excepcion (no tiene dimension de
  // dia) -- una vez marcado el dia 1 quedaba "Completo" para siempre y ya no
  // dejaba marcar (ni mostraba) el almuerzo de los dias siguientes. El
  // estado real y por-dia vive en attendance.real_lunch_start_time /
  // real_lunch_end_time (mirror de HOY en user_attendance_records, el mismo
  // campo que ahora usa el backend como gate -- ver clockOutOperationalLunch).
  const operationalLunchState = useMemo(() => {
    if (!isFieldOperationFlow || isTeleworkFlow) return { visible: false, next: null, completed: false };
    // Antes de las 09:00 (Ecuador) no hay almuerzo que marcar: el backend lo rechaza (OPERATIONAL_LUNCH_TOO_EARLY).
    if ((getEcuadorEntryMinutes(currentTime) ?? 0) < 9 * 60) return { visible: false, next: null, completed: false };
    const hasLunchOut = Boolean(attendance?.real_lunch_start_time);
    const hasLunchIn = Boolean(attendance?.real_lunch_end_time);
    return {
      visible: true,
      hasLunchOut,
      hasLunchIn,
      completed: hasLunchOut && hasLunchIn,
      next: !hasLunchOut ? "out" : !hasLunchIn ? "in" : null,
    };
  }, [attendance?.real_lunch_end_time, attendance?.real_lunch_start_time, isFieldOperationFlow, isTeleworkFlow, currentTime]);

  const renderOperationalLunchCard = () => {
    if (!operationalLunchState.visible) return null;

    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-amber-900">Almuerzo operacional opcional</p>
            <p className="mt-1 text-sm text-amber-800">
              Estás marcaciones solo dejan trazabilidad real. El acta sigue regularizada a las 14:00 y 15:00.
            </p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-amber-900">
              <span className="rounded-full bg-white/80 px-2 py-1">
                Salida: {attendance?.real_lunch_start_time ? formatTimeSafe(attendance.real_lunch_start_time) : "--"}
              </span>
              <span className="rounded-full bg-white/80 px-2 py-1">
                Regreso: {attendance?.real_lunch_end_time ? formatTimeSafe(attendance.real_lunch_end_time) : "--"}
              </span>
            </div>
          </div>
          {operationalLunchState.completed ? (
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              Completo
            </span>
          ) : (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-700">
              Opcional
            </span>
          )}
        </div>

        {operationalLunchState.next ? (
          <Button
            variant={operationalLunchState.next === "out" ? "warning" : "primary"}
            onClick={() => handleOperationalLunchMark(operationalLunchState.next)}
            disabled={fieldVisitSubmitting}
            className={`mt-3 ${operationalLunchState.next === "out" ? ACTION_BTN_NEUTRAL_CLASS : ACTION_BTN_BASE_CLASS}`}
          >
            {fieldVisitSubmitting
              ? "Registrando..."
              : operationalLunchState.next === "out"
                ? "Salida a almuerzo operacional"
                : "Regreso de almuerzo operacional"}
          </Button>
        ) : null}
      </div>
    );
  };

  // Rework UI: fuente unica de estado/siguiente-paso, reemplaza a los antiguos
  // getStatusInfo() + nextActionMeta (cadenas de prioridad separadas que ya
  // divergian entre si — ver nota del plan). Incluye una rama para excepcion
  // generica/imprevista que ninguna de las dos originales cubria (ambas caian
  // por error en los chequeos de entrada/almuerzo/salida, que no aplican
  // mientras hay una salida imprevista sin cerrar).
  const primaryStepInfo = useMemo(() => {
    if (isTeleworkFlow) {
      const teleworkLunchAction = !teleworkLunchStarted
        ? "Registrar salida a almuerzo"
        : !teleworkLunchCompleted
          ? "Registrar regreso de almuerzo"
          : "Finalizar teletrabajo";
      return {
        icon: <FiHome className="text-emerald-500" />,
        badgeText: "Teletrabajo",
        statusText: teleworkLunchAction === "Finalizar teletrabajo"
          ? "Teletrabajo: listo para finalizar"
          : "Teletrabajo: jornada activa",
        actionLabel: teleworkRequiresLunch ? teleworkLunchAction : "Finalizar teletrabajo",
        actionDetail: teleworkRequiresLunch
          ? "Por iniciar en horario laboral, completa la marcación de almuerzo antes del cierre."
          : "Fuera de horario laboral solo se registra el inicio y el cierre.",
      };
    }
    if (isFieldOperationFlow) {
      const icon = <FiTrendingUp className="text-amber-500" />;
      if (exceptionStatus === "RETURNING") {
        return {
          icon,
          badgeText: "Salida operacional",
          statusText: String(activeException?.heading_kind || "").toLowerCase() === "oficina" ? "Retorno a base" : "Salida operacional: cerrando",
          actionLabel: "Cerrar operación",
          actionDetail: "Cuando llegues al lugar donde terminas la gestión, marca el cierre de la operación.",
        };
      }
      if (exceptionStatus === "ON_SITE") {
        return {
          icon,
          badgeText: "Salida operacional",
          statusText: "Salida operacional: en el destino",
          actionLabel: "Salida del destino",
          actionDetail: "Registra la salida cuando termines la gestión en el destino.",
        };
      }
      const headingKindNow = String(activeException?.heading_kind || "").toLowerCase();
      const headingNow = describeHeading(headingKindNow, activeException?.heading_label);
      return {
        icon,
        badgeText: "Salida operacional",
        statusText: headingNow || "Salida operacional: en camino",
        actionLabel: headingKindNow === "almuerzo" ? "Iniciar almuerzo" : "Llegada a destino",
        actionDetail: headingKindNow === "almuerzo"
          ? "Al llegar, marca el inicio del almuerzo."
          : "Confirma la llegada cuando completes el traslado.",
      };
    }

    if (isPermissionFlowActive) {
      return {
        icon: <FiTrendingUp className="text-sky-500" />,
        badgeText: "Permiso en curso",
        statusText: permissionNeedsExitClose ? "Permiso cierra la jornada" : "Permiso en curso",
        actionLabel: permissionNeedsExitClose ? "Salida del permiso y jornada" : "Entrada de permiso",
        actionDetail: permissionNeedsExitClose
          ? "Este permiso coincide con el cierre de jornada. Esta acción registra ambas marcaciones."
          : "Registra el regreso cuando termine el permiso aprobado.",
      };
    }

    if (permissionNeedsEntryStart) {
      return {
        icon: <FiTrendingUp className="text-sky-500" />,
        badgeText: "Permiso activo al iniciar jornada",
        statusText: "Permiso activo al iniciar jornada",
        actionLabel: "Registrar llegada",
        actionDetail: `Tu permiso es hasta las ${formatTimeSafe(activeTimeOff?.fecha_fin_hora, "HH:mm")}. Marca tu llegada cuando estés en la oficina (puedes hacerlo hasta las ${latePolicy?.entryCutoff || "09:20"}).`,
      };
    }

    if (hasActiveApprovedPermission && !hasActiveException) {
      const statusText = activeTimeOff?.is_upcoming ? "Permiso programado hoy" : "Permiso aprobado activo";
      return {
        icon: <FiTrendingUp className="text-sky-500" />,
        badgeText: statusText,
        statusText,
        actionLabel: activeTimeOffPreset?.actionLabel || "Salida a permiso",
        actionDetail: "Tienes un permiso aprobado activo. Registra tu salida para iniciar el permiso.",
      };
    }

    if (hasActiveException) {
      // Excepcion no operacional y no tipo permiso: salida imprevista sin cerrar.
      return {
        icon: <FiTrendingUp className="text-amber-500" />,
        badgeText: "Excepción activa",
        statusText: "Salida imprevista en curso",
        actionLabel: "Continuar salida imprevista",
        actionDetail: "Actualiza el estado desde Salidas operacionales para cerrarla.",
      };
    }

    if (!attendance?.entry_time) {
      return {
        icon: <FiSun className="text-amber-500" />,
        badgeText: "Marca tu entrada",
        statusText: "Marca tu entrada",
        actionLabel: "Marcar entrada",
        actionDetail: "Tu jornada inicia con la entrada.",
      };
    }

    if (attendance?.exit_time) {
      return {
        icon: <FiMoon className="text-indigo-500" />,
        badgeText: "Jornada completada",
        statusText: "Jornada completada",
        actionLabel: "Sin acciones pendientes",
        actionDetail: "La jornada de hoy ya fue completada.",
      };
    }

    if (attendance?.lunch_start_time && !attendance?.lunch_end_time) {
      return {
        icon: <FiCoffee className="text-amber-500" />,
        badgeText: "En almuerzo",
        statusText: "En almuerzo",
        actionLabel: "Regresar de almuerzo",
        actionDetail: "Solo falta registrar el retorno del almuerzo.",
      };
    }

    if (attendance?.lunch_end_time) {
      return {
        icon: <FiClock className="text-blue-500" />,
        badgeText: "Jornada en progreso",
        statusText: "Jornada en progreso",
        actionLabel: "Finalizar jornada",
        actionDetail: "Solo falta registrar tu salida final.",
      };
    }

    return {
      icon: <FiClock className="text-blue-500" />,
      badgeText: "Jornada en progreso",
      statusText: "Jornada en progreso",
      actionLabel: "Salir a almuerzo",
      actionDetail: "Tu siguiente paso operativo es registrar la salida a almuerzo.",
    };
  }, [
    activeException?.heading_kind,
    activeException?.heading_label,
    activeTimeOff?.fecha_fin_hora,
    latePolicy?.entryCutoff,
    attendance?.entry_time,
    attendance?.exit_time,
    attendance?.lunch_end_time,
    attendance?.lunch_start_time,
    activeTimeOff?.is_upcoming,
    exceptionStatus,
    hasActiveApprovedPermission,
    hasActiveException,
    isPermissionFlowActive,
    isFieldOperationFlow,
    isTeleworkFlow,
    teleworkLunchCompleted,
    teleworkLunchStarted,
    teleworkRequiresLunch,
    permissionNeedsEntryStart,
    permissionNeedsExitClose,
    activeTimeOffPreset?.actionLabel,
  ]);

  // Fase 4 (Plan Maestro Asistencia): bandeja de pendientes derivada del mismo
  // payload de getTodayAttendance() (canonical_flow + late_policy), sin endpoint nuevo.
  const pendingActions = useMemo(() => {
    const items = resolveAttendancePendingActions(attendance || {}, currentTime, activeException);
    const offlineSource = attendance?.offline_state?.source;
    if (offlineSource === "cache" || offlineSource === "estimated") {
      const cachedAt = attendance?.offline_state?.cached_at ? new Date(attendance.offline_state.cached_at) : null;
      items.push({
        id: "offline_snapshot",
        severity: "info",
        label: "Sin conexión con el servidor",
        detail: offlineSource === "cache" && cachedAt && !Number.isNaN(cachedAt.getTime())
          ? `Mostramos tu jornada guardada a las ${cachedAt.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", timeZone: "America/Guayaquil" })} más tus marcaciones pendientes. Puedes seguir marcando.`
          : "Mostramos una jornada estimada con tus marcaciones pendientes. Puedes seguir marcando; se validará al volver la señal.",
        actionKey: null,
        linkTo: null,
      });
    }
    if (offlineQueueSize > 0) {
      items.push({
        id: "offline_queue",
        severity: "warning",
        label: `${offlineQueueSize} marcación(es) sin enviar`,
        detail: "Se guardaron en este dispositivo por falta de conexión. Se enviarán solas cuando vuelva la señal.",
        actionKey: null,
        linkTo: null,
      });
    }
    return items;
  }, [attendance, currentTime, activeException, offlineQueueSize]);

  const TripStep = ({ label, time, state }) => {
    const isDone = state === "done";
    const isCurrent = state === "current";

    return (
      <div className={`flex items-start gap-3 py-1.5 ${isDone ? "opacity-100" : isCurrent ? "opacity-100" : "opacity-45"}`}>
        <div
          className={`mt-0.5 h-2.5 w-2.5 flex-shrink-0 rounded-full border-2 ${
            isDone
              ? "border-emerald-500 bg-emerald-500"
              : isCurrent
                ? "border-blue-500 bg-blue-100"
                : "border-slate-300 bg-white"
          }`}
        />
        <div className="min-w-0">
          <p
            className={`text-xs font-semibold ${
              isDone
                ? "text-emerald-800"
                : isCurrent
                  ? "text-blue-800"
                  : "text-slate-600"
            }`}
          >
            {label}
          </p>
          {time ? <p className="text-xs text-slate-500">{formatTimeSafe(time)}</p> : null}
        </div>
      </div>
    );
  };

  const renderFieldOperationsControls = () => {
    const tripTypeLabel = exceptionTypeText(activeException?.type || "operacion_campo", "Salida operacional");
    const elapsedHours = Number(activeException?.operational_elapsed_hours || 0);
    const canUseAdvancedFieldFlow = true;

    // Encabezado plano de la etapa: sin banda de color ni tarjeta alrededor.
    const renderStageHeading = ({ icon, illustrationTone = "sky", accents = [], title, subtitle, meta }) => (
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <IconIllustration icon={icon} accents={accents} tone={illustrationTone} size="xs" still />
          <div className="min-w-0">
            <p className="text-base font-semibold text-slate-900">{title}</p>
            {subtitle ? <p className="text-sm text-slate-600">{subtitle}</p> : null}
          </div>
        </div>
        {meta ? <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{meta}</span> : null}
      </div>
    );
    const renderTripSteps = (steps) => (
      <div className="border-l-2 border-slate-100 pl-3">
        {steps.map((step) => (
          <TripStep key={step.key} label={step.label} time={step.time} state={step.state} />
        ))}
      </div>
    );
    const renderStickyAction = (children) => (
      <div className="sticky -bottom-5 z-10 -mx-4 space-y-1.5 bg-gradient-to-t from-white from-80% to-white/0 px-4 pb-8 pt-5 sm:-bottom-6 sm:-mx-5 sm:px-5 sm:pb-7">
        {children}
      </div>
    );

    const renderTeleworkRequestsPanel = () => {
      if (hasExactTalentHumanRole(user)) return null;
      const today = getLocalDateKey(new Date());
      const ownRequests = teleworkRequests
        .filter((request) => String(request?.request_date || "").slice(0, 10) >= today)
        .slice(0, 3);

      if (!ownRequests.length) return null;

      const statusLabel = {
        PENDING: "Pendiente de aprobación",
        APPROVED: "Aprobada: ya puedes marcar",
        REJECTED: "Rechazada",
        CONSUMED: "Utilizada en la marcación de hoy",
      };

      return (
        <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-emerald-950">Solicitudes de teletrabajo</p>
              <p className="mt-1 text-xs leading-5 text-emerald-800">
                La marcación se habilita únicamente después de la aprobación de Talento Humano.
              </p>
            </div>
            {teleworkRequestsLoading ? <span className="text-xs text-emerald-700">Actualizando...</span> : null}
          </div>

          {ownRequests.map((request) => (
            <div key={request.id} className="rounded-xl border border-emerald-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800">{request.request_date} · {request.city}</p>
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                  {statusLabel[String(request.status || "").toUpperCase()] || request.status}
                </span>
              </div>
              {request.reason ? <p className="mt-2 text-xs leading-5 text-slate-600">{request.reason}</p> : null}
              {request.review_reason ? <p className="mt-2 text-xs leading-5 text-rose-700">Motivo: {request.review_reason}</p> : null}
            </div>
          ))}
        </div>
      );
    };

    const renderAgendaPanel = () => {
      if (!plannedVisitAgenda.length) return null;

      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Cronograma del día
            </span>
            <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-500">
              {plannedVisitAgenda.length} actividad{plannedVisitAgenda.length === 1 ? "" : "es"}
            </span>
          </div>
          <div className="space-y-2">
            {plannedVisitAgenda.slice(0, 3).map((item) => {
              const visitMeta = getPlannedVisitTypeMeta({
                isCommercial: item?.isCommercial,
                isTechnical: item?.isTechnical,
              });
              return (
                <div key={`${item.id}-${item.plannedDate}`} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{item.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{item.city}</p>
                    </div>
                    <span className={`flex-shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${visitMeta.badgeClass}`}>
                      {visitMeta.label}
                    </span>
                  </div>
                  {item.notes ? (
                    <p className="mt-2 text-xs leading-5 text-slate-600">{item.notes}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      );
    };

    if (isTeleworkFlow) {
      const city = String(activeException?.operational_destination_city || "").trim() || "Ciudad no registrada";
      const teleworkLunchAction = !teleworkLunchStarted
        ? {
            label: "Registrar salida a almuerzo",
            detail: "La jornada remota se inicio en horario laboral.",
            action: () => handle(clockOutLunch, "Salida a almuerzo registrada.", false, { syncTarget: "lunch_start" }),
          }
        : !teleworkLunchCompleted
          ? {
              label: "Registrar regreso de almuerzo",
              detail: "Completa la pausa para habilitar el cierre.",
              action: () => handle(clockInLunch, "Regreso de almuerzo registrado.", false, { syncTarget: "lunch_end" }),
            }
          : null;
      return (
        <div className="overflow-hidden rounded-3xl border border-emerald-200 bg-white shadow-sm">
          <div className="bg-gradient-to-r from-emerald-50 via-white to-sky-50 px-5 py-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                  <FiHome size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Jornada remota</p>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900">Teletrabajo activo</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-600">Tu jornada se registra desde una ubicación remota.</p>
                </div>
              </div>
              <span className="flex-shrink-0 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700">
                En curso
              </span>
            </div>
          </div>
          <div className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">Ciudad registrada</p>
                <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-800">
                  <FiMapPin size={14} className="text-emerald-600" />
                  <span className="truncate">{city}</span>
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-600">Inicio</p>
                <p className="mt-1 text-sm font-bold text-slate-800">{formatTimeSafe(activeException?.start_time, "HH:mm")}</p>
              </div>
            </div>
            <div className="rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-sm leading-5 text-sky-800">
              No requiere destino, visita a cliente, llegada intermedia ni vehículo personal.
              {teleworkRequiresLunch
                ? " Como inicio en horario laboral, también debe registrar el almuerzo."
                : " Fuera de horario laboral solo requiere inicio y cierre."}
            </div>
            {teleworkRequiresLunch && teleworkLunchAction ? (
              <Button
                variant="primary"
                onClick={teleworkLunchAction.action}
                disabled={fieldVisitSubmitting || loading}
                className={ACTION_BTN_BASE_CLASS}
              >
                {fieldVisitSubmitting || loading ? "Registrando..." : teleworkLunchAction.label}
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleTeleworkClose}
                disabled={fieldVisitSubmitting || loading}
                className={ACTION_BTN_BASE_CLASS}
              >
                {fieldVisitSubmitting ? "Finalizando..." : "Finalizar teletrabajo"}
              </Button>
            )}
            {teleworkLunchAction ? <p className="text-xs text-slate-500">{teleworkLunchAction.detail}</p> : null}
          </div>
        </div>
      );
    }

    if (!isFieldOperationFlow && hasActiveException) {
      const normalizedUnexpectedStatus = String(activeException?.status || "ACTIVE").trim().toUpperCase();
      const exceptionTypeLabel =
        activeException?.type === "medico"
          ? "Permiso de salud"
          : activeException?.type === "permiso"
            ? "Permiso aprobado"
            : exceptionTypeText(activeException?.type, "Salida");

      const genericUnexpectedAction =
        normalizedUnexpectedStatus === "ACTIVE"
          ? {
              label: "Llegada a destino",
              action: () => handleExceptionUpdate("ON_SITE", "Llegada registrada correctamente."),
            }
          : normalizedUnexpectedStatus === "ON_SITE"
            ? {
                label: "Iniciar retorno",
                action: () => handleExceptionUpdate("RETURNING", "Retorno registrado correctamente."),
              }
            : {
                label: "Regreso final",
                action: () => handleExceptionUpdate("COMPLETED", "Regreso registrado correctamente."),
              };

      return (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-sky-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-sky-100 bg-sky-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <FiTrendingUp size={15} className="text-sky-600" />
                <span className="text-sm font-semibold text-slate-900">
                  {isPermissionFlowActive ? "Permiso en curso" : "Salida en curso"}
                </span>
              </div>
              <span className="rounded-full border border-sky-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-sky-700">
                {exceptionTypeLabel}
              </span>
            </div>
            <div className="space-y-4 p-4">
              <div className="rounded-xl border border-sky-100 bg-sky-50 p-3">
                <p className="text-sm text-sky-800">
                  {isPermissionFlowActive
                    ? "El permiso aprobado ya fue iniciado. Registra la entrada cuando termine."
                    : "Tienes una salida no operacional activa. Continúa el flujo desde aquí."}
                </p>
                {activeException?.start_time ? (
                  <p className="mt-2 font-mono text-xs text-sky-700">
                    Salida: {formatTimeSafe(activeException.start_time, "HH:mm")}
                    {activeException?.start_location
                      ? <span className="ml-2 text-sky-500">· {String(activeException.start_location).split(",").map(c => Number(c).toFixed(4)).join(", ")}</span>
                      : null}
                  </p>
                ) : null}
              </div>
              <Button
                variant={isPermissionFlowActive ? "primary" : "success"}
                onClick={
                  isPermissionFlowActive
                    ? async () => {
                        if (permissionNeedsExitClose) {
                          await handleFinishPermissionWithExit();
                          return;
                        }
                        await handleExceptionUpdate(
                          "COMPLETED",
                          permissionEndsAtEndOfDay
                            ? "Permiso finalizado. Tu jornada laboral ha concluido, recuerda registrar tu salida."
                            : "Permiso finalizado. Ya puedes continuar tu jornada."
                        );
                      }
                    : genericUnexpectedAction.action
                }
                disabled={loading || fieldVisitSubmitting}
                className={ACTION_BTN_BASE_CLASS}
              >
                {loading || fieldVisitSubmitting
                  ? "Registrando..."
                  : isPermissionFlowActive
                    ? (permissionNeedsExitClose ? "Finalizar permiso y jornada" : "Finalizar permiso")
                    : genericUnexpectedAction.label}
              </Button>
            </div>
          </div>
        </div>
      );
    }

    if (!isFieldOperationFlow) {
      return (
        <div className="space-y-4">
          {renderTeleworkRequestsPanel()}
          <div className="flex items-center gap-3">
            <IconIllustration icon={FiNavigation} accents={[FiMapPin, FiBriefcase]} tone="sky" size="xs" still />
            <div className="min-w-0">
                <p className="text-base font-semibold text-slate-900">¿Sales a ver un cliente?</p>
                <p className="text-sm text-slate-600">
                  {canUseAdvancedFieldFlow
                    ? "Vincula la salida con una visita a cliente, un prospecto o el cronograma."
                    : "Inicia el flujo general: salida operacional, llegada a destino, salida del destino y cierre de la operación."}
                </p>
            </div>
          </div>
          {renderAgendaPanel()}
          <button
            type="button"
            onClick={handleOfficeDepartureQuick}
            disabled={fieldVisitSubmitting}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60"
            style={{ touchAction: "manipulation" }}
          >
            <FiNavigation size={15} aria-hidden="true" />
            {fieldVisitSubmitting ? "Registrando..." : "Iniciar salida operacional"}
          </button>
        </div>
      );
    }

    if (exceptionStatus === "ACTIVE") {
      const currentVisitCity = String(
        operationalDestinationCity
        || activeException?.operational_destination_city
        || selectedAgendaClient?.city
        || fieldUnplannedClient?.city
        || selectedLeadDestination?.city
        || ""
      ).trim();
      const clientEntryDisabled =
        fieldVisitSubmitting ||
        (fieldVisitType === "cronograma" && !fieldClientId) ||
        (fieldVisitType === "cliente" && !fieldUnplannedClient?.id) ||
        (fieldVisitType === "prospecto" && !fieldProspectName.trim()) ||
        !currentVisitCity;

      // Tramo declarado al salir del destino anterior ("En camino a…"); sin el, es el primer tramo.
      const activeHeadingKind = String(activeException?.heading_kind || "").toLowerCase();
      const activeHeadingText = describeHeading(activeHeadingKind, activeException?.heading_label);
      const goesToClientWithVisit = activeOperationRequiresClientVisitFlow && (!activeHeadingKind || activeHeadingKind === "cliente");
      const clientPickerEmpty = !fieldClientId && !fieldUnplannedClient?.id && !String(fieldProspectName || "").trim();
      return (
        <div className="space-y-5">
          {renderStageHeading({
            icon: activeHeadingKind === "almuerzo" ? FiCoffee : FiNavigation,
            illustrationTone: "sky",
            accents: [FiMapPin, FiTruck],
            title: activeHeadingText || "En camino al destino",
            subtitle: activeHeadingKind === "almuerzo"
              ? "Al llegar, marca el inicio del almuerzo. El traslado no cuenta como almuerzo."
              : goesToClientWithVisit
                ? "Al llegar, registra en una sola acción la llegada y la entrada al cliente."
                : "Registra la llegada cuando completes el traslado.",
            meta: tripTypeLabel,
          })}
          {renderTripSteps(tripSteps.slice(0, 2))}
            {activeHeadingKind === "almuerzo" ? (
              <Button
                variant="primary"
                onClick={() => handleOperationalLunchMark("out")}
                disabled={fieldVisitSubmitting}
                className={ACTION_BTN_BASE_CLASS}
              >
                {fieldVisitSubmitting ? "Registrando..." : "Llegué: iniciar almuerzo"}
              </Button>
            ) : goesToClientWithVisit ? (
              <>
                {activeHeadingKind === "cliente" && clientPickerEmpty
                  ? renderClientPickerSection({ title: "Confirma el cliente", stepLabel: null, allowCronogramCitySelection: true, showObservations: false })
                  : renderRegisteredVisitSummary({ title: "Destino y visita a cliente", stepLabel: "Registrado", allowCityFix: true })}
                <Button
                  variant="primary"
                  onClick={handleLlegadaDestinoConVisita}
                  disabled={clientEntryDisabled}
                  className={ACTION_BTN_BASE_CLASS}
                >
                  {fieldVisitSubmitting ? "Registrando..." : "Llegada a destino y entrada a cliente"}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  onClick={handleLlegadaDestino}
                  disabled={fieldVisitSubmitting}
                  className={ACTION_BTN_BASE_CLASS}
                >
                  {fieldVisitSubmitting ? "Registrando..." : activeHeadingKind ? "Llegué" : "Llegada a destino"}
                </Button>
              </>
            )}
            {/* Sin esto, en "En camino" solo habia botones de llegada: quien ya no iba a
                ningun cliente (p. ej. tras almorzar, que borra el tramo) no podia cerrar
                la salida sin inventar una visita. Caso 2026-12-18, salida #956. */}
            <button
              type="button"
              onClick={() => handleHeadingDeparture({ kind: "fin" })}
              disabled={fieldVisitSubmitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <FiFlag size={14} aria-hidden="true" /> Ya terminé: cerrar la salida
            </button>
            {renderOperationalLunchCard()}
        </div>
      );
    }

    if (exceptionStatus === "ON_SITE") {
      const currentVisitCity = String(
        operationalDestinationCity
        || activeException?.operational_destination_city
        || selectedAgendaClient?.city
        || fieldUnplannedClient?.city
        || selectedLeadDestination?.city
        || ""
      ).trim();
      const clientEntryDisabled =
        fieldVisitSubmitting ||
        (fieldVisitType === "cronograma" && !fieldClientId) ||
        (fieldVisitType === "cliente" && !fieldUnplannedClient?.id) ||
        (fieldVisitType === "prospecto" && !fieldProspectName.trim()) ||
        (fieldVisitType === "otra" && !String(operationalDestination || "").trim()) ||
        !currentVisitCity;
      const clientEntryMissing = fieldVisitSubmitting
        ? ""
        : fieldVisitType === "cronograma" && !fieldClientId
          ? "Elige el cliente al que vas."
          : fieldVisitType === "cliente" && !fieldUnplannedClient?.id
            ? "Busca el cliente al que vas."
          : fieldVisitType === "prospecto" && !fieldProspectName.trim()
            ? "Escribe el nombre del prospecto."
            : fieldVisitType === "otra" && !String(operationalDestination || "").trim()
              ? "Escribe el destino."
              : !currentVisitCity
                ? "Elige la ciudad de la visita."
                : "";


      // Tras salir del cliente/destino: a donde va ahora. Queda "En camino a…" hasta marcar la llegada.
      const headingKind = nextHeading || (activeOperationRequiresClientVisitFlow ? "cliente" : "gestion");
      const pickedClientName = String(selectedAgendaClient?.name || fieldUnplannedClient?.name || fieldProspectName || "").trim();
      const usesClientPicker = headingKind === "cliente" && activeOperationRequiresClientVisitFlow;
      const headingLabel = usesClientPicker ? pickedClientName : nextHeadingLabel;
      const departureDisabled = fieldVisitSubmitting
        || ((headingKind === "cliente" || headingKind === "gestion") && !String(headingLabel || "").trim());
      const departureLabel = headingKind === "fin"
        ? "Terminar la salida aquí"
        : (() => {
          const text = describeHeading(headingKind, headingLabel) || "";
          return `Salir · ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
        })();
      const renderNextHeadingChooser = () => (
        <>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-900">¿A dónde vas ahora?</p>
            <div className="grid grid-cols-2 gap-2">
              <ChoiceCard icon={FiUserPlus} active={headingKind === "cliente"} title="Otro cliente" helper="Visitas a otro cliente." onClick={() => setNextHeading("cliente")} />
              <ChoiceCard icon={FiNavigation} active={headingKind === "gestion"} title="Otra gestión" helper="Banco, proveedor, trámite." onClick={() => setNextHeading("gestion")} />
              <ChoiceCard icon={FiCoffee} active={headingKind === "almuerzo"} title="Almuerzo" helper="Al llegar marcas el inicio." onClick={() => setNextHeading("almuerzo")} />
              <ChoiceCard icon={FiHome} active={headingKind === "oficina"} title="Retorno a base" helper="Oficina o casa; al llegar cierras la salida." onClick={() => setNextHeading("oficina")} />
            </div>
            <button
              type="button"
              onClick={() => setNextHeading(headingKind === "fin" ? null : "fin")}
              className={`flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold ${headingKind === "fin" ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              <FiFlag size={14} aria-hidden="true" /> Terminar la salida aquí
            </button>
          </div>
          {usesClientPicker
            ? renderClientPickerSection({ title: "¿A qué cliente vas?", stepLabel: null, allowCronogramCitySelection: true, showObservations: false })
            : (headingKind === "cliente" || headingKind === "gestion") ? (
              <div>
                <label htmlFor="next-heading-label" className="mb-2 block text-sm font-semibold text-slate-800">
                  {headingKind === "cliente" ? "¿A qué cliente vas?" : "¿A dónde vas?"}
                </label>
                <input
                  id="next-heading-label"
                  className={CONTROL_INPUT_CLASS}
                  value={nextHeadingLabel}
                  maxLength={200}
                  placeholder={headingKind === "cliente" ? "Nombre del cliente" : "Ej.: Banco Pichincha, proveedor, SRI"}
                  onChange={(e) => setNextHeadingLabel(e.target.value)}
                />
              </div>
            ) : null}
          {renderStickyAction(
            <>
              <Button
                variant="primary"
                onClick={() => handleHeadingDeparture({ kind: headingKind, label: headingLabel, city: usesClientPicker ? currentVisitCity : "" })}
                disabled={departureDisabled}
                className={ACTION_BTN_BASE_CLASS}
              >
                {fieldVisitSubmitting ? "Registrando..." : departureLabel}
              </Button>
              {usesClientPicker ? (
                <button
                  type="button"
                  onClick={() => handleFieldVisitMark("entry")}
                  disabled={clientEntryDisabled}
                  className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  Ya estoy en el cliente: registrar entrada
                </button>
              ) : null}
              {usesClientPicker && clientEntryMissing ? (
                <p className="text-center text-xs text-slate-600" role="status">Para continuar: {clientEntryMissing.charAt(0).toLowerCase() + clientEntryMissing.slice(1)}</p>
              ) : null}
            </>,
          )}
        </>
      );
      return (
        <div className="space-y-5">
          {renderStageHeading({
            icon: FiMapPin,
            illustrationTone: "emerald",
            accents: [FiBriefcase, FiUsers],
            title: "En el destino",
            subtitle: hasOpenFieldVisit
              ? "Tienes una visita de cliente abierta. Ciérrala antes de continuar."
              : "Elige qué sigue cuando termines aquí.",
            meta: elapsedHours > 0 ? `Salida hace ${formatElapsedHours(elapsedHours)}` : null,
          })}
          {renderTripSteps(tripSteps.slice(0, 3))}

            {activeOperationRequiresClientVisitFlow ? (
              hasOpenFieldVisit ? (
                <>
                  {/* "Salir del cliente" es neutral -- no decide aqui si la operacion
                      termina. Esa decision (continuar vs terminar en este destino) se
                      toma despues, en el selector que ya aparece una vez cerrada la
                      visita (ver la rama sin hasOpenFieldVisit, mas abajo). */}
                  <Button
                    variant="primary"
                    onClick={() => {
                      const v = attendance?.active_field_visit;
                      // El resultado va al CRM si es un cliente registrado o un prospecto con lead.
                      if (v && (v.visit_scope === "client" || v.lead_id)) {
                        setVisitOutcome(emptyOutcome());
                        setVisitOutcomeError("");
                        setVisitOutcomeOpen(true);
                      } else {
                        handleFieldVisitMark("exit");
                      }
                    }}
                    disabled={fieldVisitSubmitting}
                    className={ACTION_BTN_BASE_CLASS}
                  >
                    {fieldVisitSubmitting ? "Registrando..." : "Salir del cliente"}
                  </Button>
                </>
              ) : (
                renderNextHeadingChooser()
              )
            ) : (
              renderNextHeadingChooser()
            )}
            {renderOperationalLunchCard()}
        </div>
      );
    }

    if (exceptionStatus === "RETURNING") {
      return (
        <div className="space-y-5">
          {renderStageHeading({
            icon: FiCornerDownLeft,
            illustrationTone: "sky",
            accents: [FiHome, FiClock],
            title: String(activeException?.heading_kind || "").toLowerCase() === "oficina" ? "Retorno a base" : "De regreso",
            subtitle: "Cuando llegues a la oficina o a tu casa, cierra la salida.",
            meta: elapsedHours > 0 ? `${formatElapsedHours(elapsedHours)} en total` : null,
          })}
          {renderTripSteps(tripSteps)}
            <Button
              variant="primary"
              onClick={handleOfficeArrivalQuick}
              disabled={fieldVisitSubmitting}
              className={ACTION_BTN_BASE_CLASS}
            >
              {fieldVisitSubmitting ? "Registrando..." : "Cerrar operación"}
            </Button>
            {renderOperationalLunchCard()}
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {renderStageHeading({
          icon: FiCheckCircle,
          illustrationTone: "emerald",
          accents: [FiStar, FiFlag],
          title: "Salida operacional completada",
          subtitle: "La salida fue cerrada correctamente.",
        })}
        {renderTripSteps(tripSteps)}
      </div>
    );
  };

  const launcherMode = attendance?.exit_time
    ? "exit_marked"
    : attendance?.lunch_start_time && !attendance?.lunch_end_time
      ? "lunch_marked"
      : attendance?.lunch_end_time
        ? "return_marked"
        : !attendance?.entry_time
          ? "pending_entry"
          : "entry_marked";
  // Estado visual unico (icono + tono) para el boton flotante y la cabecera del widget.
  // Refleja lo que la persona esta haciendo ahora, incluidas salidas, teletrabajo y permisos.
  const entryBlockedNow = !attendance?.entry_time && !attendance?.lunch_start_time && !attendance?.exit_time
    && getEcuadorEntryMinutes(currentTime) >= entryCutoffMinutes;
  const launcherVisual = (() => {
    const v = (Icon, color, tone, accents, extra = {}) => ({
      Icon,
      tone,
      accents,
      button: {
        blue: "bg-gradient-to-br from-blue-500 to-blue-700",
        sky: "bg-gradient-to-br from-sky-500 to-blue-600",
        emerald: "bg-gradient-to-br from-emerald-500 to-teal-600",
        amber: "bg-gradient-to-br from-amber-400 to-orange-500",
        indigo: "bg-gradient-to-br from-indigo-400 to-indigo-600",
      }[color],
      ring: { blue: "#2563eb", sky: "#0284c7", emerald: "#10b981", amber: "#f59e0b", indigo: "#6366f1" }[color],
      ...extra,
    });
    if (isTeleworkFlow) return v(FiHome, "emerald", "emerald", [FiBriefcase, FiClock]);
    if (isFieldOperationFlow) {
      if (exceptionStatus === "ON_SITE") return v(FiMapPin, "emerald", "emerald", [FiBriefcase, FiUsers]);
      if (exceptionStatus === "RETURNING") return v(FiCornerDownLeft, "indigo", "sky", [FiHome, FiClock]);
      return v(FiNavigation, "sky", "sky", [FiMapPin, FiTruck]);
    }
    if (isPermissionFlowActive || permissionNeedsEntryStart) return v(FiCalendar, "sky", "sky", [FiClock, FiCheckCircle]);
    if (hasActiveException) return v(FiAlertCircle, "amber", "amber", [FiClock]);
    if (attendance?.exit_time) return v(FiCheckCircle, "indigo", "emerald", [FiMoon, FiStar]);
    if (entryBlockedNow) return v(FiAlertCircle, "amber", "amber", [FiClock, FiLogIn], { attention: true });
    if (!attendance?.entry_time) return v(FiLogIn, "blue", "sky", [FiSun, FiClock], { attention: true });
    if (attendance?.lunch_start_time && !attendance?.lunch_end_time) return v(FiCoffee, "amber", "amber", [FiClock]);
    return v(FiBriefcase, "emerald", "emerald", [FiClock, FiCheckCircle]);
  })();
  const LauncherIcon = launcherVisual.Icon;
  // Avisos que de verdad piden algo (la salida abierta ya se ve en el icono).
  const launcherWarnings = pendingActions.filter((item) => item.severity === "warning" && item.id !== "operational_open").length;
  const launcherHasPending = Boolean(launcherVisual.attention || launcherWarnings > 0);
  // Anillo: avance de la jornada (8 h) o del almuerzo (60 min).
  const launcherRing = (() => {
    if (attendance?.exit_time || hasActiveException) return null;
    const lunchStartRaw = attendance?.real_lunch_start_time || attendance?.lunch_start_time;
    const lunchOpen = lunchStartRaw && !(attendance?.real_lunch_end_time || attendance?.lunch_end_time);
    if (lunchOpen) {
      const started = toDate(lunchStartRaw);
      if (!started) return null;
      return Math.min(1, Math.max(0, (currentTime.getTime() - started.getTime()) / 3600000));
    }
    if (!attendance?.entry_time) return null;
    return Math.min(1, Math.max(0, progress / 100));
  })();
  const [launcherHintDismissed, setLauncherHintDismissed] = useState("");
  const launcherHintKey = `${launcherMode}-${getLocalDateKey(currentTime)}`;
  // La siguiente marca queda visible junto al boton (en el celular no hay tooltip) hasta que se abre el reloj.
  const launcherHasNextStep = Boolean(primaryStepInfo?.actionLabel) && primaryStepInfo.actionLabel !== "Sin acciones pendientes";
  const showLauncherHint = (Boolean(launcherVisual.attention) || launcherHasNextStep) && launcherHintDismissed !== launcherHintKey;

  const renderWidgetContent = () => {
    const isOnLunch = attendance?.lunch_start_time && !attendance?.lunch_end_time;
    // La hora de almuerzo corre desde la marca REAL del colaborador, no desde
    // la ventana del acta (lunch_start_time queda fijo en 14:00 con salida operacional).
    const isOnRealLunch = attendance?.real_lunch_start_time
      ? !attendance?.real_lunch_end_time
      : isOnLunch;
    const lunchCountdown = isOnRealLunch
      ? getLunchCountdown(attendance.real_lunch_start_time || attendance.lunch_start_time, currentTime)
      : null;
    const lunchReminderWindow = Boolean(lunchCountdown && lunchCountdown.remainingSeconds <= (LUNCH_REMINDER_REMAINING_MINUTES * 60));
    const isDayComplete = !!attendance?.exit_time;
    const hasEntry = !!attendance?.entry_time;
    const hasRecordedFlow = hasEntry || Boolean(attendance?.lunch_start_time) || Boolean(attendance?.lunch_end_time);
    const ecCurrentMins = getEcuadorEntryMinutes(currentTime);
    const isEntryCutoffPassed = !hasRecordedFlow && !isDayComplete && ecCurrentMins >= entryCutoffMinutes;
    const workedMinutes = (() => {
      if (!hasEntry || isDayComplete) return 0;
      let minutes = getElapsedMinutes(attendance.entry_time, currentTime);
      const lunchStart = toDate(attendance?.real_lunch_start_time || attendance?.lunch_start_time);
      if (lunchStart) {
        const lunchEnd = toDate(attendance?.real_lunch_end_time || attendance?.lunch_end_time) || currentTime;
        minutes -= Math.max(0, Math.round((lunchEnd.getTime() - lunchStart.getTime()) / 60000));
      }
      return Math.max(0, minutes);
    })();
    const showWorkday = hasEntry && !isDayComplete && !hasActiveException;
    const usesDayScene = !hasActiveException && !isTeleworkFlow && !isPermissionFlowActive && !permissionNeedsEntryStart;
    const dayStage = isDayComplete
      ? "done"
      : isOnLunch
        ? "lunch"
        : attendance?.lunch_end_time
          ? "afternoon"
          : hasEntry
            ? "morning"
            : "entry";
    const workdayRemaining = Math.max(0, 480 - workedMinutes);
    const workdayLine = workdayRemaining > 0
      ? `Llevas ${formatElapsedHours(workedMinutes / 60)} · faltan ${formatElapsedHours(workdayRemaining / 60)}`
      : `Llevas ${formatElapsedHours(workedMinutes / 60)} · jornada de 8 h cumplida`;
    const visiblePendingActions = pendingActions.filter((item) => !(item.id === "operational_open" && hasActiveException));
    const goToFieldOps = () => fieldOpsSectionRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    const goToLabel = isTeleworkFlow
      ? "Ir al teletrabajo"
      : isPermissionFlowActive
        ? "Ir al permiso"
        : "Ir a la salida operacional";


    const primaryBtnClass = "bg-blue-600 hover:bg-blue-700 text-white";

    const PrimaryIcon = isEntryCutoffPassed
      ? FiCoffee
      : isOnLunch
        ? FiClock
        : attendance?.lunch_end_time
          ? FiLogOut
          : !hasEntry
            ? FiLogIn
            : FiCoffee;

    // Línea del día: entrada -> almuerzo -> retorno -> salida (la siguiente sin hora es "ahora").
    const daySteps = [
      { key: "entry", label: "Entrada", time: attendance?.entry_time, Icon: FiLogIn },
      { key: "lunch", label: "Almuerzo", time: attendance?.real_lunch_start_time || attendance?.lunch_start_time, Icon: FiCoffee },
      { key: "return", label: "Retorno", time: attendance?.real_lunch_end_time || attendance?.lunch_end_time, Icon: FiClock },
      { key: "exit", label: "Salida", time: attendance?.exit_time, Icon: FiLogOut },
    ];
    // Pasadas las 09:20 sin entrada, la entrada queda "sin marcar" y lo siguiente es el almuerzo.
    const entryMissed = isEntryCutoffPassed && !attendance?.entry_time;
    const currentStepIndex = daySteps.findIndex((step) => !step.time && !(step.key === "entry" && entryMissed));
    const todayLabel = currentTime.toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" });

    const primaryBtnLabel = loading
      ? "Registrando..."
      : locationLoading
        ? "Obteniendo ubicación..."
        : permissionNeedsEntryStart
          ? "Registrar llegada"
        : isEntryCutoffPassed
          ? "Salida al almuerzo"
          : isOnLunch
            ? "Retorno del almuerzo"
            : attendance?.lunch_end_time
              ? "Finalizar jornada"
              : !hasEntry
                ? "Registrar entrada"
                : "Salida al almuerzo";

    const formatOvertimeDuration = (overtime = {}) => {
      const totalSeconds = Math.max(
        0,
        Math.round(Number.isFinite(Number(overtime.seconds)) ? Number(overtime.seconds) : Number(overtime.hours || 0) * 3600)
      );
      const hours = Math.floor(totalSeconds / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
    };

    doClockOutRef.current = () => handle(clockOut, "Buen trabajo!", true, {
      syncTarget: "exit",
      onSuccess: async (res) => {
        if (Number(res?.overtime?.hours || 0) > 0) {
          showToast(
            `Se detectaron ${formatOvertimeDuration(res.overtime)} horas extra al cerrar la jornada.`,
            "info"
          );
        }
      },
    });

    const handlePrimaryAction = isEntryCutoffPassed
      ? permissionNeedsEntryStart
        ? () => handle(clockIn, "Llegada registrada", false, { syncTarget: "entry" })
        : () => handle(clockOutLunch, "Buen provecho", false, { syncTarget: "lunch_start" })
      : isOnLunch
        ? () => handle(clockInLunch, "Regresaste del almuerzo", false, { syncTarget: "lunch_end" })
        : permissionNeedsEntryStart
          ? () => handle(clockIn, "Llegada registrada", false, { syncTarget: "entry" })
        : attendance?.lunch_end_time
          ? () => setExitConfirmOpen(true)
          : !hasEntry
            ? () => handle(clockIn, "Entrada registrada", false, { syncTarget: "entry" })
            : () => handle(clockOutLunch, "Buen provecho", false, { syncTarget: "lunch_start" });

    const renderVisibleTeleworkStatus = () => {
      if (hasExactTalentHumanRole(user)) return null;
      const today = getLocalDateKey(new Date());
      const ownRequests = teleworkRequests
        .filter((request) => String(request?.request_date || "").slice(0, 10) >= today)
        .slice(0, 3);
      if (!ownRequests.length) return null;

      const statusLabel = {
        PENDING: "Pendiente de aprobación",
        APPROVED: "Aprobada: puedes marcar",
        REJECTED: "Rechazada",
        CONSUMED: "Marcación realizada",
      };

      return (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700">Teletrabajo</div>
              <div className="mt-0.5 text-sm font-semibold text-emerald-950">Estado de tus solicitudes</div>
            </div>
            {teleworkRequestsLoading ? <span className="text-xs text-emerald-700">Actualizando...</span> : null}
          </div>
          <div className="mt-2 space-y-2">
            {ownRequests.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-100 bg-white px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800">{request.request_date} · {request.city}</p>
                  {request.review_reason ? <p className="mt-0.5 text-xs text-rose-700">{request.review_reason}</p> : null}
                </div>
                <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800">
                  {statusLabel[String(request.status || "").toUpperCase()] || request.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    };

    return (
      <div>
        {/* CABECERA: quién/cuándo + estado (skill diseno-ui-spi) */}
        <div className="relative overflow-hidden border-b border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 px-4 py-4 sm:px-5">
          <span className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-sky-200/50 blur-3xl" aria-hidden="true" />
          <span className="pointer-events-none absolute -bottom-14 left-6 h-28 w-28 rounded-full bg-indigo-100/60 blur-3xl" aria-hidden="true" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {usesDayScene ? (
                <WorkdayScene stage={dayStage} now={currentTime} />
              ) : (
                <IconIllustration
                  key={launcherMode + String(activeException?.status || "")}
                  icon={LauncherIcon}
                  accents={launcherVisual.accents}
                  tone={launcherVisual.tone}
                  size="xs"
                />
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-600">{todayLabel.charAt(0).toUpperCase() + todayLabel.slice(1)}</p>
                <p className="mt-0.5 text-lg font-semibold leading-snug text-slate-900">{primaryStepInfo.statusText}</p>
                {showWorkday ? <p className="mt-0.5 text-sm text-slate-600">{workdayLine}</p> : null}
              </div>
            </div>
            <p className="shrink-0 font-mono text-2xl font-semibold leading-none tabular-nums text-slate-900" aria-label={`Hora actual ${formatTimeSafe(currentTime, "HH:mm")}`}>
              {formatTimeSafe(currentTime, "HH:mm")}
            </p>
          </div>
        </div>

        {/* HOY: línea del día + lo que te toca */}
        <div className="space-y-4 px-4 py-4 sm:px-5">
          {lunchCountdown && (
            <div className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${lunchReminderWindow ? "border-amber-300 bg-amber-100/80 text-amber-950" : "border-amber-200 bg-amber-50 text-amber-900"}`} role="status" aria-live="polite">
              <FiCoffee className="shrink-0" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium">Tiempo restante de almuerzo</p>
                <p className="font-mono text-xl font-bold tabular-nums">{lunchCountdown.display}</p>
                {lunchReminderWindow ? <p className="text-xs">Registra tu regreso antes de completar una hora.</p> : null}
              </div>
            </div>
          )}

          <ol className="grid grid-cols-4 gap-1" aria-label="Marcaciones del día">
            {daySteps.map((step, index) => {
              const done = Boolean(step.time);
              const isNow = !isDayComplete && !hasActiveException && index === currentStepIndex;
              const missed = step.key === "entry" && entryMissed;
              const StepIcon = step.Icon;
              return (
                <li key={step.key} className="relative flex flex-col items-center text-center">
                  {index > 0 ? (
                    <span className={`absolute right-1/2 top-[17px] h-0.5 w-full ${done ? "bg-emerald-300" : "bg-slate-200"}`} aria-hidden="true" />
                  ) : null}
                  <span
                    className={`relative flex h-9 w-9 items-center justify-center rounded-full border-2 transition ${
                      done
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : missed
                          ? "border-amber-300 bg-amber-50 text-amber-600"
                          : isNow
                          ? "border-blue-500 bg-white text-blue-600 shadow-[0_0_0_4px_rgba(59,130,246,0.15)]"
                          : "border-slate-200 bg-white text-slate-500"
                    }`}
                  >
                    {done ? <FiCheckCircle size={15} /> : <StepIcon size={15} />}
                  </span>
                  <span className={`mt-1 text-xs font-semibold ${done ? "text-slate-800" : missed ? "text-amber-700" : isNow ? "text-blue-700" : "text-slate-600"}`}>{step.label}</span>
                  <span className={`text-xs tabular-nums ${missed ? "font-semibold text-amber-700" : "font-mono text-slate-600"}`}>{done ? formatTime(step.time) : missed ? "Sin marcar" : isNow ? "Ahora" : "--:--"}</span>
                </li>
              );
            })}
          </ol>


          {showWorkday ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Avance de la jornada" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
              <div
                style={{ width: `${progress}%`, transition: "width 600ms cubic-bezier(0.23,1,0.32,1)" }}
                className={`h-full rounded-full ${isOnLunch ? "bg-amber-400" : "bg-emerald-500"}`}
              />
            </div>
          ) : null}

          {isDayComplete ? (
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4">
              <IconIllustration icon={FiCheckCircle} accents={[FiMoon, FiStar]} tone="emerald" size="xs" still />
              <div>
                <div className="text-sm font-semibold text-emerald-900">Jornada completada. ¡Buen trabajo!</div>
                <div className="text-sm text-slate-600">Salida registrada a las {formatTime(attendance.exit_time)}</div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
                <FiZap size={12} aria-hidden="true" /> Te toca
              </p>
              <p className="mt-1 text-base font-semibold text-slate-900">{primaryStepInfo.actionLabel}</p>
              {primaryStepInfo.actionDetail ? (
                <p className="mt-0.5 text-sm text-slate-600">{primaryStepInfo.actionDetail}</p>
              ) : null}
              <div className="mt-3 space-y-2">
                {hasActiveException ? (
                  <motion.button
                    type="button"
                    onClick={goToFieldOps}
                    whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                    className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-5 py-3 text-base font-semibold shadow-sm shadow-blue-600/20 transition-colors ${primaryBtnClass}`}
                    style={{ touchAction: "manipulation" }}
                  >
                    <FiArrowDown size={18} aria-hidden="true" />
                    {goToLabel}
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    onClick={handlePrimaryAction}
                    disabled={loading || locationLoading}
                    whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                    className={`flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl px-5 py-3 text-base font-semibold shadow-sm shadow-blue-600/20 transition-colors disabled:opacity-60 ${primaryBtnClass}`}
                    style={{ touchAction: "manipulation" }}
                  >
                    {loading || locationLoading ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
                    ) : (
                      <PrimaryIcon size={18} aria-hidden="true" />
                    )}
                    {primaryBtnLabel}
                  </motion.button>
                )}
                {!hasActiveException && permissionFlowReady && (
                  <button
                    type="button"
                    onClick={handleStartApprovedPermission}
                    disabled={loading || locationLoading}
                    className="min-h-[48px] w-full rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 active:scale-[0.98] disabled:opacity-60"
                    style={{ touchAction: "manipulation" }}
                  >
                    {loading ? "Registrando..." : (
                      activeTimeOff?.is_upcoming
                        ? `Salida al permiso · ${formatTimeSafe(activeTimeOff.fecha_inicio_hora, "HH:mm")}`
                        : permissionEndsWithWorkdayClose(activeTimeOff)
                          ? "Salida a permiso y fin de jornada"
                          : (activeTimeOffPreset?.actionLabel || "Salida al permiso")
                    )}
                  </button>
                )}
              </div>
            </div>
          )}

          {visiblePendingActions.length > 0 && (
            <ul className="space-y-1.5" aria-label="Avisos del día">
              {visiblePendingActions.map((item) => (
                <li
                  key={item.id}
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${
                    item.severity === "warning" ? "bg-amber-50 text-amber-900" : "bg-sky-50 text-sky-900"
                  }`}
                >
                  <FiAlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    <span className="font-semibold">{item.label}</span>
                    {item.detail ? <span className="block text-xs text-slate-600">{item.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {hasActiveException ? renderVisibleTeleworkStatus() : null}
          {latePolicy?.isLate && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-rose-700">Atraso registrado</div>
              <div className="mt-0.5 text-sm text-rose-900">
                {latePolicy.lateMinutes} min (tolerancia {latePolicy.toleranceMinutes} min tras 09:00).
              </div>
              <div className="mt-0.5 text-xs text-rose-700">
                {latePolicy?.justification?.exists
                  ? "Justificación registrada."
                  : attendance?.entry_time
                    ? `Cupo mensual disponible: ${latePolicy?.justification?.remainingMonthly ?? 0} / ${latePolicy?.monthlyLimit ?? 5}.`
                    : "Marca la entrada y luego justifica el atraso."}
              </div>
              {!latePolicy?.justification?.exists && shouldPromptLateJustification && (
                <div className="mt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={openLateJustificationFlow}
                    disabled={!attendance?.entry_time}
                    className="min-h-[44px] text-sm active:scale-[0.98] [touch-action:manipulation]"
                  >
                    {attendance?.entry_time ? "Justificar atraso" : "Entrada pendiente"}
                  </Button>
                </div>
              )}
            </div>
          )}

          {isEntryCutoffPassed && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-700">Entrada cerrada desde las 09:20</div>
              <div className="mt-0.5 text-sm text-amber-900">
                El plazo para marcar entrada ya pasó. Tu siguiente acción es salir a almuerzo.
                Solicita a Talento Humano que regularice tu entrada de hoy.
              </div>
              {!latePolicy?.entryPendingRegularization && !entryRegularizationSent ? (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => { setEntryRegularizationCause("late"); setEntryRegularizationArrival(nowHHMM()); setEntryRegularizationOpen(true); }}
                    className="min-h-[48px] rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 active:scale-[0.98] [touch-action:manipulation]"
                  >
                    Solicitar regularización
                  </button>
                </div>
              ) : (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700">
                  <FiCheckCircle size={12} />
                  Solicitud enviada a Talento Humano.
                </div>
              )}
            </div>
          )}

          {forgottenExitDays.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <div className="text-xs font-semibold uppercase tracking-[0.12em] text-amber-700">Salida sin marcar</div>
              <div className="mt-0.5 text-sm text-amber-900">
                No registraste la salida en {forgottenExitDays.length === 1 ? "este día" : "estos días"}.
                Solicita a Talento Humano que la regularice.
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {forgottenExitDays.map((row) => (
                  <button
                    key={row.date}
                    type="button"
                    onClick={() => setExitRegularization({ date: row.date, exitTime: "", reason: "" })}
                    className="min-h-[48px] rounded-xl border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-50 active:scale-[0.98] [touch-action:manipulation]"
                  >
                    Regularizar salida del {row.date.split("-").reverse().join("/")}
                  </button>
                ))}
              </div>
            </div>
          )}

        </div>

        {/* SALIDAS OPERACIONALES — siempre visible, no es un accordion generico */}
        <div ref={fieldOpsSectionRef} className="scroll-mt-2 border-t border-slate-100 px-4 py-4 sm:px-5">
          {renderFieldOperationsControls()}
          <WeeklyFuelCard refreshKey={`${activeException?.id || "none"}-${activeException?.status || ""}`} />
        </div>

        {/* PRESENCIA OPERATIVA */}
        <div className="border-t border-slate-100 px-4 pb-6 pt-4 sm:px-5">
          <div>
            <button
              type="button"
              onClick={() => setPresenceOpen((open) => !open)}
              aria-expanded={presenceOpen}
              className="-mx-2 flex min-h-[64px] w-[calc(100%+1rem)] items-center gap-3 rounded-2xl px-2 py-1 text-left transition hover:bg-slate-50"
            >
              <IconIllustration icon={FiUsers} accents={[FiMapPin]} tone="sky" size="xs" still />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-slate-900">Compañeros en ruta</span>
                <span className="block text-sm text-slate-600">
                  {livePresence.length
                    ? `${livePresence.length} fuera de la oficina en ${livePresenceGroups.length} ${livePresenceGroups.length === 1 ? "ciudad" : "ciudades"}`
                    : "Nadie fuera de la oficina ahora"}
                </span>
              </span>
              <FiChevronDown size={18} className={`shrink-0 text-slate-500 transition-transform ${presenceOpen ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>

            {!presenceOpen ? null : livePresenceGroups.length ? (
              <div className="mt-3 space-y-3">
                {/* Ciudades: una fila que se desliza de lado */}
                <div className="-mx-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-5 sm:px-5" role="group" aria-label="Ciudades con compañeros en ruta">
                  <div className="flex w-max gap-2">
                    {livePresenceGroups.map((group) => {
                      const isActive = group.city === selectedPresenceGroup?.city;
                      return (
                        <button
                          key={`presence-city-${group.city}`}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            setSelectedPresenceCity(group.city);
                            setSelectedPresencePage(0);
                          }}
                          className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition active:scale-[0.97] ${
                            isActive
                              ? "border-blue-600 bg-blue-600 text-white shadow-sm shadow-blue-600/20"
                              : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50"
                          }`}
                        >
                          {group.city}
                          <span className={`rounded-full px-1.5 text-xs font-semibold ${isActive ? "bg-white/25 text-white" : "bg-slate-100 text-slate-600"}`}>
                            {group.entries.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Personas de la ciudad elegida: lista simple, sin recuadros */}
                <ul className="divide-y divide-slate-100" aria-label={`Compañeros en ${selectedPresenceGroup?.city || "la ciudad"}`}>
                  {selectedPresenceEntries.map((entry) => {
                    const initials = String(entry?.display_name || entry?.email || "C")
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part.charAt(0).toUpperCase())
                      .join("") || "C";
                    const statusTone = entry.status_key === "client_visit" || entry.status_key === "prospect_visit"
                      ? "bg-emerald-50 text-emerald-700"
                      : entry.status_key === "returning" || entry.status_key === "returning_client" || entry.status_key === "returning_prospect"
                        ? "bg-indigo-50 text-indigo-700"
                        : entry.status_key === "operational_lunch"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-sky-50 text-sky-700";
                    const detail = [entry.destination_label || null, entry.operational_category_label || "Gestión externa"]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <li key={`presence-entry-${entry.user_id}-${entry.activity_at || entry.destination_label}`} className="flex items-start gap-3 py-3">
                        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-sky-50 text-xs font-semibold text-sky-700">
                          {entry.avatar_url ? <img src={entry.avatar_url} alt="" className="h-full w-full object-cover" /> : initials}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-sm font-semibold leading-5 text-slate-900">{entry.display_name || entry.email}</p>
                          <p className="truncate text-xs text-slate-600">{detail}</p>
                          <span className={`mt-1 inline-flex max-w-full truncate rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusTone}`}>
                            {entry.status_label || "En ruta"}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {totalSelectedPresencePages > 1 ? (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-label="Página anterior"
                      onClick={() => setSelectedPresencePage((current) => Math.max(0, current - 1))}
                      disabled={selectedPresencePage <= 0}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                    >
                      <FiChevronLeft size={16} />
                    </button>
                    <span className="text-xs text-slate-600">Página {selectedPresencePage + 1} de {totalSelectedPresencePages}</span>
                    <button
                      type="button"
                      aria-label="Página siguiente"
                      onClick={() => setSelectedPresencePage((current) => Math.min(totalSelectedPresencePages - 1, current + 1))}
                      disabled={selectedPresencePage >= totalSelectedPresencePages - 1}
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
                    >
                      <FiChevronRight size={16} />
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-3">
                <InlineEmpty icon={FiUsers} accents={[FiHome]} tone="sky" title="Todos en la oficina" description="Nadie tiene una salida operacional activa en este momento." />
              </div>
            )}
          </div>
        </div>

        <AnimatePresence>
          {showCelebration && (
            <motion.div
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.5, opacity: 0 }}
              className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center"
            >
              <div className="flex items-center gap-3 rounded-3xl border border-emerald-100 bg-white px-7 py-4 shadow-2xl shadow-emerald-100">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500 text-white">
                  <FiCheckCircle size={22} />
                </span>
                <span className="text-2xl font-semibold text-slate-900">¡Listo!</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <>
      {!widgetModalOpen && (
        <div className="fixed bottom-36 right-4 z-[49] h-12 w-12 sm:bottom-40 sm:right-6 md:bottom-[5.5rem]">
          <AnimatePresence>
            {showLauncherHint ? (
              <motion.button
                key="launcher-hint"
                type="button"
                onClick={() => {
                  setLauncherHintDismissed(launcherHintKey);
                  setWidgetModalOpen(true);
                }}
                initial={reduceMotion ? false : { opacity: 0, x: 12, scale: 0.95 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0, x: 12, scale: 0.95 }}
                transition={{ duration: 0.2 }}
                className="absolute right-full top-1/2 mr-2 min-h-[40px] w-max max-w-[11rem] -translate-y-1/2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-left text-sm font-semibold leading-tight text-slate-800 shadow-lg shadow-slate-900/10"
                style={{ touchAction: "manipulation" }}
              >
                <span className="block text-xs font-medium text-slate-600">Sigue</span>
                {primaryStepInfo.actionLabel}
              </motion.button>
            ) : null}
          </AnimatePresence>
          <div className="relative h-12 w-12">
            {launcherRing !== null ? (
              <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                <circle cx="24" cy="24" r="22.5" fill="white" stroke="#e2e8f0" strokeWidth="3" />
                <circle
                  cx="24"
                  cy="24"
                  r="22.5"
                  fill="none"
                  stroke={launcherVisual.ring}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 22.5}
                  strokeDashoffset={2 * Math.PI * 22.5 * (1 - launcherRing)}
                  style={{ transition: "stroke-dashoffset 600ms cubic-bezier(0.23,1,0.32,1)" }}
                />
              </svg>
            ) : (
              <span className="pointer-events-none absolute inset-0 rounded-full bg-white shadow-sm" aria-hidden="true" />
            )}
            <motion.button
              type="button"
              onClick={() => {
                setLauncherHintDismissed(launcherHintKey);
                setWidgetModalOpen(true);
              }}
              className={`absolute ${launcherRing !== null ? "inset-[4px]" : "inset-0"} flex items-center justify-center rounded-full text-white shadow-lg shadow-slate-900/20 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:ring-offset-2 ${launcherVisual.button}`}
              aria-label={`Abrir asistencia: ${primaryStepInfo.statusText}. Siguiente: ${primaryStepInfo.actionLabel}${launcherWarnings ? `. ${launcherWarnings} aviso(s)` : ""}`}
              title={`Asistencia: ${primaryStepInfo.actionLabel}`}
              whileHover={reduceMotion ? undefined : { y: -2 }}
              whileTap={reduceMotion ? undefined : { scale: 0.94 }}
              animate={showCelebration && !reduceMotion ? { scale: [1, 1.08, 1] } : { scale: 1 }}
              transition={{ duration: showCelebration ? 0.6 : 0.2 }}
              style={{ touchAction: "manipulation" }}
            >
              {launcherVisual.attention && !reduceMotion ? (
                <span className="absolute inset-0 animate-ping rounded-full bg-blue-400/30" aria-hidden="true" />
              ) : null}
              <span className="pointer-events-none absolute inset-x-2 top-1 h-1/3 rounded-full bg-white/25 blur-[2px]" aria-hidden="true" />
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={launcherMode + String(activeException?.status || "")}
                  initial={reduceMotion ? false : { scale: 0.5, rotate: -20, opacity: 0 }}
                  animate={{ scale: 1, rotate: 0, opacity: 1 }}
                  exit={reduceMotion ? undefined : { scale: 0.5, rotate: 20, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 420, damping: 20 }}
                  className="relative flex drop-shadow-sm"
                >
                  <LauncherIcon size={20} aria-hidden="true" />
                </motion.span>
              </AnimatePresence>
            </motion.button>
            {launcherWarnings > 0 ? (
              <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-white bg-rose-500 px-1 text-[11px] font-bold text-white" aria-hidden="true">
                {launcherWarnings}
              </span>
            ) : launcherHasPending ? (
              <span className="pointer-events-none absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-rose-500" aria-hidden="true" />
            ) : null}
          </div>
        </div>
      )}
      <Modal
        isOpen={widgetModalOpen}
        onClose={() => setWidgetModalOpen(false)}
        title="Asistencia"
        maxWidth="max-w-lg"
      >
        {renderWidgetContent()}
      </Modal>
      <Modal
        isOpen={visitOutcomeOpen}
        onClose={() => { if (!fieldVisitSubmitting) setVisitOutcomeOpen(false); }}
        title={`¿Cómo te fue en ${attendance?.active_field_visit?.client_name || "el cliente"}?`}
        maxWidth="max-w-lg"
      >
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const msg = outcomeError(visitOutcome);
            if (msg) { setVisitOutcomeError(msg); return; }
            setVisitOutcomeError("");
            handleFieldVisitMark("exit", { visit_outcome: outcomePayload(visitOutcome) });
          }}
        >
          <p className="mb-4 text-sm text-slate-600">Queda registrado en el CRM, en la cuenta del cliente.</p>
          {visitOutcomeError && (
            <p className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{visitOutcomeError}</p>
          )}
          <VisitOutcomeFields value={visitOutcome} onChange={setVisitOutcome} showNotes={false} />
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={fieldVisitSubmitting}
              onClick={() => handleFieldVisitMark("exit")}
              className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Salir sin registrar ahora
            </button>
            <button
              type="submit"
              disabled={fieldVisitSubmitting}
              className="min-h-[44px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60"
            >
              {fieldVisitSubmitting ? "Registrando…" : "Guardar y salir"}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        isOpen={operationalModalOpen}
        onClose={() => {
          if (fieldVisitSubmitting) return;
          setOperationalModalOpen(false);
        }}
        title={operationalModalPhase === "start"
          ? (isTeleworkCategory(operationalCategory) ? "Registrar teletrabajo" : "Registrar salida o visita")
          : (isTeleworkCategory(activeException?.operational_category) ? "Finalizar teletrabajo" : "Cerrar salida o visita")}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-sm text-slate-700">
              {operationalModalPhase === "start"
                ? "Selecciona el tipo de actividad laboral que realizarás fuera de la oficina y registra tu movilidad."
                : "Si la salida activa usa vehículo personal, el cierre requiere kilometraje final y foto tomada en el momento."}
            </p>
          </div>

          {operationalModalPhase === "start" ? (
            <>
              <div>
                <p className="mb-2 text-sm font-medium text-slate-700">
                  Tipo de salida
                </p>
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
                        if (option.value === "teletrabajo") setOperationalVehicleMode("company");
                      }}
                    />
                  ))}
                </div>
              </div>

              {draftOperationRequiresClientVisitFlow ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  {renderClientPickerSection({ title: "Tipo de visita a cliente", stepLabel: "Paso 2", showObservations: false })}
                </div>
              ) : null}

              {operationalCategory === "teletrabajo" ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
                  <p className="mb-1 text-sm font-semibold text-emerald-900">Jornada remota</p>
                  <p className="mb-4 text-xs leading-5 text-emerald-800">
                    {teleworkRequests.some((request) =>
                      String(request?.request_date || "").slice(0, 10) === String(teleworkRequestDate || "").slice(0, 10)
                      && String(request?.status || "").toUpperCase() === "APPROVED"
                    )
                      ? "Tu solicitud ya fue aprobada. Puedes registrar la marcación directamente."
                      : "Primero se enviará la solicitud a Talento Humano. Cuando sea aprobada, este mismo boton habilitara la marcación."}
                    {" "}No se registra destino, visita, kilometraje ni vehiculo personal.
                  </p>
                  <label className="mb-4 block">
                    <span className="mb-2 block text-sm font-medium text-emerald-900">Fecha del teletrabajo</span>
                    <input
                      type="date"
                      min={getLocalDateKey()}
                      value={teleworkRequestDate}
                      onChange={(event) => setTeleworkRequestDate(event.target.value)}
                      className={CONTROL_INPUT_CLASS}
                    />
                  </label>
                  {renderOperationalCityPicker({ value: operationalDestinationCity, onChange: setOperationalDestinationCity })}
                  <div className="mt-4">
                    <label className="mb-2 block text-sm font-medium text-emerald-900">
                      Motivo de la solicitud <span className="font-normal normal-case">(opcional)</span>
                    </label>
                    <textarea
                      value={operationalDetail}
                      onChange={(event) => setOperationalDetail(event.target.value)}
                      rows="2"
                      className={CONTROL_TEXTAREA_CLASS}
                      placeholder="Indica el motivo de la jornada remota"
                    />
                    <label className="mt-4 block">
                      <span className="mb-2 block text-sm font-medium text-emerald-900">Código de acceso <span className="font-normal normal-case">(si fue emitido por Talento Humano)</span></span>
                      <input
                        value={teleworkAccessCode}
                        onChange={(event) => setTeleworkAccessCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 8))}
                        className={CONTROL_INPUT_CLASS}
                        placeholder="Ejemplo: AB2C3D4E"
                        inputMode="text"
                        autoCapitalize="characters"
                      />
                    </label>
                  </div>
                </div>
              ) : null}

              {operationalCategory !== "teletrabajo" ? (
                <>
              <div className="grid gap-3 sm:grid-cols-2">
                <ChoiceCard
                  icon={FiUser}
                  active={operationalVehicleMode === "company"}
                  title="Sin vehículo personal"
                  helper="Transporte de la empresa, taxi o a pie."
                  onClick={() => setOperationalVehicleMode("company")}
                />
                <ChoiceCard
                  icon={FiTruck}
                  active={operationalVehicleMode === "personal"}
                  title="Con vehículo personal"
                  helper="Pide kilometraje y foto para el viático."
                  onClick={() => setOperationalVehicleMode("personal")}
                />
              </div>

              {operationalVehicleMode === "personal" ? (
                <div className="grid gap-5">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Kilometraje inicial
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={operationalStartKm}
                      onChange={(e) => setOperationalStartKm(e.target.value)}
                      className={CONTROL_INPUT_CLASS}
                      placeholder="Ejemplo: 152340"
                    />
                  </div>
                  <CameraCaptureField
                    label="Foto de kilometraje inicial"
                    hint="La captura se toma en el momento de la salida."
                    value={operationalStartPhoto}
                    onChange={setOperationalStartPhoto}
                    fileNamePrefix="odometro_inicio"
                  />
                </div>
              ) : null}
                </>
              ) : null}
            </>
          ) : (
            <div className="grid gap-5">
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  {operationalModalPhase === "close" ? "Motivo del cierre fuera de oficina" : "Observacion de cierre"}
                </label>
                <textarea
                  value={operationalDetail}
                  onChange={(e) => setOperationalDetail(e.target.value)}
                  rows="3"
                  placeholder="Detalle final de la salida operacional"
                  className={CONTROL_TEXTAREA_CLASS}
                />
              </div>

              {activeException?.uses_personal_vehicle ? (
                <>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-slate-700">
                      Kilometraje final
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={operationalEndKm}
                      onChange={(e) => setOperationalEndKm(e.target.value)}
                      className={CONTROL_INPUT_CLASS}
                      placeholder="Ejemplo: 152380"
                    />
                  </div>
                  <CameraCaptureField
                    label="Foto de kilometraje final"
                    hint="La captura se toma en el momento del cierre."
                    value={operationalEndPhoto}
                    onChange={setOperationalEndPhoto}
                    fileNamePrefix="odometro_fin"
                  />
                  <VehicleFuelFields
                    inputClassName={CONTROL_INPUT_CLASS}
                    labelClassName="mb-2 block text-sm font-medium text-slate-700"
                  />
                </>
              ) : null}
            </div>
          )}

          {operationalModalError ? <p className="text-sm text-[#DC2626]">{operationalModalError}</p> : null}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={() => setOperationalModalOpen(false)}
              className={ACTION_BTN_MODAL_SECONDARY_CLASS}
              disabled={fieldVisitSubmitting}
            >
              Cancelar
            </button>
            <Button
              variant="primary"
              onClick={submitOperationalModal}
              disabled={fieldVisitSubmitting}
              className={ACTION_BTN_MODAL_PRIMARY_CLASS}
            >
              {fieldVisitSubmitting
                ? "Guardando..."
                : operationalModalPhase === "start" && isTeleworkCategory(operationalCategory)
                  ? (teleworkRequests.some((request) =>
                      String(request?.request_date || "").slice(0, 10) === String(teleworkRequestDate || "").slice(0, 10)
                      && String(request?.status || "").toUpperCase() === "APPROVED"
                    ) || String(teleworkAccessCode || "").trim() ? "Registrar marcación" : "Solicitar teletrabajo")
                  : "Registrar marcación"}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        isOpen={lateJustificationModalOpen}
        onClose={() => {
          if (lateJustificationSubmitting) return;
          setLateJustificationModalOpen(false);
        }}
        title="Justificar atraso"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-3">
            <p className="text-sm text-rose-900">
              Llegaste con {latePolicy?.lateMinutes ?? "--"} min de atraso. Tienes {latePolicy?.justification?.remainingMonthly ?? 0} justificaciones disponibles este mes.
            </p>
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">
              Motivo de la justificación
            </label>
            <textarea
              className={CONTROL_TEXTAREA_CLASS}
              rows="3"
              placeholder="Describe el motivo del atraso..."
              value={lateJustificationReason}
              onChange={(e) => setLateJustificationReason(e.target.value)}
              aria-label="Motivo de justificacion de atraso"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={() => setLateJustificationModalOpen(false)}
              className={ACTION_BTN_MODAL_SECONDARY_CLASS}
              disabled={lateJustificationSubmitting}
            >
              Cerrar
            </button>
            <Button
              variant="primary"
              onClick={handleLateJustificationSubmit}
              disabled={lateJustificationSubmitting || !latePolicy?.justification?.canJustify}
              className={ACTION_BTN_MODAL_PRIMARY_CLASS}
            >
              {lateJustificationSubmitting ? "Guardando..." : "Guardar justificación"}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        isOpen={entryRegularizationOpen}
        onClose={() => {
          if (entryRegularizationLoading) return;
          setEntryRegularizationOpen(false);
        }}
        title="Solicitar regularización de entrada"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
            <p className="text-sm text-amber-900">
              {entryRegularizationCause === "error"
                ? "El sistema no pudo registrar tu marca. Talento Humano recibirá tu solicitud con la hora de tu intento y regularizará la entrada de hoy."
                : "El plazo para marcar entrada (09:20) ya pasó. Talento Humano recibirá tu solicitud y regularizará la entrada de hoy en el sistema."}
            </p>
          </div>
          <div>
            <label htmlFor="entry-regularization-arrival" className="mb-2 block text-sm font-semibold text-slate-800">
              Hora en que llegaste
            </label>
            <input
              id="entry-regularization-arrival"
              type="time"
              className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100"
              value={entryRegularizationArrival}
              onChange={(e) => setEntryRegularizationArrival(e.target.value)}
            />
            <p className="mt-1 text-xs text-slate-600">Talento Humano registrará tu entrada con esta hora.</p>
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">
              Motivo de la solicitud
            </label>
            <textarea
              className={CONTROL_TEXTAREA_CLASS}
              rows="3"
              placeholder="Describe por que no pudiste marcar la entrada antes de las 09:20..."
              value={entryRegularizationReason}
              onChange={(e) => setEntryRegularizationReason(e.target.value)}
              aria-label="Motivo de solicitud de regularizacion de entrada"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={() => setEntryRegularizationOpen(false)}
              className={ACTION_BTN_MODAL_SECONDARY_CLASS}
              disabled={entryRegularizationLoading}
            >
              Cerrar
            </button>
            <Button
              variant="primary"
              onClick={handleEntryRegularization}
              disabled={entryRegularizationLoading || entryRegularizationReason.trim().length < 8}
              className={ACTION_BTN_MODAL_PRIMARY_CLASS}
            >
              {entryRegularizationLoading ? "Enviando..." : "Enviar a Talento Humano"}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        isOpen={Boolean(exitRegularization)}
        onClose={() => {
          if (exitRegularizationLoading) return;
          setExitRegularization(null);
        }}
        title="Solicitar regularización de salida"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3">
            <p className="text-sm text-amber-900">
              Salida del {exitRegularization?.date?.split("-").reverse().join("/")}. Talento Humano
              revisara tu solicitud y, al aprobarla, quedara registrada la hora que indiques.
            </p>
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Hora de salida</label>
            <input
              type="time"
              className="h-11 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
              value={exitRegularization?.exitTime || ""}
              onChange={(e) => setExitRegularization((prev) => ({ ...prev, exitTime: e.target.value }))}
              aria-label="Hora de salida a regularizar"
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-800">Observaciones</label>
            <textarea
              className={CONTROL_TEXTAREA_CLASS}
              rows="3"
              placeholder="Describe por que no marcaste la salida..."
              value={exitRegularization?.reason || ""}
              onChange={(e) => setExitRegularization((prev) => ({ ...prev, reason: e.target.value }))}
              aria-label="Observaciones de la regularizacion de salida"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={() => setExitRegularization(null)}
              className={ACTION_BTN_MODAL_SECONDARY_CLASS}
              disabled={exitRegularizationLoading}
            >
              Cerrar
            </button>
            <Button
              variant="primary"
              onClick={handleExitRegularization}
              disabled={
                exitRegularizationLoading ||
                !exitRegularization?.exitTime ||
                String(exitRegularization?.reason || "").trim().length < 8
              }
              className={ACTION_BTN_MODAL_PRIMARY_CLASS}
            >
              {exitRegularizationLoading ? "Enviando..." : "Enviar a Talento Humano"}
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        isOpen={exitConfirmOpen}
        onClose={() => setExitConfirmOpen(false)}
        title="Confirmar salida"
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-300">
            ¿Confirmas que deseas registrar tu <strong>salida final</strong> de hoy? Esta acción cerrará tu jornada.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={() => setExitConfirmOpen(false)}
              className={ACTION_BTN_MODAL_SECONDARY_CLASS}
              disabled={loading}
            >
              Cancelar
            </button>
            <Button
              variant="primary"
              onClick={() => { setExitConfirmOpen(false); doClockOutRef.current?.(); }}
              disabled={loading}
              className={ACTION_BTN_MODAL_PRIMARY_CLASS}
            >
              {loading ? "Registrando..." : "Sí, registrar salida"}
            </Button>
          </div>
        </div>
      </Modal>
      {/* Al final: misma capa que el modal del reloj, debe quedar encima. */}
      {confirmDialog}
    </>
  );
};

export default AttendanceWidget;
