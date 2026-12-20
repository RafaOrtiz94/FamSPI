import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { FiAlertTriangle, FiChevronDown, FiDroplet, FiNavigation, FiRefreshCw } from "react-icons/fi";
import { getMyWeeklyFuel } from "../../api/attendanceApi";

/*
 * Combustible de la semana (lunes a domingo) para quien hace salidas operacionales con vehiculo personal.
 * Muestra el valor que FAM reconoce (km x L/100 km x precio del galon), lo ya facturado y cuanto falta,
 * para que el colaborador sepa por cuanto pedir la factura. La salida en curso aun no cuenta: su km final
 * se conoce al cerrarla. Se vuelve a pedir cuando cambia la salida (refreshKey), al volver a la pestana y
 * cada 2 minutos.
 */
const money = (v) => `$${Number(v || 0).toLocaleString("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v, d = 2) => Number(v || 0).toLocaleString("es-EC", { maximumFractionDigits: d });
const dayLabel = (iso) => {
  if (!iso) return "";
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("es-EC", { weekday: "short", day: "numeric", month: "short" });
};
const REFRESH_MS = 120000;

export default function WeeklyFuelCard({ refreshKey }) {
  const reduce = useReducedMotion();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getMyWeeklyFuel());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => {
    const timer = setInterval(load, REFRESH_MS);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => { clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [load]);

  if (loading) return <div className="mt-3 h-24 animate-pulse rounded-2xl bg-slate-100" />;
  if (failed && !data) return null;
  if (!data?.applies) return null;

  const counted = data.exits.filter((e) => e.amount !== null);
  const fade = reduce ? {} : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.3 } };

  return (
    <motion.section {...fade} className="mt-3 overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-white" aria-label="Combustible de la semana">
      <div className="flex items-start gap-3 p-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700"><FiDroplet size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Combustible de la semana</p>
          <p className="text-xs text-slate-600">{dayLabel(data.week_start)} al {dayLabel(data.week_end)} · vehículo personal</p>
        </div>
        <button type="button" onClick={load} aria-label="Actualizar combustible" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-amber-50 active:scale-95">
          <FiRefreshCw size={15} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 px-4">
        <div className="rounded-xl border border-amber-100 bg-white p-3">
          <p className="text-xs text-slate-600">Valor calculado</p>
          <p className="text-xl font-semibold text-slate-900">{money(data.budget)}</p>
          <p className="text-xs text-slate-600">{num(data.gallons, 3)} gal · {num(data.km)} km</p>
        </div>
        <div className="rounded-xl border border-emerald-100 bg-white p-3">
          <p className="text-xs text-slate-600">Te falta facturar</p>
          <p className="text-xl font-semibold text-emerald-700">{money(data.remaining)}</p>
          <p className="text-xs text-slate-600">
            {data.invoices_total > data.recognized
              ? `Cargaste ${money(data.invoices_total)}, se reconocen ${money(data.recognized)}`
              : `Ya cargaste ${money(data.recognized)}`}
          </p>
        </div>
      </div>

      <p className="px-4 pt-2 text-xs text-slate-600">
        {data.remaining > 0 ? (
          <>Pide la factura de combustible por hasta <strong className="text-slate-800">{money(data.remaining)}</strong> y súbela en una salida de esta semana. Lo que exceda no se paga.</>
        ) : data.budget > 0 ? (
          "Ya cubriste el combustible calculado de esta semana: otra factura no se paga hasta que cierres más salidas."
        ) : (
          "Aún no hay combustible calculado esta semana: se suma cuando cierres una salida con vehículo personal."
        )}
      </p>

      {data.in_progress && (
        <div className="mx-4 mt-3 flex gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs text-sky-800">
          <FiNavigation size={14} className="mt-0.5 shrink-0" />
          <span>
            Tu salida en curso{data.in_progress.destination ? ` (${data.in_progress.destination})` : ""} <strong>todavía no cuenta</strong>: se suma cuando la cierres con el km final. Si cargas gasolina ahora, guarda la factura y súbela después de cerrarla.
          </span>
        </div>
      )}

      {data.missing_price > 0 && (
        <div className="mx-4 mt-3 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800">
          <FiAlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{data.missing_price === 1 ? "1 salida no tiene" : `${data.missing_price} salidas no tienen`} precio del galón vigente: no suma hasta que Finanzas lo registre.</span>
        </div>
      )}

      {data.exits.length > 0 && (
        <div className="mt-3 border-t border-amber-100">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex min-h-[44px] w-full items-center justify-between px-4 text-xs font-semibold text-slate-700 transition hover:bg-amber-50/60"
          >
            <span>{counted.length === 1 ? "1 salida cuenta esta semana" : `${counted.length} salidas cuentan esta semana`}</span>
            <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduce ? 0 : 0.2 }}><FiChevronDown size={15} /></motion.span>
          </button>
          <AnimatePresence initial={false}>
            {open && (
              <motion.ul
                initial={reduce ? false : { height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={reduce ? undefined : { height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="divide-y divide-amber-100 overflow-hidden"
              >
                {data.exits.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800">{dayLabel(e.visit_date)} · {e.destination}</p>
                      <p className="text-xs text-slate-600">
                        {num(e.km)} km · {num(e.consumption_l_100km, 1)} L/100 km{e.gallons !== null ? ` · ${num(e.gallons, 3)} gal` : ""}{e.fuel_type_label ? ` ${e.fuel_type_label}` : ""}
                      </p>
                    </div>
                    <span className={`shrink-0 text-xs font-semibold ${e.amount === null ? "text-amber-700" : "text-slate-900"}`}>
                      {e.amount === null ? "Sin precio" : money(e.amount)}
                    </span>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>
      )}
      {!data.exits.length && <div className="h-4" />}
    </motion.section>
  );
}
