import React, { useMemo } from "react";
import { FiPrinter } from "react-icons/fi";
import QRCode from "qrcode";
import { ensureConsumableDispatchReceipt } from "../../../../../core/api/consumableFilesApi";

const fmt = (value) => Number(value || 0).toLocaleString("es-EC", { maximumFractionDigits: 3 });
const fmtDate = (value) => (value ? String(value).slice(0, 10) : "—");

const esc = (value) => String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

// Acta de entrega imprimible (el navegador la guarda como PDF). Sin precios: va al cliente.
async function printDeliveryAct({ batch, file, order }) {
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return;
  // QR de confirmacion de recepcion: solo despachos con lote de registro (los legacy no tienen batch).
  let receiptBlock = "";
  if (batch.batchId) {
    try {
      const receipt = await ensureConsumableDispatchReceipt(batch.batchId);
      const url = `${window.location.origin}/recepcion-consumibles/${receipt.token}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 140 });
      receiptBlock = `<div class="qr"><img src="${qr}" alt="QR"/><div><b>Confirmacion de recepcion</b><br/>Escanee el codigo o ingrese a<br/><span>${esc(url)}</span><br/>para confirmar la entrega o reportar una diferencia.</div></div>`;
    } catch {
      receiptBlock = "";
    }
  }
  const client = file?.metadata?.standalone?.client_name || file?.metadata?.standalone?.contracting_entity || "";
  const rows = batch.items.map((item, index) => `<tr><td>${index + 1}</td><td>${esc(item.name)}</td><td>${esc(item.lot || "-")}</td><td>${esc(fmtDate(item.expires))}</td><td class="n">${esc(fmt(item.units))}</td></tr>`).join("");
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Acta de entrega ${esc(batch.egreso || "")}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;margin:32px;color:#111}h1{font-size:18px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{border:1px solid #999;padding:6px;text-align:left}th{background:#eee}.n{text-align:right}.meta td{border:none;padding:2px 8px 2px 0}.sign{display:flex;gap:48px;margin-top:72px}
.sign div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}.qr{display:flex;gap:12px;align-items:center;margin-top:24px;font-size:11px}.qr span{font-family:monospace;word-break:break-all}@media print{button{display:none}}</style></head><body>
<h1>Acta de entrega de consumibles</h1>
<table class="meta"><tr><td><b>Cliente:</b> ${esc(client)}</td><td><b>Proceso:</b> ${esc(file?.process_name)}</td></tr>
<tr><td><b>Egreso:</b> ${esc(batch.egreso || "sin registro")}</td><td><b>Fecha de envio:</b> ${esc(fmtDate(batch.date))}</td></tr>
<tr><td><b>Pedido:</b> #${esc(order?.id)} (${esc(order?.period)})</td><td><b>Despachado por:</b> ${esc(batch.by || "")}</td></tr></table>
<table><thead><tr><th>#</th><th>Item</th><th>Lote</th><th>Vence</th><th class="n">Unidades</th></tr></thead><tbody>${rows}</tbody></table>
${batch.notes ? `<p><b>Notas:</b> ${esc(batch.notes)}</p>` : ""}
${receiptBlock}
<div class="sign"><div>Entregado por</div><div>Recibido por (nombre, firma y fecha)</div></div>
<p><button onclick="window.print()">Imprimir / guardar PDF</button></p></body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

const ReceiptChip = ({ receipt }) => {
  if (!receipt) return <span className="text-warm-ash">Recepcion: sin acta emitida</span>;
  if (receipt.status === "received") return <span className="rounded-full bg-emerald-100 px-2 font-semibold text-emerald-800">Recibido por {receipt.receiver_name}</span>;
  if (receipt.status === "discrepancy") return <span className="rounded-full bg-red-100 px-2 font-semibold text-red-700" title={receipt.notes || ""}>Diferencia reportada: {receipt.notes}</span>;
  return <span className="rounded-full bg-amber-100 px-2 font-semibold text-amber-800">Recepcion pendiente</span>;
};

/** Historial de despachos de un pedido, agrupado por egreso (solo lectura). */
const ConsumableDispatchHistory = ({ dispatches = [], orderLines = [], linesById, file = null, order = null }) => {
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
            batchId: row.dispatch_batch_id || null,
            receipt: row.receipt || null,
            date: row.dispatch_date || row.dispatched_at,
            egreso: row.egreso_number,
            by: row.dispatched_by_name,
            notes: row.notes,
            items: [],
          });
        }
        const source = linesById.get(fileLineByOrderLine.get(row.consumable_order_line_id));
        groups.get(key).items.push({ name: source?.item_name || `Linea ${row.consumable_order_line_id}`, units: row.sent_units, lot: row.lot, expires: row.lot_expires_at });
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
              <ReceiptChip receipt={batch.receipt} />
              <button type="button" onClick={() => printDeliveryAct({ batch, file, order })} className="ml-auto inline-flex items-center gap-1 font-semibold text-action-blue hover:underline">
                <FiPrinter size={12} /> Acta de entrega
              </button>
            </div>
            <p className="mt-1 text-ink-slate">
              {batch.items.map((item) => `${item.name}: ${fmt(item.units)}${item.lot ? ` (lote ${item.lot})` : ""}`).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ConsumableDispatchHistory;
