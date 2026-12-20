// Mi perfil: identidad, lo que te toca (documentos y revisión anual), tus datos y tus credenciales.
// Se abre como modal desde cualquier pantalla (AppRoutes → /dashboard/mi-perfil).
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertCircle,
  FiAward,
  FiBriefcase,
  FiCalendar,
  FiCamera,
  FiCheckCircle,
  FiClock,
  FiEdit3,
  FiFileText,
  FiHeart,
  FiHome,
  FiPhone,
  FiRefreshCw,
  FiUser,
} from "react-icons/fi";
import { getAttendancePunctualitySummary } from "../../core/api/attendanceApi";
import { fetchMyPendingDocuments, fetchMyProfile, PROFILE_DOCUMENTS_CHANGED, upsertMyProfile } from "../../core/api/userProfileApi";
import { AnimatedTabs, HeroButton, SectionCard, StatTile, fadeUp } from "../../core/ui/components/PageKit";
import { useConfirmDialog } from "../../core/ui/components/ReasonModal";
import { isTransientApiError } from "../../core/api/index";
import { useAuth } from "../../core/auth/AuthContext";
import { readCachedResource, writeCachedResource } from "../../core/pwa/localCache";
import { usePwaStatus } from "../../core/pwa/PwaStatusContext";
import Modal from "../../core/ui/components/Modal";
import PunctualityWinnerBadge from "../../core/ui/components/PunctualityWinnerBadge";
import { useUI } from "../../core/ui/UIContext";
import { WORKSPACE_PAGE_CLASS } from "../../core/ui/workspaceLayout";
import CertificationsBoard from "./components/CertificationsBoard";
import ProfileDocumentsBoard from "./components/ProfileDocumentsBoard";
import PersonnelProfile from "../talento/components/workspace/PersonnelProfile";
import {
  defaultProfile as talentProfileDefaults,
  profileSections as talentProfileSections,
  MARITAL_STATUS_OPTIONS,
} from "../talento/components/collaboratorProfileDefinitions";

const ROLE_NAMES = { jefe_ti: "Jefe de TI", ti: "TI", comercial: "Asesor comercial", jefe_comercial: "Jefe comercial", acp_comercial: "ACP comercial",
  backoffice_comercial: "Backoffice comercial", jefe_operaciones: "Jefe de operaciones", jefe_logistica: "Jefe de logística", jefe_calidad: "Jefe de calidad",
  jefe_financiero: "Jefe financiero", talento_humano: "Talento Humano", jefe_talento_humano: "Jefe de Talento Humano", gerencia_general: "Gerencia General" };
const roleName = (r) => ROLE_NAMES[String(r || "").toLowerCase()] || String(r || "Sin rol").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const emptyMetadata = {
  phone: "",
  personal: { ...talentProfileDefaults.personal },
  laboral: { ...talentProfileDefaults.laboral },
  domicilio: { ...talentProfileDefaults.domicilio },
  emergencia: { ...talentProfileDefaults.emergencia },
  estudios: { ...talentProfileDefaults.estudios },
};
const emptyPreferences = { theme: "light" };

const PHONE_REGEX = /^[0-9+()\-\s]{7,20}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Campos que se confirman en la revisión anual.
const reviewSections = [
  {
    key: "personal",
    title: "Contacto personal",
    fields: [
      { key: "telefono_personal", label: "Teléfono personal", required: true },
      { key: "email_personal", label: "Correo personal", required: true },
      { key: "estado_civil", label: "Estado civil", type: "select", options: MARITAL_STATUS_OPTIONS, placeholder: "Selecciona tu estado civil" },
    ],
  },
  {
    key: "domicilio",
    title: "Domicilio",
    fields: [
      { key: "ciudad_domicilio", label: "Ciudad", required: true },
      {
        key: "movilizacion",
        label: "Movilización",
        type: "select",
        options: talentProfileSections.find((s) => s.key === "domicilio")?.fields?.find((f) => f.key === "movilizacion")?.options || [],
        placeholder: "Selecciona cómo te movilizas",
      },
      { key: "direccion_domicilio", label: "Dirección", required: true },
      { key: "telefono_fijo", label: "Teléfono fijo" },
    ],
  },
  {
    key: "emergencia",
    title: "Contacto de emergencia",
    fields: [
      { key: "persona_contacto", label: "Persona de contacto", required: true },
      { key: "parentesco_contacto", label: "Parentesco", required: true },
      { key: "telefono_contacto", label: "Teléfono de contacto", required: true },
    ],
  },
];

