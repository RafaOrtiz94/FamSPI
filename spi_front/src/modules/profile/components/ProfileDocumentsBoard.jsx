// Documentos de Mi perfil: arriba lo que te toca (falta, venció, TH pidió actualizar o está por
// firmar) y abajo cada documento con su estado. Alimentan el expediente central de Talento Humano.
import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "framer-motion";
import { FiAlertTriangle, FiCheckCircle, FiEdit3, FiEye, FiFileText, FiRefreshCw, FiUploadCloud, FiZap } from "react-icons/fi";
import { useUI } from "../../../core/ui/UIContext";
import { EmptyIllustrated, SectionCard, fadeUp } from "../../../core/ui/components/PageKit";
import {
  listMyProfileDocuments,
  PROFILE_DOCUMENTS_CHANGED,
  uploadMyProfileDocument,
} from "../../../core/api/userProfileApi";
import { documentTypes } from "../../talento/components/collaboratorProfileDefinitions";

const ACCEPTED_MIME_TYPES = ".pdf,.jpg,.jpeg,.png,.webp";
const OPTIONAL_PROFILE_DOCUMENTS = new Set(["PASSPORT", "MARRIAGE_CERTIFICATE", "CHILD_BIRTH_CERTIFICATE"]);

const PROFILE_DOCUMENT_DEFINITIONS = documentTypes
  .filter((d) => String(d?.ownerArea || "").trim().toLowerCase() === "profile" && String(d?.key || "").trim().toUpperCase() !== "SENESCYT_RECORD")
  .map((d) => ({ key: d.key, label: d.label, required: !OPTIONAL_PROFILE_DOCUMENTS.has(String(d.key || "").trim().toUpperCase()) }));

