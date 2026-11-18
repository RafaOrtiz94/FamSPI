import React from "react";

const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

// Cada rol ve solo su bloque (el backend ya filtra). tone "warn" resalta lo que requiere accion.
const BLOCKS = {
  logistics: [
    { key: "orders_to_dispatch", label: "Pedidos por despachar", warnIf: (v) => v > 0 },
    { key: "oldest_waiting_days", label: "Dias del mas antiguo", suffix: " d", warnIf: (v) => v > 3 },
    { key: "dispatches_month", label: "Despachos del mes" },
    { key: "receipts_pending", label: "Recepciones sin confirmar", warnIf: (v) => v > 0 },
    { key: "receipts_discrepancy", label: "Diferencias (30 d)", warnIf: (v) => v > 0 },
  ],
  operations: [
    { key: "extras_pending", label: "Excedentes por revisar", warnIf: (v) => v > 0 },
    { key: "swaps_pending", label: "Canjes por revisar", warnIf: (v) => v > 0 },
    { key: "value_month", label: "Valor despachado del mes", format: money },
    { key: "lines_without_price", label: "Lineas sin precio", warnIf: (v) => v > 0 },
    { key: "receipts_discrepancy", label: "Diferencias en entregas (30 d)", warnIf: (v) => v > 0 },
  ],
  commercial: [
    { key: "files_registered", label: "Expedientes activos" },
    { key: "files_without_order_this_month", label: "Sin pedido este mes", warnIf: (v) => v > 0 },
    { key: "orders_waiting_review", label: "Pedidos en revision" },
    { key: "drafts", label: "Borradores" },
  ],
};

const ConsumableKpiStrip = ({ kpis }) => {
  const tiles = Object.entries(BLOCKS).flatMap(([block, defs]) => (kpis?.[block] ? defs.map((def) => ({ ...def, block, value: Number(kpis[block][def.key] || 0) })) : []));
  // Si un usuario tiene dos bloques (admin), se evita repetir el mismo indicador.
  const unique = tiles.filter((tile, index) => tiles.findIndex((t) => t.key === tile.key) === index);
  if (!unique.length) return null;
  return (
    <section aria-label="Indicadores" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {unique.map((tile) => {
        const warn = tile.warnIf?.(tile.value);
        return (
          <div key={`${tile.block}-${tile.key}`} className={`rounded-2xl border px-4 py-3 ${warn ? "border-amber-200 bg-amber-50" : "border-soft-border bg-white"}`}>
            <p className="text-[11px] uppercase tracking-[0.06em] text-warm-ash">{tile.label}</p>
            <p className={`mt-1 text-2xl font-semibold ${warn ? "text-amber-900" : "text-ink-slate"}`}>
              {tile.format ? tile.format(tile.value) : `${tile.value.toLocaleString("es-EC")}${tile.suffix || ""}`}
            </p>
          </div>
        );
      })}
    </section>
  );
};

export default ConsumableKpiStrip;
