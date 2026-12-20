import React, { useEffect, useMemo, useState } from "react";
import { FiAlertCircle, FiClock, FiDownload, FiLoader } from "react-icons/fi";
import { Link } from "react-router-dom";
import { getConsumableLeadTimes } from "../../../core/api/consumableFilesApi";
import { EmptyIllustrated } from "../../../core/ui/components/PageKit";

const MILESTONES = [
  { key: "created", label: "Pedido creado" },
  { key: "submitted", label: "Pedido enviado" },
  { key: "approved", label: "Pedido aprobado" },
  { key: "egreso", label: "Egreso" },
  { key: "dispatched", label: "Despachado por logística" },
  { key: "received", label: "Entregado al cliente" },
];
const PRESETS = [
  { label: "Pedido → entrega", from: "created", to: "received" },
  { label: "Pedido → despacho", from: "created", to: "dispatched" },
  { label: "Egreso → despacho", from: "egreso", to: "dispatched" },
  { label: "Aprobación → egreso", from: "approved", to: "egreso" },
];
const GROUPS = [
  { key: "client", label: "Cliente" },
  { key: "file", label: "Expediente" },
  { key: "requester", label: "Solicitante" },
  { key: "month", label: "Mes" },
  { key: "none", label: "Sin agrupar" },
];
const today = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - 5 * 3600 * 1000 - n * 86400000).toISOString().slice(0, 10);
const d = (v) => (v == null ? "—" : `${Number(v).toLocaleString("es-EC", { maximumFractionDigits: 1 })} d`);
const fmtDate = (v) => (v ? new Date(v).toLocaleString("es-EC", { timeZone: "America/Guayaquil", dateStyle: "short", timeStyle: "short" }) : "—");
const labelOf = (key) => MILESTONES.find((m) => m.key === key)?.label || key;
const dayLabel = (v) => new Date(`${v}T12:00:00Z`).toLocaleDateString("es-EC", { dateStyle: "short" });
const field = "min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm";

const toCsv = (data) => {
  const head = ["Pedido", "Expediente", "Cliente", "Solicitante", labelOf(data.from.key), labelOf(data.to.key), "Dias", "Estado"];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const body = data.items.map((i) => [i.order_number ?? i.order_id, i.process_name, i.client_name, i.requester_name, fmtDate(i.start_at),
    i.end_at ? fmtDate(i.end_at) : "", String(i.days).replace(".", ","), i.done ? "Terminado" : "Sin terminar"].map(esc).join(";"));
  return `﻿${[head.map(esc).join(";"), ...body].join("\n")}`;
};

