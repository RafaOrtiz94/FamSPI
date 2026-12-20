import React, { useMemo, useState } from "react";
import { FiCheck, FiCopy, FiCornerUpLeft, FiFileText, FiLoader, FiPrinter, FiRotateCcw, FiTruck, FiXCircle } from "react-icons/fi";
import QRCode from "qrcode";
import {
  ensureConsumableDispatchReceipt, invoiceConsumableDispatch, resolveConsumableReceipt, returnConsumableDispatch, shipConsumableDispatch,
} from "../../../../../core/api/consumableFilesApi";
import ReasonModal from "../../../../../core/ui/components/ReasonModal";
import { fmtQty, packText } from "../../../consumables/UnitEquivalence";

const fmt = fmtQty;
const money = (value) => Number(value || 0).toLocaleString("es-EC", { style: "currency", currency: "USD" });
const fmtDate = (value) => (value ? String(value).slice(0, 10) : "—");
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guayaquil" });
const receiptUrl = (token) => `${window.location.origin}/recepcion-consumibles/${token}`;
const INPUT = "min-h-9 rounded-lg border border-fog bg-white px-2 text-xs text-ink-slate focus:border-action-blue focus:outline-none";

// Cantidad en la presentacion del codigo ERP que salio (kit o unidad suelta); si no esta revisado, en cajas del expediente.
const qtyLabel = (item) => {
  // Sin decimales: si no da piezas enteras, cae a la unidad menor (det/u).
  const base = item.baseUnit || "det";
  // Suelta de Silver (un nivel): se cuenta en piezas del codigo ("1 u").
  if (item.looseBase && item.pieces != null) return `${fmt(item.pieces)} u`;
  if (item.erpFactor > 0 && item.erpKind === "unit") {
    const pieces = Math.round((item.units / item.erpFactor) * 1000) / 1000;
    return Number.isInteger(pieces)
      ? `${fmt(item.units / item.erpFactor)} ${item.looseBase ? "suelta(s)" : "unidad(es)"}`
      : `${fmt(item.units)} ${base}`;
  }
  if (item.erpFactor > 0 && item.erpKind === "kit") return packText(item.units, item.erpFactor, base, ["kit", "kits"]);
  return packText(item.units, item.perBox, base);
};
// El nivel sale del nombre del articulo en el egreso de Silver (".L1", "NIVEL 1", "LEVEL 2");
// si Silver no trae nombre, del numero del codigo (-FAM1 = nivel 1).
const levelName = (suffix, name) => {
  const fromName = /(?:\.L|\bNIVEL\s*|\bLEVEL\s*|\bNIV\.?\s*)(\d+)\b/i.exec(name || "");
  if (fromName) return `Nivel ${fromName[1]}`;
  const match = /FAM(\d+)/i.exec(suffix);
  return match ? `Nivel ${match[1]}` : "Suelta";
};
// Nombre de la fila: en las sueltas, el producto y su nivel ("Anti-HBc G2 PC Elecsys · Nivel 1").
// Si Silver trae el nombre (con L1/L2), ese ya dice el nivel; si no, se agrega "· Nivel N".
const itemName = (item) => (item.looseBase && item.level && !item.erpName ? `${item.name} · ${item.level}` : item.name);
const baseLabel = (item) => (item.looseBase
  ? null
  : (item.erpKind === "unit" && item.erpFactor === 1) ? null : `= ${fmt(item.units)} ${item.baseUnit || "det"}`);