// Campos que el colaborador mantiene desde Mi perfil (el resto lo gestiona Talento Humano).
const MY_PROFILE_SYNC_FIELD_MAP = {
  personal: new Set(["genero", "tipo_sangre", "lugar_nacimiento", "fecha_nacimiento", "estado_civil", "telefono_personal", "email_personal"]),
  domicilio: new Set(["ciudad_domicilio", "movilizacion", "direccion_domicilio", "telefono_fijo"]),
  emergencia: new Set(["persona_contacto", "parentesco_contacto", "telefono_contacto"]),
  estudios: new Set(["nivel_instruccion"]),
};

const MY_PROFILE_UPDATE_SECTIONS = talentProfileSections
  .filter((section) => MY_PROFILE_SYNC_FIELD_MAP[section.key])
  .map((section) => ({
    ...section,
    fields: (section.fields || []).filter((field) => MY_PROFILE_SYNC_FIELD_MAP[section.key].has(field.key)),
  }))
  .filter((section) => section.fields.length > 0);

// Vista "Mis datos": etiquetas en español natural, agrupadas como las piensa el colaborador.
const DATA_CARDS = [
  {
    key: "personal",
    title: "Datos personales",
    icon: FiUser,
    tone: "bg-sky-50 text-sky-600",
    fields: [
      ["personal", "fecha_nacimiento", "Fecha de nacimiento", "date"],
      ["personal", "lugar_nacimiento", "Lugar de nacimiento"],
      ["personal", "genero", "Género"],
      ["personal", "estado_civil", "Estado civil"],
      ["personal", "tipo_sangre", "Tipo de sangre"],
      ["estudios", "nivel_instruccion", "Nivel de instrucción"],
    ],
  },
  {
    key: "contacto",
    title: "Contacto",
    icon: FiPhone,
    tone: "bg-blue-50 text-blue-600",
    fields: [
      ["personal", "telefono_personal", "Teléfono personal", null, true],
      ["personal", "email_personal", "Correo personal", null, true],
      ["domicilio", "telefono_fijo", "Teléfono fijo"],
    ],
  },
  {
    key: "domicilio",
    title: "Domicilio",
    icon: FiHome,
    tone: "bg-indigo-50 text-indigo-600",
    fields: [
      ["domicilio", "ciudad_domicilio", "Ciudad", null, true],
      ["domicilio", "direccion_domicilio", "Dirección", null, true],
      ["domicilio", "movilizacion", "Movilización"],
    ],
  },
  {
    key: "emergencia",
    title: "Contacto de emergencia",
    icon: FiHeart,
    tone: "bg-rose-50 text-rose-600",
    fields: [
      ["emergencia", "persona_contacto", "Persona de contacto", null, true],
      ["emergencia", "parentesco_contacto", "Parentesco", null, true],
      ["emergencia", "telefono_contacto", "Teléfono", null, true],
    ],
  },
];

const tabOptions = [
  { id: "documents", label: "Documentos", icon: FiFileText },
  { id: "data", label: "Mis datos", icon: FiUser },
  { id: "credentials", label: "Títulos y certificaciones", icon: FiAward },
];
const MY_PROFILE_CACHE_KEY = "my_profile_snapshot";

const mergeMetadata = (raw = {}) => ({
  ...emptyMetadata,
  ...raw,
  personal: { ...emptyMetadata.personal, ...(raw.personal || {}) },
  domicilio: { ...emptyMetadata.domicilio, ...(raw.domicilio || {}) },
  emergencia: { ...emptyMetadata.emergencia, ...(raw.emergencia || {}) },
  laboral: { ...emptyMetadata.laboral, ...(raw.laboral || {}) },
  estudios: { ...emptyMetadata.estudios, ...(raw.estudios || {}) },
});

const buildReviewData = (source = {}) =>
  Object.fromEntries(reviewSections.map((s) => [s.key, { ...(source?.[s.key] || {}) }]));

const sanitizeText = (value, maxLength = 160) =>
  Array.from(String(value || ""))
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 || char === "\n" || char === "\r" || char === "\t";
    })
    .join("")
    .replace(/\s{2,}/g, " ")
    .slice(0, maxLength);
