import React, { useMemo } from "react";

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });
const fmtDate = (value) => (value ? String(value).slice(0, 10) : "—");

/** Historial de despachos de un pedido, agrupado por egreso (solo lectura). */
const ConsumableDispatchHistory = ({ dispatches = [], orderLines = [], linesById }) => {
  const batches = useMemo(() => {
    const fileLineByOrderLine = new Map(orderLines.map((line) => [line.id, line.consumable_file_line_id]));
    const groups = new Map();
    dispatches
      .filter((row) => Number(row.sent_units || 0) > 0)
      .forEach((row) => {
        // Despachos previos a la migracion no tienen lote: se agrupan por momento de registro.
        const key = row.dispatch_batch_id || `legacy:${row.dispatched_at}`;
        if (!groups.has(key)) {
          groups.set(key, {
            key,
            date: row.dispatch_date || row.dispatched_at,
            egreso: row.egreso_number,
            by: row.dispatched_by_name,
            notes: row.notes,
            items: [],
          });
        }
        const source = linesById.get(fileLineByOrderLine.get(row.consumable_order_line_id));
        groups.get(key).items.push({ name: source?.item_name || `Linea ${row.consumable_order_line_id}`, units: row.sent_units });
      });
    return Array.from(groups.values());
  }, [dispatches, orderLines, linesById]);

  if (!batches.length) return null;

  return (
    <div className="border-t border-soft-border px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-warm-ash">Despachos registrados</p>
      <ul className="mt-2 space-y-2">
        {batches.map((batch) => (
          <li key={batch.key} className="rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-teal-900">
              <span className="font-semibold">{fmtDate(batch.date)}</span>
              <span>Egreso: <strong>{batch.egreso || "sin registro"}</strong></span>
              {batch.by && <span>Por: {batch.by}</span>}
              {batch.notes && <span className="italic">“{batch.notes}”</span>}
            </div>
            <p className="mt-1 text-ink-slate">
              {batch.items.map((item) => `${item.name}: ${fmt(item.units)}`).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ConsumableDispatchHistory;