const esc = (value) => String(value ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

// Acta de entrega imprimible (el navegador la guarda como PDF). Sin precios: va al cliente.
async function printDeliveryAct({ batch, file, order }) {
  const win = window.open("", "_blank", "width=900,height=700");
  if (!win) return;
  // QR de confirmacion de recepcion: el enlace se crea al despachar; los despachos antiguos lo crean aqui.
  let receiptBlock = "";
  if (batch.batchId) {
    try {
      const token = batch.receipt?.token || (await ensureConsumableDispatchReceipt(batch.batchId)).token;
      const url = receiptUrl(token);
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 140 });
      receiptBlock = `<div class="qr"><img src="${qr}" alt="QR"/><div><b>Confirmacion de recepcion</b><br/>Escanee el codigo o ingrese a<br/><span>${esc(url)}</span><br/>para confirmar la entrega o reportar una diferencia.</div></div>`;
    } catch {
      receiptBlock = "";
    }
  }
  const client = file?.metadata?.standalone?.client_name || file?.metadata?.standalone?.contracting_entity || "";
  const rows = batch.items.map((item, index) => `<tr><td>${index + 1}</td><td>${esc(itemName(item))}${item.erpCode ? `<br/><small>${esc(item.erpCode)}${item.erpName ? ` · ${esc(item.erpName)}` : ""}</small>` : ""}</td><td>${esc(item.lot || "-")}</td><td>${esc(fmtDate(item.expires))}</td><td class="n">${esc(qtyLabel(item))}</td></tr>`).join("");
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Acta de entrega ${esc(batch.egreso || "")}</title>
<style>body{font-family:Arial,sans-serif;font-size:12px;margin:32px;color:#111}h1{font-size:18px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}
th,td{border:1px solid #999;padding:6px;text-align:left}th{background:#eee}.n{text-align:right}.meta td{border:none;padding:2px 8px 2px 0}.sign{display:flex;gap:48px;margin-top:72px}
.sign div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}.qr{display:flex;gap:12px;align-items:center;margin-top:24px;font-size:11px}.qr span{font-family:monospace;word-break:break-all}@media print{button{display:none}}</style></head><body>
<h1>Acta de entrega de consumibles</h1>
<table class="meta"><tr><td><b>Cliente:</b> ${esc(client)}</td><td><b>Proceso:</b> ${esc(file?.process_name)}</td></tr>
<tr><td><b>Egreso:</b> ${esc(batch.egreso || "sin registro")}</td><td><b>Fecha de envio:</b> ${esc(fmtDate(batch.date))}</td></tr>
<tr><td><b>Pedido:</b> #${esc(order?.order_number ?? order?.id)} (${esc(order?.period)})</td><td><b>Despachado por:</b> ${esc(batch.shipment?.shipped_by_name || batch.by || "")}</td></tr></table>
<table><thead><tr><th>#</th><th>Item</th><th>Lote</th><th>Vence</th><th class="n">Unidades</th></tr></thead><tbody>${rows}</tbody></table>
${batch.notes ? `<p><b>Notas:</b> ${esc(batch.notes)}</p>` : ""}
${receiptBlock}
<div class="sign"><div>Entregado por</div><div>Recibido por (nombre, firma y fecha)</div></div>
<p><button onclick="window.print()">Imprimir / guardar PDF</button></p></body></html>`);
  win.document.close();
  win.focus();
  win.print();
}

const RESOLUTION_LABEL = { replenish: "Se repone en el siguiente pedido", closed: "Cerrada sin reposicion" };

const ReceiptChip = ({ receipt }) => {
  if (!receipt) return <span className="text-warm-ash">Recepcion: sin enlace</span>;
  if (receipt.status === "received") return <span className="rounded-full bg-emerald-100 px-2 font-semibold text-emerald-800">Recibido por {receipt.receiver_name}</span>;
  if (receipt.status === "discrepancy") {
    return (
      <span className="rounded-full bg-red-100 px-2 font-semibold text-red-700" title={receipt.notes || ""}>
        Diferencia reportada: {receipt.notes}
        {receipt.resolution && <span className="font-normal"> · {RESOLUTION_LABEL[receipt.resolution]} ({receipt.resolution_notes})</span>}
      </span>
    );
  }
  return <span className="rounded-full bg-amber-100 px-2 font-semibold text-amber-800">Recepcion pendiente</span>;
};

const InvoiceChip = ({ invoice }) => (invoice
  ? <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 font-semibold text-action-blue"><FiFileText size={11} aria-hidden="true" />Factura {invoice.number} · {fmtDate(invoice.date)}</span>
  : <span className="rounded-full bg-slate-100 px-2 font-semibold text-warm-ash">Por facturar</span>);

// Formulario de factura del egreso (backoffice_comercial).
const InvoiceForm = ({ batch, onDone, onError }) => {
  const [number, setNumber] = useState("");
  const [date, setDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      onDone(await invoiceConsumableDispatch(batch.batchId, { invoiceNumber: number.trim(), invoiceDate: date }));
    } catch (error) {
      onError(error?.response?.data?.message || "No se pudo registrar la factura");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-blue-100 bg-white px-3 py-2">
      <label className="text-xs text-warm-ash">N.º de factura
        <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Ej. 001-002-000004512" className={`${INPUT} mt-1 block w-48`} />
      </label>
      <label className="text-xs text-warm-ash">Fecha
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} mt-1 block`} />
      </label>
      <button type="button" disabled={saving || number.trim().length < 3 || !date} onClick={save}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-action-blue px-3 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50">
        {saving ? <FiLoader className="animate-spin" size={12} /> : <FiCheck size={12} />} Registrar factura
      </button>
    </div>
  );
};

