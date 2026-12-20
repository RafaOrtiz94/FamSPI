import React from "react";
import { motion } from "framer-motion";
import {
  FiAlertTriangle, FiArchive, FiCalendar, FiCheckSquare, FiClock, FiDollarSign, FiEdit3, FiFileText, FiInbox, FiRepeat, FiSend, FiTag, FiTruck,
} from "react-icons/fi";

const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

// Cada rol ve solo su bloque (el backend ya filtra). warnIf resalta lo que requiere accion.
const BLOCKS = {
  logistics: [
    { key: "orders_to_dispatch", label: "Egresos por despachar", icon: FiTruck, warnIf: (v) => v > 0 },
    { key: "oldest_waiting_days", label: "Dias del egreso mas antiguo sin despachar", icon: FiClock, suffix: " d", warnIf: (v) => v > 3 },
    { key: "dispatches_month", label: "Despachos del mes", icon: FiSend },
    { key: "receipts_pending", label: "Recepciones sin confirmar", icon: FiInbox, warnIf: (v) => v > 0 },
    { key: "receipts_discrepancy", label: "Diferencias (30 d)", icon: FiAlertTriangle, warnIf: (v) => v > 0 },
  ],
  billing: [
    { key: "orders_to_egress", label: "Pedidos por egresar", icon: FiFileText, warnIf: (v) => v > 0 },
    { key: "oldest_egress_days", label: "Dias del pedido mas antiguo sin egresar", icon: FiClock, suffix: " d", warnIf: (v) => v > 1 },
    { key: "invoiced_month", label: "Facturados del mes", icon: FiCheckSquare },
  ],
  operations: [
    { key: "extras_pending", label: "Excedentes por revisar", icon: FiAlertTriangle, warnIf: (v) => v > 0 },
    { key: "swaps_pending", label: "Canjes por revisar", icon: FiRepeat, warnIf: (v) => v > 0 },
    { key: "value_month", label: "Valor despachado del mes", icon: FiDollarSign, format: money },
    { key: "lines_without_price", label: "Lineas sin precio", icon: FiTag, warnIf: (v) => v > 0 },
    { key: "receipts_discrepancy", label: "Diferencias en entregas (30 d)", icon: FiInbox, warnIf: (v) => v > 0 },
  ],
  commercial: [
    { key: "files_registered", label: "Expedientes activos", icon: FiArchive },
    { key: "files_without_order_this_month", label: "Sin pedido este mes", icon: FiCalendar, warnIf: (v) => v > 0 },
    { key: "orders_waiting_review", label: "Pedidos en revision", icon: FiCheckSquare },
    { key: "drafts", label: "Borradores", icon: FiEdit3 },
  ],
};

const ConsumableKpiStrip = ({ kpis }) => {
  const tiles = Object.entries(BLOCKS).flatMap(([block, defs]) => (kpis?.[block] ? defs.map((def) => ({ ...def, block, value: Number(kpis[block][def.key] || 0) })) : []));
  // Si un usuario tiene dos bloques (admin), se evita repetir el mismo indicador.
  const unique = tiles.filter((tile, index) => tiles.findIndex((t) => t.key === tile.key) === index);
  if (!unique.length) return null;
  return (
    // En movil: una sola fila deslizable, para que la bandeja de trabajo quede en la primera pantalla.
    <section aria-label="Indicadores" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:gap-3 sm:overflow-visible sm:px-0 sm:pb-0 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
      {unique.map((tile, index) => {
        const warn = tile.warnIf?.(tile.value);
        const Icon = tile.icon;
        return (
          <motion.div
            key={`${tile.block}-${tile.key}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: Math.min(index, 6) * 0.04, ease: "easeOut" }}
            className={`flex min-w-[160px] flex-shrink-0 items-start justify-between gap-3 rounded-2xl border px-[12px] py-[8px] shadow-ambient sm:min-w-0 sm:px-4 sm:py-3 ${warn ? "border-amber-200 bg-amber-soft/60" : "border-soft-border bg-white"}`}
          >
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.06em] text-warm-ash">{tile.label}</p>
              {/* key = valor: al actualizar, el numero entra de nuevo y se nota el cambio. */}
              <motion.p
                key={tile.value}
                initial={{ opacity: 0.4, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.2 }}
                className={`mt-1 origin-left text-xl font-semibold sm:text-2xl tabular-nums ${warn ? "text-amber-900" : "text-ink-slate"}`}
              >
                {tile.format ? tile.format(tile.value) : `${tile.value.toLocaleString("es-EC")}${tile.suffix || ""}`}
              </motion.p>
            </div>
            {Icon && (
              <span className={`mt-0.5 hidden h-8 w-8 flex-shrink-0 sm:inline-flex items-center justify-center rounded-xl ${warn ? "bg-white/70 text-caution-amber" : "bg-blue-50 text-action-blue"}`} aria-hidden="true">
                <Icon size={15} />
              </span>
            )}
          </motion.div>
        );
      })}
    </section>
  );
};

export default ConsumableKpiStrip;
