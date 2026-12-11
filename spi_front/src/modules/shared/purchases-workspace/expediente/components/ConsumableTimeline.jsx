import React, { useState } from "react";
import { FiChevronDown, FiChevronRight, FiClock, FiLoader } from "react-icons/fi";
import { getConsumableFileTimeline } from "../../../../../core/api/consumableFilesApi";
import { fmtQty } from "../../../consumables/UnitEquivalence";

const LABELS = {
  file_created: "Expediente creado",
  file_registered: "Expediente registrado",
  file_cancelled: "Expediente cancelado",
  order_submitted: "Pedido enviado",
  order_approved: "Pedido aprobado",
  order_cancelled: "Pedido cancelado",
  order_cancel_requested: "Cancelacion solicitada",
  order_cancel_rejected: "Cancelacion rechazada",
  dispatch: "Despacho registrado",
  egreso: "Egreso registrado (backoffice)",
  shipped: "Despachado por logistica",
  egreso_returned: "Egreso devuelto por logistica",
  swap_requested: "Canje solicitado",
  swap_approved: "Canje aprobado",
  swap_rejected: "Canje rechazado",
  swap_cancelled: "Canje cancelado",
  dispatch_invoiced: "Egreso facturado",
  receipt_received: "Cliente confirmo la recepcion",
  receipt_discrepancy: "Cliente reporto una diferencia",
  receipt_replenish: "Diferencia: se repone",
  receipt_closed: "Diferencia cerrada",
  price_changed: "Precio actualizado",
  catalog_linked: "Item enlazado con el catalogo",
};

const DOT = {
  dispatch: "bg-teal-500",
  egreso: "bg-action-blue",
  shipped: "bg-teal-500",
  egreso_returned: "bg-alert-red",
  file_cancelled: "bg-red-500",
  order_cancelled: "bg-red-500",
  order_cancel_requested: "bg-amber-400",
  order_cancel_rejected: "bg-slate-400",
  swap_rejected: "bg-red-500",
  swap_approved: "bg-emerald-500",
  order_approved: "bg-emerald-500",
  dispatch_invoiced: "bg-action-blue",
  receipt_received: "bg-emerald-500",
  receipt_discrepancy: "bg-red-500",
  receipt_replenish: "bg-amber-500",
  receipt_closed: "bg-slate-400",
  price_changed: "bg-violet-500",
  catalog_linked: "bg-sky-500",
};

const fmt = fmtQty;

/** Historial del expediente (solo lectura); se carga al abrirlo para no sumar peticiones. */
const ConsumableTimeline = ({ fileId }) => {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState(null);
  const [error, setError] = useState(null);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || events) return;
    try {
      setEvents(await getConsumableFileTimeline(fileId));
    } catch (loadError) {
      setError(loadError?.response?.data?.message || "No se pudo cargar el historial");
    }
  };

  return (
    <section className="rounded-2xl border border-soft-border bg-white p-5 shadow-ambient">
      <button type="button" onClick={toggle} className="flex w-full items-center gap-2 text-left" aria-expanded={open}>
        <FiClock className="text-action-blue" size={16} />
        <h4 className="flex-1 text-base font-semibold text-ink-slate">Historial del expediente</h4>
        {open ? <FiChevronDown size={16} /> : <FiChevronRight size={16} />}
      </button>
      {open && (
        <div className="mt-4">
          {error && <p className="text-sm text-alert-red">{error}</p>}
          {!error && !events && <FiLoader className="animate-spin text-warm-ash" />}
          {events && !events.length && <p className="text-sm text-warm-ash">Sin eventos.</p>}
          {events && events.length > 0 && (
            <ol className="relative space-y-3 border-l border-soft-border pl-5">
              {events.map((event, index) => (
                <li key={`${event.type}-${event.at}-${index}`} className="relative">
                  <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ${DOT[event.type] || "bg-slate-400"}`} />
                  <p className="text-sm font-medium text-ink-slate">
                    {LABELS[event.type] || event.type}
                    {event.detail && <span className="font-normal text-warm-ash"> · {event.detail}</span>}
                    {event.units ? <span className="font-normal text-warm-ash"> · {fmt(event.units)} u</span> : null}
                  </p>
                  <p className="text-xs text-warm-ash">
                    {new Date(event.at).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" })}
                    {event.actor && ` · ${event.actor}`}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
};

export default ConsumableTimeline;