// Despacho fisico del egreso (jefe_logistica): confirma fecha de envio o lo devuelve a backoffice con motivo.
const ShipForm = ({ batch, onDone, onError }) => {
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState("");
  const [returning, setReturning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const run = async (action, fallback) => {
    setSaving(true);
    try {
      onDone(await action());
    } catch (error) {
      onError(error?.response?.data?.message || fallback);
    } finally {
      setSaving(false);
    }
  };
  if (returning) {
    return (
      <div className="mt-2 space-y-2 rounded-lg border border-red-100 bg-white px-3 py-2 text-xs">
        <p className="text-warm-ash">El egreso se anula en el sistema y el pedido vuelve a backoffice para registrar uno nuevo. Recuerda que backoffice tambien debe anularlo en el ERP.</p>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} aria-label="Motivo de la devolucion"
          placeholder="Ej. el lote L-GLU-2702 no esta en bodega; solo hay 2 cajas de CHOL"
          className="w-full rounded-lg border border-fog px-2 py-1 text-xs focus:border-action-blue focus:outline-none" />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setReturning(false)} className="min-h-8 rounded-lg border border-soft-border px-3 font-semibold text-ink-slate">Volver</button>
          <button type="button" disabled={saving || reason.trim().length < 5}
            onClick={() => run(() => returnConsumableDispatch(batch.batchId, { reason: reason.trim() }), "No se pudo devolver el egreso")}
            className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-alert-red px-3 font-semibold text-white transition hover:bg-red-700 disabled:opacity-50">
            {saving ? <FiLoader className="animate-spin" size={12} /> : <FiCornerUpLeft size={12} />} Devolver a backoffice
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-teal-100 bg-white px-3 py-2">
      <label className="text-xs text-warm-ash">Fecha de envio
        <input type="date" min={String(batch.date || "").slice(0, 10) || undefined} max={today()} value={date} onChange={(e) => setDate(e.target.value)} className={`${INPUT} mt-1 block`} />
      </label>
      <label className="min-w-[12rem] flex-1 text-xs text-warm-ash">Notas del envio
        <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej. sale con transporte propio, guia 4581" className={`${INPUT} mt-1 block w-full`} />
      </label>
      <button type="button" disabled={saving || !date}
        onClick={() => setConfirming(true)}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-action-blue px-3 text-xs font-semibold text-white transition hover:bg-blue-700 active:scale-[0.97] disabled:opacity-50">
        {saving ? <FiLoader className="animate-spin" size={12} /> : <FiTruck size={12} />} Confirmar despacho
      </button>
      <button type="button" disabled={saving} onClick={() => setReturning(true)}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition hover:bg-red-50">
        <FiCornerUpLeft size={12} /> Devolver
      </button>
      <ReasonModal open={confirming} busy={saving} title="Confirmar despacho" confirmLabel="Confirmar despacho"
        description={`Se registra la salida de ${batch.items.length} item(s) con fecha ${date} y se genera el enlace de recepcion para el cliente. No se puede deshacer.`}
        onCancel={() => setConfirming(false)}
        onConfirm={() => { setConfirming(false); run(() => shipConsumableDispatch(batch.batchId, { shipDate: date, notes: notes.trim() }), "No se pudo confirmar el despacho"); }} />
    </div>
  );
};

