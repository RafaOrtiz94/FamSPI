import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import toast from "react-hot-toast";
import {
  FiCheck, FiCheckCircle, FiClock, FiCoffee, FiFilter, FiLogIn, FiLogOut, FiMapPin,
  FiMessageSquare, FiRefreshCw, FiSearch, FiUser, FiX, FiXCircle,
} from "react-icons/fi";
import Modal from "../../../../core/ui/components/Modal";
import IconIllustration from "../../../../core/ui/components/IconIllustration";
import {
  applyEntryRegularization,
  getAttendanceRegularizationsPanel,
  transitionAttendanceRegularization,
} from "../../../../core/api/attendanceApi";

/*
 * Regularizacion general (TH): entradas pendientes, solicitudes formales (salidas olvidadas y
 * demas) e historial, en pestanas. Aprobar una "Salida faltante" registra la hora pedida.
 */

const TYPE_META = {
  missing_clock_in: { label: "Entrada faltante", mark: "Entrada", icon: FiLogIn },
  late_arrival: { label: "Atraso", mark: "Entrada", icon: FiClock },
  early_departure: { label: "Salida anticipada", mark: "Salida", icon: FiLogOut },
  missing_clock_out: { label: "Salida faltante", mark: "Salida", icon: FiLogOut },
  missing_lunch_out: { label: "Salida a almuerzo faltante", mark: "Salida a almuerzo", icon: FiCoffee },
  missing_lunch_in: { label: "Regreso de almuerzo faltante", mark: "Regreso de almuerzo", icon: FiCoffee },
  wrong_location: { label: "Ubicación incorrecta", mark: "Marcación registrada", icon: FiMapPin },
  field_operation_adjustment: { label: "Ajuste operación en campo", mark: "Operación en campo", icon: FiMapPin },
  client_visit_adjustment: { label: "Ajuste visita a cliente", mark: "Visita a cliente", icon: FiMapPin },
  offline_sync_adjustment: { label: "Ajuste sincronización offline", mark: "Marcación sin conexión", icon: FiRefreshCw },
};
const typeMeta = (type) => TYPE_META[type] || { label: type || "Regularización", mark: "Marcación", icon: FiClock };

const STATUS_META = {
  applied: { label: "Aplicada", icon: FiCheckCircle, cls: "bg-blue-50 text-blue-700" },
  approved: { label: "Aprobada", icon: FiCheckCircle, cls: "bg-emerald-50 text-emerald-700" },
  rejected: { label: "Rechazada", icon: FiXCircle, cls: "bg-red-50 text-red-700" },
  cancelled: { label: "Cancelada", icon: FiX, cls: "bg-slate-100 text-slate-600" },
};

const dateOnly = (value) => {
  const raw = String(value || "").trim();
  return raw.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || raw;
};
const fmtDate = (v) => {
  if (!v) return "--";
  const d = new Date(`${dateOnly(v)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short" });
};
const fmtTime = (v) => {
  if (!v) return "--:--";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "--:--" : d.toLocaleTimeString("es-EC", { hour: "2-digit", minute: "2-digit", hour12: false });
};
const initials = (name = "") =>
  String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";

const TYPE_OPTIONS = [{ value: "", label: "Todos los tipos" }, ...Object.entries(TYPE_META).map(([value, m]) => ({ value, label: m.label }))];

const listMotion = (reduce) => ({
  hidden: {},
  show: { transition: { staggerChildren: reduce ? 0 : 0.04 } },
});
const itemMotion = (reduce) => ({
  hidden: reduce ? {} : { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0 },
});

function Avatar({ name, tone = "bg-slate-100 text-slate-600" }) {
  return (
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tone}`}>
      {initials(name)}
    </span>
  );
}

function EmptyState({ title, description }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <IconIllustration icon={FiCheckCircle} accents={[FiLogIn, FiLogOut]} tone="emerald" size="sm" />
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="max-w-sm text-xs text-slate-500">{description}</p>
    </div>
  );
}

function Observation({ text }) {
  if (!text) return null;
  return (
    <p className="flex gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
      <FiMessageSquare className="mt-0.5 shrink-0 text-slate-400" size={13} />
      <span className="italic">“{text}”</span>
    </p>
  );
}

