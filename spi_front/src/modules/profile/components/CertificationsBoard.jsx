import React, { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  FiAlertTriangle,
  FiAward,
  FiBookOpen,
  FiClock,
  FiDownload,
  FiEye,
  FiFileText,
  FiPlus,
  FiRefreshCw,
  FiShield,
  FiTrash2,
  FiUploadCloud,
} from "react-icons/fi";
import {
  createMyCertification,
  deleteMyCertification,
  downloadUserCertificationsPdf,
  listMyCertifications,
} from "../../../core/api/userCertificationsApi";
import {
  listMyProfileDocuments,
  uploadMyProfileDocument,
} from "../../../core/api/userProfileApi";
import { useAuth } from "../../../core/auth/AuthContext";
import Modal from "../../../core/ui/components/Modal";
import { EmptyIllustrated, KpiTile, SectionCard, fadeUp } from "../../../core/ui/components/PageKit";
import { useConfirmDialog } from "../../../core/ui/components/ReasonModal";
import { useUI } from "../../../core/ui/UIContext";
import { formatDateSafe, toDate } from "../../../shared/utils/dateUtils";

const SENESCYT_ACCEPTED_MIME_TYPES = ".pdf,.jpg,.jpeg,.png,.webp";
const resolveSenescytDocumentUrl = (document) =>
  document?.drive_url || document?.file_url || document?.url || "";

const QUALIFICATION_TYPE_OPTIONS = [
  {
    value: "third_level_title",
    label: "Título de 3er nivel",
    shortLabel: "3er nivel",
    icon: FiAward,
    accent: "blue",
    helper:
      "Carreras universitarias de tercer nivel (licenciaturas, ingenierías).",
  },
  {
    value: "fourth_level_title",
    label: "Título de 4to nivel",
    shortLabel: "4to nivel",
    icon: FiShield,
    accent: "indigo",
    helper:
      "Maestrías, especialidades u otros estudios de cuarto nivel.",
  },
  {
    value: "certification",
    label: "Certificación",
    shortLabel: "Certificación",
    icon: FiBookOpen,
    accent: "amber",
    helper:
      "Cursos, diplomados, capacitaciones externas y certificaciones profesionales.",
  },
];

const ACCENT_STYLES = {
  amber: {
    soft: "bg-amber-50 text-amber-700",
    border: "border-amber-200",
    icon: "bg-amber-100 text-amber-700",
  },
  blue: {
    soft: "bg-blue-50 text-blue-700",
    border: "border-blue-200",
    icon: "bg-blue-100 text-blue-700",
  },
  indigo: {
    soft: "bg-indigo-50 text-indigo-700",
    border: "border-indigo-200",
    icon: "bg-indigo-100 text-indigo-700",
  },
  slate: {
    soft: "bg-slate-100 text-slate-700",
    border: "border-slate-200",
    icon: "bg-slate-100 text-slate-700",
  },
};

const INPUT_CLASS =
  "min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-all duration-150 ease-out focus:border-blue-600 focus:ring-2 focus:ring-sky-500/20";

const EMPTY_FORM = {
  qualificationType: "certification",
  title: "",
  institution: "",
  issuer: "",
  registrationNumber: "",
  issueDate: "",
  expiryDate: "",
  description: "",
};

const resolveQualificationType = (certification = {}) => {
  const metadataType = String(
    certification?.metadata?.qualification_type || "",
  )
    .trim()
    .toLowerCase();
  if (metadataType === "senescyt_record") {
    return null;
  }
  if (
    ["third_level_title", "fourth_level_title", "certification"].includes(
      metadataType,
    )
  ) {
    return metadataType;
  }

  const legacyType = String(certification?.credential_type || "")
    .trim()
    .toLowerCase();
  const level = String(
    certification?.metadata?.nivel_titulo ||
      certification?.metadata?.education_level ||
      certification?.metadata?.degree_level ||
      "",
  )
    .trim()
    .toLowerCase();

  if (legacyType === "title") {
    if (level.includes("cuarto") || level.includes("4")) {
      return "fourth_level_title";
    }
    return "third_level_title";
  }

  return "certification";
};