const sanitizePhone = (value) => String(value || "").replace(/[^\d+()\-\s]/g, "").slice(0, 20);
const sanitizeEmail = (value) => String(value || "").replace(/\s+/g, "").toLowerCase().slice(0, 120);

const getReviewFieldType = (sectionKey, fieldKey) => {
  if (fieldKey.includes("telefono")) return "phone";
  if (fieldKey.includes("email")) return "email";
  if (sectionKey === "domicilio" && fieldKey === "direccion_domicilio") return "address";
  if (fieldKey.includes("ciudad")) return "city";
  if (fieldKey.includes("persona_contacto")) return "name";
  return "text";
};

const sanitizeReviewValue = (sectionKey, fieldKey, value) => {
  const type = getReviewFieldType(sectionKey, fieldKey);
  if (type === "phone") return sanitizePhone(value);
  if (type === "email") return sanitizeEmail(value);
  if (type === "address") return sanitizeText(value, 180);
  if (type === "city") return sanitizeText(value, 80);
  return sanitizeText(value, 120);
};

const getErrorMessage = (error, fallback) => error?.response?.data?.message || error?.message || fallback;

const getMissingReviewFields = (source = {}) =>
  reviewSections.flatMap((section) =>
    section.fields
      .filter((field) => field.required && !String(source?.[section.key]?.[field.key] || "").trim())
      .map((field) => ({ section: section.key, field: field.key, label: field.label })),
  );

// Errores de formato por campo (clave "seccion.campo").
const validateReviewProfile = (source = {}) => {
  const errors = {};
  const check = (section, key, ok, message) => {
    const value = String(source?.[section]?.[key] || "").trim();
    if (value && !ok(value)) errors[`${section}.${key}`] = message;
  };
  check("personal", "email_personal", (v) => EMAIL_REGEX.test(v), "Escribe un correo válido, por ejemplo nombre@gmail.com.");
  check("personal", "telefono_personal", (v) => PHONE_REGEX.test(v), "Usa entre 7 y 20 dígitos.");
  check("domicilio", "telefono_fijo", (v) => PHONE_REGEX.test(v), "Usa entre 7 y 20 dígitos.");
  check("emergencia", "telefono_contacto", (v) => PHONE_REGEX.test(v), "Usa entre 7 y 20 dígitos.");
  return errors;
};

