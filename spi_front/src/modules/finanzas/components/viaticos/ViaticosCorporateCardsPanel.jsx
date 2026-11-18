import React, { useCallback, useEffect, useState } from "react";
import { FiChevronDown, FiChevronUp, FiCreditCard } from "react-icons/fi";
import { listViaticoCorporateCards, setViaticoCorporateCard } from "../../../../core/api/viaticosApi";
import { SURFACE, Spinner } from "./viaticosShared";

// Quien tiene tarjeta corporativa. Define el medio de pago que se deduce de cada factura: con tarjeta y la factura
// dice tarjeta -> tarjeta corporativa (Finanzas); en otro caso -> dinero del colaborador (Talento Humano).
export default function ViaticosCorporateCardsPanel({ showToast }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await listViaticoCorporateCards()); }
    catch (err) { showToast?.(err?.response?.data?.message || "No se pudo cargar la tarjeta corporativa", "error"); }
    finally { setLoading(false); }
  }, [showToast]);
  useEffect(() => { if (open) load(); }, [open, load]);

  const toggle = async (row) => {
    setSavingId(row.user_id);
    try {
      await setViaticoCorporateCard(row.user_id, !row.has_corporate_card);
      setRows((list) => list.map((r) => (r.user_id === row.user_id ? { ...r, has_corporate_card: !r.has_corporate_card } : r)));
    } catch (err) { showToast?.(err?.response?.data?.message || "No se pudo guardar", "error"); }
    finally { setSavingId(null); }
  };

  const withCard = rows.filter((r) => r.has_corporate_card).length;
  return (
    <section className={`${SURFACE} overflow-hidden`}>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left">
        <div className="flex items-center gap-2">
          <FiCreditCard size={14} className="text-fam-muted" />
          <span className="text-sm font-semibold text-fam-text">Tarjeta corporativa por colaborador</span>
          {open && !loading && <span className="rounded-full bg-fam-subtle px-2 py-0.5 text-[11px] font-semibold text-fam-muted">{withCard} con tarjeta</span>}
        </div>
        {open ? <FiChevronUp size={14} className="text-fam-muted" /> : <FiChevronDown size={14} className="text-fam-muted" />}
      </button>
      {open && (
        <div className="border-t border-fam-border px-5 py-3">
          <p className="mb-2 text-xs text-fam-muted">Con tarjeta: si la factura dice pago con tarjeta se registra como tarjeta corporativa. Sin tarjeta: todo se registra como gasto del colaborador.</p>
          {loading ? (
            <div className="flex items-center gap-2 py-3 text-sm text-fam-muted"><Spinner /> Cargando...</div>
          ) : (
            <div className="divide-y divide-fam-border">
              {rows.map((row) => (
                <label key={row.user_id} className="flex cursor-pointer items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate text-fam-text">{row.user_name}</span>
                  <span className="flex items-center gap-2 text-xs text-fam-muted">
                    {savingId === row.user_id && <Spinner size={12} />}
                    {row.has_corporate_card ? "Con tarjeta" : "Sin tarjeta"}
                    <input type="checkbox" checked={Boolean(row.has_corporate_card)} disabled={savingId === row.user_id} onChange={() => toggle(row)} className="h-4 w-4 accent-[#2563EB]" />
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