const getQualificationConfig = (qualificationType) =>
  QUALIFICATION_TYPE_OPTIONS.find((option) => option.value === qualificationType) ||
  {
    value: "certification",
    label: "Certificación",
    shortLabel: "Certificación",
    icon: FiFileText,
    accent: "slate",
    helper: "",
  };

const isCredentialVisibleInBoard = (certification) =>
  Boolean(resolveQualificationType(certification));

const STATUS_BADGE = {
  red: "border-rose-200 bg-rose-50 text-rose-700",
  amber: "border-amber-200 bg-amber-50 text-amber-700",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  blue: "border-sky-200 bg-sky-50 text-sky-700",
};

const getCertificationStatus = (certification) => {
  if (certification?.status && certification?.status_label) {
    return { status: certification.status, label: certification.status_label, cls: STATUS_BADGE[certification.status_color] || STATUS_BADGE.blue };
  }
  const expiry = toDate(certification?.expiry_date);
  if (!expiry || !certification?.expiry_date) return { status: "permanent", label: "Sin caducidad", cls: STATUS_BADGE.blue };
  const days = Math.ceil((expiry.getTime() - Date.now()) / 86400000);
  if (days < 0) return { status: "expired", label: "Expirada", cls: STATUS_BADGE.red };
  if (days <= 30) return { status: "expiring_soon", label: days === 1 ? "Expira mañana" : `Expira en ${days} días`, cls: STATUS_BADGE.amber };
  return { status: "active", label: "Vigente", cls: STATUS_BADGE.emerald };
};

const resolveCertificationDocumentUrl = (certification = {}) =>
  certification?.drive_url || certification?.file_url || "";

const buildCertificationPayload = (formData) => {
  const qualificationType = formData.qualificationType;
  const isTitle = qualificationType === "third_level_title" || qualificationType === "fourth_level_title";

  return {
    title: formData.title.trim(),
    issuer: (formData.issuer || formData.institution || "").trim(),
    issue_date: formData.issueDate || "",
    expiry_date: formData.expiryDate || "",
    credential_type: isTitle ? "title" : "certification",
    description: formData.description.trim(),
    metadata: {
      qualification_type: qualificationType,
      institution: formData.institution.trim() || null,
      registration_number: formData.registrationNumber.trim() || null,
      degree_level: isTitle
        ? qualificationType === "third_level_title"
          ? "tercer nivel"
          : "cuarto nivel"
        : null,
      description: formData.description.trim() || null,
    },
  };
};

const btnPrimary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white no-underline transition hover:bg-blue-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]";
const btnSecondary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 no-underline transition hover:bg-slate-50 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[36px]";
const btnDanger = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 transition hover:bg-rose-50 active:scale-[0.97] disabled:opacity-50 sm:min-h-[36px]";
const LABEL_CLASS = "mb-1 block text-xs font-semibold text-slate-600";

// Filtros de la lista (los KPI son clicables).
const FILTERS = {
  all: { label: "Todas", icon: FiAward, tone: "bg-sky-50 text-sky-600", match: () => true },
  third_level_title: { label: "3er nivel", icon: FiAward, tone: "bg-blue-50 text-blue-600", match: (c) => resolveQualificationType(c) === "third_level_title" },
  fourth_level_title: { label: "4to nivel", icon: FiShield, tone: "bg-indigo-50 text-indigo-600", match: (c) => resolveQualificationType(c) === "fourth_level_title" },
  certification: { label: "Certificaciones", icon: FiBookOpen, tone: "bg-amber-50 text-amber-600", match: (c) => resolveQualificationType(c) === "certification" },
  expiring_soon: { label: "Por vencer", icon: FiClock, tone: "bg-amber-50 text-amber-600", match: (c) => getCertificationStatus(c).status === "expiring_soon" },
  expired: { label: "Expiradas", icon: FiAlertTriangle, tone: "bg-rose-50 text-rose-600", match: (c) => getCertificationStatus(c).status === "expired" },
};