/** Informe de tiempos de consumibles armado por el usuario: desde que hito, hasta cual, en que fechas y como agrupar. */
const ConsumableLeadTimesView = () => {
  const [q, setQ] = useState({ from: "created", to: "received", date_from: daysAgo(90), date_to: today(), group_by: "client" });
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const invalid = MILESTONES.findIndex((m) => m.key === q.from) >= MILESTONES.findIndex((m) => m.key === q.to);

  useEffect(() => {
    if (invalid) return undefined;
    let alive = true;
    setLoading(true);
    setError("");
    getConsumableLeadTimes(q)
      .then((res) => { if (alive) setData(res); })
      .catch((e) => { if (alive) setError(e?.response?.data?.message || "No se pudo calcular el informe. Intenta de nuevo."); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [q, invalid]);

  const set = (patch) => setQ((prev) => ({ ...prev, ...patch }));
  const items = useMemo(() => {
    const list = data?.items || [];
    return showAll ? list : [...list].sort((a, b) => b.days - a.days).slice(0, 15);
  }, [data, showAll]);
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(data)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `tiempos_${q.from}_${q.to}_${q.date_from}_${q.date_to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const s = data?.summary;

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm text-slate-600">Elige desde qué paso y hasta cuál medir. Los días son corridos; el egreso usa la fecha real de Silver cuando el egreso vino de allí.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {PRESETS.map((p) => {
            const active = q.from === p.from && q.to === p.to;
            return (
              <button key={p.label} type="button" onClick={() => set({ from: p.from, to: p.to })}
                className={`min-h-10 rounded-xl border px-3 text-sm font-semibold ${active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">Desde
            <select className={field} value={q.from} onChange={(e) => set({ from: e.target.value })}>
              {MILESTONES.slice(0, -1).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">Hasta
            <select className={field} value={q.to} onChange={(e) => set({ to: e.target.value })}>
              {MILESTONES.slice(1).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">Inicio entre
            <input type="date" className={field} value={q.date_from} max={q.date_to} onChange={(e) => e.target.value && set({ date_from: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">y
            <input type="date" className={field} value={q.date_to} min={q.date_from} max={today()} onChange={(e) => e.target.value && set({ date_to: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-700">Agrupar por
            <select className={field} value={q.group_by} onChange={(e) => set({ group_by: e.target.value })}>
              {GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
            </select>
          </label>
        </div>
        {invalid && <p className="mt-2 text-sm text-rose-700">El paso «Desde» tiene que ser anterior a «Hasta».</p>}
      </div>

      {error && <p className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {invalid ? null : loading && !data ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100" />)}</div>
      ) : error ? null : !s?.orders ? (
        <EmptyIllustrated icon={FiClock} tone="sky" title="Sin pedidos en ese rango" description="Amplía las fechas o cambia el paso de inicio." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ["Promedio", d(s.avg_days), `${s.completed} pedido(s) terminados`],
              ["Mediana", d(s.median_days), "la mitad tardó menos"],
              ["9 de cada 10", d(s.p90_days), `máximo ${d(s.max_days)}`],
              ["Sin terminar", s.open, s.oldest_open_days ? `el más antiguo lleva ${d(s.oldest_open_days)}` : "ninguno"],
            ].map(([label, value, hint]) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{label}</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">{value}</p>
                <p className="text-xs text-slate-600">{hint}</p>
              </div>
            ))}
          </div>
          <p className="flex items-center gap-2 text-sm text-slate-700">
            <FiClock size={14} aria-hidden="true" /> {labelOf(data.from.key)} → {labelOf(data.to.key)} · inicio entre {dayLabel(data.date_from)} y {dayLabel(data.date_to)} · {s.orders} pedido(s)
          </p>

          {data.groups.length > 0 && (
            <ul className="flex flex-col divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white sm:hidden">
              {data.groups.map((g) => (
                <li key={g.label} className="px-4 py-3">
                  <p className="text-sm font-semibold text-slate-800">{g.label}</p>
                  <p className="mt-1 text-xs tabular-nums text-slate-600">
                    {g.orders} pedido(s) · promedio <span className="font-semibold text-slate-900">{d(g.avg_days)}</span> · mediana {d(g.median_days)} · máx. {d(g.max_days)}
                  </p>
                  {g.open > 0 && <p className="text-xs text-amber-700">{g.open} sin terminar (el más antiguo {d(g.oldest_open_days)})</p>}
                </li>
              ))}
            </ul>
          )}
          {data.groups.length > 0 && (
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white sm:block">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">{GROUPS.find((g) => g.key === data.group_by)?.label}</th>
                    <th className="px-3 py-2 text-right">Pedidos</th><th className="px-3 py-2 text-right">Promedio</th>
                    <th className="px-3 py-2 text-right">Mediana</th><th className="px-3 py-2 text-right">Máximo</th><th className="px-3 py-2 text-right">Sin terminar</th>
                  </tr>
                </thead>
                <tbody>
                  {data.groups.map((g) => (
                    <tr key={g.label} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="px-3 py-2 text-slate-800">{g.label}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{g.orders}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">{d(g.avg_days)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{d(g.median_days)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{d(g.max_days)}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${g.open ? "text-amber-700" : ""}`}>{g.open ? `${g.open} (${d(g.oldest_open_days)})` : "0"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-col gap-2 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-base font-semibold text-slate-900">{showAll ? "Todos los pedidos" : "Los 15 más lentos"}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setShowAll((v) => !v)} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  {showAll ? "Ver solo los más lentos" : `Ver los ${data.items.length}`}
                </button>
                <button type="button" onClick={download} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                  <FiDownload size={14} /> Descargar CSV
                </button>
              </div>
            </div>
            <ul className="divide-y divide-slate-100">
              {items.map((i) => (
                <li key={i.order_id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <Link className="text-sm font-semibold text-blue-700 hover:underline" to={`/dashboard/purchases/workspace/consumibles?tab=files&file=${i.file_id}`}>
                      {i.process_name} · pedido #{i.order_number ?? i.order_id}
                    </Link>
                    <p className="text-xs text-slate-600">{i.client_name} · {i.requester_name} · {fmtDate(i.start_at)} → {i.end_at ? fmtDate(i.end_at) : "sin terminar"}</p>
                  </div>
                  <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums ${i.done ? "border-sky-100 bg-white text-slate-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                    {!i.done && <FiAlertCircle size={12} aria-hidden="true" />}{d(i.days)}{i.done ? "" : " y contando"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {loading && <p className="flex items-center gap-2 text-xs text-slate-600"><FiLoader className="animate-spin" size={12} /> Actualizando...</p>}
        </>
      )}
    </section>
  );
};

export default ConsumableLeadTimesView;