function StatCard({ icon: Icon, label, value, tone, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${active ? "border-blue-500 bg-white shadow-sm ring-2 ring-blue-100" : "border-transparent bg-white/70 hover:bg-white"}`}
    >
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon size={18} /></span>
      <span>
        <motion.span key={value} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="block text-xl font-semibold text-slate-900">
          {value}
        </motion.span>
        <span className="block text-[11px] font-medium text-slate-500">{label}</span>
      </span>
    </button>
  );
}

function PersonLine({ name, cargo, department, email }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold text-slate-900">{name || email}</p>
      <p className="truncate text-xs text-slate-500">
        {cargo || "Sin cargo"}{department ? ` · ${department}` : ""}
      </p>
    </div>
  );
}

export default function GeneralRegularizationsModal({ open, onClose }) {
  const reduce = useReducedMotion();
  const [filters, setFilters] = useState({ search: "", startDate: "", endDate: "", regularizationType: "" });
  const [tab, setTab] = useState("entradas");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const [selectedEntries, setSelectedEntries] = useState({});
  const [selectedFormal, setSelectedFormal] = useState({});
  const [entryTimes, setEntryTimes] = useState({});

  const load = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const res = await getAttendanceRegularizationsPanel(filters);
      const next = res?.data || null;
      setData(next);
      const times = {};
      (next?.pending_entry_regularizations || []).forEach((row) => {
        times[`${row.user_id}:${dateOnly(row.date)}`] = row.entry_time ? fmtTime(row.entry_time) : "09:00";
      });
      setEntryTimes(times);
      setSelectedEntries({});
      setSelectedFormal({});
    } catch (err) {
      toast.error(err?.response?.data?.message || "No se pudo cargar la regularización general.");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [filters, open]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const pendingEntries = data?.pending_entry_regularizations || [];
  const formalRegs = data?.formal_regularizations || [];
  const historyRegs = data?.regularization_history || [];
  const exitCount = formalRegs.filter((r) => r.regularization_type === "missing_clock_out").length;
  const entryKey = (row) => `${row.user_id}:${dateOnly(row.date)}`;
  const selectedEntryRows = pendingEntries.filter((row) => selectedEntries[entryKey(row)]);
  const selectedFormalRows = formalRegs.filter((row) => selectedFormal[row.id]);
  const busy = Boolean(busyKey);

  const applyEntries = async (rows, key) => {
    setBusyKey(key);
    let ok = 0;
    let fail = 0;
    for (const row of rows) {
      try {
        await applyEntryRegularization({ userId: row.user_id, date: dateOnly(row.date), entryTime: entryTimes[entryKey(row)] || "09:00" });
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setBusyKey(null);
    if (ok) toast.success(`${ok} entrada(s) regularizada(s).`);
    if (fail) toast.error(`${fail} no se pudieron aplicar.`);
    await load();
  };

  const transition = async (rows, status, key) => {
    setBusyKey(key);
    let ok = 0;
    let fail = 0;
    for (const row of rows) {
      try {
        await transitionAttendanceRegularization(row.id, { status });
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setBusyKey(null);
    if (ok) toast.success(`${ok} solicitud(es) ${status === "approved" ? "aprobada(s)" : "rechazada(s)"}.`);
    if (fail) toast.error(`${fail} no se pudieron actualizar.`);
    await load();
  };

  const tabs = [
    { key: "entradas", label: "Entradas", count: pendingEntries.length, icon: FiLogIn },
    { key: "solicitudes", label: "Salidas y otras", count: formalRegs.length, icon: FiLogOut },
    { key: "historial", label: "Historial", count: historyRegs.length, icon: FiClock },
  ];

  const toggleAll = (rows, selected, setSelected, keyOf) => {
    const all = rows.length > 0 && rows.every((r) => selected[keyOf(r)]);
    setSelected(all ? {} : Object.fromEntries(rows.map((r) => [keyOf(r), true])));
  };

  const BulkBar = ({ rows, selected, setSelected, keyOf, children }) => (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-slate-100 bg-white/95 px-4 py-2.5 backdrop-blur">
      <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
        <input
          type="checkbox"
          checked={rows.length > 0 && rows.every((r) => selected[keyOf(r)])}
          onChange={() => toggleAll(rows, selected, setSelected, keyOf)}
          className="h-4 w-4 rounded border-slate-300"
        />
        Seleccionar todas
      </label>
      <div className="ml-auto flex flex-wrap gap-2">{children}</div>
    </div>
  );

  const actionBtn = "inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition active:scale-[0.97] disabled:opacity-50";

  return (
    <Modal open={open} onClose={() => !busy && onClose?.()} title="Regularización general" maxWidth="max-w-6xl">
      <div className="space-y-4">
        {/* Cabecera ilustrada + contadores */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-100 via-sky-50 to-amber-50 p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <div className="flex items-center gap-3 lg:w-72">
              <IconIllustration icon={FiClock} accents={[FiLogIn, FiLogOut, FiCheck]} tone="sky" size="sm" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Marcaciones por corregir</p>
                <p className="text-xs text-slate-600">Revisa la observación y la hora que pide cada colaborador.</p>
              </div>
            </div>
            <div className="grid flex-1 grid-cols-2 gap-2 lg:grid-cols-4">
              <StatCard icon={FiLogIn} label="Entradas pendientes" value={pendingEntries.length} tone="bg-amber-100 text-amber-700" active={tab === "entradas"} onClick={() => setTab("entradas")} />
              <StatCard icon={FiLogOut} label="Salidas olvidadas" value={exitCount} tone="bg-orange-100 text-orange-700" active={false} onClick={() => setTab("solicitudes")} />
              <StatCard icon={FiFilter} label="Solicitudes formales" value={formalRegs.length} tone="bg-sky-100 text-sky-700" active={tab === "solicitudes"} onClick={() => setTab("solicitudes")} />
              <StatCard icon={FiClock} label="Procesadas" value={historyRegs.length} tone="bg-slate-200 text-slate-700" active={tab === "historial"} onClick={() => setTab("historial")} />
            </div>
          </div>
        </section>

        {/* Filtros */}
        <section className="grid gap-2 rounded-2xl border border-slate-200 p-3 sm:grid-cols-[1.4fr_1fr_1fr_1.2fr_auto]">
          <label className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 focus-within:border-blue-500">
            <FiSearch size={14} className="text-slate-400" />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters((p) => ({ ...p, search: e.target.value }))}
              placeholder="Nombre, correo, cargo o cédula"
              className="w-full bg-transparent text-sm outline-none"
              aria-label="Buscar colaborador"
            />
          </label>
          <input type="date" aria-label="Desde" value={filters.startDate} onChange={(e) => setFilters((p) => ({ ...p, startDate: e.target.value }))} className="h-10 rounded-xl border border-slate-200 px-3 text-sm" />
          <input type="date" aria-label="Hasta" value={filters.endDate} onChange={(e) => setFilters((p) => ({ ...p, endDate: e.target.value }))} className="h-10 rounded-xl border border-slate-200 px-3 text-sm" />
          <select aria-label="Tipo de solicitud" value={filters.regularizationType} onChange={(e) => setFilters((p) => ({ ...p, regularizationType: e.target.value }))} className="h-10 rounded-xl border border-slate-200 px-3 text-sm">
            {TYPE_OPTIONS.map((o) => <option key={o.value || "all"} value={o.value}>{o.label}</option>)}
          </select>
          <button type="button" onClick={load} disabled={loading || busy} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <FiRefreshCw size={13} className={loading ? "animate-spin" : ""} /> Actualizar
          </button>
        </section>

        {/* Pestanas */}
        <nav className="flex gap-1 rounded-2xl bg-slate-100 p-1" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className="relative flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 sm:text-sm"
            >
              {tab === t.key && (
                <motion.span layoutId="reg-tab" className="absolute inset-0 rounded-xl bg-white shadow-sm" transition={{ type: "spring", stiffness: 400, damping: 32 }} />
              )}
              <span className={`relative flex items-center gap-2 ${tab === t.key ? "text-slate-900" : ""}`}>
                <t.icon size={14} />
                {t.label}
                <span className={`rounded-full px-1.5 text-[10px] ${t.count ? "bg-blue-600 text-white" : "bg-slate-200 text-slate-500"}`}>{t.count}</span>
              </span>
            </button>
          ))}
        </nav>

        <div className="min-h-[320px] overflow-hidden rounded-2xl border border-slate-200">
          {loading ? (
            <div className="flex h-72 items-center justify-center"><FiRefreshCw className="animate-spin text-slate-300" size={22} /></div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={tab}
                initial={reduce ? false : { opacity: 0, x: 12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reduce ? undefined : { opacity: 0, x: -12 }}
                transition={{ duration: 0.2 }}
                className="max-h-[58dvh] overflow-y-auto"
              >
                {tab === "entradas" && (
                  pendingEntries.length === 0 ? (
                    <EmptyState title="Sin entradas pendientes" description="Nadie ha pedido regularizar su entrada con los filtros actuales." />
                  ) : (
                    <>
                      <BulkBar rows={pendingEntries} selected={selectedEntries} setSelected={setSelectedEntries} keyOf={entryKey}>
                        <button type="button" disabled={!selectedEntryRows.length || busy} onClick={() => applyEntries(selectedEntryRows, "bulk-entries")} className={`${actionBtn} bg-blue-600 text-white hover:bg-blue-700`}>
                          {busyKey === "bulk-entries" ? <FiRefreshCw className="animate-spin" size={13} /> : <FiCheck size={13} />}
                          Aplicar seleccionadas ({selectedEntryRows.length})
                        </button>
                      </BulkBar>
                      <motion.ul variants={listMotion(reduce)} initial="hidden" animate="show" className="divide-y divide-slate-100">
                        {pendingEntries.map((row) => {
                          const key = entryKey(row);
                          return (
                            <motion.li key={key} variants={itemMotion(reduce)} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center">
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <input type="checkbox" aria-label={`Seleccionar ${row.fullname}`} checked={Boolean(selectedEntries[key])} onChange={(e) => setSelectedEntries((p) => ({ ...p, [key]: e.target.checked }))} className="mt-3 h-4 w-4 rounded border-slate-300" />
                                <Avatar name={row.fullname} tone="bg-amber-100 text-amber-800" />
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <PersonLine name={row.fullname} cargo={row.cargo} department={row.department_name} email={row.email} />
                                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700"><FiLogIn size={11} /> Entrada · {fmtDate(row.date)}</span>
                                  </div>
                                  <Observation text={row.reason} />
                                  {row.request_created_at && <p className="text-[11px] text-slate-400">Solicitada a las {fmtTime(row.request_created_at)}</p>}
                                </div>
                              </div>
                              <div className="flex items-end gap-2 pl-[4.25rem] lg:pl-0">
                                <label className="flex flex-col gap-1">
                                  <span className="text-[11px] font-semibold text-slate-500">Hora de entrada</span>
                                  <input type="time" value={entryTimes[key] || "09:00"} onChange={(e) => setEntryTimes((p) => ({ ...p, [key]: e.target.value }))} className="h-10 rounded-xl border border-slate-200 px-3 font-mono text-sm" />
                                </label>
                                <button type="button" disabled={busy} onClick={() => applyEntries([row], key)} className={`${actionBtn} h-10 bg-emerald-600 text-white hover:bg-emerald-700`}>
                                  {busyKey === key ? <FiRefreshCw className="animate-spin" size={13} /> : <FiCheck size={13} />} Aplicar
                                </button>
                              </div>
                            </motion.li>
                          );
                        })}
                      </motion.ul>
                    </>
                  )
                )}

                {tab === "solicitudes" && (
                  formalRegs.length === 0 ? (
                    <EmptyState title="Sin solicitudes pendientes" description="No hay salidas olvidadas ni otras solicitudes por revisar." />
                  ) : (
                    <>
                      <BulkBar rows={formalRegs} selected={selectedFormal} setSelected={setSelectedFormal} keyOf={(r) => r.id}>
                        <button type="button" disabled={!selectedFormalRows.length || busy} onClick={() => transition(selectedFormalRows, "approved", "bulk-approve")} className={`${actionBtn} bg-emerald-600 text-white hover:bg-emerald-700`}>
                          <FiCheck size={13} /> Aprobar ({selectedFormalRows.length})
                        </button>
                        <button type="button" disabled={!selectedFormalRows.length || busy} onClick={() => transition(selectedFormalRows, "rejected", "bulk-reject")} className={`${actionBtn} border border-red-200 bg-white text-red-600 hover:bg-red-50`}>
                          <FiX size={13} /> Rechazar ({selectedFormalRows.length})
                        </button>
                      </BulkBar>
                      <motion.ul variants={listMotion(reduce)} initial="hidden" animate="show" className="divide-y divide-slate-100">
                        {formalRegs.map((row) => {
                          const meta = typeMeta(row.regularization_type);
                          const isExit = row.regularization_type === "missing_clock_out";
                          return (
                            <motion.li key={row.id} variants={itemMotion(reduce)} className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center">
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <input type="checkbox" aria-label={`Seleccionar ${row.affected_name}`} checked={Boolean(selectedFormal[row.id])} onChange={(e) => setSelectedFormal((p) => ({ ...p, [row.id]: e.target.checked }))} className="mt-3 h-4 w-4 rounded border-slate-300" />
                                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${isExit ? "bg-orange-100 text-orange-700" : "bg-sky-100 text-sky-700"}`}><meta.icon size={17} /></span>
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <PersonLine name={row.affected_name} cargo={row.cargo} department={row.department_name} email={row.affected_email} />
                                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${isExit ? "bg-orange-50 text-orange-700" : "bg-sky-50 text-sky-700"}`}>{meta.label} · {fmtDate(row.attendance_date)}</span>
                                  </div>
                                  <Observation text={row.reason} />
                                  {row.requester_name && row.requester_name !== row.affected_name && (
                                    <p className="flex items-center gap-1 text-[11px] text-slate-400"><FiUser size={11} /> Solicitada por {row.requester_name}</p>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 pl-[4.25rem] lg:pl-0">
                                <div className="rounded-xl bg-slate-50 px-3 py-2 text-center">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{meta.mark}</p>
                                  <p className="font-mono text-base font-semibold text-slate-900">{fmtTime(row.requested_timestamp)}</p>
                                </div>
                                <button type="button" disabled={busy} onClick={() => transition([row], "approved", `ap-${row.id}`)} title={isExit ? "Aprueba y registra la salida" : "Aprobar"} className={`${actionBtn} h-10 bg-emerald-600 text-white hover:bg-emerald-700`}>
                                  {busyKey === `ap-${row.id}` ? <FiRefreshCw className="animate-spin" size={13} /> : <FiCheck size={13} />} Aprobar
                                </button>
                                <button type="button" disabled={busy} onClick={() => transition([row], "rejected", `rj-${row.id}`)} aria-label="Rechazar" className={`${actionBtn} h-10 border border-red-200 bg-white text-red-600 hover:bg-red-50`}>
                                  {busyKey === `rj-${row.id}` ? <FiRefreshCw className="animate-spin" size={13} /> : <FiX size={13} />}
                                </button>
                              </div>
                            </motion.li>
                          );
                        })}
                      </motion.ul>
                    </>
                  )
                )}

                {tab === "historial" && (
                  historyRegs.length === 0 ? (
                    <EmptyState title="Aún no hay historial" description="Aquí aparecerán las regularizaciones que Talento Humano procese." />
                  ) : (
                    <motion.ol variants={listMotion(reduce)} initial="hidden" animate="show" className="relative space-y-1 px-4 py-4">
                      <span className="absolute bottom-6 left-[2.15rem] top-6 w-px bg-slate-200" aria-hidden="true" />
                      {historyRegs.map((row) => {
                        const status = STATUS_META[row.status] || STATUS_META.cancelled;
                        const meta = typeMeta(row.regularization_type);
                        const processedAt = row.applied_at || row.approved_at || row.rejected_at || row.cancelled_at || row.updated_at;
                        return (
                          <motion.li key={row.id} variants={itemMotion(reduce)} className="relative flex gap-3 rounded-xl px-1 py-2 hover:bg-slate-50">
                            <span className={`relative z-[1] flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-4 ring-white ${status.cls}`}><status.icon size={15} /></span>
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-slate-900">{row.affected_name || row.affected_email}</span>
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${status.cls}`}>{status.label}</span>
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500"><meta.icon size={11} /> {meta.label} · {fmtDate(row.attendance_date)}</span>
                              </div>
                              <Observation text={row.reason} />
                              <p className="text-[11px] text-slate-400">
                                Procesada {fmtDate(processedAt)} · {fmtTime(processedAt)}
                                {row.approver_name ? ` · por ${row.approver_name}` : ""}
                                {row.requested_timestamp ? ` · hora solicitada ${fmtTime(row.requested_timestamp)}` : ""}
                              </p>
                            </div>
                          </motion.li>
                        );
                      })}
                    </motion.ol>
                  )
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>
    </Modal>
  );
}