const CreateCertificationModal = ({ onClose, onSuccess }) => {
  const { showToast } = useUI();
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [titleMissing, setTitleMissing] = useState(false);

  const activeTypeConfig = getQualificationConfig(formData.qualificationType);
  const updateField = (key, value) => setFormData((current) => ({ ...current, [key]: value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!formData.title.trim()) {
      setTitleMissing(true);
      return;
    }
    if (formData.issueDate && formData.expiryDate && formData.expiryDate < formData.issueDate) {
      setError("La fecha de expiración no puede ser anterior a la de emisión.");
      return;
    }
    try {
      setSaving(true);
      setError("");
      await createMyCertification(buildCertificationPayload(formData), file || undefined);
      showToast("Credencial agregada a tu expediente.", "success");
      onSuccess();
      onClose();
    } catch (err) {
      setError(err?.message || "No se pudo guardar la credencial. Intenta de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={() => !saving && onClose()} title="Agregar título o certificación" maxWidth="max-w-2xl">
      <form id="cert-form" onSubmit={handleSubmit} className="space-y-5">
        <fieldset>
          <legend className="float-none mb-2 w-auto px-0 text-xs font-semibold text-slate-600">¿Qué vas a registrar?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {QUALIFICATION_TYPE_OPTIONS.map((option) => {
              const Icon = option.icon;
              const isActive = formData.qualificationType === option.value;
              const accent = ACCENT_STYLES[option.accent];
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => updateField("qualificationType", option.value)}
                  className={`flex min-h-[48px] items-center gap-3 rounded-2xl border p-3 text-left transition active:scale-[0.97] ${isActive ? `${accent.border} ${accent.soft}` : "border-slate-200 bg-white hover:bg-slate-50"}`}
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${accent.icon}`}><Icon size={16} aria-hidden="true" /></span>
                  <span className="text-sm font-semibold text-slate-900">{option.label}</span>
                </button>
              );
            })}
          </div>
          {activeTypeConfig.helper ? <p className="mb-0 mt-2 text-xs text-slate-600">{activeTypeConfig.helper}</p> : null}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="cert-title" className={LABEL_CLASS}>Nombre del título o certificación *</label>
            <input
              id="cert-title"
              type="text"
              value={formData.title}
              onChange={(e) => { updateField("title", e.target.value); setTitleMissing(false); }}
              className={`${INPUT_CLASS} ${titleMissing ? "border-rose-300" : ""}`}
              aria-invalid={titleMissing}
              placeholder={formData.qualificationType === "certification" ? "Ej. Scrum Master, Curso de Power BI" : "Ej. Ingeniería Comercial, Maestría en Seguridad y Salud"}
            />
            {titleMissing ? <p className="mb-0 mt-1 text-xs text-rose-700">Escribe el nombre para poder guardarlo.</p> : null}
          </div>
          <div>
            <label htmlFor="cert-inst" className={LABEL_CLASS}>Institución</label>
            <input id="cert-inst" type="text" value={formData.institution} onChange={(e) => updateField("institution", e.target.value)} className={INPUT_CLASS} placeholder="Universidad, instituto o entidad" />
          </div>
          <div>
            <label htmlFor="cert-issuer" className={LABEL_CLASS}>Emisor (si es otro)</label>
            <input id="cert-issuer" type="text" value={formData.issuer} onChange={(e) => updateField("issuer", e.target.value)} className={INPUT_CLASS} placeholder="Opcional" />
          </div>
          <div>
            <label htmlFor="cert-issue" className={LABEL_CLASS}>Fecha de emisión</label>
            <input id="cert-issue" type="date" value={formData.issueDate} onChange={(e) => updateField("issueDate", e.target.value)} className={INPUT_CLASS} />
          </div>
          <div>
            <label htmlFor="cert-exp" className={LABEL_CLASS}>Fecha de expiración</label>
            <input id="cert-exp" type="date" value={formData.expiryDate} onChange={(e) => updateField("expiryDate", e.target.value)} className={INPUT_CLASS} />
            <p className="mb-0 mt-1 text-xs text-slate-600">Déjala vacía si no caduca.</p>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cert-reg" className={LABEL_CLASS}>Número de registro o folio</label>
            <input id="cert-reg" type="text" value={formData.registrationNumber} onChange={(e) => updateField("registrationNumber", e.target.value)} className={INPUT_CLASS} placeholder="Opcional" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cert-desc" className={LABEL_CLASS}>Observación</label>
            <textarea id="cert-desc" rows={3} value={formData.description} onChange={(e) => updateField("description", e.target.value)} className={`${INPUT_CLASS} resize-none`} placeholder="Algo que Talento Humano deba saber (opcional)" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="cert-file" className={LABEL_CLASS}>Archivo de respaldo</label>
            <input
              id="cert-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full text-sm text-slate-600 file:mr-3 file:min-h-[40px] file:rounded-xl file:border-0 file:bg-sky-50 file:px-4 file:text-sm file:font-semibold file:text-sky-700 hover:file:bg-sky-100"
            />
            <p className="mb-0 mt-1 text-xs text-slate-600">PDF, JPG, PNG o WEBP.</p>
          </div>
        </div>

        {error ? <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={saving} className={btnSecondary}>Cancelar</button>
          <button type="submit" disabled={saving} className={btnPrimary}>{saving ? "Guardando…" : "Guardar credencial"}</button>
        </div>
      </form>
    </Modal>
  );
};

const ViewCertificationModal = ({ certification, onClose, onDelete }) => {
  const config = getQualificationConfig(resolveQualificationType(certification));
  const Icon = config.icon;
  const accent = ACCENT_STYLES[config.accent] || ACCENT_STYLES.slate;
  const status = getCertificationStatus(certification);
  const metadata = certification?.metadata || {};
  const documentUrl = resolveCertificationDocumentUrl(certification);

  return (
    <Modal open onClose={onClose} title={certification?.title || "Credencial"} maxWidth="max-w-xl">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${accent.icon}`}><Icon size={16} aria-hidden="true" /></span>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${accent.soft}`}>{config.label}</span>
          <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${status.cls}`}>{status.label}</span>
        </div>
        <dl className="mb-0 grid gap-2 sm:grid-cols-2">
          {[
            ["Institución", metadata?.institution || certification?.issuer || "No registrada"],
            ["Registro o folio", metadata?.registration_number || "No registrado"],
            ["Emisión", formatDateSafe(certification?.issue_date) || "No registrada"],
            ["Expiración", formatDateSafe(certification?.expiry_date) || "Sin caducidad"],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <dt className="text-xs font-semibold text-slate-600">{label}</dt>
              <dd className="mb-0 mt-1 break-words text-sm text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
        {certification?.description ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <p className="mb-0 text-xs font-semibold text-slate-600">Observación</p>
            <p className="mb-0 mt-1 text-sm text-slate-900">{certification.description}</p>
          </div>
        ) : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <button type="button" onClick={() => onDelete(certification)} className={btnDanger}><FiTrash2 size={14} aria-hidden="true" /> Eliminar</button>
          {documentUrl ? (
            <a href={documentUrl} target="_blank" rel="noreferrer" className={btnPrimary}><FiEye size={14} aria-hidden="true" /> Ver respaldo</a>
          ) : null}
        </div>
      </div>
    </Modal>
  );
};

const CredentialCard = ({ certification, onOpen, onDelete, index }) => {
  const reduce = useReducedMotion();
  const config = getQualificationConfig(resolveQualificationType(certification));
  const Icon = config.icon;
  const accent = ACCENT_STYLES[config.accent] || ACCENT_STYLES.slate;
  const status = getCertificationStatus(certification);
  const documentUrl = resolveCertificationDocumentUrl(certification);
  const institution = certification?.metadata?.institution || certification?.issuer || "Institución no registrada";
  const issued = formatDateSafe(certification?.issue_date);

  return (
    <motion.div {...fadeUp(reduce, index)} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 transition hover:shadow-md hover:shadow-sky-100">
      <div className="flex items-start gap-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accent.icon}`}><Icon size={18} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="mb-0 break-words text-sm font-semibold text-slate-900">{certification?.title}</p>
          <p className="mb-0 text-xs text-slate-600">{institution}{issued ? ` · ${issued}` : ""}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${accent.soft}`}>{config.shortLabel}</span>
        <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${status.cls}`}>{status.label}</span>
        {!documentUrl ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600">Sin respaldo</span> : null}
      </div>
      <div className="mt-auto flex flex-wrap gap-2">
        <button type="button" onClick={() => onOpen(certification)} className={`${btnSecondary} flex-1`}><FiEye size={14} aria-hidden="true" /> Ver detalle</button>
        {documentUrl ? <a href={documentUrl} target="_blank" rel="noreferrer" className={`${btnSecondary} flex-1`}><FiFileText size={14} aria-hidden="true" /> Respaldo</a> : null}
        <button type="button" onClick={() => onDelete(certification)} className={btnDanger} aria-label={`Eliminar ${certification?.title || "credencial"}`}><FiTrash2 size={14} aria-hidden="true" /></button>
      </div>
    </motion.div>
  );
};

const SenescytRecordCard = () => {
  const { showToast } = useUI();
  const [senescytDoc, setSenescytDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const findSenescyt = (docs) =>
    (Array.isArray(docs) ? docs : []).find((doc) => String(doc?.canonical_doc_type || doc?.doc_type || "").trim().toUpperCase() === "SENESCYT_RECORD") || null;

  const loadDocument = async () => {
    try {
      setLoading(true);
      setError("");
      setSenescytDoc(findSenescyt(await listMyProfileDocuments()));
    } catch (err) {
      setError("No pudimos revisar tu registro SENESCYT.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadDocument(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUpload = async (file) => {
    if (!file) return;
    try {
      setUploading(true);
      setError("");
      const response = await uploadMyProfileDocument("SENESCYT_RECORD", file);
      setSenescytDoc(findSenescyt(response?.documents));
      showToast("Registro SENESCYT cargado.", "success");
    } catch (err) {
      setError(err?.message || "No se pudo subir el registro SENESCYT. Intenta de nuevo.");
    } finally {
      setUploading(false);
    }
  };

  const documentUrl = resolveSenescytDocumentUrl(senescytDoc);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><FiShield size={18} aria-hidden="true" /></span>
        <div className="min-w-0">
          <p className="mb-0 text-sm font-semibold text-slate-900">Registro SENESCYT <span className="font-normal text-slate-600">(opcional)</span></p>
          <p className="mb-0 truncate text-xs text-slate-600">
            {loading ? "Revisando…" : senescytDoc ? senescytDoc.file_name || "Cargado" : "Si tu título está registrado, sube el certificado."}
          </p>
          {error ? <p className="mb-0 mt-1 text-xs text-rose-700">{error}</p> : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!loading ? (
          <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${senescytDoc ? STATUS_BADGE.emerald : "border-slate-200 bg-slate-50 text-slate-600"}`}>
            {senescytDoc ? "Cargado" : "Sin cargar"}
          </span>
        ) : null}
        <label className={`${senescytDoc ? btnSecondary : btnPrimary} ${uploading || loading ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
          <FiUploadCloud size={14} aria-hidden="true" />
          {uploading ? "Subiendo…" : senescytDoc ? "Reemplazar" : "Subir"}
          <input
            type="file"
            accept={SENESCYT_ACCEPTED_MIME_TYPES}
            className="hidden"
            disabled={uploading || loading}
            onChange={(event) => {
              const nextFile = event.target.files?.[0];
              if (nextFile) handleUpload(nextFile);
              event.target.value = "";
            }}
          />
        </label>
        {documentUrl ? <a href={documentUrl} target="_blank" rel="noreferrer" className={btnSecondary}><FiEye size={14} aria-hidden="true" /> Ver</a> : null}
      </div>
    </div>
  );
};

const CertificationsBoard = () => {
  const { showToast } = useUI();
  const { user } = useAuth();
  const [confirm, confirmDialog] = useConfirmDialog();
  const [certifications, setCertifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [viewingCertification, setViewingCertification] = useState(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const counts = useMemo(
    () => Object.fromEntries(Object.entries(FILTERS).map(([k, f]) => [k, certifications.filter(f.match).length])),
    [certifications],
  );
  const visible = useMemo(() => certifications.filter(FILTERS[filter].match), [certifications, filter]);

  const loadCertifications = async () => {
    try {
      setLoading(true);
      setError("");
      const response = await listMyCertifications(false);
      setCertifications((Array.isArray(response?.data) ? response.data : []).filter(isCredentialVisibleInBoard));
    } catch (err) {
      setError("No pudimos cargar tus credenciales.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadCertifications(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDelete = async (certification) => {
    const ok = await confirm({
      title: "Eliminar credencial",
      description: `«${certification?.title || "Credencial"}» se quitará de tu expediente. No se puede deshacer.`,
      confirmLabel: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    try {
      setError("");
      await deleteMyCertification(certification.id);
      if (viewingCertification?.id === certification.id) setViewingCertification(null);
      showToast("Credencial eliminada.", "success");
      await loadCertifications();
    } catch (err) {
      setError(err?.message || "No se pudo eliminar la credencial. Intenta de nuevo.");
    }
  };

  const handleDownloadPdf = async () => {
    if (!user?.id || downloadingPdf) return;
    try {
      setDownloadingPdf(true);
      setError("");
      const pdfBlob = await downloadUserCertificationsPdf(user.id);
      const url = window.URL.createObjectURL(pdfBlob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `credenciales_${user.fullname || "usuario"}_${new Date().toISOString().split("T")[0]}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(err?.message || "No se pudo descargar el PDF. Intenta de nuevo.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <SectionCard
        icon={FiAward}
        tone="bg-amber-50 text-amber-600"
        title="Títulos y certificaciones"
        subtitle="Se reflejan en tu expediente de Talento Humano."
        index={0}
        actions={
          <div className="flex flex-wrap gap-2">
            {certifications.length > 0 ? (
              <button type="button" onClick={handleDownloadPdf} disabled={downloadingPdf} className={btnSecondary}>
                <FiDownload size={14} aria-hidden="true" /> {downloadingPdf ? "Descargando…" : "Descargar PDF"}
              </button>
            ) : null}
            <button type="button" onClick={() => setShowCreateModal(true)} className={btnPrimary}>
              <FiPlus size={14} aria-hidden="true" /> Agregar
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          {error ? (
            <div role="alert" className="flex flex-col gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 sm:flex-row sm:items-center sm:justify-between">
              <span>{error}</span>
              <button type="button" onClick={loadCertifications} className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50">
                <FiRefreshCw size={14} aria-hidden="true" /> Reintentar
              </button>
            </div>
          ) : null}

          {counts.expiring_soon > 0 || counts.expired > 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
              {counts.expiring_soon > 0 ? `${counts.expiring_soon} por vencer en los próximos 30 días. ` : ""}
              {counts.expired > 0 ? `${counts.expired} ya expiró: sube la versión renovada.` : ""}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {Object.entries(FILTERS).map(([key, f], i) => (
              <KpiTile key={key} index={i} icon={f.icon} tone={f.tone} label={f.label} value={loading ? "…" : counts[key]} active={filter === key} onClick={() => setFilter(key)} />
            ))}
          </div>

          <SenescytRecordCard />

          {loading ? (
            <div className="grid gap-3 md:grid-cols-2" role="status" aria-label="Cargando credenciales">
              {[0, 1].map((k) => <div key={k} className="h-36 animate-pulse rounded-2xl bg-slate-100" />)}
            </div>
          ) : visible.length === 0 ? (
            certifications.length === 0 ? (
              <EmptyIllustrated
                icon={FiAward}
                accents={[FiBookOpen, FiShield]}
                tone="amber"
                title="Aún no registras títulos ni certificaciones"
                description="Agrégalos para que Talento Humano los tenga en tu expediente."
                action={<button type="button" onClick={() => setShowCreateModal(true)} className={btnPrimary}><FiPlus size={14} aria-hidden="true" /> Agregar el primero</button>}
              />
            ) : (
              <EmptyIllustrated icon={FiAward} tone="sky" title="Nada en este grupo" description="Elige «Todas» u otro grupo en los indicadores de arriba." />
            )
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {visible.map((certification, i) => (
                <CredentialCard key={certification.id} index={i} certification={certification} onOpen={setViewingCertification} onDelete={handleDelete} />
              ))}
            </div>
          )}
        </div>
      </SectionCard>

      {showCreateModal ? <CreateCertificationModal onClose={() => setShowCreateModal(false)} onSuccess={loadCertifications} /> : null}
      {viewingCertification ? (
        <ViewCertificationModal certification={viewingCertification} onClose={() => setViewingCertification(null)} onDelete={handleDelete} />
      ) : null}
      {confirmDialog}
    </div>
  );
};

export default CertificationsBoard;
