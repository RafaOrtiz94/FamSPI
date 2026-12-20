import React, { useEffect, useState } from "react";
import { FiAlertCircle, FiPlus, FiTrash2, FiUploadCloud } from "react-icons/fi";
import Modal from "../../core/ui/components/Modal";
import { getSgdCandidates, getSgdNextCode, importSgdDocument, sgdErrorMessage } from "../../core/api/sgdApi";
import { AREAS, DOC_TYPES } from "./sgdKit";
import SgdAudienceFieldset from "./SgdAudienceFieldset";

const inputCls = "mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const labelCls = "block text-sm font-medium text-slate-700";
const fileCls = "mt-1 block w-full text-sm text-slate-700 file:mr-3 file:min-h-[40px] file:rounded-xl file:border file:border-slate-200 file:bg-white file:px-3 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-50";
const MAX_MB = 25;
const newRow = (n) => ({ key: `${Date.now()}-${Math.random()}`, version_number: n, effective_at: "", change_summary: "", author_name: "", reviewer_name: "", approver_name: "", pdf: null });

// Documento que ya existía fuera de SPI: se sube su historial (V1 .. vigente) con el PDF oficial de cada versión.
// La versión más alta queda vigente; las siguientes se hacen en el SGD.
export default function SgdImportModal({ open, onClose, onSaved }) {
  const [form, setForm] = useState({});
  const [rows, setRows] = useState([]);
  const [word, setWord] = useState(null);
  const [areas, setAreas] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm({ title: "", area_code: "CA", code: "", doc_type: "procedimiento", audience_all: true, audience_area_ids: [] });
    setRows([newRow(1)]);
    setWord(null);
    getSgdCandidates().then((d) => setAreas(d?.areas || [])).catch(() => setAreas([]));
  }, [open]);

  useEffect(() => {
    if (!open || !form.area_code) return;
    getSgdNextCode(form.area_code).then((code) => setForm((f) => (f.codeTouched ? f : { ...f, code }))).catch(() => null);
  }, [open, form.area_code]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value, ...(key === "code" ? { code: e.target.value.toUpperCase(), codeTouched: true } : {}) }));
  const setRow = (key, field, value) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  const addRow = () => setRows((rs) => [...rs, newRow(Math.max(0, ...rs.map((r) => Number(r.version_number) || 0)) + 1)]);
  const maxNumber = Math.max(...rows.map((r) => Number(r.version_number) || 0));

  const validate = () => {
    if (!form.title?.trim()) return "Escribe el título del documento.";
    if (!form.code?.trim()) return "Indica el código del documento.";
    if (form.doc_type === "externo" && !form.external_issuer?.trim()) return "Indica quién emite el documento externo.";
    if (!form.audience_all && !form.audience_area_ids?.length) return "Elige al menos un área o marca «Todo el personal».";
    const numbers = new Set();
    for (const r of rows) {
      const n = Number(r.version_number);
      if (r.version_number === "" || !Number.isInteger(n) || n < 0) return "Cada versión necesita un número entero.";
      if (numbers.has(n)) return `La versión ${n} está repetida.`;
      numbers.add(n);
      if (!r.effective_at) return `Versión ${n}: indica desde cuándo rigió.`;
      if (!r.pdf) return `Versión ${n}: adjunta el PDF oficial.`;
      if (r.pdf.size > MAX_MB * 1024 * 1024) return `Versión ${n}: el PDF pesa más de ${MAX_MB} MB.`;
    }
    if (word && word.size > MAX_MB * 1024 * 1024) return `El Word pesa más de ${MAX_MB} MB.`;
    return "";
  };

  const save = async () => {
    const problem = validate();
    if (problem) { setError(problem); return; }
    const data = new FormData();
    ["title", "code", "area_code", "doc_type", "external_issuer", "external_edition"].forEach((k) => data.append(k, form[k] || ""));
    data.append("audience_all", String(!!form.audience_all));
    data.append("audience_area_ids", (form.audience_area_ids || []).join(","));
    data.append("versions", JSON.stringify(rows.map(({ key, pdf, ...r }) => ({ ...r, version_number: Number(r.version_number) }))));
    rows.forEach((r, i) => data.append(`pdf_${i}`, r.pdf));
    if (word) data.append("word", word);
    setSaving(true);
    setError("");
    try {
      onSaved?.(await importSgdDocument(data));
    } catch (err) {
      setError(sgdErrorMessage(err, "No se pudo subir el documento."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} title="Subir documento existente" maxWidth="max-w-3xl">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Sube el historial del documento, de la primera versión a la vigente, con el PDF oficial de cada una. La versión más alta queda
          vigente y las anteriores como obsoletas. Las próximas versiones se elaboran, revisan, aprueban y firman aquí.
        </p>
        <label className={labelCls}>Título
          <input className={inputCls} value={form.title || ""} onChange={set("title")} placeholder="Ej. Protocolo de limpieza de equipos" maxLength={300} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={labelCls}>Área
            <select className={inputCls} value={form.area_code || "CA"} onChange={set("area_code")}>
              {AREAS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </label>
          <label className={labelCls}>Código actual
            <input className={inputCls} value={form.code || ""} onChange={set("code")} maxLength={40} />
          </label>
          <label className={labelCls}>Tipo
            <select className={inputCls} value={form.doc_type || "procedimiento"} onChange={set("doc_type")}>
              {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
        </div>

        {form.doc_type === "externo" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={labelCls}>Emisor
              <input className={inputCls} value={form.external_issuer || ""} onChange={set("external_issuer")} placeholder="Ej. ARCSA, Roche, ISO" maxLength={200} />
            </label>
            <label className={labelCls}>Edición vigente del emisor
              <input className={inputCls} value={form.external_edition || ""} onChange={set("external_edition")} placeholder="Ej. 2025 / Rev. 4" maxLength={100} />
            </label>
          </div>
        )}
        <section aria-label="Versiones" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">Versiones ({rows.length})</h3>
            <button type="button" onClick={addRow} disabled={rows.length >= 40}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <FiPlus size={15} aria-hidden="true" /> Agregar versión
            </button>
          </div>
          {rows.map((r, i) => {
            const isCurrent = Number(r.version_number) === maxNumber;
            return (
              <fieldset key={r.key} className="rounded-2xl border border-slate-200 p-3">
                <legend className="flex items-center gap-2 px-1 text-sm font-medium text-slate-700">
                  Versión {r.version_number === "" ? "?" : r.version_number}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${isCurrent ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
                    {isCurrent ? "Quedará vigente" : "Obsoleta"}
                  </span>
                </legend>
                <div className="grid gap-3 sm:grid-cols-4">
                  <label className={labelCls}>N.º
                    <input className={inputCls} type="number" min="0" step="1" value={r.version_number}
                      onChange={(e) => setRow(r.key, "version_number", e.target.value === "" ? "" : Number(e.target.value))} />
                  </label>
                  <label className={labelCls}>Vigente desde
                    <input className={inputCls} type="date" value={r.effective_at} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setRow(r.key, "effective_at", e.target.value)} />
                  </label>
                  <label className={`${labelCls} sm:col-span-2`}>Qué cambió
                    <input className={inputCls} value={r.change_summary} onChange={(e) => setRow(r.key, "change_summary", e.target.value)} placeholder={i === 0 ? "Emisión del documento" : "Ej. Se actualiza el alcance"} maxLength={2000} />
                  </label>
                  <label className={labelCls}>Elaboró
                    <input className={inputCls} value={r.author_name} onChange={(e) => setRow(r.key, "author_name", e.target.value)} maxLength={200} />
                  </label>
                  <label className={labelCls}>Revisó
                    <input className={inputCls} value={r.reviewer_name} onChange={(e) => setRow(r.key, "reviewer_name", e.target.value)} maxLength={200} />
                  </label>
                  <label className={labelCls}>Aprobó
                    <input className={inputCls} value={r.approver_name} onChange={(e) => setRow(r.key, "approver_name", e.target.value)} maxLength={200} />
                  </label>
                  <div className="flex items-end">
                    {rows.length > 1 && (
                      <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50">
                        <FiTrash2 size={15} aria-hidden="true" /> Quitar
                      </button>
                    )}
                  </div>
                  <label className={`${labelCls} sm:col-span-4`}>PDF oficial (firmado o aprobado)
                    <input className={fileCls} type="file" accept="application/pdf" onChange={(e) => setRow(r.key, "pdf", e.target.files?.[0] || null)} />
                  </label>
                </div>
              </fieldset>
            );
          })}
        </section>

        <label className={`${labelCls} rounded-2xl border border-dashed border-sky-200 bg-sky-50/50 p-3`}>
          <span className="flex items-center gap-2"><FiUploadCloud size={15} aria-hidden="true" /> Word de la versión vigente (opcional)</span>
          <span className="mt-1 block text-xs font-normal text-slate-600">Se convierte en Google Doc y la próxima versión parte de ese texto. Sin Word, la próxima versión empieza con el formato del procedimiento.</span>
          <input className={fileCls} type="file" accept=".docx,.doc,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
            onChange={(e) => setWord(e.target.files?.[0] || null)} />
        </label>

        <SgdAudienceFieldset form={form} areas={areas} onChange={setForm}
          legend="Difusión de las próximas versiones" hint="No se pide lectura de la versión que subes: ya estaba difundida. Aplica cuando una versión nueva quede vigente." />

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <FiAlertCircle size={16} className="mt-0.5 flex-none" aria-hidden="true" /> {error}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={save} disabled={saving} className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
            {saving ? "Subiendo…" : `Subir ${rows.length} versi${rows.length === 1 ? "ón" : "ones"}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