const fmtDate = (v) => {
  if (!v) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T00:00:00`) : new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("es-EC", { day: "numeric", month: "long", year: "numeric" });
};

const btnPrimary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]";
const btnSecondary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]";

// Esqueleto con la forma de la pantalla mientras carga.
const ProfileSkeleton = () => (
  <div className="flex flex-col gap-4" role="status" aria-label="Cargando tu perfil">
    <div className="h-44 animate-pulse rounded-3xl bg-slate-100" />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map((k) => <div key={k} className="h-24 animate-pulse rounded-2xl bg-slate-100" />)}
    </div>
    <div className="h-10 w-72 max-w-full animate-pulse rounded-2xl bg-slate-100" />
    <div className="h-64 animate-pulse rounded-3xl bg-slate-100" />
  </div>
);

const MyDataPanel = ({ metadata, onEdit, readOnly }) => {
  const laboral = metadata?.laboral || {};
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {DATA_CARDS.map((card, i) => (
        <SectionCard
          key={card.key}
          icon={card.icon}
          tone={card.tone}
          title={card.title}
          index={i}
          actions={
            <button type="button" className={btnSecondary} onClick={onEdit} disabled={readOnly} title={readOnly ? "Sin conexión con el servidor: solo consulta" : undefined}>
              <FiEdit3 size={14} aria-hidden="true" /> Editar
            </button>
          }
        >
          <dl className="mb-0 divide-y divide-slate-100 px-4 py-2 sm:px-5">
            {card.fields.map(([section, key, label, kind, required]) => {
              const raw = String(metadata?.[section]?.[key] || "").trim();
              const value = kind === "date" ? fmtDate(raw) : raw;
              return (
                <div key={key} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                  <dt className="text-xs font-semibold text-slate-600">{label}</dt>
                  <dd className={`mb-0 break-words text-sm sm:text-right ${value ? "text-slate-900" : required ? "font-medium text-amber-700" : "text-slate-500"}`}>
                    {value || (required ? "Falta registrarlo" : "Sin registrar")}
                  </dd>
                </div>
              );
            })}
          </dl>
          {card.key === "personal" ? (
            <p className="mb-0 border-t border-slate-100 px-4 py-3 text-xs text-slate-600 sm:px-5">Tu fecha de nacimiento habilita el día libre por cumpleaños en Permisos.</p>
          ) : null}
        </SectionCard>
      ))}
      <SectionCard
        icon={FiBriefcase}
        tone="bg-amber-50 text-amber-600"
        title="Datos laborales"
        subtitle="Los mantiene Talento Humano y TI. Si algo no es correcto, avísales."
        index={DATA_CARDS.length}
        className="lg:col-span-2"
      >
        <dl className="mb-0 grid gap-x-6 px-4 py-2 sm:grid-cols-2 sm:px-5">
          {[
            ["Cargo", laboral.cargo],
            ["Celular de la empresa", laboral.telefono_celular_famproject || metadata?.phone],
          ].map(([label, value]) => (
            <div key={label} className="flex flex-col gap-0.5 py-2.5">
              <dt className="text-xs font-semibold text-slate-600">{label}</dt>
              <dd className={`mb-0 text-sm ${value ? "text-slate-900" : "text-slate-500"}`}>{value || "Sin registrar"}</dd>
            </div>
          ))}
        </dl>
      </SectionCard>
    </div>
  );
};

const MyProfilePage = ({ embedded = false }) => {
  const reduce = useReducedMotion();
  const { showToast, theme, setTheme } = useUI();
  const { user, reloadProfile } = useAuth();
  const { isOnline } = usePwaStatus();
  const [confirm, confirmDialog] = useConfirmDialog();

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [metadata, setMetadata] = useState(emptyMetadata);
  const [preferences, setPreferences] = useState(emptyPreferences);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const [isPunctualityLeader, setIsPunctualityLeader] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [showExpedienteModal, setShowExpedienteModal] = useState(false);
  const [reviewData, setReviewData] = useState({});
  const [reviewErrors, setReviewErrors] = useState({});
  const [reviewTried, setReviewTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [usingCachedProfile, setUsingCachedProfile] = useState(false);
  const [activeTab, setActiveTab] = useState("documents");
  const [baseline, setBaseline] = useState({ metadata: emptyMetadata, preferences: emptyPreferences });
  const [lastSavedAt, setLastSavedAt] = useState(null);

  // Alarmas de documentos (faltan, vencidos, pedidos de TH, por firmar).
  const [pendingDocs, setPendingDocs] = useState(null);
  useEffect(() => {
    // Un error NO es "al día": se marca para decir que no se pudo revisar.
    const load = () => fetchMyPendingDocuments().then(setPendingDocs).catch(() => setPendingDocs({ error: true, count: 0, items: [] }));
    load();
    window.addEventListener(PROFILE_DOCUMENTS_CHANGED, load);
    return () => window.removeEventListener(PROFILE_DOCUMENTS_CHANGED, load);
  }, []);
  const pendingCount = pendingDocs?.count || 0;

  const identity = useMemo(() => profile?.identity || user, [profile, user]);

  useEffect(() => {
    if (!identity?.id) return undefined;
    let cancelled = false;
    getAttendancePunctualitySummary()
      .then((r) => !cancelled && setIsPunctualityLeader(Boolean(r?.data?.currentUser?.isWinner)))
      .catch(() => !cancelled && setIsPunctualityLeader(false));
    return () => { cancelled = true; };
  }, [identity?.id]);

  const reviewMissingFields = useMemo(() => getMissingReviewFields(metadata), [metadata]);
  const hasCompleteReviewData = reviewMissingFields.length === 0;

  // Estado de la revisión anual (se confirma una vez al año).
  const review = useMemo(() => {
    if (!hasCompleteReviewData) return { due: true, short: "Pendiente", hint: `Faltan ${reviewMissingFields.length} dato(s) clave`, tone: "bg-amber-50 text-amber-600" };
    const last = new Date(metadata?.profile_last_reviewed_at || "");
    if (Number.isNaN(last.getTime())) return { due: true, short: "Pendiente", hint: "Aún no la confirmas", tone: "bg-amber-50 text-amber-600" };
    const days = (Date.now() - last.getTime()) / 86400000;
    if (days >= 365) return { due: true, short: "Vencida", hint: `Última: ${last.toLocaleDateString("es-EC")}`, tone: "bg-rose-50 text-rose-600" };
    return { due: false, short: "Vigente", hint: `Próxima en ${Math.max(0, 365 - Math.floor(days))} días`, tone: "bg-emerald-50 text-emerald-600" };
  }, [hasCompleteReviewData, metadata?.profile_last_reviewed_at, reviewMissingFields.length]);

  // PersonnelProfile escribe solo dos datos derivados al abrirse (etapa y edad): no cuentan como cambios del usuario.
  const isDirty = useMemo(() => {
    const strip = (m) => ({
      ...m,
      onboarding: { ...(m?.onboarding || {}), workflow_stage: undefined },
      personal: { ...(m?.personal || {}), edad: undefined },
    });
    return JSON.stringify(strip(metadata)) !== JSON.stringify(strip(baseline.metadata)) || JSON.stringify(preferences) !== JSON.stringify(baseline.preferences);
  }, [metadata, preferences, baseline]);

  const applyProfile = useCallback((data, { cachedAt = null } = {}) => {
    const md = mergeMetadata(data?.profile?.metadata || {});
    const prefs = { ...emptyPreferences, ...(data?.profile?.preferences || {}) };
    setProfile(data);
    setMetadata(md);
    setPreferences(prefs);
    setBaseline({ metadata: md, preferences: prefs });
    setLastSavedAt(data?.profile?.updated_at || data?.profile?.created_at || cachedAt || null);
    if (data?.profile?.avatar_url) setAvatarPreview(data.profile.avatar_url);
    return prefs;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    setUsingCachedProfile(false);
    try {
      const data = await fetchMyProfile();
      const prefs = applyProfile(data);
      writeCachedResource(MY_PROFILE_CACHE_KEY, data);
      if (prefs.theme && prefs.theme !== theme) setTheme(prefs.theme);
    } catch (err) {
      const cached = readCachedResource(MY_PROFILE_CACHE_KEY, { maxAgeMs: 1000 * 60 * 60 * 24 * 7 });
      if (cached?.data && isTransientApiError(err)) {
        applyProfile(cached.data, { cachedAt: cached.cachedAt });
        setUsingCachedProfile(true);
      } else {
        setLoadFailed(true);
      }
    } finally {
      setLoading(false);
    }
  }, [applyProfile, theme, setTheme]);

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Guarda en el servidor y deja ese estado como base.
  const persist = async ({ nextMetadata = metadata, avatarFile = null }) => {
    const data = await upsertMyProfile({ metadata: nextMetadata, preferences, avatarFile });
    const md = mergeMetadata(data?.metadata || nextMetadata);
    const prefs = { ...emptyPreferences, ...(data?.preferences || preferences) };
    setProfile((prev) => ({ ...prev, profile: data }));
    setMetadata(md);
    setPreferences(prefs);
    setBaseline({ metadata: md, preferences: prefs });
    setLastSavedAt(new Date().toISOString());
    if (data?.avatar_url) setAvatarPreview(data.avatar_url);
    writeCachedResource(MY_PROFILE_CACHE_KEY, { ...(profile || {}), profile: data });
    setUsingCachedProfile(false);
    await reloadProfile?.();
  };

  // La foto se guarda al elegirla (no hace falta otro botón).
  const handleAvatarChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setActionError("");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) return setActionError("La foto debe ser PNG, JPG o WEBP.");
    if (file.size > 2 * 1024 * 1024) return setActionError("La foto debe pesar máximo 2 MB.");
    const previous = avatarPreview;
    setAvatarPreview(URL.createObjectURL(file));
    setAvatarSaving(true);
    try {
      await persist({ nextMetadata: baseline.metadata, avatarFile: file });
      showToast("Foto actualizada.", "success");
    } catch (err) {
      setAvatarPreview(previous);
      setActionError(getErrorMessage(err, "No se pudo guardar la foto. Intenta de nuevo."));
    } finally {
      setAvatarSaving(false);
    }
  };

  const saveExpediente = async () => {
    setSaving(true);
    setActionError("");
    try {
      await persist({});
      setShowExpedienteModal(false);
      showToast("Tus datos quedaron guardados.", "success");
    } catch (err) {
      setActionError(getErrorMessage(err, "No se pudieron guardar tus datos. Intenta de nuevo."));
    } finally {
      setSaving(false);
    }
  };

  const closeExpediente = async () => {
    if (isDirty) {
      const ok = await confirm({
        title: "Descartar cambios",
        description: "Tienes cambios sin guardar en tus datos. Si cierras, se pierden.",
        confirmLabel: "Descartar",
        destructive: true,
      });
      if (!ok) return;
      setMetadata(baseline.metadata);
    }
    setActionError("");
    setShowExpedienteModal(false);
  };

  const openReviewModal = () => {
    setReviewData(buildReviewData(metadata));
    setReviewErrors({});
    setReviewTried(false);
    setActionError("");
    setShowReviewModal(true);
  };

  const updateReviewField = (section, key, value) => {
    setReviewData((prev) => ({ ...prev, [section]: { ...(prev?.[section] || {}), [key]: value } }));
    setReviewErrors((prev) => ({ ...prev, [`${section}.${key}`]: undefined }));
  };

  const handleSaveAnnualReview = async () => {
    setReviewTried(true);
    const errors = validateReviewProfile(reviewData);
    setReviewErrors(errors);
    if (getMissingReviewFields(reviewData).length || Object.values(errors).some(Boolean)) return;
    setSaving(true);
    setActionError("");
    try {
      await persist({ nextMetadata: { ...metadata, ...reviewData, profile_last_reviewed_at: new Date().toISOString() } });
      setShowReviewModal(false);
      showToast("Revisión anual confirmada. ¡Gracias!", "success");
    } catch (err) {
      setActionError(getErrorMessage(err, "No se pudo guardar la revisión. Intenta de nuevo."));
    } finally {
      setSaving(false);
    }
  };

  const goToTab = (tab) => {
    setActiveTab(tab);
    setTimeout(() => document.getElementById("profile-tabs")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }), 50);
  };

  const rootClass = embedded ? "flex min-w-0 flex-col gap-4" : `${WORKSPACE_PAGE_CLASS} gap-4`;
  if (loading && !profile) return <div className={rootClass}><ProfileSkeleton /></div>;

  const readOnly = loadFailed || (usingCachedProfile && !isOnline);
  const initial = (identity?.fullname || identity?.email || "?").charAt(0).toUpperCase();
  const reviewMissingDraft = reviewTried ? getMissingReviewFields(reviewData) : [];

  return (
    <>
      <div className={rootClass}>
        {/* Cabecera: identidad + acciones */}
        <motion.header {...fadeUp(reduce, 0)} className="relative overflow-hidden rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-50 via-white to-indigo-50 p-4 sm:p-6">
          <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-sky-200/50 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-indigo-100/60 blur-3xl" />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <div className="relative shrink-0">
                <div className={`flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-white bg-sky-100 text-2xl font-semibold text-sky-700 shadow-sm sm:h-24 sm:w-24 ${avatarSaving ? "opacity-60" : ""}`}>
                  {avatarPreview ? <img src={avatarPreview} alt="Tu foto de perfil" className="h-full w-full object-cover" /> : initial}
                </div>
                <PunctualityWinnerBadge visible={isPunctualityLeader} size="lg" />
                <label
                  title={readOnly ? "Sin conexión con el servidor" : "Cambiar foto"}
                  className={`absolute -bottom-1 -right-1 flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.97] ${readOnly || avatarSaving ? "pointer-events-none opacity-60" : "cursor-pointer"}`}
                >
                  {avatarSaving ? <FiRefreshCw size={16} className={reduce ? "" : "animate-spin"} aria-hidden="true" /> : <FiCamera size={16} aria-hidden="true" />}
                  <span className="sr-only">Cambiar foto</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={readOnly || avatarSaving} onChange={handleAvatarChange} />
                </label>
              </div>
              <div className="min-w-0">
                <p className="mb-0 text-xs font-semibold uppercase tracking-[0.14em] text-sky-700">Mi perfil</p>
                <h1 className="mb-0 mt-1 break-words text-xl font-semibold text-slate-900 sm:text-2xl">{identity?.fullname || "Nombre no disponible"}</h1>
                <p className="mb-0 mt-1 break-all text-sm text-slate-600">{identity?.email}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-100 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 sm:px-3">
                    <FiBriefcase size={12} aria-hidden="true" /> {metadata?.laboral?.cargo || roleName(identity?.role)}
                  </span>
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:px-3 ${review.due ? "border-amber-200 bg-amber-50 text-amber-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                    {review.due ? <FiClock size={12} aria-hidden="true" /> : <FiCheckCircle size={12} aria-hidden="true" />}
                    {review.due ? "Revisión anual pendiente" : "Datos confirmados"}
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:flex-col lg:items-stretch">
              <HeroButton icon={review.due ? FiCheckCircle : FiEdit3} primary onClick={review.due ? openReviewModal : () => setShowExpedienteModal(true)} disabled={readOnly}>
                {review.due ? "Confirmar mis datos" : "Editar mis datos"}
              </HeroButton>
              <HeroButton icon={review.due ? FiEdit3 : FiCheckCircle} onClick={review.due ? () => setShowExpedienteModal(true) : openReviewModal} disabled={readOnly}>
                {review.due ? "Editar mis datos" : "Revisión anual"}
              </HeroButton>
            </div>
          </div>
        </motion.header>

        {actionError && !showExpedienteModal && !showReviewModal ? (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div>
        ) : null}

        {loadFailed ? (
          <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 sm:flex-row sm:items-center sm:justify-between">
            <span>No pudimos cargar tu perfil. Mientras tanto no se puede editar.</span>
            <button type="button" onClick={load} className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50">
              <FiRefreshCw size={14} aria-hidden="true" /> Reintentar
            </button>
          </div>
        ) : null}

        {usingCachedProfile ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
            Estás viendo la última copia guardada en este equipo. {isOnline ? "Usa Reintentar cuando el servidor responda." : "Sin conexión, solo puedes consultarla."}
            {isOnline ? <button type="button" onClick={load} className="ml-2 font-semibold underline">Reintentar</button> : null}
          </div>
        ) : null}

        {review.due && !readOnly ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <FiAlertCircle className="mt-0.5 shrink-0 text-amber-700" size={18} aria-hidden="true" />
              <div className="min-w-0 text-sm text-amber-800">
                <p className="mb-0 font-semibold">Confirma tus datos personales: toma un minuto y se hace una vez al año.</p>
                {!hasCompleteReviewData ? <p className="mb-0 mt-1 text-xs">Faltan: {reviewMissingFields.map((f) => f.label).join(", ")}.</p> : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Números: cada uno lleva a donde se resuelve */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile index={0} icon={FiFileText} tone={pendingDocs?.error ? "bg-slate-50 text-slate-500" : pendingCount ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"} label="Documentos" value={pendingDocs?.error ? "Sin verificar" : !pendingDocs ? "…" : pendingCount ? `${pendingCount} por resolver` : "Al día"} hint={pendingDocs?.error ? "No se pudo revisar" : pendingCount ? "Te toca" : "Nada pendiente"} onClick={() => goToTab("documents")} />
          <StatTile index={1} icon={FiCalendar} tone={review.tone} label="Revisión anual" value={review.short} hint={review.hint} onClick={readOnly ? undefined : openReviewModal} />
          <StatTile index={2} icon={FiUser} tone={hasCompleteReviewData ? "bg-sky-50 text-sky-600" : "bg-amber-50 text-amber-600"} label="Datos clave" value={hasCompleteReviewData ? "Completos" : `Faltan ${reviewMissingFields.length}`} hint="Contacto, domicilio y emergencia" onClick={() => goToTab("data")} />
          <StatTile index={3} icon={FiClock} tone="bg-indigo-50 text-indigo-600" label="Último guardado" value={lastSavedAt ? new Date(lastSavedAt).toLocaleDateString("es-EC", { day: "numeric", month: "short" }) : "Sin cambios"} hint={lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit" }) : "Aún no guardas cambios"} />
        </div>

        <div id="profile-tabs" className="scroll-mt-4">
          <AnimatedTabs
            layoutId="profile-tabs"
            active={activeTab}
            onChange={setActiveTab}
            tabs={tabOptions.map((tab) => ({
              key: tab.id,
              label: tab.label,
              icon: tab.icon,
              count: tab.id === "documents" ? pendingCount : tab.id === "data" ? reviewMissingFields.length : undefined,
            }))}
          />
        </div>

        {activeTab === "documents" ? <ProfileDocumentsBoard pending={pendingDocs} /> : null}
        {activeTab === "data" ? <MyDataPanel metadata={metadata} readOnly={readOnly} onEdit={() => setShowExpedienteModal(true)} /> : null}
        {activeTab === "credentials" ? <CertificationsBoard /> : null}
      </div>

      {/* Editar mis datos (formulario compartido con el expediente de Talento Humano) */}
      <Modal isOpen={showExpedienteModal} onClose={closeExpediente} title="Editar mis datos" maxWidth="max-w-6xl">
        <div className="space-y-4">
          <PersonnelProfile
            profileData={metadata}
            onProfileFieldChange={(section, key, value) => setMetadata((prev) => ({ ...prev, [section]: { ...(prev?.[section] || {}), [key]: value } }))}
            loading={saving}
            saving={saving}
            readOnly={readOnly}
            sections={MY_PROFILE_UPDATE_SECTIONS}
            draftKey={`my-profile:${identity?.id || user?.id || "me"}`}
            workflowStage="mi_perfil"
            showDraftTools={false}
            showSaveBar={false}
            extendedSectionPanels={false}
            panelTitle="Datos que mantienes tú"
            panelDescription="Se sincronizan con tu expediente en Talento Humano. Los datos laborales los mantiene Talento Humano."
          />
          {actionError ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div> : null}
          <div className="sticky bottom-0 z-10 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:flex-row sm:items-center sm:justify-between sm:px-4">
            <p className="mb-0 text-xs text-slate-600 sm:text-sm">{isDirty ? "Tienes cambios sin guardar." : "Sin cambios por guardar."}</p>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <button type="button" onClick={closeExpediente} className={btnSecondary}>Cancelar</button>
              <button type="button" onClick={saveExpediente} disabled={saving || !isDirty || readOnly} className={btnPrimary}>
                {saving ? "Guardando…" : "Guardar mis datos"}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Revisión anual: confirmar los datos clave */}
      <Modal isOpen={showReviewModal} onClose={() => !saving && setShowReviewModal(false)} title="Confirmar mis datos" maxWidth="max-w-3xl">
        <div className="space-y-4">
          <p className="mb-0 text-sm text-slate-600">Revisa que todo siga vigente y corrige lo que haya cambiado. Los campos con * son obligatorios.</p>
          {reviewMissingDraft.length ? (
            <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              Completa: {reviewMissingDraft.map((f) => f.label).join(", ")}.
            </div>
          ) : null}
          {reviewSections.map((section) => (
            <fieldset key={section.key} className="rounded-2xl border border-slate-200 bg-white p-4">
              <legend className="float-none mb-3 w-auto px-0 text-sm font-semibold text-slate-900">{section.title}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {section.fields.map((field) => {
                  const id = `review-${section.key}-${field.key}`;
                  const value = reviewData?.[section.key]?.[field.key] || "";
                  const missing = reviewTried && field.required && !String(value).trim();
                  const formatError = reviewErrors[`${section.key}.${field.key}`];
                  const type = getReviewFieldType(section.key, field.key);
                  const cls = `mt-1 min-h-[40px] w-full rounded-xl border bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${missing || formatError ? "border-rose-300" : "border-slate-200"}`;
                  return (
                    <div key={field.key}>
                      <label htmlFor={id} className="text-xs font-semibold text-slate-600">{field.label}{field.required ? " *" : ""}</label>
                      {field.type === "select" ? (
                        <select id={id} value={value} onChange={(e) => updateReviewField(section.key, field.key, e.target.value)} className={cls}>
                          <option value="">{field.placeholder || "Selecciona una opción"}</option>
                          {(field.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (
                        <input
                          id={id}
                          type={type === "email" ? "email" : type === "phone" ? "tel" : "text"}
                          value={value}
                          onChange={(e) => updateReviewField(section.key, field.key, sanitizeReviewValue(section.key, field.key, e.target.value))}
                          className={cls}
                          aria-invalid={Boolean(missing || formatError)}
                        />
                      )}
                      {formatError ? <p className="mb-0 mt-1 text-xs text-rose-700">{formatError}</p> : missing ? <p className="mb-0 mt-1 text-xs text-rose-700">Este dato es obligatorio.</p> : null}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {actionError ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{actionError}</div> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setShowReviewModal(false)} disabled={saving} className={btnSecondary}>Cancelar</button>
            <button type="button" onClick={handleSaveAnnualReview} disabled={saving} className={btnPrimary}>
              {saving ? "Guardando…" : "Confirmar mis datos"}
            </button>
          </div>
        </div>
      </Modal>
      {confirmDialog}
    </>
  );
};

export default MyProfilePage;