// Resolucion de una diferencia reportada por el cliente (jefe_logistica).
const ResolveForm = ({ batch, onDone, onError }) => {
  const diffs = Array.isArray(batch.receipt?.received_lines) ? batch.receipt.received_lines : [];
  const [mode, setMode] = useState(null);
  const [notes, setNotes] = useState("");
  const [units, setUnits] = useState(() => Object.fromEntries(diffs.map((d) => [d.dispatch_line_id, Math.max(0, d.sent_units - d.received_units)])));
  const [saving, setSaving] = useState(false);
  // Despachos antiguos sin detalle estructurado: se repone por item enviado.
  const rows = diffs.length ? diffs : batch.items.map((item) => ({ dispatch_line_id: item.dispatchLineId, item_name: item.name, sent_units: item.units, received_units: item.units }));
  const save = async () => {
    setSaving(true);
    try {
      onDone(await resolveConsumableReceipt(batch.batchId, {
        resolution: mode,
        notes: notes.trim(),
        lines: mode === "replenish" ? rows.map((r) => ({ dispatch_line_id: r.dispatch_line_id, units: Number(units[r.dispatch_line_id] || 0) })) : [],
      }));
    } catch (error) {
      onError(error?.response?.data?.message || "No se pudo resolver la diferencia");
    } finally {
      setSaving(false);
    }
  };
  if (!mode) {
    return (
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-red-700">Resolver la diferencia:</span>
        <button type="button" onClick={() => setMode("replenish")} className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-action-blue px-3 text-xs font-semibold text-white transition hover:bg-blue-700"><FiRotateCcw size={12} /> Reponer</button>
        <button type="button" onClick={() => setMode("closed")} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-soft-border bg-white px-3 text-xs font-semibold text-ink-slate transition hover:bg-paper-white"><FiXCircle size={12} /> Cerrar con motivo</button>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-red-100 bg-white px-3 py-2 text-xs">
      {mode === "replenish" && (
        <>
          <p className="text-warm-ash">Las unidades a reponer entran como pendiente en el siguiente pedido y no consumen el maximo del contrato.</p>
          {rows.map((r) => (
            <label key={r.dispatch_line_id} className="flex items-center justify-between gap-2">
              <span className="text-ink-slate">{r.item_name} <span className="text-warm-ash">(enviado {fmt(r.sent_units)}{diffs.length ? `, llego ${fmt(r.received_units)}` : ""})</span></span>
              <input type="number" min="0" max={diffs.length ? Math.max(0, r.sent_units - r.received_units) : r.sent_units} step="1" value={units[r.dispatch_line_id] ?? 0}
                onChange={(e) => setUnits((prev) => ({ ...prev, [r.dispatch_line_id]: e.target.value }))} className={`${INPUT} w-20 text-right font-mono`} aria-label={`Unidades a reponer de ${r.item_name}`} />
            </label>
          ))}
        </>
      )}
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
        placeholder={mode === "replenish" ? "Ej. caja golpeada en el transporte, se repone en el proximo envio" : "Ej. el cliente confirmo que si llego completo; error al contar"}
        className="w-full rounded-lg border border-fog px-2 py-1 text-xs focus:border-action-blue focus:outline-none" aria-label="Motivo de la resolucion" />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setMode(null)} className="min-h-8 rounded-lg border border-soft-border px-3 font-semibold text-ink-slate">Volver</button>
        <button type="button" disabled={saving || notes.trim().length < 5} onClick={save}
          className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-action-blue px-3 font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50">
          {saving ? <FiLoader className="animate-spin" size={12} /> : <FiCheck size={12} />} {mode === "replenish" ? "Confirmar reposicion" : "Cerrar diferencia"}
        </button>
      </div>
    </div>
  );
};

