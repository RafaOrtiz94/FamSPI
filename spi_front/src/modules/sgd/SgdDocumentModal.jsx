import React, { useEffect, useMemo, useState } from "react";
import { FiAlertCircle } from "react-icons/fi";
import Modal from "../../core/ui/components/Modal";
import SearchableSelect from "../../core/ui/components/SearchableSelect";
import { createSgdDocument, createSgdVersion, getSgdCandidates, getSgdNextCode, sgdErrorMessage } from "../../core/api/sgdApi";
import { AREAS, DOC_TYPES } from "./sgdKit";
import SgdAudienceFieldset from "./SgdAudienceFieldset";

const inputCls = "mt-1 w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const labelCls = "block text-sm font-medium text-slate-700";

// mode="create": documento nuevo (versión 1). mode="version": nueva versión de un documento vigente.
export default function SgdDocumentModal({ open, mode = "create", document = null, changeRequest = null, onClose, onSaved }) {
  const isVersion = mode === "version";
  const last = document?.versions?.[0];
  const [people, setPeople] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(isVersion
      ? { change_summary: changeRequest?.reason || "", change_request_id: changeRequest?.id || undefined, reviewer_id: last?.reviewer_id || "", approver_id: last?.approver_id || "",
        audience_all: document?.audience_all !== false, audience_area_ids: document?.audience_area_ids || [] }
      : { title: "", area_code: "CA", code: "", doc_type: "procedimiento", reviewer_id: "", approver_id: "", change_summary: "", audience_all: true, audience_area_ids: [] });
    setLoadingPeople(true);
    getSgdCandidates()
      .then((data) => {
        setPeople(data?.people || []);
        setAreas(data?.areas || []);
        if (!isVersion) setForm((f) => ({ ...f, reviewer_id: f.reviewer_id || data?.defaults?.reviewer_id || "", approver_id: f.approver_id || data?.defaults?.approver_id || "" }));
      })
      .catch(() => setPeople([]))
      .finally(() => setLoadingPeople(false));
  }, [open, isVersion, last?.reviewer_id, last?.approver_id, document?.audience_all, document?.audience_area_ids, changeRequest?.id, changeRequest?.reason]);

  useEffect(() => {
    if (!open || isVersion || !form.area_code) return;
    getSgdNextCode(form.area_code).then((code) => setForm((f) => ({ ...f, code }))).catch(() => null);
  }, [open, isVersion, form.area_code]);

  const options = useMemo(() => people.map((p) => ({ value: p.id, label: p.fullname || p.email, description: [p.cargo, p.area_name].filter(Boolean).join(" · ") })), [people]);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));

  const validate = () => {
    if (!isVersion && !form.title?.trim()) return "Escribe el título del documento.";
    if (!isVersion && !form.code?.trim()) return "Indica el código del documento.";
    if (isVersion && !form.change_summary?.trim()) return "Describe qué cambia en esta versión.";
    if (!form.reviewer_id || !form.approver_id) return "Elige quién revisa y quién aprueba.";
    if (!form.audience_all && !form.audience_area_ids?.length) return "Elige al menos un área para la difusión o marca «Todo el personal».";
    return "";
  };

  const save = async () => {
    const problem = validate();
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError("");
    try {
      const doc = isVersion ? await createSgdVersion(document.id, form) : await createSgdDocument(form);
      onSaved?.(doc);
    } catch (err) {
      setError(sgdErrorMessage(err, "No se pudo crear el documento."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? undefined : onClose} title={isVersion ? `Nueva versión de ${document?.code || ""}` : "Nuevo documento del SGD"} maxWidth="max-w-xl">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          {isVersion
            ? `${document?.versions?.find((v) => v.status === "vigente")?.google_doc_id
              ? "Se copia el Google Doc de la versión vigente para que lo actualices."
              : "La vigente se subió sin Word: la nueva versión empieza con el formato del procedimiento y la llenas tomando su PDF como base."} La vigente sigue en uso hasta que la nueva quede firmada.`
            : "SPI crea el Google Doc con el formato del procedimiento CA-01-05 y lo comparte con quien revisa y quien aprueba."}
        </p>
        {isVersion && changeRequest && (
          <p className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Nace de la solicitud de {changeRequest.requested_by_name || "un colaborador"}. Al crearla, la solicitud queda aceptada y se le avisa.
          </p>
        )}
        {isVersion && document?.links?.length > 0 && (
          <div className="rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-sm text-slate-700">
            <p className="font-medium text-slate-800">Revisa también si cambian:</p>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">{document.links.map((l) => <li key={l.id}>{l.code} · {l.title}</li>)}</ul>
          </div>
        )}
        {!isVersion && (
          <>
            <label className={labelCls}>Título
              <input className={inputCls} value={form.title || ""} onChange={(e) => set("title")(e.target.value)} placeholder="Ej. Gestión y control de documentos" maxLength={300} />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelCls}>Área
                <select className={inputCls} value={form.area_code || "CA"} onChange={(e) => set("area_code")(e.target.value)}>
                  {AREAS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                </select>
              </label>
              <label className={labelCls}>Código
                <input className={inputCls} value={form.code || ""} onChange={(e) => set("code")(e.target.value.toUpperCase())} maxLength={40} />
              </label>
              <label className={labelCls}>Tipo
                <select className={inputCls} value={form.doc_type || "procedimiento"} onChange={(e) => set("doc_type")(e.target.value)}>
                  {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </label>
            </div>
          </>
        )}
        <label className={labelCls}>{isVersion ? "Qué cambia en esta versión" : "Motivo o resumen (opcional)"}
          <textarea className={`${inputCls} min-h-[72px]`} value={form.change_summary || ""} onChange={(e) => set("change_summary")(e.target.value)} maxLength={4000}
            placeholder={isVersion ? "Ej. Se actualizan los plazos de revisión y aprobación" : "Ej. Documento nuevo para el área"} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <SearchableSelect label="Revisa" hint="Jefe del área o Gerencia" options={options} value={form.reviewer_id || ""} onChange={set("reviewer_id")} loading={loadingPeople} placeholder="Buscar persona" />
          <SearchableSelect label="Aprueba" hint="Responsable Técnico" options={options} value={form.approver_id || ""} onChange={set("approver_id")} loading={loadingPeople} placeholder="Buscar persona" />
        </div>
        <SgdAudienceFieldset form={form} areas={areas} onChange={setForm} />
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <FiAlertCircle size={16} className="mt-0.5 flex-none" aria-hidden="true" /> {error}
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={save} disabled={saving} className="min-h-[40px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 active:scale-[0.97] disabled:opacity-60">
            {saving ? "Creando…" : isVersion ? "Crear versión" : "Crear y abrir"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