const resolveDocumentUrl = (d) => d?.drive_url || d?.file_url || d?.url || "";
const resolveDocumentType = (d) => String(d?.canonical_doc_type || d?.doc_type || "").trim().toUpperCase();
const shortDate = (v) => (v ? new Date(v).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" }) : "");

// Estado legible de cada pendiente (status del backend → texto + tono).
const PENDING_STATUS = {
  missing: { label: "Falta cargarlo", tone: "bg-amber-50 text-amber-700 border-amber-200", icon: FiUploadCloud },
  expired: { label: "Venció, sube uno reciente", tone: "bg-rose-50 text-rose-700 border-rose-200", icon: FiRefreshCw },
  requested: { label: "Talento Humano pide actualizarlo", tone: "bg-amber-50 text-amber-700 border-amber-200", icon: FiRefreshCw },
  to_sign: { label: "Por firmar", tone: "bg-blue-50 text-blue-700 border-blue-200", icon: FiEdit3 },
};

const UploadButton = ({ docKey, label, busy, primary = true, onUpload }) => (
  <label className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.97] ${primary ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"} ${busy ? "pointer-events-none opacity-60" : ""}`}>
    <FiUploadCloud size={15} aria-hidden="true" />
    {busy ? "Subiendo…" : label}
    <input
      type="file"
      accept={ACCEPTED_MIME_TYPES}
      className="hidden"
      disabled={busy}
      onChange={(event) => {
        const next = event.target.files?.[0];
        if (next) onUpload(docKey, next);
        event.target.value = "";
      }}
    />
  </label>
);

const ProfileDocumentsBoard = ({ pending = null }) => {
  const reduce = useReducedMotion();
  const { showToast } = useUI();
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [uploadingKey, setUploadingKey] = useState("");

  const documentsByType = useMemo(() => documents.reduce((acc, d) => {
    const key = resolveDocumentType(d);
    if (key && !acc[key]) acc[key] = d;
    return acc;
  }, {}), [documents]);

  const pendingItems = useMemo(() => pending?.items || [], [pending]);
  const pendingByType = useMemo(() => Object.fromEntries(pendingItems.filter((i) => i.status !== "to_sign").map((i) => [i.doc_type, i])), [pendingItems]);
  const done = PROFILE_DOCUMENT_DEFINITIONS.filter((d) => documentsByType[d.key] && !pendingByType[d.key]).length;
  const total = PROFILE_DOCUMENT_DEFINITIONS.length;

  const loadDocuments = async () => {
    try {
      setLoading(true);
      setError("");
      setDocuments(await listMyProfileDocuments());
    } catch (err) {
      setError("No se pudieron cargar tus documentos. Intenta de nuevo en unos minutos.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadDocuments(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUpload = async (docType, file) => {
    try {
      setUploadingKey(docType);
      const response = await uploadMyProfileDocument(docType, file);
      setDocuments(Array.isArray(response?.documents) ? response.documents : []);
      window.dispatchEvent(new Event(PROFILE_DOCUMENTS_CHANGED));
      showToast("Documento cargado", "success");
    } catch (err) {
      showToast(err?.message || "No se pudo subir el documento", "error");
    } finally {
      setUploadingKey("");
    }
  };

  return (
    <div id="profile-documents" className="flex scroll-mt-4 flex-col gap-4">
      <SectionCard
        icon={FiZap}
        tone={pendingItems.length ? "bg-blue-50 text-blue-600" : "bg-emerald-50 text-emerald-600"}
        title="Te toca"
        subtitle={pending?.error ? "No se pudo revisar tus documentos." : pendingItems.length ? "Documentos que faltan, vencieron, pidió Talento Humano o debes firmar." : "Tus documentos están al día."}
        index={0}
      >
        <div className="p-4 sm:p-5">
        {pending?.error ? (
          <EmptyIllustrated icon={FiZap} tone="amber" title="No pudimos revisar tus documentos" description="Intenta de nuevo en unos minutos. Si sigue igual, avisa a Talento Humano o a TI." />
        ) : pendingItems.length === 0 ? (
          <EmptyIllustrated icon={FiCheckCircle} tone="emerald" title="No tienes documentos pendientes" description="Si Talento Humano te pide algo nuevo, aparecerá aquí y al entrar a SPI." />
        ) : (
          <ul className="mb-0 flex flex-col gap-3 pl-0">
            {pendingItems.map((item, i) => {
              const st = PENDING_STATUS[item.status] || PENDING_STATUS.missing;
              const Icon = st.icon;
              const canUploadHere = item.status !== "to_sign" && (item.status !== "requested" || item.profile_upload);
              return (
                <motion.li key={item.request_id ? `r${item.request_id}` : item.doc_type} {...fadeUp(reduce, i)} className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${st.tone}`}><Icon size={18} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1 basis-[12rem]">
                    <span className="block text-sm font-semibold text-slate-900">{item.label}</span>
                    <span className="block text-xs text-slate-600">
                      {st.label}
                      {item.status === "expired" && item.uploaded_at ? ` · el actual es del ${shortDate(item.uploaded_at)} (vale ${item.validity_months} meses)` : ""}
                      {item.requested_by_name ? ` · ${item.requested_by_name}` : ""}
                    </span>
                    {item.status === "requested" && item.reason ? <span className="mt-1 block break-words text-xs text-slate-700">Motivo: {item.reason}</span> : null}
                    {item.status === "requested" && !item.profile_upload ? <span className="mt-1 block text-xs text-slate-600">Entrégalo a Talento Humano; ellos lo cargan en tu expediente.</span> : null}
                  </span>
                  {item.status === "to_sign" && item.signature_workflow_id ? (
                    <Link to={`/dashboard/signatures/workflows/${item.signature_workflow_id}`} className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white no-underline transition hover:bg-blue-700 active:scale-[0.97] sm:w-auto">
                      <FiEdit3 size={15} aria-hidden="true" /> Firmar
                    </Link>
                  ) : null}
                  {canUploadHere ? <span className="w-full sm:w-auto [&>label]:w-full"><UploadButton docKey={item.doc_type} label="Subir" busy={uploadingKey === item.doc_type} onUpload={handleUpload} /></span> : null}
                </motion.li>
              );
            })}
          </ul>
        )}
        </div>
      </SectionCard>

      <SectionCard
        icon={FiFileText}
        tone="bg-sky-50 text-sky-600"
        title="Documentos del perfil"
        subtitle="Alimentan directamente tu expediente en Talento Humano."
        actions={<span className="rounded-full border border-sky-100 bg-white px-3 py-1 text-xs font-semibold text-slate-700">{done}/{total} al día</span>}
        index={1}
      >
        <div className="p-4 sm:p-5">
        <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
          <div className="h-full rounded-full bg-blue-600 transition-all duration-200" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
        </div>
        {error ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
            <button type="button" onClick={loadDocuments} className="min-h-[40px] rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50">Reintentar</button>
          </div>
        ) : loading ? (
          <div className="grid gap-3 md:grid-cols-2" role="status" aria-label="Cargando">
            {[0, 1, 2, 3].map((k) => <div key={k} className="h-28 animate-pulse rounded-2xl bg-slate-100" />)}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {PROFILE_DOCUMENT_DEFINITIONS.map((definition) => {
              const current = documentsByType[definition.key];
              const issue = pendingByType[definition.key];
              const url = resolveDocumentUrl(current);
              const badge = issue
                ? { text: issue.status === "expired" ? "Vencido" : issue.status === "requested" ? "Actualizar" : "Falta", cls: issue.status === "expired" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-700" }
                : current
                  ? { text: "Al día", cls: "bg-emerald-50 text-emerald-700" }
                  : { text: definition.required ? "Falta" : "Opcional", cls: definition.required ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600" };
              return (
                <div key={definition.key} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start gap-3">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600"><FiFileText size={18} aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{definition.label}</span>
                      <span className="block truncate text-xs text-slate-600">
                        {current ? `${current.file_name || "Archivo cargado"}${current.created_at ? ` · ${shortDate(current.created_at)}` : ""}` : definition.required ? "Obligatorio" : "Opcional"}
                      </span>
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${badge.cls}`}>{badge.text}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <UploadButton docKey={definition.key} label={current ? "Reemplazar" : "Subir"} primary={!current || Boolean(issue)} busy={uploadingKey === definition.key} onUpload={handleUpload} />
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 no-underline transition hover:bg-slate-50 active:scale-[0.97]">
                        <FiEye size={15} aria-hidden="true" /> Ver
                      </a>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </SectionCard>
      {pendingItems.some((i) => i.status === "expired") ? (
        <p className="mb-0 flex items-start gap-2 text-xs text-slate-600"><FiAlertTriangle className="mt-0.5 shrink-0" aria-hidden="true" /> Algunos documentos tienen vigencia (por ejemplo, la planilla de servicio básico vale 3 meses).</p>
      ) : null}
    </div>
  );
};

export default ProfileDocumentsBoard;
