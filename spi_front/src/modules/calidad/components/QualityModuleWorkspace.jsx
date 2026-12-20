import React, { useCallback, useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { FiAlertTriangle, FiArchive, FiCheckCircle, FiClock, FiCornerUpLeft, FiEdit2, FiPlus, FiRefreshCw, FiSearch, FiSend } from "react-icons/fi";
import api from "../../../core/api";
import { useAuth } from "../../../core/auth/AuthContext";
import { useUI } from "../../../core/ui/UIContext";
import Modal from "../../../core/ui/components/Modal";
import ReasonModal, { useConfirmDialog } from "../../../core/ui/components/ReasonModal";
import { AnimatedTabs, EmptyIllustrated, HeroButton, PageHero, SectionCard, StatTile, fadeUp } from "../../../core/ui/components/PageKit";

/*
 * Pantalla comun de los procedimientos de Calidad (CA-01-xx), skill diseno-ui-spi esqueleto B.
 * Cada procedimiento entrega una configuracion (carriles, campos, filas, indicadores) y esta pieza
 * lista, registra y avanza estados contra su backend real. Los estados y transiciones son los de la
 * maquina de estados del backend; aqui solo se traducen a acciones en español.
 */

const WRITE_ROLES = ["calidad", "jefe_calidad", "jefe_de_calidad", "admin", "administrador"];

export const STATUS = {
  draft: { label: "Registrado", tone: "bg-sky-50 text-sky-700" },
  review: { label: "En revisión", tone: "bg-amber-50 text-amber-700" },
  approved: { label: "Aprobado", tone: "bg-emerald-50 text-emerald-700" },
  archived: { label: "Archivado", tone: "bg-slate-100 text-slate-600" },
};

// Acciones que ofrece cada estado (deben existir en la maquina de estados del backend).
const ACTIONS = {
  draft: [{ to: "review", label: "Enviar a revisión", icon: FiSend, primary: true }],
  review: [
    { to: "approved", label: "Aprobar", icon: FiCheckCircle, primary: true },
    { to: "draft", label: "Devolver", icon: FiCornerUpLeft },
  ],
  approved: [{ to: "archived", label: "Archivar", icon: FiArchive, confirm: true }],
  archived: [],
};

export const TONE_CLASS = {
  sky: "bg-sky-50 text-sky-700", amber: "bg-amber-50 text-amber-700", emerald: "bg-emerald-50 text-emerald-700",
  rose: "bg-rose-50 text-rose-700", indigo: "bg-indigo-50 text-indigo-700", slate: "bg-slate-100 text-slate-600",
};
const unwrap = (data) => (Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : []);
const norm = (v) => String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const dateLabel = (v) => {
  // "AAAA-MM-DD" se lee como fecha local (si no, en Ecuador sale el dia anterior).
  const d = v ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? `${v}T00:00:00` : v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" }) : "";
};
const fieldClass = "w-full min-h-[44px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const initialForm = (fields) => Object.fromEntries(fields.map((f) => [f.name, typeof f.default === "function" ? f.default() : f.default ?? (f.type === "checks" ? {} : f.type === "checkbox" ? false : "")]));

function Field({ field, value, onChange, error, parentOptions = [] }) {
  const label = (
    <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
      {field.label}{field.required ? " *" : ""}
    </span>
  );
  if (field.type === "checkbox") {
    return (
      <label className="flex min-h-[44px] items-center gap-3 rounded-xl border border-slate-200 px-3 sm:col-span-2">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 rounded border-slate-300 text-blue-600" />
        <span className="text-sm text-slate-800">{field.label}</span>
      </label>
    );
  }
  if (field.type === "checks") {
    return (
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="mb-1">{label}</legend>
        {field.options.map((o) => (
          <label key={o.value} className="flex min-h-[44px] items-center gap-3 rounded-xl border border-slate-200 px-3">
            <input type="checkbox" checked={Boolean(value?.[o.value])} onChange={(e) => onChange({ ...(value || {}), [o.value]: e.target.checked })} className="h-5 w-5 rounded border-slate-300 text-blue-600" />
            <span className="text-sm text-slate-800">{o.label}</span>
          </label>
        ))}
      </fieldset>
    );
  }
  const common = { value: value ?? "", onChange: (e) => onChange(e.target.value), "aria-invalid": Boolean(error), placeholder: field.placeholder || "" };
  const cls = `${fieldClass} ${error ? "border-rose-300" : ""}`;
  return (
    <label className={`flex flex-col gap-1.5 ${field.wide || field.type === "textarea" ? "sm:col-span-2" : ""}`}>
      {label}
      {field.type === "select" || field.type === "parent" ? (
        <select {...common} className={cls}>
          <option value="">{field.type === "parent" && !parentOptions.length ? "Primero registra uno" : "Elige una opción"}</option>
          {(field.type === "parent" ? parentOptions : field.options).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === "textarea" ? (
        <textarea {...common} rows={3} className={`${cls} resize-none`} />
      ) : (
        <input {...common} type={field.type || "text"} step={field.type === "number" ? "any" : undefined} inputMode={field.type === "number" ? "decimal" : undefined} className={cls} />
      )}
      {error ? <span className="text-xs text-rose-700">{error}</span> : field.hint ? <span className="text-xs text-slate-600">{field.hint}</span> : null}
    </label>
  );
}

export default function QualityModuleWorkspace({ config }) {
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const { showToast } = useUI();
  const [confirm, confirmDialog] = useConfirmDialog();
  const roles = [user?.role, ...(Array.isArray(user?.extra_roles) ? user.extra_roles : [])].map((r) => String(r || "").toLowerCase());
  const canWrite = roles.some((r) => WRITE_ROLES.includes(r));

  const [lane, setLane] = useState(config.lanes[0].key);
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null); // registro que se completa
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const ops = useMemo(() => config.adapter || {
    list: (l) => api.get(`${config.base}/${l.endpoint}`).then((r) => unwrap(r.data)),
    create: (l, payload) => api.post(`${config.base}/${l.endpoint}`, payload),
    transition: (l, record, to) => api.put(`${config.base}/${l.endpoint}/${record.id}`, { flowName: l.flow, toStatus: to }),
  }, [config]);
  const [noteAction, setNoteAction] = useState(null); // { record, action }
  const [history, setHistory] = useState({}); // { [id]: { open, rows, loading } }
  const toggleHistory = async (record) => {
    const cur = history[record.id];
    if (cur?.open) { setHistory((h) => ({ ...h, [record.id]: { ...cur, open: false } })); return; }
    setHistory((h) => ({ ...h, [record.id]: { open: true, loading: true, rows: cur?.rows || [] } }));
    try {
      const rows = await ops.history(active, record);
      setHistory((h) => ({ ...h, [record.id]: { open: true, loading: false, rows } }));
    } catch {
      setHistory((h) => ({ ...h, [record.id]: { open: true, loading: false, rows: [], error: true } }));
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    const results = await Promise.allSettled(config.lanes.map((l) => ops.list(l)));
    const next = {};
    config.lanes.forEach((l, i) => { next[l.key] = results[i].status === "fulfilled" ? results[i].value || [] : []; });
    setData(next);
    setFailed(results.some((r) => r.status === "rejected"));
    setLoading(false);
  }, [config, ops]);

  useEffect(() => { load(); }, [load]);

  const active = config.lanes.find((l) => l.key === lane) || config.lanes[0];
  const rows = useMemo(() => {
    const q = norm(query.trim());
    return (data[active.key] || []).filter((r) => (statusFilter === "all" || r.status === statusFilter) && (!q || norm(JSON.stringify(active.row(r))).includes(q)));
  }, [data, active, query, statusFilter]);
  const statusesOf = (l) => l.statuses || STATUS;
  const actionsOf = (l) => l.actions || ACTIONS;
  const isOpen = (l, status) => (actionsOf(l)[status] || []).length > 0;
  const pendingCount = (key) => {
    const l = config.lanes.find((x) => x.key === key);
    return (data[key] || []).filter((r) => isOpen(l, r.status)).length;
  };
  const parentOptions = (field) => {
    const parentLane = config.lanes.find((l) => l.key === active.parentKind);
    return parentLane ? (data[parentLane.key] || []).map((r) => ({ value: String(r.id), label: parentLane.row(r).title })) : [];
  };
  const indicators = config.indicators ? config.indicators(data) : [];

  const openCreate = () => {
    setForm(initialForm(active.fields));
    setErrors({});
    setSaveError("");
    setEditing(null);
    setCreating(true);
  };

  const openEdit = (record) => {
    const base = initialForm(active.fields);
    active.fields.forEach((f) => {
      const v = f.type === "parent" ? record.parent_id : record[f.name];
      if (v !== undefined && v !== null) base[f.name] = f.type === "parent" || f.type === "number" ? String(v) : v;
    });
    setForm(base);
    setErrors({});
    setSaveError("");
    setEditing(record);
    setCreating(true);
  };

  const submit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    active.fields.forEach((f) => {
      if (f.required && (form[f.name] === "" || form[f.name] == null)) nextErrors[f.name] = "Este dato es obligatorio.";
      if (f.type === "url" && form[f.name] && !/^https?:\/\//i.test(form[f.name])) nextErrors[f.name] = "Escribe un enlace que empiece por https://";
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    setSaveError("");
    try {
      const payload = active.toPayload ? active.toPayload(form) : form;
      if (editing) await ops.update(active, editing, payload);
      else await ops.create(active, payload);
      showToast(editing ? "Datos guardados" : `${active.singular} registrado`, "success");
      setCreating(false);
      await load();
    } catch (err) {
      setSaveError(err?.response?.data?.message || "No se pudo guardar. Revisa los datos e inténtalo de nuevo.");
    } finally {
      setSaving(false);
    }
  };

  const transition = async (record, action, note) => {
    const target = statusesOf(active)[action.to] || { label: action.to };
    if (action.noteRequired && note === undefined) { setNoteAction({ record, action }); return; }
    if (action.confirm && !(await confirm({ title: `${action.label}`, description: `«${active.row(record).title}» quedará ${target.label.toLowerCase()} y ya no se podrá cambiar.`, confirmLabel: action.label }))) return;
    setBusyId(record.id);
    try {
      await ops.transition(active, record, action.to, note);
      setNoteAction(null);
      showToast(`Estado actualizado: ${target.label}`, "success");
      await load();
    } catch (err) {
      showToast(err?.response?.data?.message || "No se pudo cambiar el estado.", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      {confirmDialog}
      <PageHero
        eyebrow={config.eyebrow}
        title={config.title}
        subtitle={config.subtitle}
        icon={config.icon}
        accents={config.accents}
        chips={!loading ? config.chips?.(data) || [] : []}
        actions={
          <>
            <HeroButton icon={FiRefreshCw} onClick={load} disabled={loading}>{loading ? "Actualizando…" : "Actualizar"}</HeroButton>
            {canWrite ? <HeroButton icon={FiPlus} primary onClick={openCreate}>{`Registrar ${active.singular.toLowerCase()}`}</HeroButton> : null}
          </>
        }
      />

      {failed ? (
        <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Una parte de la información no se pudo cargar. Intenta con Actualizar.
        </div>
      ) : null}

      {indicators.length ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {indicators.map((t, i) => (
            <StatTile key={t.label} index={i} loading={loading} icon={t.icon} tone={t.tone} label={t.label} value={t.value} hint={t.hint} onClick={t.lane ? () => setLane(t.lane) : undefined} />
          ))}
        </div>
      ) : null}

      <SectionCard index={2} icon={active.icon} tone="bg-blue-50 text-blue-600" title={active.label} subtitle={active.description}>
        <div className="space-y-3 border-b border-slate-100 p-4">
          <AnimatedTabs
            layoutId={`calidad-${config.code}`}
            active={lane}
            onChange={(k) => { setLane(k); setStatusFilter("all"); }}
            tabs={config.lanes.map((l) => ({ key: l.key, label: l.label, icon: l.icon, count: loading ? undefined : pendingCount(l.key) }))}
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <FiSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar" aria-label="Buscar registros" className="min-h-[44px] w-full rounded-full border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filtrar por estado" className={`${fieldClass} sm:w-52`}>
              <option value="all">Todos los estados</option>
              {Object.entries(statusesOf(active)).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 p-4" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>
        ) : !rows.length ? (
          <EmptyIllustrated
            icon={query || statusFilter !== "all" ? FiSearch : active.icon}
            tone="slate"
            title={query || statusFilter !== "all" ? "Ningún registro coincide" : active.empty}
            description={query || statusFilter !== "all" ? "Quita los filtros para ver todos." : canWrite ? `Usa «Registrar ${active.singular.toLowerCase()}» para crear el primero.` : "Calidad registra esta información."}
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((r, i) => {
              const view = active.row(r);
              const stDef = statusesOf(active)[r.status] || { label: r.status, tone: "slate" };
              const st = { label: stDef.label, tone: TONE_CLASS[stDef.tone] || stDef.tone };
              const actions = canWrite ? actionsOf(active)[r.status] || [] : [];
              return (
                <motion.li key={r.id} {...fadeUp(reduce, Math.min(i, 6))} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900">{view.title}</p>
                    {view.detail ? <p className="text-xs text-slate-600">{view.detail}</p> : null}
                    {view.note ? <p className="mt-1 text-sm text-slate-700">{view.note}</p> : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${st.tone}`}>{st.label}</span>
                      {(view.tags || []).filter(Boolean).map((t) => (
                        <span key={t.label} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${t.tone || "bg-slate-100 text-slate-600"}`}>
                          {t.alert ? <FiAlertTriangle size={12} aria-hidden="true" /> : null}{t.label}
                        </span>
                      ))}
                      {view.link ? <a href={view.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100 sm:min-h-0 sm:px-2.5">Ver informe</a> : null}
                      {canWrite && ops.update && isOpen(active, r.status) ? (
                        <button type="button" onClick={() => openEdit(r)} className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs sm:min-h-0 sm:px-2.5 font-semibold text-blue-700 hover:bg-blue-100">
                          <FiEdit2 size={12} aria-hidden="true" /> Completar datos
                        </button>
                      ) : null}
                      {ops.history ? (
                        <button type="button" onClick={() => toggleHistory(r)} aria-expanded={Boolean(history[r.id]?.open)} className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs sm:min-h-0 sm:px-2.5 font-semibold text-slate-700 hover:bg-slate-200">
                          <FiClock size={12} aria-hidden="true" /> {history[r.id]?.open ? "Ocultar historial" : "Ver historial"}
                        </button>
                      ) : null}
                    </div>
                    {history[r.id]?.open ? (
                      <ol className="mt-3 space-y-2 border-l-2 border-slate-200 pl-3">
                        {history[r.id].loading ? <li className="h-8 animate-pulse rounded-xl bg-slate-100" /> : null}
                        {history[r.id].error ? <li className="text-xs text-rose-700">No se pudo cargar el historial.</li> : null}
                        {(history[r.id].rows || []).map((h, idx) => (
                          <li key={idx} className="text-xs text-slate-700">
                            <span className="font-semibold text-slate-900">{(statusesOf(active)[h.to_status] || {}).label || h.to_status}</span>
                            {" · "}{new Date(h.created_at).toLocaleString("es-EC", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                            {h.actor_email ? ` · ${h.actor_email}` : ""}
                            {h.note ? <span className="block text-slate-600">{h.note}</span> : null}
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                  {actions.length ? (
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                      {actions.map((a) => (
                        <button
                          key={a.to}
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => transition(r, a)}
                          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition active:scale-[0.97] disabled:opacity-60 ${
                            a.primary ? "bg-blue-600 text-white hover:bg-blue-700" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          } ${actions.length === 1 ? "col-span-2" : ""}`}
                        >
                          {a.icon ? <a.icon size={14} aria-hidden="true" /> : null} {a.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </motion.li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      <ReasonModal
        open={Boolean(noteAction)}
        title={noteAction?.action.label || ""}
        description={noteAction ? `«${active.row(noteAction.record).title}» pasará a «${(statusesOf(active)[noteAction.action.to] || {}).label}». Queda registrado en el historial.` : ""}
        reasonLabel={noteAction?.action.noteLabel || "Motivo (obligatorio)"}
        minLength={3}
        confirmLabel={noteAction?.action.label || "Confirmar"}
        busy={Boolean(noteAction && busyId === noteAction.record.id)}
        onCancel={() => setNoteAction(null)}
        onConfirm={(note) => transition(noteAction.record, noteAction.action, note)}
      />

      <Modal open={creating} onClose={() => !saving && setCreating(false)} title={editing ? `Completar ${active.singular.toLowerCase()}: ${active.row(editing).title}` : `Registrar ${active.singular.toLowerCase()}`} maxWidth="max-w-2xl">
        <form onSubmit={submit} noValidate className="space-y-4">
          {!editing && active.formIntro ? <p className="rounded-2xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-sm text-slate-700">{active.formIntro}</p> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {active.fields.map((f) => (
              <Field key={f.name} field={f} value={form[f.name]} error={errors[f.name]} parentOptions={f.type === "parent" ? parentOptions(f) : undefined} onChange={(v) => { setForm((prev) => ({ ...prev, [f.name]: v })); setErrors((prev) => ({ ...prev, [f.name]: undefined })); }} />
            ))}
          </div>
          {saveError ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{saveError}</p> : null}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <button type="button" onClick={() => setCreating(false)} disabled={saving} className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">Cancelar</button>
            <button type="submit" disabled={saving} className="min-h-[44px] rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">{saving ? "Guardando…" : "Guardar"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
