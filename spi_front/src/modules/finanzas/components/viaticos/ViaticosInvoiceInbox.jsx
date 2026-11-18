import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiInbox, FiMail, FiUpload, FiX } from "react-icons/fi";
import {
  listViaticoInvoiceInbox, uploadViaticosMonthTxt, assignViaticoInboxInvoice, discardViaticoInboxInvoice, syncViaticoInvoiceMail,
} from "../../../../core/api/viaticosApi";
import { SURFACE, BTN_SECONDARY, BTN_GHOST, Spinner, toMoney, fmtDate, tripInfo } from "./viaticosShared";

// Bandeja de facturas que llegan solas (correo) o desde el TXT del mes. Aqui solo se suben y se resuelven las
// que NO se pudieron colocar en una salida: las ya cargadas se ven abajo en cada salida y en el wizard, no se
// repiten. Cada pendiente muestra su motivo real (nota del backend, assignItem en viaticosInvoiceInbox.service.js).

const AMBIGUOUS_NOTE = /varias salidas/i;
const errorMessage = (err, fallback) => err?.response?.data?.message || fallback;
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export default function ViaticosInvoiceInbox({ month, allowances = [], showToast, onChanged }) {
  const [data, setData] = useState({ items: [], mailboxes: [] });
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await listViaticoInvoiceInbox()); }
    catch (err) { showToast?.(errorMessage(err, "No se pudo cargar la bandeja de facturas"), "error"); }
    finally { setLoading(false); }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const monthItems = useMemo(
    () => data.items.filter((item) => String(item.issue_date || "").slice(0, 7) === month),
    [data.items, month]
  );
  const assignedCount = monthItems.filter((item) => item.status === "asignada").length;
  const pending = monthItems.filter((item) => item.status === "pendiente");
  const autoDiscarded = monthItems.filter((item) => item.status === "descartada" && /automaticamente/i.test(item.note || "")).length;

  // Salidas del mes cuyo rango de dias incluye la fecha de la factura (para elegir cuando hay varias).
  const tripsForDate = useCallback((issueDate) => {
    const day = String(issueDate || "").slice(0, 10);
    return allowances
      .map((allowance) => ({ allowance, info: tripInfo(allowance) }))
      .filter(({ info }) => info.start && day >= info.start && day <= addDays(info.start, info.days - 1));
  }, [allowances]);

  const run = async (fn, okMessage) => {
    setBusy(true);
    try {
      const result = await fn();
      if (okMessage) showToast?.(typeof okMessage === "function" ? okMessage(result) : okMessage, "success");
      await load();
      onChanged?.();
    } catch (err) { showToast?.(errorMessage(err, "No se pudo completar la accion"), "error"); }
    finally { setBusy(false); }
  };

  const onTxtSelected = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    await run(
      () => uploadViaticosMonthTxt(text),
      (s) => `${s.asignadas} factura(s) cargada(s) en sus salidas${s.pendientes ? `, ${s.pendientes} sin colocar (abajo el motivo)` : ""}${s.descartadas ? `, ${s.descartadas} descartada(s) por no tener salida` : ""}${s.duplicadas ? `, ${s.duplicadas} ya estaban` : ""}.`
    );
  };

  return (
    <section className={`${SURFACE} overflow-hidden`}>
      <div className="flex flex-col gap-3 border-b border-fam-border px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <FiInbox size={14} className="text-fam-muted" />
            <p className="text-sm font-semibold text-fam-text">Facturas automaticas</p>
            {pending.length > 0 && <span className="rounded-full bg-fam-warning-bg px-2 py-0.5 text-[11px] font-bold text-fam-warning">{pending.length} sin colocar</span>}
          </div>
          {data.mailboxes.length > 0 ? (
            <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-fam-muted">
              <FiMail size={12} /> Pide al proveedor que envie la factura electronica a
              {data.mailboxes.map((m) => <span key={m} className="font-mono font-semibold text-fam-text">{m}</span>)}
              y se carga sola en la salida de esa fecha.
            </p>
          ) : (
            <p className="mt-1 text-xs text-fam-muted">Sube un solo TXT de "comprobantes recibidos" del SRI y cada factura se carga en la salida de su fecha.</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {data.mailboxes.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(syncViaticoInvoiceMail, (s) => (s?.asignadas ? `${s.asignadas} factura(s) nueva(s) cargada(s)` : "No llegaron facturas nuevas"))}
              className={BTN_SECONDARY}
            >
              {busy ? <Spinner size={13} /> : <FiMail size={13} />} Buscar ahora
            </button>
          )}
          <input ref={fileRef} type="file" accept=".txt,text/plain" className="hidden" onChange={onTxtSelected} />
          <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className={BTN_SECONDARY}>
            {busy ? <Spinner size={13} /> : <FiUpload size={13} />} Subir TXT del mes
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 px-5 py-3 text-sm text-fam-muted"><Spinner /> Cargando...</div>
      ) : (
        <p className="px-5 py-3 text-xs text-fam-muted">
          {assignedCount > 0
            ? `${assignedCount} factura(s) de este mes ya estan en sus salidas; las ves abajo, en cada salida.`
            : "Aun no hay facturas automaticas de este mes."}
          {autoDiscarded > 0 && ` ${autoDiscarded} de dias sin salida se descartaron solas.`}
        </p>
      )}

      {!loading && pending.length > 0 && (
        <div className="border-t border-fam-border">
          <div className="bg-fam-warning-bg px-5 py-2.5">
            <p className="text-sm font-semibold text-fam-warning">No se pudieron colocar ({pending.length})</p>
            <p className="text-[11px] text-fam-warning">Cada una indica por que. Elige la salida o descartala.</p>
          </div>
          <ul className="divide-y divide-fam-border">
            {pending.map((item) => {
              const candidates = AMBIGUOUS_NOTE.test(item.note || "") ? tripsForDate(item.issue_date) : [];
              return (
                <li key={item.id} className="px-5 py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="w-20 font-mono text-xs text-fam-muted">{fmtDate(item.issue_date)}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-fam-text">{item.supplier_name || item.supplier_ruc}</span>
                    <span className="font-mono text-xs font-semibold text-fam-text">{toMoney(item.total)}</span>
                    <button type="button" disabled={busy} onClick={() => run(() => discardViaticoInboxInvoice(item.id), "Factura descartada")} className={`${BTN_GHOST} text-xs`}>
                      <FiX size={12} /> Descartar
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-fam-muted">{item.note || "No se pudo colocar en una salida."}</p>
                  {candidates.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {candidates.map(({ allowance, info }) => (
                        <button
                          key={allowance.id}
                          type="button"
                          disabled={busy}
                          onClick={() => run(() => assignViaticoInboxInvoice(item.id, allowance.id), "Factura colocada en la salida")}
                          className={`${BTN_SECONDARY} text-xs`}
                        >
                          Colocar en {info.label}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
