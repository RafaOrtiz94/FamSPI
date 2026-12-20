import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { FiArchive, FiCalendar, FiCopy, FiEdit3, FiGlobe, FiLink, FiMessageCircle, FiPlus, FiUploadCloud, FiX } from "react-icons/fi";
import { SectionCard } from "../../core/ui/components/PageKit";
import Modal from "../../core/ui/components/Modal";
import ReasonModal from "../../core/ui/components/ReasonModal";
import SearchableSelect from "../../core/ui/components/SearchableSelect";
import {
  addSgdCopy, addSgdExternalEdition, addSgdLink, createSgdChangeRequest, getSgdMasterList, markSgdReviewed, rejectSgdChangeRequest,
  removeSgdLink, sgdErrorMessage, updateSgdRecordInfo, withdrawSgdCopy,
} from "../../core/api/sgdApi";
import { ARCHIVE_MODES, DOC_TYPES, REVIEW_CHIP, formatDate, reviewInfo, statusOf } from "./sgdKit";

const btnPrimary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60";
const btnSecondary = "inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";
const inputCls = "mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const labelCls = "block text-sm font-medium text-slate-700";
const typeLabel = (v) => DOC_TYPES.find((t) => t.value === v)?.label || v;

// Revisión periódica (POE CA-01-05: cada 3 años sin cambios).
export function ReviewCard({ doc, run, busy, index, hasOpenVersion }) {
  const [open, setOpen] = useState(false);
  if (!doc.current_version_id || !doc.review_due_at) return null;
  const info = reviewInfo(doc.review_due_at);
  return (
    <SectionCard index={index} icon={FiCalendar} tone="bg-amber-50 text-amber-600" title="Revisión periódica"
      subtitle="Todo documento se revisa al menos cada 3 años, aunque no cambie (POE CA-01-05).">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <span className={`inline-flex w-fit rounded-full border px-3 py-1 text-sm font-medium ${REVIEW_CHIP[info.tone]}`}>{info.label}</span>
        {hasOpenVersion && <p className="text-sm text-slate-600">La versión en curso cerrará la revisión cuando quede vigente.</p>}
        {doc.can_curate && doc.doc_type !== "externo" && !hasOpenVersion && (
          <button type="button" className={btnSecondary} disabled={busy} onClick={() => setOpen(true)}><FiCalendar size={15} aria-hidden="true" /> Revisado sin cambios</button>
        )}
      </div>
      <ReasonModal open={open} title="Registrar revisión sin cambios" confirmLabel="Registrar revisión" minLength={5} busy={busy}
        description="Queda en la trazabilidad del documento con tu nombre y la próxima revisión pasa a 3 años desde hoy. Si hace falta cambiar algo, crea una versión nueva."
        onCancel={() => setOpen(false)}
        onConfirm={(note) => { setOpen(false); run(() => markSgdReviewed(doc.id, { note }), "Revisión registrada. Próxima revisión en 3 años."); }} />
    </SectionCard>
  );
}