/** Historial de despachos de un pedido, agrupado por egreso: factura, recepcion del cliente y diferencias. */
const ConsumableDispatchHistory = ({
  dispatches = [], orderLines = [], linesById, file = null, order = null,
  showMoney = false, canInvoice = false, canResolve = false, canShip = false, onDetail = null, onError = () => {},
}) => {
  const [copied, setCopied] = useState(null);
  const batches = useMemo(() => {
    const fileLineByOrderLine = new Map(orderLines.map((line) => [line.id, line.consumable_file_line_id]));
    const position = new Map(orderLines.map((line, index) => [line.id, index]));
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
            invoice: row.invoice || null,
            fromSheets: row.from_sheets === true,
            shipment: row.shipment || { status: "shipped" },
            date: row.dispatch_date || row.dispatched_at,
            egreso: row.egreso_number,
            by: row.dispatched_by_name,
            notes: row.notes,
            value: 0,
            items: [],
          });
        }
        const source = linesById.get(fileLineByOrderLine.get(row.consumable_order_line_id));
        const group = groups.get(key);
        if (row.unit_price !== null && row.unit_price !== undefined) group.value += Number(row.sent_units) * Number(row.unit_price);
        group.items.push({
          dispatchLineId: row.id,
          order: position.get(row.consumable_order_line_id) ?? 0,
          name: source?.item_name || `Linea ${row.consumable_order_line_id}`,
          units: row.sent_units,
          perBox: Number(source?.units_per_box) > 1 ? Number(source.units_per_box) : 1,
          baseUnit: source?.base_unit_label || "det",
          erpCode: row.erp_product_code || null,
          erpKind: row.erp_kind || null,
          erpFactor: Number(row.erp_factor) || 0,
          erpName: row.erp_name || null,
          conversion: row.conversion || null,
          lot: row.lot,
          expires: row.lot_expires_at,
        });
      });
    const LOOSE = /-FAM\d*$/i;
    // Sueltas de Silver (-FAM1, -FAM2): una fila por codigo, con su nivel y su nombre de Silver.
    const mergeLoose = (items) => {
      const sorted = [...items].sort((a, b) => a.order - b.order || String(a.erpCode || "").localeCompare(String(b.erpCode || ""), undefined, { numeric: true }));
      const out = sorted.map((item) => {
        const base = item.erpCode && LOOSE.test(item.erpCode) ? item.erpCode.replace(LOOSE, "") : null;
        if (!base) return item;
        const suffix = item.erpCode.slice(base.length + 1);
        const pieces = item.erpFactor > 0 ? Math.round((Number(item.units) / item.erpFactor) * 1000) / 1000 : Number(item.units);
        return { ...item, looseBase: base, pieces, level: levelName(suffix, item.erpName) };
      });
      return out;
    };
    // El acta y la lista siguen el orden del pedido (antes salian invertidas).
    return Array.from(groups.values()).map((group) => ({ ...group, items: mergeLoose(group.items.sort((a, b) => a.order - b.order)) }));
  }, [dispatches, orderLines, linesById]);

  if (!batches.length) return null;

  const copyLink = async (batch) => {
    try {
      await navigator.clipboard.writeText(receiptUrl(batch.receipt.token));
      setCopied(batch.key);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      onError("No se pudo copiar el enlace");
    }
  };

  return (
    <div className="border-t border-soft-border px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-warm-ash">Egresos y despachos</p>
      <ul className="mt-2 space-y-2">
        {batches.map((batch) => (
          <li key={batch.key} className={`rounded-xl border px-3 py-2 text-sm ${batch.shipment.status === "pending" ? "border-amber-200 bg-amber-50/60" : "border-teal-100 bg-teal-50/50"}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-teal-900">
              {batch.shipment.status === "pending"
                ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 font-semibold text-amber-800"><FiTruck size={11} aria-hidden="true" />Por despachar</span>
                : <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 font-semibold text-teal-800"><FiTruck size={11} aria-hidden="true" />Despachado{batch.shipment.shipped_by_name ? ` por ${batch.shipment.shipped_by_name}` : ""}</span>}
              <span className="font-semibold">{fmtDate(batch.date)}</span>
              <span>Egreso: <strong>{batch.egreso || "sin registro"}</strong></span>
              {batch.by && <span>Egreso por: {batch.by}</span>}
              {showMoney && batch.value > 0 && <span>Valor: <strong className="font-mono">{money(batch.value)}</strong></span>}
              {batch.notes && <span className="italic">“{batch.notes}”</span>}
              {batch.shipment.egreso_pdf?.url && (
                <a href={batch.shipment.egreso_pdf.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-action-blue hover:underline">
                  <FiFileText size={11} aria-hidden="true" /> PDF egreso
                </a>
              )}
              {batch.batchId && (batch.fromSheets && !batch.invoice
                ? <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600" title="Egreso traido del Sheets: se facturo fuera de SPI">Del Sheets</span>
                : <InvoiceChip invoice={batch.invoice} />)}
              {batch.shipment.status !== "pending" && <ReceiptChip receipt={batch.receipt} />}
              {batch.shipment.notes && <span className="italic">Envio: “{batch.shipment.notes}”</span>}
              <span className="ml-auto inline-flex items-center gap-3">
                {batch.shipment.status !== "pending" && batch.receipt?.token && batch.receipt.status === "pending" && (
                  <button type="button" onClick={() => copyLink(batch)} className="inline-flex items-center gap-1 font-semibold text-action-blue hover:underline">
                    {copied === batch.key ? <FiCheck size={12} /> : <FiCopy size={12} />} {copied === batch.key ? "Copiado" : "Enlace de recepcion"}
                  </button>
                )}
                <button type="button" onClick={() => printDeliveryAct({ batch, file, order })} className="inline-flex items-center gap-1 font-semibold text-action-blue hover:underline">
                  <FiPrinter size={12} /> Acta de entrega
                </button>
              </span>
            </div>
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100 bg-white">
              {batch.items.map((item, i) => (
                <li key={item.dispatchLineId || i} className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5 text-ink-slate">
                  <span className="min-w-0 flex-1 font-medium">
                    {itemName(item)}
                    {item.looseBase && item.erpName && <span className="block text-xs font-normal text-warm-ash">{item.erpName}</span>}
                  </span>
                  {item.lot && <span className="text-warm-ash">Lote {item.lot}</span>}
                  {item.erpCode && <span className="font-mono text-xs text-warm-ash">{item.erpCode}</span>}
                  <span className="whitespace-nowrap font-semibold">{qtyLabel(item)}</span>
                  {baseLabel(item) && (item.erpKind || item.perBox > 1) && <span className="whitespace-nowrap text-warm-ash">{baseLabel(item)}</span>}
                  {item.conversion && (
                    <span className="w-full rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">
                      {item.conversion.loose_before > 0 ? `Usa primero las ${fmt(item.conversion.loose_before)} unidad(es) sueltas que ya hay; ` : ""}abre {item.conversion.kits} kit(s) de {item.conversion.kit_code} (ya convertidos en el ERP), envia {qtyLabel(item)} en total y guarda {fmt(item.conversion.units_left)} unidad(es) sueltas en bodega como {item.erpCode}.
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {batch.batchId && (order?.erp_outside_by_batch?.[batch.batchId] || []).length > 0 && (
              <div className="mt-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-sm">
                <p className="text-xs font-semibold text-warm-ash">También salió en este egreso (no está en el expediente; no se descuenta de ningún pedido)</p>
                <ul className="mt-1 divide-y divide-slate-100">
                  {order.erp_outside_by_batch[batch.batchId].map((line) => (
                    <li key={`${line.product_code}|${line.lot}`} className="flex flex-wrap items-baseline gap-x-3 py-1 text-ink-slate">
                      <span className="min-w-0 flex-1">{line.product_name || line.product_code}</span>
                      {line.lot && <span className="text-warm-ash">Lote {line.lot}</span>}
                      <span className="font-mono text-xs text-warm-ash">{line.product_code}</span>
                      <span className="whitespace-nowrap font-semibold">{fmt(line.quantity)} u</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {canShip && batch.batchId && batch.shipment.status === "pending" && <ShipForm batch={batch} onDone={(detail) => detail && onDetail?.(detail)} onError={onError} />}
            {canInvoice && batch.batchId && !batch.invoice && !batch.fromSheets && <InvoiceForm batch={batch} onDone={(detail) => detail && onDetail?.(detail)} onError={onError} />}
            {canResolve && batch.receipt?.status === "discrepancy" && !batch.receipt.resolution && (
              <ResolveForm batch={batch} onDone={(detail) => detail && onDetail?.(detail)} onError={onError} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default ConsumableDispatchHistory;
