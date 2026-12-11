// Pedidos de Talento Humano sobre los documentos de un colaborador:
//  - "Pedir actualización": el colaborador ve la alarma en Mi perfil y al entrar a SPI hasta subirlo.
//  - "Enviar a firmar": TH sube el PDF (aviso de entrada, contrato, confidencialidad…), lo firma el
//    colaborador por FamSign (y TH si se marca) y el PDF sellado entra solo a su expediente.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiEdit3, FiRefreshCw, FiSend, FiX } from "react-icons/fi";
import Modal from "../../../../core/ui/components/Modal";
import { EmptyIllustrated, SectionCard } from "../../../../core/ui/components/PageKit";
import { useConfirmDialog } from "../../../../core/ui/components/ReasonModal";
import { cancelDocumentRequest, listDocumentRequests, requestDocumentUpdate, sendDocumentForSignature } from "../../../../core/api/collaboratorsApi";
import { documentTypes } from "../collaboratorProfileDefinitions";

const UPDATABLE = documentTypes.filter((d) => d.ownerArea !== "automatico");
const SIGNABLE = documentTypes.filter((d) => ["talento_humano", "financiero"].includes(d.ownerArea));
const STATUS = {
  open: { label: "Abierto", cls: "bg-amber-50 text-amber-700" },
  resolved: { label: "Resuelto", cls: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Anulado", cls: "bg-slate-100 text-slate-600" },
  rejected: { label: "Firma rechazada", cls: "bg-rose-50 text-rose-700" },
};
const fieldCls = "min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const errMsg = (err, fallback) => err?.response?.data?.message || fallback;

function RequestModal({ mode, collaboratorId, onClose, onDone }) {
  const isSign = mode === "sign";
  const options = isSign ? SIGNABLE : UPDATABLE;
  const [docType, setDocType] = useState(isSign ? "IESS_ENTRY_NOTICE" : "");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState(null);
  const [thSigns, setThSigns] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!docType) return setError("Elige el documento.");
    if (!isSign && reason.trim().length < 5) return setError("Escribe el motivo (mínimo 5 caracteres).");
    if (isSign && !file) return setError("Adjunta el PDF a firmar.");
    try {
      setBusy(true);
      setError("");
      if (isSign) await sendDocumentForSignature(collaboratorId, docType, file, thSigns);
      else await requestDocumentUpdate(collaboratorId, docType, reason.trim());
      onDone(isSign ? "Documento enviado a firmar por FamSign" : "Pedido de actualización enviado");
    } catch (err) {
      setError(errMsg(err, "No se pudo completar. Intenta de nuevo."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={busy ? undefined : onClose} title={isSign ? "Enviar documento a firmar" : "Pedir actualización de documento"} maxWidth="max-w-lg">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
          Documento
          <select value={docType} onChange={(e) => setDocType(e.target.value)} className={fieldCls}>
            {!isSign && <option value="">Elige un documento…</option>}
            {options.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
        </label>
        {isSign ? (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
              PDF a firmar
              <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} className="text-sm text-slate-700 file:mr-3 file:min-h-[40px] file:rounded-xl file:border-0 file:bg-blue-50 file:px-4 file:text-sm file:font-semibold file:text-blue-700" />
            </label>
            <label className="flex min-h-[40px] items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={thSigns} onChange={(e) => setThSigns(e.target.checked)} className="h-4 w-4" />
              Yo también firmo como Talento Humano
            </label>
            <p className="mb-0 rounded-2xl border border-sky-100 bg-sky-50 px-4 py-3 text-xs text-slate-700">
              Se firma con FamSign: firma electrónica con sello, código QR de verificación y registro de auditoría. Al completarse, el PDF firmado se guarda en el expediente del colaborador.
            </p>
          </>
        ) : (
          <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">
            Motivo (lo verá el colaborador)
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={`${fieldCls} py-2`} placeholder="Ej.: la planilla debe ser de los últimos 3 meses" />
          </label>
        )}
        {error && <p className="mb-0 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button type="submit" disabled={busy} className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
            {busy ? "Enviando…" : isSign ? "Enviar a firmar" : "Pedir actualización"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function DocumentRequestsPanel({ collaboratorId, readOnly = false }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(null);
  const [notice, setNotice] = useState("");
  const [confirm, confirmDialog] = useConfirmDialog();

  const load = useCallback(async () => {
    if (!collaboratorId) return;
    try {
      setLoading(true);
      setError("");
      setRows(await listDocumentRequests(collaboratorId));
    } catch (err) {
      setError("No se pudieron cargar los pedidos. Intenta con Actualizar.");
    } finally {
      setLoading(false);
    }
  }, [collaboratorId]);
  useEffect(() => { load(); }, [load]);

  const openCount = useMemo(() => rows.filter((r) => r.status === "open").length, [rows]);

  const cancel = async (r) => {
    if (!(await confirm({ title: "Anular pedido", description: r.kind === "sign" ? "Se anula también la firma en FamSign." : "El colaborador ya no verá este pendiente.", confirmLabel: "Anular", destructive: true }))) return;
    try {
      await cancelDocumentRequest(collaboratorId, r.id);
      setNotice("Pedido anulado");
      load();
    } catch (err) {
      setError(errMsg(err, "No se pudo anular el pedido."));
    }
  };

  if (!collaboratorId) return null;
  return (
    <SectionCard
      icon={FiRefreshCw}
      tone="bg-indigo-50 text-indigo-600"
      title="Pedidos de documentos y firmas"
      subtitle={openCount ? `${openCount} abierto${openCount === 1 ? "" : "s"}: el colaborador los ve como alarma en su perfil.` : "Pide actualizar un documento o envía uno a firmar."}
      actions={readOnly ? null : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setMode("update")} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 active:scale-[0.97]"><FiRefreshCw size={15} /> Pedir actualización</button>
          <button type="button" onClick={() => setMode("sign")} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97]"><FiSend size={15} /> Enviar a firmar</button>
        </div>
      )}
    >
      <div className="p-4 sm:p-5">
        {notice && <p className="mb-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
        {error && <p className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        {loading && !rows.length ? (
          <div className="flex flex-col gap-2" role="status" aria-label="Cargando">{[0, 1].map((k) => <div key={k} className="h-16 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyIllustrated icon={FiEdit3} tone="sky" title="Sin pedidos todavía" description="Usa «Pedir actualización» o «Enviar a firmar» para que el colaborador lo vea en su perfil." />
        ) : (
          <ul className="mb-0 flex flex-col gap-2 pl-0">
            {rows.map((r) => {
              const st = STATUS[r.status] || STATUS.open;
              return (
                <li key={r.id} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{r.label}</span>
                      <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-700">{r.kind === "sign" ? "Firma" : "Actualizar"}</span>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}</span>
                    </span>
                    <span className="block text-xs text-slate-600">
                      {new Date(r.created_at).toLocaleDateString("es-EC", { day: "numeric", month: "short", year: "numeric" })}
                      {r.requested_by_name ? ` · ${r.requested_by_name}` : ""}
                      {r.kind === "update" && r.reason ? ` · ${r.reason}` : ""}
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-2">
                    {r.signature_workflow_id ? (
                      <Link to={`/dashboard/signatures/workflows/${r.signature_workflow_id}`} className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 no-underline hover:bg-slate-50">Ver firma</Link>
                    ) : null}
                    {r.status === "open" && !readOnly ? (
                      <button type="button" onClick={() => cancel(r)} aria-label={`Anular pedido ${r.label}`} className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50"><FiX size={15} /> Anular</button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {mode && (
        <RequestModal
          mode={mode}
          collaboratorId={collaboratorId}
          onClose={() => setMode(null)}
          onDone={(msg) => { setMode(null); setNotice(msg); load(); }}
        />
      )}
      {confirmDialog}
    </SectionCard>
  );
}