// Datos de la F.CA-07 (solo registros y formatos).
export function RecordInfoCard({ doc, run, busy, index }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  if (doc.doc_type !== "registro") return null;
  const start = () => {
    setForm({ archive_mode: doc.archive_mode || "", archive_location: doc.archive_location || "", retention_years: doc.retention_years ?? "", disposition: doc.disposition || "" });
    setEditing(true);
  };
  const mode = ARCHIVE_MODES.find((m) => m.value === doc.archive_mode)?.label;
  const rows = [
    ["Modo de archivo", mode], ["Lugar de archivo", doc.archive_location],
    ["Tiempo de retención", doc.retention_years != null ? `${doc.retention_years} años` : null], ["Disposición", doc.disposition],
  ];
  return (
    <SectionCard index={index} icon={FiArchive} tone="bg-indigo-50 text-indigo-600" title="Archivo y retención (F.CA-07)"
      subtitle="Cómo se guarda este registro, por cuánto tiempo y qué se hace al terminar."
      actions={doc.can_curate && !editing ? <button type="button" className={btnSecondary} onClick={start}><FiEdit3 size={15} aria-hidden="true" /> Editar</button> : null}>
      {!editing ? (
        <dl className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          {rows.map(([k, val]) => (
            <div key={k} className="flex flex-col">
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">{k}</dt>
              <dd className="text-sm text-slate-800">{val || "Sin definir"}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
          <label className={labelCls}>Modo de archivo
            <select className={inputCls} value={form.archive_mode} onChange={(e) => setForm((f) => ({ ...f, archive_mode: e.target.value }))}>
              <option value="">Sin definir</option>
              {ARCHIVE_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </label>
          <label className={labelCls}>Tiempo de retención (años)
            <input className={inputCls} type="number" min="0" max="100" value={form.retention_years} onChange={(e) => setForm((f) => ({ ...f, retention_years: e.target.value }))} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>Lugar de archivo
            <input className={inputCls} value={form.archive_location} maxLength={300} placeholder="Ej. Archivo de Calidad, carpeta 3 / Drive SGD" onChange={(e) => setForm((f) => ({ ...f, archive_location: e.target.value }))} />
          </label>
          <label className={`${labelCls} sm:col-span-2`}>Disposición al cumplir la retención
            <input className={inputCls} value={form.disposition} maxLength={500} placeholder="Ej. Destrucción tras 6 años (POE 7.4.4)" onChange={(e) => setForm((f) => ({ ...f, disposition: e.target.value }))} />
          </label>
          <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
            <button type="button" className={btnSecondary} onClick={() => setEditing(false)}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={busy}
              onClick={() => run(() => updateSgdRecordInfo(doc.id, form), "Datos de archivo guardados.").then((ok) => ok && setEditing(false))}>Guardar</button>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

// Documento externo: emisor, edición y nueva edición (sin flujo de firmas).
export function ExternalCard({ doc, run, busy, index }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({});
  const [error, setError] = useState("");
  if (doc.doc_type !== "externo") return null;
  const save = async () => {
    if (!form.external_edition?.trim()) { setError("Indica la edición o versión del emisor."); return; }
    if (!form.effective_at) { setError("Indica desde cuándo rige."); return; }
    if (!form.pdf) { setError("Adjunta el PDF de la nueva edición."); return; }
    const data = new FormData();
    ["external_edition", "effective_at", "change_summary"].forEach((k) => data.append(k, form[k] || ""));
    data.append("pdf", form.pdf);
    setError("");
    if (await run(() => addSgdExternalEdition(doc.id, data), "Nueva edición registrada; la anterior quedó obsoleta.")) setOpen(false);
  };
  return (
    <SectionCard index={index} icon={FiGlobe} tone="bg-sky-50 text-sky-600" title="Documento externo"
      subtitle="Norma, regulación o documento de un proveedor. Se controla su edición vigente; no pasa por firmas."
      actions={doc.is_quality ? <button type="button" className={btnPrimary} onClick={() => { setForm({}); setError(""); setOpen(true); }}><FiUploadCloud size={15} aria-hidden="true" /> Subir nueva edición</button> : null}>
      <dl className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">Emisor</dt><dd className="text-sm text-slate-800">{doc.external_issuer || "—"}</dd></div>
        <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-600">Edición vigente</dt><dd className="text-sm text-slate-800">{doc.external_edition || "—"}</dd></div>
      </dl>
      <Modal open={open} onClose={busy ? undefined : () => setOpen(false)} title={`Nueva edición de ${doc.code}`} maxWidth="max-w-lg">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelCls}>Edición del emisor
              <input className={inputCls} value={form.external_edition || ""} maxLength={100} placeholder="Ej. 2025 / Rev. 4" onChange={(e) => setForm((f) => ({ ...f, external_edition: e.target.value }))} />
            </label>
            <label className={labelCls}>Rige desde
              <input className={inputCls} type="date" max={new Date().toISOString().slice(0, 10)} value={form.effective_at || ""} onChange={(e) => setForm((f) => ({ ...f, effective_at: e.target.value }))} />
            </label>
          </div>
          <label className={labelCls}>Qué cambió (opcional)
            <input className={inputCls} value={form.change_summary || ""} maxLength={2000} onChange={(e) => setForm((f) => ({ ...f, change_summary: e.target.value }))} />
          </label>
          <label className={labelCls}>PDF de la nueva edición
            <input className="mt-1 block w-full text-sm text-slate-700" type="file" accept="application/pdf" onChange={(e) => setForm((f) => ({ ...f, pdf: e.target.files?.[0] || null }))} />
          </label>
          {error && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" className={btnSecondary} onClick={() => setOpen(false)} disabled={busy}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={save} disabled={busy}>{busy ? "Subiendo…" : "Registrar edición"}</button>
          </div>
        </div>
      </Modal>
    </SectionCard>
  );
}

// Documentos relacionados (procedimiento ↔ formatos, instructivos, externos).
export function LinksCard({ doc, run, busy, index }) {
  const [adding, setAdding] = useState(false);
  const [options, setOptions] = useState([]);
  const [selected, setSelected] = useState("");
  useEffect(() => {
    if (!adding || options.length) return;
    getSgdMasterList()
      .then((rows) => setOptions((Array.isArray(rows) ? rows : []).filter((r) => r.id !== doc.id && !doc.links.some((l) => l.id === r.id))
        .map((r) => ({ value: r.id, label: `${r.code} · ${r.title}`, description: typeLabel(r.doc_type) }))))
      .catch(() => setOptions([]));
  }, [adding, options.length, doc.id, doc.links]);
  if (!doc.links.length && !doc.can_manage) return null;
  return (
    <SectionCard index={index} icon={FiLink} tone="bg-indigo-50 text-indigo-600" title="Documentos relacionados"
      subtitle="Formatos, instructivos o documentos externos que van con este. Revísalos cuando hagas una versión nueva."
      actions={doc.can_manage && !adding ? <button type="button" className={btnSecondary} onClick={() => setAdding(true)}><FiPlus size={15} aria-hidden="true" /> Relacionar</button> : null}>
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        {adding && (
          <div className="flex flex-col gap-2 rounded-2xl border border-slate-200 p-3 sm:flex-row sm:items-end">
            <div className="flex-1"><SearchableSelect label="Documento vigente" options={options} value={selected} onChange={setSelected} placeholder="Buscar por código o título" /></div>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              <button type="button" className={btnSecondary} onClick={() => { setAdding(false); setSelected(""); }}>Cancelar</button>
              <button type="button" className={btnPrimary} disabled={!selected || busy}
                onClick={() => run(() => addSgdLink(doc.id, Number(selected)), "Documento relacionado.").then((ok) => { if (ok) { setAdding(false); setSelected(""); setOptions([]); } })}>Agregar</button>
            </div>
          </div>
        )}
        {!doc.links.length ? <p className="text-sm text-slate-600">Aún no hay documentos relacionados.</p> : (
          <ul className="flex flex-col gap-2">
            {doc.links.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 px-3 py-2">
                <Link to={`/dashboard/sgd/${l.id}`} className="min-w-0 text-sm hover:text-blue-700">
                  <span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-700">{l.code}</span>
                  <span className="ml-2 font-medium text-slate-900">{l.title}</span>
                  <span className="block text-xs text-slate-600">{typeLabel(l.doc_type)}{l.current_status ? ` · ${statusOf(l.current_status).label} V${l.version_number}` : " · sin versión vigente"}</span>
                </Link>
                {doc.can_manage && (
                  <button type="button" aria-label={`Quitar relación con ${l.code}`} disabled={busy} onClick={() => run(() => removeSgdLink(doc.id, l.id), "Relación quitada.")}
                    className="rounded-xl p-2.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"><FiX size={15} /></button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}

// Copias controladas (F.CA-08).
export function CopiesCard({ doc, run, busy, index }) {
  const [form, setForm] = useState(null);
  const copies = doc.controlled_copies || [];
  if (!doc.can_manage || (!copies.length && !doc.is_quality) || !doc.current_version_id) return null;
  const current = doc.versions.find((v) => v.id === doc.current_version_id);
  return (
    <SectionCard index={index} icon={FiCopy} tone="bg-sky-50 text-sky-600" title="Copias controladas (F.CA-08)"
      subtitle="Copias físicas entregadas. Cuando sale una versión nueva hay que retirar las anteriores."
      actions={doc.is_quality && !form ? <button type="button" className={btnSecondary} onClick={() => setForm({ recipient: "", reason: "" })}><FiPlus size={15} aria-hidden="true" /> Registrar copia</button> : null}>
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        {form && (
          <div className="grid gap-2 rounded-2xl border border-slate-200 p-3 sm:grid-cols-2">
            <label className={labelCls}>Entregada a
              <input className={inputCls} value={form.recipient} maxLength={200} placeholder="Persona, área o entidad" onChange={(e) => setForm((f) => ({ ...f, recipient: e.target.value }))} />
            </label>
            <label className={labelCls}>Motivo
              <input className={inputCls} value={form.reason} maxLength={500} placeholder="Ej. Consulta en bodega, auditoría ARCSA" onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
            </label>
            <p className="text-xs text-slate-600 sm:col-span-2">Se registra para la versión vigente (V{current?.version_number}).</p>
            <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
              <button type="button" className={btnSecondary} onClick={() => setForm(null)}>Cancelar</button>
              <button type="button" className={btnPrimary} disabled={busy || !form.recipient.trim()}
                onClick={() => run(() => addSgdCopy(doc.id, form), "Copia registrada.").then((ok) => ok && setForm(null))}>Registrar</button>
            </div>
          </div>
        )}
        {!copies.length ? <p className="text-sm text-slate-600">No hay copias entregadas.</p> : (
          <ul className="flex flex-col gap-2">
            {copies.map((c) => {
              const stale = !c.withdrawn_at && c.version_id !== doc.current_version_id;
              return (
                <li key={c.id} className={`flex flex-col gap-2 rounded-2xl border px-3 py-2 sm:flex-row sm:items-center sm:justify-between ${stale ? "border-amber-200 bg-amber-50/60" : "border-slate-200"}`}>
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-slate-900">{c.recipient} <span className="text-xs font-normal text-slate-600">· V{c.version_number}</span></p>
                    <p className="text-xs text-slate-600">
                      Entregada {formatDate(c.delivered_at)}{c.reason ? ` · ${c.reason}` : ""}
                      {c.withdrawn_at ? ` · Retirada ${formatDate(c.withdrawn_at)}` : stale ? " · Retírala: hay una versión nueva" : ""}
                    </p>
                  </div>
                  {!c.withdrawn_at && doc.is_quality && (
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => run(() => withdrawSgdCopy(c.id), "Copia retirada.")}>Marcar retirada</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </SectionCard>
  );
}

const REQUEST_CHIP = { abierta: "border-amber-200 bg-amber-50 text-amber-700", aceptada: "border-emerald-100 bg-emerald-50 text-emerald-700", rechazada: "border-slate-200 bg-slate-50 text-slate-600" };
const REQUEST_LABEL = { abierta: "Abierta", aceptada: "Aceptada", rechazada: "No aceptada" };

// Solicitudes de cambio: cualquiera que lee el vigente puede proponer; Calidad o quien elaboró decide.
export function ChangeRequestsCard({ doc, run, busy, index, onAccept, hasOpenVersion }) {
  const [asking, setAsking] = useState(false);
  const [rejecting, setRejecting] = useState(null);
  const requests = doc.change_requests || [];
  const canAsk = !!doc.current_version_id && doc.doc_type !== "externo";
  const open = useMemo(() => requests.filter((r) => r.status === "abierta").length, [requests]);
  if (!canAsk && !requests.length) return null;
  return (
    <SectionCard index={index} icon={FiMessageCircle} tone="bg-amber-50 text-amber-600" title="Solicitudes de cambio"
      subtitle={open ? `${open} abierta${open === 1 ? "" : "s"}. Quien elaboró o Calidad decide si se hace una versión nueva.` : "¿Algo del documento ya no se cumple o falta? Propón el cambio."}
      actions={canAsk ? <button type="button" className={btnSecondary} onClick={() => setAsking(true)}><FiMessageCircle size={15} aria-hidden="true" /> Solicitar cambio</button> : null}>
      <div className="p-4 sm:p-5">
        {!requests.length ? <p className="text-sm text-slate-600">No hay solicitudes.</p> : (
          <ul className="flex flex-col gap-2">
            {requests.map((r) => (
              <li key={r.id} className="rounded-2xl border border-slate-200 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${REQUEST_CHIP[r.status]}`}>{REQUEST_LABEL[r.status]}</span>
                  <span className="text-xs text-slate-600">{r.requested_by_name} · {formatDate(r.created_at)}</span>
                </div>
                <p className="mt-1 text-slate-800">{r.reason}</p>
                {r.status !== "abierta" && (
                  <p className="mt-1 text-xs text-slate-600">{r.status === "aceptada" ? `Se hizo la versión ${r.version_number || ""}` : `No aceptada por ${r.resolved_by_name || "—"}: ${r.resolution_note || ""}`}</p>
                )}
                {r.status === "abierta" && doc.can_curate && (
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:flex">
                    <button type="button" className={btnPrimary} disabled={busy || hasOpenVersion} title={hasOpenVersion ? "Ya hay una versión en curso" : undefined}
                      onClick={() => onAccept(r)}><FiEdit3 size={15} aria-hidden="true" /> Crear versión con este cambio</button>
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => setRejecting(r)}>No aceptar</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ReasonModal open={asking} title="Solicitar un cambio" confirmLabel="Enviar solicitud" minLength={10} busy={busy}
        description={`Explica qué debería cambiar en ${doc.code} y por qué. Le llega a quien lo elaboró y a Calidad.`}
        onCancel={() => setAsking(false)}
        onConfirm={(reason) => { setAsking(false); run(() => createSgdChangeRequest(doc.id, reason), "Solicitud enviada a quien elaboró y a Calidad."); }} />
      <ReasonModal open={!!rejecting} title="No aceptar la solicitud" confirmLabel="No aceptar" minLength={5} busy={busy}
        description="Explica por qué no se hará el cambio. Se le avisa a quien lo pidió."
        onCancel={() => setRejecting(null)}
        onConfirm={(note) => { const r = rejecting; setRejecting(null); run(() => rejectSgdChangeRequest(r.id, note), "Solicitud cerrada; se avisó a quien la pidió."); }} />
    </SectionCard>
  );
}

