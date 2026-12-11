import React, { useEffect, useState } from "react";
import axios from "axios";
import { useParams } from "react-router-dom";
import { FiAlertTriangle, FiCheckCircle, FiLoader } from "react-icons/fi";
import { fmtQty } from "./UnitEquivalence";

const DEFAULT_PROD_API_ORIGIN = "https://spi-backend-983537733948.us-central1.run.app";
const apiOrigin = () => {
  const raw = process.env.REACT_APP_API_ABSOLUTE_URL || process.env.REACT_APP_API_URL || process.env.REACT_APP_API_BASE_URL || "";
  const value = String(raw).trim().replace(/\/+$/, "");
  return (value || DEFAULT_PROD_API_ORIGIN).replace(/\/api\/v1$/i, "").replace(/\/api$/i, "");
};
const client = axios.create({ baseURL: `${apiOrigin()}/api/v1/consumable-receipts/public`, withCredentials: false, timeout: 15000 });

const fmt = fmtQty;
// El cliente cuenta cajas: si el item tiene determinaciones por caja, se muestra y se captura en cajas.
// Sin decimales: si lo enviado no son cajas completas, se muestra y captura en la unidad menor.
const boxesFit = (item) => Number(item.per_box) > 0 && Number(item.per_box) !== 1 && Number.isInteger(Math.round((Number(item.units || 0) / Number(item.per_box)) * 1000) / 1000);
const perBoxOf = (item) => (boxesFit(item) ? Number(item.per_box) : 1);
const qtyOf = (item) => Number(item.units || 0) / perBoxOf(item);
const unitOf = (item) => (boxesFit(item) ? item.unit_label || "caja(s)" : Number(item.per_box) > 0 && Number(item.per_box) !== 1 ? "determinaciones" : item.unit_label || "u");
const fmtDay = (value) => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString("es-EC") : "—");
const INPUT = "min-h-12 w-full rounded-xl border border-slate-300 px-3 text-base focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-200";

/** Pagina publica (QR del acta): el cliente confirma la recepcion o reporta una diferencia. */
const ConsumableReceiptPublicPage = () => {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ receiver_name: "", receiver_id_doc: "", notes: "" });
  const [sending, setSending] = useState(false);
  // Cantidad recibida por item (por defecto lo enviado); solo se usa al reportar diferencia.
  const [received, setReceived] = useState({});

  useEffect(() => {
    client.get(`/${token}`).then((res) => setData(res.data.data)).catch((e) => setError(e?.response?.data?.message || "Enlace invalido"));
  }, [token]);

  const send = async (decision) => {
    setSending(true);
    setError(null);
    try {
      const receivedLines = (data.items || []).filter((item) => received[item.id] !== undefined && received[item.id] !== "")
        .map((item) => ({ id: item.id, received_units: Number(received[item.id]) * perBoxOf(item) }));
      const res = await client.post(`/${token}`, { ...form, decision, received_lines: receivedLines });
      setData(res.data.data);
    } catch (e) {
      setError(e?.response?.data?.message || "No se pudo registrar la respuesta");
    } finally {
      setSending(false);
    }
  };

  if (!data) {
    return <main className="mx-auto max-w-xl p-6 text-center">{error ? <p className="text-red-700">{error}</p> : <FiLoader className="mx-auto animate-spin" />}</main>;
  }

  const nameOk = form.receiver_name.trim().length >= 3;
  const hasQtyDiff = (data.items || []).some((item) => received[item.id] !== undefined && received[item.id] !== "" && Math.abs(Number(received[item.id]) - qtyOf(item)) > 1e-6);
  const pending = data.status === "pending";
  return (
    <main className="mx-auto max-w-xl space-y-5 p-4 sm:p-6">
      <header>
        <p className="text-xs uppercase tracking-[0.08em] text-slate-500">Confirmacion de recepcion</p>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{data.client_name || data.process_name}</h1>
        <p className="text-sm text-slate-600">Egreso {data.egreso_number || "—"} · enviado el {fmtDay(data.dispatch_date)} · pedido {data.order}</p>
      </header>

      <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
        {data.items.map((item, index) => (
          <li key={`${item.item_name}-${index}`} className="flex items-start justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-900">{item.item_name}</p>
              <p className="text-xs text-slate-500">Lote {item.lot || "—"} · vence {fmtDay(item.lot_expires_at)}</p>
            </div>
            <div className="shrink-0 text-right">
              <p className="font-mono text-sm">{fmt(qtyOf(item))} {unitOf(item)}</p>
              {perBoxOf(item) > 1 && !item.erp_kind && <p className="text-xs text-slate-500">{fmt(item.units)} determinaciones</p>}
              {pending && (
                <label className="mt-1 flex items-center justify-end gap-1 text-xs text-slate-500">
                  Llego
                  <input
                    type="number" min="0" max={qtyOf(item)} inputMode="decimal"
                    value={received[item.id] ?? ""}
                    placeholder={fmt(qtyOf(item))}
                    onChange={(e) => setReceived((p) => ({ ...p, [item.id]: e.target.value }))}
                    aria-label={`Cantidad recibida de ${item.item_name}`}
                    className={`h-10 w-20 rounded-lg border px-2 text-right font-mono text-sm ${received[item.id] !== undefined && received[item.id] !== "" && Math.abs(Number(received[item.id]) - qtyOf(item)) > 1e-6 ? "border-red-400 text-red-700" : "border-slate-300"}`}
                  />
                </label>
              )}
            </div>
          </li>
        ))}
      </ul>

      {pending && <p className="-mt-3 text-xs text-slate-500">Si algo no llego completo, escribe en "Llego" la cantidad recibida.</p>}

      {pending ? (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-800">Nombre de quien recibe *</span>
            <input value={form.receiver_name} onChange={(e) => setForm((p) => ({ ...p, receiver_name: e.target.value }))} className={INPUT} autoComplete="name" />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-800">Cedula</span>
            <input value={form.receiver_id_doc} onChange={(e) => setForm((p) => ({ ...p, receiver_id_doc: e.target.value }))} className={INPUT} inputMode="numeric" />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-800">Observaciones {hasQtyDiff ? "" : "(obligatorias si hay diferencia)"}</span>
            <textarea value={form.notes} onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))} rows={3} className={`${INPUT} py-2`} />
          </label>
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" disabled={sending || !nameOk || hasQtyDiff} onClick={() => send("received")} className="min-h-12 rounded-2xl bg-operative-green px-4 font-semibold text-white disabled:opacity-50">
              Recibi todo conforme
            </button>
            <button type="button" disabled={sending || !nameOk || (!form.notes.trim() && !hasQtyDiff)} onClick={() => send("discrepancy")} className="min-h-12 rounded-2xl border border-red-300 px-4 font-semibold text-red-700 disabled:opacity-50">
              Reportar diferencia
            </button>
          </div>
        </section>
      ) : (
        <section className={`flex items-start gap-3 rounded-2xl p-4 ${data.status === "received" ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`}>
          {data.status === "received" ? <FiCheckCircle className="mt-0.5 shrink-0" /> : <FiAlertTriangle className="mt-0.5 shrink-0" />}
          <div>
            <p className="font-semibold">{data.status === "received" ? "Recepcion confirmada" : "Diferencia reportada"}</p>
            <p className="text-sm">Por {data.receiver_name} el {new Date(data.responded_at).toLocaleString("es-EC")}</p>
            {data.notes && <p className="mt-1 text-sm">“{data.notes}”</p>}
          </div>
        </section>
      )}
    </main>
  );
};

export default ConsumableReceiptPublicPage;
